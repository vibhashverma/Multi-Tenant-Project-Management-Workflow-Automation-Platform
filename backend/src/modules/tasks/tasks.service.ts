import type { Prisma, TaskPriority, TaskStatus } from '@prisma/client';
import { canTransition, roleHas, REALTIME_EVENTS } from '@worksphere/shared';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError, forbidden, notFound, unprocessable } from '../../lib/errors';
import { buildMeta } from '../../lib/pagination';
import { metrics } from '../../lib/metrics';
import { logger } from '../../lib/logger';
import { recordActivity } from '../activity/activity.service';
import { writeEvents, DOMAIN_EVENTS, type DomainEventInput, type WrittenEvent } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { emitTo, rooms } from '../../realtime/emitter';
import { getProjectAccess, visibleProjectsWhere } from '../projects/project.access';
import { tasksRepository as repo, taskSelect, toTaskDto, type TaskRow } from './tasks.repository';
import type { CreateTaskInput, ListTasksQuery, UpdateTaskInput } from './tasks.schemas';

type Changes = Partial<{
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  milestoneId: string | null;
  dueDate: Date | null;
  estimateHours: number | null;
  position: number;
}>;

export interface ChangeSource {
  actorId: string | null;
  /** 'user' for API calls, 'automation' when applied by a workflow rule. */
  source: 'user' | 'automation';
  ruleId?: string;
  causationDepth?: number;
}

/** Fields compared for the activity diff. */
const TRACKED: (keyof Changes)[] = ['title', 'description', 'status', 'priority', 'assigneeId', 'milestoneId', 'dueDate', 'estimateHours'];

function normalise(v: unknown) {
  if (v instanceof Date) return v.toISOString();
  if (v !== null && typeof v === 'object' && 'toNumber' in (v as object)) return (v as { toNumber(): number }).toNumber();
  return v ?? null;
}

async function assertAssignable(tx: Tx, organizationId: string, projectId: string, userId: string) {
  const pm = await tx.projectMember.findFirst({
    where: { organizationId, projectId, userId, role: { in: ['MANAGER', 'CONTRIBUTOR'] }, membership: { status: 'ACTIVE' } },
    select: { id: true },
  });
  if (!pm) throw unprocessable('VALIDATION_ERROR', 'Assignee must be an active contributor on this project');
}

async function assertMilestone(tx: Tx, organizationId: string, projectId: string, milestoneId: string) {
  const m = await tx.milestone.findFirst({ where: { id: milestoneId, organizationId, projectId }, select: { id: true } });
  if (!m) throw unprocessable('VALIDATION_ERROR', 'Milestone not found in this project');
}

function lifecycleTimestamps(from: TaskStatus, to: TaskStatus | undefined, startedAt: Date | null) {
  if (!to || to === from) return {};
  return {
    ...(to === 'IN_PROGRESS' && !startedAt ? { startedAt: new Date() } : {}),
    ...(to === 'DONE' ? { completedAt: new Date() } : from === 'DONE' ? { completedAt: null } : {}),
  };
}

export class VersionConflictError extends AppError {
  constructor(public readonly current: ReturnType<typeof toTaskDto>, attempted: number) {
    super(409, 'VERSION_CONFLICT', 'This task was changed by someone else after you loaded it. Review the latest version and re-apply your change.', {
      attemptedVersion: attempted,
      currentVersion: current.version,
      current,
    });
  }
}

/**
 * Core update used by both the API and the workflow engine.
 * Concurrency control (optimistic):
 *  1. Read the row inside the transaction; reject if its version ≠ expected.
 *  2. Write with `WHERE id = ? AND version = ?` and `version = version + 1`.
 *     If another transaction committed in between, zero rows match → conflict.
 * Under READ COMMITTED this guarantees that no update is ever silently
 * overwritten: exactly one of two racing writers with the same version wins.
 */
