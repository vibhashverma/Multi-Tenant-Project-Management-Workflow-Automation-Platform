import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { DOMAIN_EVENTS } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { deliverNotifications, type NotificationDraft } from '../../modules/notifications/notifications.service';
import { deterministicUuid } from '../../utils/deterministicId';

const DUE_SOON_HOURS = 24;

/**
 * Reminder scan (scheduled every 15 minutes).
 *  - Due within 24h → TASK_DUE_SOON notification, key `due-soon:<task>:<due>:<user>`.
 *  - Past due → TASK_OVERDUE domain event with a *deterministic* id derived
 *    from (task, due date). Running the scan again — or two workers running it
 *    concurrently — cannot create a second event or notification, but moving
 *    the due date produces a fresh reminder cycle.
 */
export async function scanReminders(now = new Date()) {
  const soon = new Date(now.getTime() + DUE_SOON_HOURS * 3600_000);
  const open = { deletedAt: null, status: { notIn: ['DONE' as const, 'CANCELLED' as const] }, assigneeId: { not: null } };

  const dueSoon = await prisma.task.findMany({
    where: { ...open, dueDate: { gte: now, lte: soon } },
    select: { id: true, organizationId: true, number: true, title: true, dueDate: true, assigneeId: true, project: { select: { key: true } } },
    take: 5000,
  });
  const drafts: NotificationDraft[] = dueSoon.map((t) => ({
    organizationId: t.organizationId,
    userId: t.assigneeId!,
    type: 'TASK_DUE_SOON',
    title: `${t.project.key}-${t.number} ${t.title} is due soon`,
    body: `Due ${t.dueDate!.toISOString()}`,
    link: `/orgs/${t.organizationId}/tasks/${t.id}`,
    entityType: 'task',
    entityId: t.id,
    dedupeKey: `due-soon:${t.id}:${t.dueDate!.toISOString()}:${t.assigneeId}`,
  }));
  const remindersCreated = (await deliverNotifications(drafts)).length;

  const overdue = await prisma.task.findMany({
    where: { ...open, dueDate: { lt: now } },
    select: { id: true, organizationId: true, projectId: true, dueDate: true, assigneeId: true },
    take: 5000,
  });
  const rows = overdue.map((t) => ({
    id: deterministicUuid(`overdue:${t.id}:${t.dueDate!.toISOString()}`),
    organizationId: t.organizationId,
    type: DOMAIN_EVENTS.TASK_OVERDUE,
    aggregateType: 'task',
    aggregateId: t.id,
    payload: { taskId: t.id, projectId: t.projectId, dueDate: t.dueDate!.toISOString(), causationDepth: 0, source: 'scheduler' },
  }));
  const inserted = rows.length ? await prisma.domainEvent.createManyAndReturn({ data: rows, skipDuplicates: true, select: { id: true, organizationId: true } }) : [];
  await publishEvents(inserted.map((e) => ({ id: e.id, organizationId: e.organizationId, type: DOMAIN_EVENTS.TASK_OVERDUE })));

  const result = { dueSoonCandidates: dueSoon.length, remindersCreated, overdueCandidates: overdue.length, overdueEventsCreated: inserted.length };
  logger.info(result, 'reminder scan complete');
  return result;
}
