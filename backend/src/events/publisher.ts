import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { enqueue, QUEUES } from '../jobs/queues';
import type { WrittenEvent } from './domainEvents';

/**
 * Best-effort immediate publication of freshly committed outbox events.
 * If Redis is unavailable this logs and returns; the outbox relay running in
 * the worker re-publishes every event whose `published_at` is still NULL, so
 * no event is lost and API requests never fail because of a queue outage.
 */
export async function publishEvents(events: WrittenEvent[]): Promise<void> {
  if (events.length === 0) return;
  try {
    for (const e of events) {
      await enqueue(QUEUES.EVENTS, e.type, { eventId: e.id }, e.id);
    }
    await prisma.domainEvent.updateMany({
      where: { id: { in: events.map((e) => e.id) }, publishedAt: null },
      data: { publishedAt: new Date() },
    });
  } catch (err) {
    logger.warn(
      { err: (err as Error).message, eventIds: events.map((e) => e.id) },
      'event publish deferred to outbox relay',
    );
  }
}

/** Outbox relay: called periodically by the worker. Returns number of events published. */
export async function relayOutbox(batchSize = 200): Promise<number> {
  const pending = await prisma.domainEvent.findMany({
    where: { publishedAt: null, createdAt: { lt: new Date(Date.now() - 2000) } },
    orderBy: { createdAt: 'asc' },
    take: batchSize,
    select: { id: true, type: true },
  });
  let published = 0;
  for (const e of pending) {
    try {
      await enqueue(QUEUES.EVENTS, e.type, { eventId: e.id }, e.id);
      await prisma.domainEvent.update({ where: { id: e.id }, data: { publishedAt: new Date() } });
      published++;
    } catch (err) {
      await prisma.domainEvent.update({ where: { id: e.id }, data: { publishAttempts: { increment: 1 } } });
      logger.warn({ eventId: e.id, err: (err as Error).message }, 'outbox relay failed for event');
      break; // Redis is probably down; try again on the next tick.
    }
  }
  if (published > 0) logger.info({ published }, 'outbox relay published events');
  return published;
}