export async function updateTaskCore(
  tx: Tx,
  organizationId: string,
  taskId: string,
  expectedVersion: number,
  changes: Changes,
  src: ChangeSource,
): Promise<{ task: TaskRow; events: DomainEventInput[]; diff: Record<string, { from: unknown; to: unknown }> }> {
  const before = await tx.task.findFirst({ where: { id: taskId, organizationId, deletedAt: null } });
  if (!before) throw notFound('Task');
  if (before.version !== expectedVersion) throw new VersionConflictError(toTaskDto((await repo.find(organizationId, taskId, tx))!), expectedVersion);

  if (changes.status && !canTransition(before.status, changes.status)) {
    throw unprocessable('INVALID_STATE_TRANSITION', `Cannot move a task from ${before.status} to ${changes.status}`, {
      from: before.status,
      to: changes.status,
    });
  }
  if (changes.assigneeId) await assertAssignable(tx, organizationId, before.projectId, changes.assigneeId);
  if (changes.milestoneId) await assertMilestone(tx, organizationId, before.projectId, changes.milestoneId);

  const diff: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of TRACKED) {
    if (!(k in changes)) continue;
    const from = normalise((before as Record<string, unknown>)[k]);
    const to = normalise(changes[k]);
    if (from !== to) diff[k] = { from, to };
  }

  const result = await tx.task.updateMany({
    where: { id: taskId, organizationId, version: expectedVersion, deletedAt: null },
    data: {
      ...changes,
      ...lifecycleTimestamps(before.status, changes.status, before.startedAt),
      version: { increment: 1 },
    },
  });
  if (result.count !== 1) {
    const current = await repo.find(organizationId, taskId, tx);
    if (!current) throw notFound('Task');
    throw new VersionConflictError(toTaskDto(current), expectedVersion);
  }
  const task = (await repo.find(organizationId, taskId, tx))!;

  const meta = { source: src.source, ruleId: src.ruleId ?? null, causationDepth: src.causationDepth ?? 0 };
  if (Object.keys(diff).length > 0) {
    await recordActivity(tx, {
      organizationId,
      projectId: before.projectId,
      taskId,
      actorId: src.actorId,
      type: src.source === 'automation' ? 'task.updated_by_automation' : 'task.updated',
      payload: JSON.parse(JSON.stringify({ changes: diff, fromVersion: expectedVersion, toVersion: task.version, ...meta })),
    });
  }

  const base = { organizationId, aggregateType: 'task' as const, aggregateId: taskId, actorId: src.actorId };
  const payload = { taskId, projectId: before.projectId, version: task.version, ...meta };
  const events: DomainEventInput[] = [];
  if (Object.keys(diff).length > 0) {
    events.push({ ...base, type: DOMAIN_EVENTS.TASK_UPDATED, payload: { ...payload, fields: Object.keys(diff) } });
  }
  if (diff.assigneeId && changes.assigneeId) {
    events.push({ ...base, type: DOMAIN_EVENTS.TASK_ASSIGNED, payload: { ...payload, assigneeId: changes.assigneeId, previousAssigneeId: before.assigneeId } });
  }
  if (diff.status) {
    events.push({ ...base, type: DOMAIN_EVENTS.TASK_STATUS_CHANGED, payload: { ...payload, from: before.status, to: changes.status! } });
  }
  if (diff.priority) {
    events.push({ ...base, type: DOMAIN_EVENTS.TASK_PRIORITY_CHANGED, payload: { ...payload, from: before.priority, to: changes.priority! } });
  }
  return { task, events, diff };
}

/** After-commit side effects: publish outbox events and push the change to connected clients. */
export async function afterTaskCommit(events: WrittenEvent[], projectId: string, eventName: string, data: unknown) {
  await publishEvents(events);
  emitTo(rooms.project(projectId), eventName, data);
}

