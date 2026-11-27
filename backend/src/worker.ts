import { Worker, type Job, type Processor } from 'bullmq';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { bullConnection, closeRedis } from './lib/redis';
import { metrics } from './lib/metrics';
import { getQueue, closeQueues, toJobId, QUEUES, type QueueName, type EmailJob, type EventJob, type AnalyticsJob } from './jobs/queues';
import { trackJob } from './jobs/tracking';
import { processDomainEvent } from './jobs/handlers/events.handler';
import { processEmail, markEmailFailed } from './jobs/handlers/email.handler';
import { scanReminders } from './jobs/handlers/reminders.handler';
import { computeSnapshot, computeAllSnapshots } from './jobs/handlers/analytics.handler';
import { relayOutbox } from './events/publisher';

/**
 * Background worker process.
 *
 * WORKER_QUEUES selects which queues this process consumes, so the same image
 * runs as the "notification worker" (domain-events, emails, reminders,
 * maintenance) and the "analytics worker" (analytics) — see workers/README.md.
 *
 * Reliability properties:
 *  - Retries with exponential backoff (per-queue policy in jobs/queues.ts).
 *  - Idempotent handlers (dedupe keys, unique constraints, status checks).
 *  - Exhausted jobs are copied to the `dead-letter` queue and recorded as
 *    DEAD_LETTERED in job_records for controlled re-queue.
 *  - Restart recovery: BullMQ marks jobs whose lock expired as stalled and
 *    re-delivers them; idempotency makes the re-run safe. The outbox relay
 *    re-publishes any event that never reached Redis.
 *  - Graceful shutdown: SIGTERM stops fetching and waits for active jobs.
 */
const ALL = [QUEUES.EVENTS, QUEUES.EMAILS, QUEUES.REMINDERS, QUEUES.MAINTENANCE, QUEUES.ANALYTICS] as const;
const selected = (process.env.WORKER_QUEUES?.split(',').map((s) => s.trim()).filter(Boolean) ?? [...ALL]) as QueueName[];
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 5);

const processors: Partial<Record<QueueName, Processor>> = {
  [QUEUES.EVENTS]: (job: Job<EventJob>) => processDomainEvent(job.data.eventId),
  [QUEUES.EMAILS]: (job: Job<EmailJob>) => processEmail(job.data, job.attemptsMade + 1),
  [QUEUES.REMINDERS]: () => scanReminders(),
  [QUEUES.MAINTENANCE]: async (job) => (job.name === 'outbox-relay' ? { published: await relayOutbox() } : { ignored: job.name }),
  [QUEUES.ANALYTICS]: (job: Job<AnalyticsJob>) => (job.data.organizationId ? computeSnapshot(job.data.organizationId) : computeAllSnapshots()),
};

const workers: Worker[] = [];

for (const name of selected) {
  const processor = processors[name];
  if (!processor) {
    logger.warn({ queue: name }, 'unknown queue in WORKER_QUEUES; ignoring');
    continue;
  }
  const worker = new Worker(name, processor, {
    connection: bullConnection(`worker:${name}`),
    concurrency: name === QUEUES.MAINTENANCE || name === QUEUES.REMINDERS ? 1 : concurrency,
    stalledInterval: 30_000,
    maxStalledCount: 2,
    lockDuration: 60_000,
  });

  worker.on('active', (job) => void trackJob(name, job, 'ACTIVE'));
  worker.on('completed', (job, result) => {
    metrics.jobsProcessed.inc({ queue: name, outcome: 'completed' });
    if (name !== QUEUES.MAINTENANCE) logger.info({ queue: name, jobId: job.id, jobName: job.name, attempts: job.attemptsMade, result }, 'job completed');
    void trackJob(name, job, 'COMPLETED');
  });
  worker.on('failed', async (job, err) => {
    if (!job) return;
    const exhausted = job.attemptsMade >= (job.opts.attempts ?? 1) || err.name === 'UnrecoverableError';
    metrics.jobsProcessed.inc({ queue: name, outcome: exhausted ? 'dead_lettered' : 'retrying' });
    logger[exhausted ? 'error' : 'warn']({ queue: name, jobId: job.id, jobName: job.name, attempt: job.attemptsMade, err: err.message }, exhausted ? 'job dead-lettered' : 'job failed; will retry');
    await trackJob(name, job, exhausted ? 'DEAD_LETTERED' : 'FAILED', err.message);
    if (exhausted) {
      if (name === QUEUES.EMAILS) await markEmailFailed(job.data as EmailJob).catch(() => undefined);
      await getQueue(QUEUES.DEAD_LETTER)
        .add('dead-letter', { queue: name, jobId: job.id, name: job.name, data: job.data, error: err.message, failedAt: new Date().toISOString() }, { jobId: toJobId(`${name}:${job.id}`) })
        .catch((e) => logger.error({ err: (e as Error).message }, 'could not move job to dead-letter queue'));
    }
  });
  worker.on('stalled', (jobId) => logger.warn({ queue: name, jobId }, 'job stalled; it will be re-delivered'));
  worker.on('error', (err) => logger.error({ queue: name, err: err.message }, 'worker error'));
  workers.push(worker);
}

async function scheduleRepeatables() {
  if (selected.includes(QUEUES.MAINTENANCE)) {
    await getQueue(QUEUES.MAINTENANCE).upsertJobScheduler('outbox-relay', { every: 10_000 }, { name: 'outbox-relay' });
  }
  if (selected.includes(QUEUES.REMINDERS)) {
    await getQueue(QUEUES.REMINDERS).upsertJobScheduler('reminder-scan', { every: 15 * 60_000 }, { name: 'scan' });
  }
  if (selected.includes(QUEUES.ANALYTICS)) {
    await getQueue(QUEUES.ANALYTICS).upsertJobScheduler('hourly-snapshots', { pattern: '0 * * * *' }, { name: 'all-orgs', data: {} });
  }
}

logger.info({ queues: selected, concurrency, env: env.NODE_ENV }, 'WorkSphere worker started');
scheduleRepeatables().catch((err) => logger.error({ err: (err as Error).message }, 'failed to register schedulers (will retry on restart)'));
// Recover anything that was committed while Redis or the worker was down.
if (selected.includes(QUEUES.MAINTENANCE)) relayOutbox().catch(() => undefined);

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'worker shutting down; waiting for active jobs');
  const t = setTimeout(() => process.exit(1), 30_000);
  t.unref();
  await Promise.all(workers.map((w) => w.close()));
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  logger.info('worker stopped cleanly');
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
