import { Queue, type JobsOptions } from 'bullmq';
import { env } from '../config/env';
import { bullConnection } from '../lib/redis';
import { logger } from '../lib/logger';

export const QUEUES = {
  EVENTS: 'domain-events',
  EMAILS: 'emails',
  REMINDERS: 'reminders',
  ANALYTICS: 'analytics',
  MAINTENANCE: 'maintenance',
  DEAD_LETTER: 'dead-letter',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/**
 * Retry policy per queue. Handlers are idempotent, so retries are safe; e-mail
 * uses exponential backoff because provider outages tend to last seconds-minutes.
 */
export const RETRY: Record<QueueName, Pick<JobsOptions, 'attempts' | 'backoff'>> = {
  [QUEUES.EVENTS]: { attempts: 5, backoff: { type: 'exponential', delay: 1000 } },
  [QUEUES.EMAILS]: { attempts: 5, backoff: { type: 'exponential', delay: 2000 } },
  [QUEUES.REMINDERS]: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
  [QUEUES.ANALYTICS]: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
  [QUEUES.MAINTENANCE]: { attempts: 1 },
  [QUEUES.DEAD_LETTER]: { attempts: 1 },
};

const DEFAULTS: JobsOptions = {
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  // Failed jobs are kept so they can be inspected; the durable record lives in job_records.
  removeOnFail: { age: 7 * 24 * 3600 },
};

export interface EventJob {
  eventId: string;
}
export type EmailJob =
  | { kind: 'notification'; notificationId: string }
  | { kind: 'direct'; to: string; subject: string; text: string; html: string; idempotencyKey: string };
export interface AnalyticsJob {
  organizationId?: string;
}

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: bullConnection(`queue:${name}`), defaultJobOptions: { ...DEFAULTS, ...RETRY[name] } });
    q.on('error', (err) => logger.error({ queue: name, err: err.message }, 'queue error'));
    queues.set(name, q);
  }
  return q;
}

/** BullMQ forbids ':' in custom job ids (it is Redis' key separator). Map our readable keys to a safe form. */
export function toJobId(key: string): string {
  return key.replace(/:/g, '__');
}

/**
 * Enqueue with a deterministic jobId. BullMQ ignores an `add` whose jobId
 * already exists, which is the first layer of duplicate-job protection (the
 * second is the idempotent handler + database unique constraints).
 */
export async function enqueue<T extends object>(name: QueueName, jobName: string, data: T, jobId: string, opts: JobsOptions = {}) {
  if (!env.QUEUES_ENABLED) return false;
  await getQueue(name).add(jobName, data, { jobId: toJobId(jobId), ...opts });
  return true;
}

export async function enqueueEmail(job: EmailJob, jobId: string) {
  return enqueue(QUEUES.EMAILS, job.kind, job, jobId);
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close().catch(() => undefined)));
  queues.clear();
}
