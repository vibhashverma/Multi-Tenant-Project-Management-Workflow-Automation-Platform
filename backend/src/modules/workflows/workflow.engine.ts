import { Prisma, type DomainEvent, type Task, type WorkflowTrigger } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { writeEvents, DOMAIN_EVENTS, type WrittenEvent } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { recordActivity } from '../activity/activity.service';
import { updateTaskCore } from '../tasks/tasks.service';
import { deliverNotifications, type NotificationDraft } from '../notifications/notifications.service';
import { actionSchema, conditionSchema, type WorkflowAction, type WorkflowCondition } from './workflows.schemas';

/** Automation chains deeper than this are cut off (rule A → change → rule B → change → …). */
export const MAX_CAUSATION_DEPTH = 3;

const TRIGGER_BY_EVENT: Record<string, WorkflowTrigger> = {
  [DOMAIN_EVENTS.TASK_CREATED]: 'TASK_CREATED',
  [DOMAIN_EVENTS.TASK_STATUS_CHANGED]: 'TASK_STATUS_CHANGED',
  [DOMAIN_EVENTS.TASK_ASSIGNED]: 'TASK_ASSIGNED',
  [DOMAIN_EVENTS.TASK_PRIORITY_CHANGED]: 'TASK_PRIORITY_CHANGED',
  [DOMAIN_EVENTS.TASK_OVERDUE]: 'TASK_OVERDUE',
};

type EventPayload = { taskId?: string; projectId?: string; from?: string; to?: string; ruleId?: string | null; causationDepth?: number };

export function evaluateCondition(c: WorkflowCondition, task: Pick<Task, 'status' | 'priority' | 'assigneeId' | 'title'>, payload: EventPayload): boolean {
  const actual: string | null =
    c.field === 'fromStatus' ? (payload.from ?? null) : c.field === 'toStatus' ? (payload.to ?? null) : ((task[c.field] as string | null) ?? null);
  const v = c.value;
  switch (c.operator) {
    case 'equals':
      return actual === v;
    case 'not_equals':
      return actual !== v;
    case 'in':
      return Array.isArray(v) && actual !== null && v.includes(actual);
    case 'contains':
      return typeof v === 'string' && actual !== null && actual.toLowerCase().includes(v.toLowerCase());
    case 'is_empty':
      return actual === null || actual === '';
    case 'is_not_empty':
      return actual !== null && actual !== '';
  }
}

async function recordOutcome(ruleId: string, organizationId: string, eventId: string, taskId: string | null, status: 'FAILED' | 'SKIPPED', result: object, error?: string) {
  try {
    await prisma.workflowExecution.create({
      data: { organizationId, ruleId, eventId, taskId, status, result: result as Prisma.InputJsonObject, error: error ?? null, finishedAt: new Date() },
    });
  } catch (err) {
    // P2002: already recorded by an earlier delivery of the same event — idempotent no-op.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
  }
}

/**
 * Run every matching rule for one domain event.
 *
 * Idempotency: the WorkflowExecution row (UNIQUE rule_id, event_id) is written
 * in the SAME transaction as the rule's task changes. A duplicate delivery
 * either finds the row and skips, or hits the unique constraint and rolls back
 * — actions can never be applied twice for one event.
 *
 * Failure policy: business errors (invalid transition, version conflict,
 * removed assignee) are recorded as FAILED and NOT retried, because retrying a
 * deterministic failure is pointless. Infrastructure errors are re-thrown so
 * BullMQ retries the job with backoff.
 */
export async function runWorkflowsForEvent(event: DomainEvent): Promise<{ executed: number; skipped: number; failed: number }> {
  const trigger = TRIGGER_BY_EVENT[event.type];
  const payload = event.payload as EventPayload;
  const stats = { executed: 0, skipped: 0, failed: 0 };
  if (!trigger || !payload.taskId) return stats;
  if ((payload.causationDepth ?? 0) >= MAX_CAUSATION_DEPTH) {
    logger.warn({ eventId: event.id }, 'workflow causation depth limit reached; not evaluating rules');
    return stats;
  }

  const task = await prisma.task.findFirst({ where: { id: payload.taskId, organizationId: event.organizationId, deletedAt: null } });
  if (!task) return stats;

  const rules = await prisma.workflowRule.findMany({
    where: { organizationId: event.organizationId, trigger, isEnabled: true, OR: [{ projectId: null }, { projectId: task.projectId }] },
    orderBy: { createdAt: 'asc' },
  });

  for (const rule of rules) {
    if (payload.ruleId === rule.id) continue; // a rule never re-triggers itself
    const done = await prisma.workflowExecution.findUnique({ where: { ruleId_eventId: { ruleId: rule.id, eventId: event.id } }, select: { id: true } });
    if (done) continue;

    const conditions = conditionSchema.array().safeParse(rule.conditions);
    const actions = actionSchema.array().safeParse(rule.actions);
    if (!conditions.success || !actions.success) {
      await recordOutcome(rule.id, event.organizationId, event.id, task.id, 'FAILED', {}, 'Rule definition is invalid');
      stats.failed++;
      continue;
    }
    const current = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    if (!conditions.data.every((c) => evaluateCondition(c, current, payload))) {
      await recordOutcome(rule.id, event.organizationId, event.id, task.id, 'SKIPPED', { reason: 'conditions_not_met' });
      stats.skipped++;
      continue;
    }

    try {
      const { written, notifications } = await applyActions(rule, actions.data, event, current, payload);
      await publishEvents(written);
      await deliverNotifications(notifications);
      stats.executed++;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue; // concurrent duplicate delivery
      if (err instanceof AppError) {
        await recordOutcome(rule.id, event.organizationId, event.id, task.id, 'FAILED', { code: err.code }, err.message);
        stats.failed++;
        continue;
      }
      throw err;
    }
  }
  return stats;
}