export const tasksService = {
  async listForProject(tenant: Express.TenantContext, userId: string, projectId: string, q: ListTasksQuery) {
    await getProjectAccess(tenant, userId, projectId, 'read');
    const where = repo.buildWhere({ organizationId: tenant.organizationId, projectId }, q, userId);
    const { items, total } = await repo.list(where, q);
    return { items, meta: buildMeta(q, total) };
  },

  /** Organization-wide task search restricted to projects the caller can see ("My tasks", workload). */
  async listForOrganization(tenant: Express.TenantContext, userId: string, q: ListTasksQuery) {
    const where = repo.buildWhere({ organizationId: tenant.organizationId, project: visibleProjectsWhere(tenant, userId) }, q, userId);
    const { items, total } = await repo.list(where, q);
    return { items, meta: buildMeta(q, total) };
  },

  async get(tenant: Express.TenantContext, userId: string, taskId: string) {
    const task = await repo.find(tenant.organizationId, taskId);
    if (!task) throw notFound('Task');
    const access = await getProjectAccess(tenant, userId, task.projectId, 'read').catch(() => {
      throw notFound('Task');
    });
    return {
      ...toTaskDto(task),
      viewer: {
        canEdit: access.canManage || (access.canContribute && (task.assignee?.id === userId || task.reporter.id === userId || !task.assignee)),
        canAssign: access.canManage,
        canDelete: access.canManage || (access.canContribute && task.reporter.id === userId),
      },
    };
  },

  async create(tenant: Express.TenantContext, userId: string, projectId: string, input: CreateTaskInput) {
    const access = await getProjectAccess(tenant, userId, projectId, 'contribute');
    if (access.project.archivedAt) throw unprocessable('VALIDATION_ERROR', 'Cannot add tasks to an archived project');
    if (input.assigneeId && input.assigneeId !== userId && !access.canManage) {
      throw forbidden('Only project managers can assign tasks to other people');
    }
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: tenant.organizationId }, select: { settings: true } });
    const defaultPriority = ((org.settings as Record<string, unknown>)?.defaultTaskPriority as TaskPriority) ?? 'MEDIUM';

    const { task, events } = await prisma.$transaction(async (tx) => {
      if (input.assigneeId) await assertAssignable(tx, tenant.organizationId, projectId, input.assigneeId);
      if (input.milestoneId) await assertMilestone(tx, tenant.organizationId, projectId, input.milestoneId);
      if (input.status !== 'TODO' && !canTransition('TODO', input.status)) {
        throw unprocessable('INVALID_STATE_TRANSITION', `New tasks cannot start in ${input.status}`);
      }
      const number = await repo.nextNumber(tx, tenant.organizationId, projectId);
      const last = await tx.task.findFirst({
        where: { organizationId: tenant.organizationId, projectId, status: input.status },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      const created = await tx.task.create({
        data: {
          organizationId: tenant.organizationId,
          projectId,
          number,
          title: input.title,
          description: input.description ?? null,
          status: input.status,
          priority: input.priority ?? defaultPriority,
          assigneeId: input.assigneeId ?? null,
          reporterId: userId,
          milestoneId: input.milestoneId ?? null,
          dueDate: input.dueDate ?? null,
          estimateHours: input.estimateHours ?? null,
          position: (last?.position ?? 0) + 1024,
          ...(input.status === 'IN_PROGRESS' ? { startedAt: new Date() } : {}),
        },
        select: taskSelect,
      });
      await recordActivity(tx, {
        organizationId: tenant.organizationId,
        projectId,
        taskId: created.id,
        actorId: userId,
        type: 'task.created',
        payload: { title: created.title, key: `${created.project.key}-${created.number}`, version: 1 },
      });
      const base = { organizationId: tenant.organizationId, aggregateType: 'task' as const, aggregateId: created.id, actorId: userId };
      const payload = { taskId: created.id, projectId, version: 1, source: 'user', causationDepth: 0 };
      const evts: DomainEventInput[] = [{ ...base, type: DOMAIN_EVENTS.TASK_CREATED, payload }];
      if (created.assignee) evts.push({ ...base, type: DOMAIN_EVENTS.TASK_ASSIGNED, payload: { ...payload, assigneeId: created.assignee.id, previousAssigneeId: null } });
      return { task: created, events: await writeEvents(tx, evts) };
    });
    const dto = toTaskDto(task);
    await afterTaskCommit(events, projectId, REALTIME_EVENTS.TASK_CREATED, { projectId, task: dto });
    return dto;
  },

  async update(tenant: Express.TenantContext, userId: string, taskId: string, input: UpdateTaskInput) {
    const existing = await repo.find(tenant.organizationId, taskId);
    if (!existing) throw notFound('Task');
    const access = await getProjectAccess(tenant, userId, existing.projectId, 'contribute').catch((err: AppError) => {
      throw err.status === 404 ? notFound('Task') : err;
    });

    const { version, ...changes } = input;
    // Resource-level rules beyond RBAC:
    if (!access.canManage) {
      const ownsTask = existing.assignee?.id === userId || existing.reporter.id === userId || !existing.assignee;
      if (!ownsTask) throw forbidden('You can only update tasks assigned to or reported by you');
      if ('assigneeId' in changes && changes.assigneeId !== undefined) {
        const selfAssign = changes.assigneeId === userId && !existing.assignee;
        const unassignSelf = changes.assigneeId === null && existing.assignee?.id === userId;
        if (!selfAssign && !unassignSelf) throw forbidden('Only project managers can reassign tasks');
      }
    }
    if ('assigneeId' in changes && changes.assigneeId && changes.assigneeId !== userId && !roleHas(tenant.role, 'tasks:assign')) {
      throw forbidden('Your role cannot assign tasks to other people');
    }

    try {
      const { task, events } = await prisma.$transaction(async (tx) => {
        const r = await updateTaskCore(tx, tenant.organizationId, taskId, version, changes, { actorId: userId, source: 'user' });
        return { task: r.task, events: await writeEvents(tx, r.events) };
      });
      const dto = toTaskDto(task);
      await afterTaskCommit(events, task.projectId, REALTIME_EVENTS.TASK_UPDATED, { projectId: task.projectId, task: dto });
      return dto;
    } catch (err) {
      if (err instanceof VersionConflictError) {
        metrics.versionConflicts.inc();
        logger.info({ taskId, attemptedVersion: version, currentVersion: err.current.version, userId }, 'stale task update rejected');
        // The rejected attempt is itself part of the history.
        await prisma.activityEvent.create({
          data: {
            organizationId: tenant.organizationId,
            projectId: existing.projectId,
            taskId,
            actorId: userId,
            type: 'task.update_rejected',
            payload: { reason: 'VERSION_CONFLICT', attemptedVersion: version, currentVersion: err.current.version, fields: Object.keys(changes) },
          },
        });
      }
      throw err;
    }
  },

  async remove(tenant: Express.TenantContext, userId: string, taskId: string, version?: number) {
    const existing = await repo.find(tenant.organizationId, taskId);
    if (!existing) throw notFound('Task');
    const access = await getProjectAccess(tenant, userId, existing.projectId, 'contribute');
    if (!access.canManage && existing.reporter.id !== userId) throw forbidden('Only the reporter or a project manager can delete this task');

    const events = await prisma.$transaction(async (tx) => {
      const r = await tx.task.updateMany({
        where: { id: taskId, organizationId: tenant.organizationId, deletedAt: null, ...(version ? { version } : {}) },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (r.count !== 1) {
        const current = await repo.find(tenant.organizationId, taskId, tx);
        if (!current) throw notFound('Task');
        throw new VersionConflictError(toTaskDto(current), version ?? 0);
      }
      await recordActivity(tx, {
        organizationId: tenant.organizationId,
        projectId: existing.projectId,
        taskId,
        actorId: userId,
        type: 'task.deleted',
        payload: { key: `${existing.project.key}-${existing.number}`, title: existing.title },
      });
      return writeEvents(tx, [
        {
          organizationId: tenant.organizationId,
          type: DOMAIN_EVENTS.TASK_DELETED,
          aggregateType: 'task',
          aggregateId: taskId,
          actorId: userId,
          payload: { taskId, projectId: existing.projectId },
        },
      ]);
    });
    await afterTaskCommit(events, existing.projectId, REALTIME_EVENTS.TASK_DELETED, { projectId: existing.projectId, taskId });
  },

  async activity(tenant: Express.TenantContext, userId: string, taskId: string, limit = 100) {
    await this.get(tenant, userId, taskId);
    return prisma.activityEvent.findMany({
      where: { organizationId: tenant.organizationId, taskId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, type: true, payload: true, createdAt: true, actor: { select: { id: true, name: true } } },
    });
  },
};

export type { Prisma };
