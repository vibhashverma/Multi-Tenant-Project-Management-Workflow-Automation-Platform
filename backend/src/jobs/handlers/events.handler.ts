import type { DomainEvent } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { DOMAIN_EVENTS } from '../../events/domainEvents';
import { deliverNotifications, type NotificationDraft } from '../../modules/notifications/notifications.service';
import { runWorkflowsForEvent } from '../../modules/workflows/workflow.engine';

type P = { taskId?: string; projectId?: string; assigneeId?: string; from?: string; to?: string; fields?: string[]; status?: string; commentId?: string };

/**
 * Build notification drafts for an event. The dedupe key is derived from the
 * event id + recipient + type, so re-processing the same event (job retry,
 * duplicate delivery, worker crash mid-job) maps onto the same keys.
 */
export async function notificationsForEvent(event: DomainEvent): Promise<NotificationDraft[]> {
  const p = event.payload as P;
  const key = (userId: string, type: string) => `evt:${event.id}:${userId}:${type}`;
  const base = { organizationId: event.organizationId };
  const actor = event.actorId ? await prisma.user.findUnique({ where: { id: event.actorId }, select: { name: true } }) : null;
  const who = actor?.name ?? 'Automation';

  const task = p.taskId
    ? await prisma.task.findFirst({
        where: { id: p.taskId, organizationId: event.organizationId },
        select: { id: true, number: true, title: true, assigneeId: true, reporterId: true, project: { select: { key: true } } },
      })
    : null;
  const label = task ? `${task.project.key}-${task.number} ${task.title}` : '';
  const link = task ? `/orgs/${event.organizationId}/tasks/${task.id}` : null;
  const notSelf = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((id): id is string => Boolean(id) && id !== event.actorId))];

  switch (event.type) {
    case DOMAIN_EVENTS.TASK_ASSIGNED:
      return notSelf([p.assigneeId]).map((userId) => ({
        ...base, userId, type: 'TASK_ASSIGNED', title: `${who} assigned you ${label}`, link, entityType: 'task', entityId: task?.id, dedupeKey: key(userId, 'TASK_ASSIGNED'),
      }));
    case DOMAIN_EVENTS.TASK_STATUS_CHANGED:
      if (!task) return [];
      return notSelf([task.assigneeId, task.reporterId]).map((userId) => ({
        ...base, userId, type: 'TASK_UPDATED', title: `${label} moved to ${p.to?.replace('_', ' ')}`, body: `${who} changed status from ${p.from} to ${p.to}.`, link, entityType: 'task', entityId: task.id, dedupeKey: key(userId, 'TASK_UPDATED'),
      }));
    case DOMAIN_EVENTS.COMMENT_CREATED: {
      if (!task) return [];
      const commenters = await prisma.comment.findMany({ where: { taskId: task.id, deletedAt: null }, select: { authorId: true }, distinct: ['authorId'] });
      const comment = p.commentId ? await prisma.comment.findUnique({ where: { id: p.commentId }, select: { body: true } }) : null;
      return notSelf([task.assigneeId, task.reporterId, ...commenters.map((c) => c.authorId)]).map((userId) => ({
        ...base, userId, type: 'TASK_COMMENTED', title: `${who} commented on ${label}`, body: comment?.body.slice(0, 280) ?? null, link, entityType: 'task', entityId: task.id, dedupeKey: key(userId, 'TASK_COMMENTED'),
      }));
    }
    case DOMAIN_EVENTS.TASK_OVERDUE:
      if (!task?.assigneeId) return [];
      return [{ ...base, userId: task.assigneeId, type: 'TASK_OVERDUE', title: `${label} is overdue`, link, entityType: 'task', entityId: task.id, dedupeKey: key(task.assigneeId, 'TASK_OVERDUE') }];
    case DOMAIN_EVENTS.PROJECT_UPDATED: {
      if (!p.fields?.includes('status') || !p.projectId) return [];
      const project = await prisma.project.findFirst({ where: { id: p.projectId, organizationId: event.organizationId }, select: { name: true, members: { select: { userId: true } } } });
      if (!project) return [];
      return notSelf(project.members.map((m) => m.userId)).map((userId) => ({
        ...base, userId, type: 'PROJECT_UPDATED', title: `Project ${project.name} is now ${p.status?.replace('_', ' ')}`, link: `/orgs/${event.organizationId}/projects/${p.projectId}`, entityType: 'project', entityId: p.projectId, dedupeKey: key(userId, 'PROJECT_UPDATED'),
      }));
    }
    default:
      return [];
  }
}

/** Domain-event job: notifications fan-out, then workflow automation. Both steps are idempotent. */
export async function processDomainEvent(eventId: string) {
  const event = await prisma.domainEvent.findUnique({ where: { id: eventId } });
  if (!event) {
    logger.warn({ eventId }, 'domain event not found (rolled back or purged); skipping');
    return { skipped: true };
  }
  const drafts = await notificationsForEvent(event);
  const created = await deliverNotifications(drafts);
  const workflows = await runWorkflowsForEvent(event);
  return { notificationsCreated: created.length, notificationsRequested: drafts.length, workflows };
}