async function applyActions(
  rule: { id: string; name: string; organizationId: string; createdById: string },
  actions: WorkflowAction[],
  event: DomainEvent,
  task: Task,
  payload: EventPayload,
) {
  const depth = (payload.causationDepth ?? 0) + 1;
  const notifications: NotificationDraft[] = [];
  const applied: string[] = [];

  const written: WrittenEvent[] = await prisma.$transaction(async (tx) => {
    // Claim first: the unique (rule_id, event_id) makes concurrent duplicates fail here.
    const execution = await tx.workflowExecution.create({
      data: { organizationId: rule.organizationId, ruleId: rule.id, eventId: event.id, taskId: task.id, status: 'SUCCEEDED' },
    });
    const fieldChanges: Record<string, unknown> = {};
    for (const a of actions) {
      if (a.type === 'SET_STATUS') fieldChanges.status = a.status;
      if (a.type === 'SET_PRIORITY') fieldChanges.priority = a.priority;
      if (a.type === 'ASSIGN_USER') fieldChanges.assigneeId = a.userId;
    }
    let events: Parameters<typeof writeEvents>[1] = [];
    if (Object.keys(fieldChanges).length > 0) {
      const r = await updateTaskCore(tx, rule.organizationId, task.id, task.version, fieldChanges, {
        actorId: null,
        source: 'automation',
        ruleId: rule.id,
        causationDepth: depth,
      });
      events = r.events;
      applied.push(...Object.keys(r.diff).map((k) => `set:${k}`));
    }
    for (const a of actions) {
      if (a.type === 'ADD_COMMENT') {
        const author = await tx.organizationMembership.findFirst({ where: { organizationId: rule.organizationId, userId: rule.createdById, status: 'ACTIVE' } });
        if (!author) throw new AppError(422, 'VALIDATION_ERROR', 'Rule owner is no longer a member; cannot add comment');
        await tx.comment.create({
          data: { organizationId: rule.organizationId, taskId: task.id, authorId: rule.createdById, body: `🤖 ${rule.name}: ${a.body}` },
        });
        applied.push('comment');
      }
      if (a.type === 'NOTIFY_USERS') {
        let recipients: string[] = [];
        if (a.target === 'assignee' && task.assigneeId) recipients = [task.assigneeId];
        if (a.target === 'reporter') recipients = [task.reporterId];
        if (a.target === 'users') recipients = a.userIds ?? [];
        if (a.target === 'project_managers') {
          recipients = (await tx.projectMember.findMany({ where: { projectId: task.projectId, role: 'MANAGER' }, select: { userId: true } })).map((m) => m.userId);
        }
        for (const userId of new Set(recipients)) {
          notifications.push({
            organizationId: rule.organizationId,
            userId,
            type: 'WORKFLOW',
            title: `Automation "${rule.name}"`,
            body: a.message,
            link: `/orgs/${rule.organizationId}/tasks/${task.id}`,
            entityType: 'task',
            entityId: task.id,
            dedupeKey: `wf:${rule.id}:${event.id}:${userId}`,
          });
        }
        applied.push('notify');
      }
    }
    await recordActivity(tx, {
      organizationId: rule.organizationId,
      projectId: task.projectId,
      taskId: task.id,
      actorId: null,
      type: 'workflow.executed',
      payload: { ruleId: rule.id, ruleName: rule.name, eventId: event.id, applied },
    });
    await tx.workflowExecution.update({ where: { id: execution.id }, data: { result: { applied }, finishedAt: new Date() } });
    return writeEvents(tx, events);
  });
  return { written, notifications };
}
