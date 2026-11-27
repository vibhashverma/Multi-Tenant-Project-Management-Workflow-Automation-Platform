import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { hmacSha256, safeEqual } from '../../lib/crypto';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { writeEvents } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { updateTaskCore } from '../tasks/tasks.service';
import { recordActivity } from '../activity/activity.service';

export const SIGNATURE_HEADER = 'x-worksphere-signature';
export const SUPPORTED_PROVIDERS = ['calendar'] as const;

/**
 * Signature scheme (same shape as Stripe's):
 *   X-WorkSphere-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, `${t}.${rawBody}`)>
 * The timestamp is part of the signed content and must be within
 * WEBHOOK_TOLERANCE_SECONDS, which defeats replay of captured requests.
 */
export function signPayload(rawBody: string, timestamp = Math.floor(Date.now() / 1000), secret = env.WEBHOOK_SECRET) {
  return `t=${timestamp},v1=${hmacSha256(secret, `${timestamp}.${rawBody}`)}`;
}

export function verifySignature(header: string | undefined, rawBody: Buffer, now = Date.now()) {
  if (!header) throw new AppError(401, 'UNAUTHENTICATED', 'Missing webhook signature');
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=', 2) as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isInteger(t) || !v1) throw new AppError(401, 'UNAUTHENTICATED', 'Malformed webhook signature');
  if (Math.abs(now / 1000 - t) > env.WEBHOOK_TOLERANCE_SECONDS) throw new AppError(401, 'UNAUTHENTICATED', 'Webhook timestamp outside tolerance');
  const expected = hmacSha256(env.WEBHOOK_SECRET, `${t}.${rawBody.toString('utf8')}`);
  if (!safeEqual(expected, v1)) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid webhook signature');
}

const envelope = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  createdAt: z.string().datetime({ offset: true }),
  organizationId: z.string().uuid(),
  data: z.record(z.string(), z.unknown()),
});

const rescheduled = z.object({
  taskId: z.string().uuid(),
  dueDate: z.string().datetime({ offset: true }).nullable(),
  externalEventId: z.string().max(200).optional(),
});

/**
 * Handlers per event type. `calendar.event.rescheduled`: an external calendar
 * moved the event linked to a task → update the task's due date (with
 * optimistic concurrency, recorded as an automation change).
 */
async function process(evt: z.infer<typeof envelope>): Promise<'PROCESSED' | 'IGNORED'> {
  if (evt.type !== 'calendar.event.rescheduled') return 'IGNORED';
  const data = rescheduled.parse(evt.data);
  const task = await prisma.task.findFirst({ where: { id: data.taskId, organizationId: evt.organizationId, deletedAt: null } });
  if (!task) throw new AppError(422, 'VALIDATION_ERROR', 'Task not found in organization');
  const written = await prisma.$transaction(async (tx) => {
    const r = await updateTaskCore(tx, evt.organizationId, task.id, task.version, { dueDate: data.dueDate ? new Date(data.dueDate) : null }, { actorId: null, source: 'automation' });
    await recordActivity(tx, {
      organizationId: evt.organizationId,
      projectId: task.projectId,
      taskId: task.id,
      type: 'webhook.calendar_rescheduled',
      payload: { webhookEventId: evt.id, externalEventId: data.externalEventId ?? null, dueDate: data.dueDate },
    });
    return writeEvents(tx, r.events);
  });
  await publishEvents(written);
  return 'PROCESSED';
}

/**
 * Idempotent ingestion. UNIQUE(provider, external_id) means each provider
 * event is processed at most once successfully; re-deliveries of an already
 * processed event are acknowledged with 200 and `duplicate: true`. A
 * previously FAILED event is re-processed when the provider retries.
 */
export async function ingestWebhook(provider: string, rawBody: Buffer) {
  let json: unknown;
  try {
    json = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Webhook body must be JSON');
  }
  const evt = envelope.parse(json);

  let record;
  try {
    record = await prisma.webhookEvent.create({
      data: { provider, externalId: evt.id, eventType: evt.type, organizationId: evt.organizationId, payload: json as Prisma.InputJsonObject },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    const existing = await prisma.webhookEvent.findUniqueOrThrow({ where: { provider_externalId: { provider, externalId: evt.id } } });
    if (existing.status === 'PROCESSED' || existing.status === 'IGNORED') {
      logger.info({ provider, externalId: evt.id }, 'duplicate webhook acknowledged without processing');
      return { duplicate: true, status: existing.status };
    }
    record = await prisma.webhookEvent.update({ where: { id: existing.id }, data: { attempts: { increment: 1 } } });
  }

  try {
    const status = await process(evt);
    await prisma.webhookEvent.update({ where: { id: record.id }, data: { status, processedAt: new Date(), error: null } });
    return { duplicate: false, status };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error';
    await prisma.webhookEvent.update({ where: { id: record.id }, data: { status: 'FAILED', error: message.slice(0, 2000) } });
    logger.error({ provider, externalId: evt.id, err: message }, 'webhook processing failed');
    throw err instanceof AppError ? err : new AppError(500, 'INTERNAL_ERROR', 'Webhook processing failed');
  }
}
