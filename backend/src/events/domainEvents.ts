import type { Prisma } from '@prisma/client';
import type { Tx } from '../lib/prisma';

/**
 * Domain event types written to the transactional outbox (`domain_events`).
 * Consumers: notification fan-out, workflow automation, analytics refresh.
 */
export const DOMAIN_EVENTS = {
  TASK_CREATED: 'task.created',
  TASK_UPDATED: 'task.updated',
  TASK_ASSIGNED: 'task.assigned',
  TASK_STATUS_CHANGED: 'task.status_changed',
  TASK_PRIORITY_CHANGED: 'task.priority_changed',
  TASK_DELETED: 'task.deleted',
  TASK_OVERDUE: 'task.overdue',
  COMMENT_CREATED: 'comment.created',
  PROJECT_UPDATED: 'project.updated',
  MEMBER_ADDED: 'member.added',
} as const;
export type DomainEventType = (typeof DOMAIN_EVENTS)[keyof typeof DOMAIN_EVENTS];

export interface DomainEventInput {
  organizationId: string;
  type: DomainEventType;
  aggregateType: 'task' | 'project' | 'comment' | 'membership';
  aggregateId: string;
  actorId?: string | null;
  payload: Prisma.InputJsonObject;
}

export interface WrittenEvent {
  id: string;
  type: DomainEventType;
  organizationId: string;
}

/**
 * Insert outbox rows inside the caller's transaction. Because the event and
 * the business change commit together, an event can never be lost (the change
 * happened ⇒ the event exists) nor phantom (rolled back change ⇒ no event).
 */
export async function writeEvents(tx: Tx, events: DomainEventInput[]): Promise<WrittenEvent[]> {
  const written: WrittenEvent[] = [];
  for (const e of events) {
    const row = await tx.domainEvent.create({
      data: {
        organizationId: e.organizationId,
        type: e.type,
        aggregateType: e.aggregateType,
        aggregateId: e.aggregateId,
        actorId: e.actorId ?? null,
        payload: e.payload,
      },
      select: { id: true },
    });
    written.push({ id: row.id, type: e.type, organizationId: e.organizationId });
  }
  return written;
}
