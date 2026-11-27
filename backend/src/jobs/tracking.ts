import type { Job } from 'bullmq';
import { Prisma, type JobStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

/** Payload fields never persisted to job_records (e-mail bodies may contain one-time links). */
const REDACT = new Set(['html', 'text', 'token']);

function redact(data: unknown): Prisma.InputJsonValue {
  if (!data || typeof data !== 'object') return {};
  return Object.fromEntries(Object.entries(data as Record<string, unknown>).map(([k, v]) => [k, REDACT.has(k) ? '[REDACTED]' : v])) as Prisma.InputJsonValue;
}

/**
 * Mirror BullMQ job lifecycle into PostgreSQL. BullMQ keeps limited history in
 * Redis; job_records is the durable ledger used for failed-job dashboards,
 * dead-letter inspection and controlled re-queue (admin API).
 */
export async function trackJob(queue: string, job: Job, status: JobStatus, error?: string) {
  if (!job.id) return;
  const maxAttempts = job.opts.attempts ?? 1;
  try {
    await prisma.jobRecord.upsert({
      where: { queue_jobId: { queue, jobId: job.id } },
      create: {
        queue,
        jobId: job.id,
        name: job.name,
        status,
        attempts: job.attemptsMade,
        maxAttempts,
        payload: redact(job.data),
        lastError: error ?? null,
        finishedAt: ['COMPLETED', 'DEAD_LETTERED'].includes(status) ? new Date() : null,
      },
      update: {
        status,
        attempts: job.attemptsMade,
        ...(error !== undefined ? { lastError: error } : {}),
        ...(['COMPLETED', 'DEAD_LETTERED'].includes(status) ? { finishedAt: new Date() } : {}),
      },
    });
  } catch (err) {
    logger.warn({ queue, jobId: job.id, err: (err as Error).message }, 'could not record job state');
  }
}
