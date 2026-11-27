import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { toSkipTake } from '../../lib/pagination';
import type { ListTasksQuery } from './tasks.schemas';

type Db = Tx | typeof prisma;

export const taskSelect = {
  id: true,
  organizationId: true,
  projectId: true,
  number: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueDate: true,
  startedAt: true,
  completedAt: true,
  estimateHours: true,
  position: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  project: { select: { id: true, key: true, name: true } },
  milestone: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true, email: true } },
  reporter: { select: { id: true, name: true } },
  _count: { select: { subtasks: true, comments: { where: { deletedAt: null } }, attachments: { where: { status: 'AVAILABLE' } } } },
} satisfies Prisma.TaskSelect;

export type TaskRow = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

export function toTaskDto(t: TaskRow) {
  return {
    ...t,
    key: `${t.project.key}-${t.number}`,
    estimateHours: t.estimateHours === null ? null : Number(t.estimateHours),
    isOverdue: Boolean(t.dueDate && t.dueDate < new Date() && !['DONE', 'CANCELLED'].includes(t.status)),
  };
}

export const tasksRepository = {
  find(organizationId: string, taskId: string, db: Db = prisma) {
    return db.task.findFirst({ where: { id: taskId, organizationId, deletedAt: null }, select: taskSelect });
  },

  buildWhere(base: Prisma.TaskWhereInput, q: ListTasksQuery, userId: string): Prisma.TaskWhereInput {
    const and: Prisma.TaskWhereInput[] = [base, { deletedAt: null }];
    if (q.status) and.push({ status: { in: q.status } });
    if (q.priority) and.push({ priority: { in: q.priority } });
    if (q.milestoneId) and.push({ milestoneId: q.milestoneId });
    if (q.projectId) and.push({ projectId: q.projectId });
    if (q.assigneeId === 'me') and.push({ assigneeId: userId });
    else if (q.assigneeId === 'unassigned') and.push({ assigneeId: null });
    else if (q.assigneeId) and.push({ assigneeId: q.assigneeId });
    if (q.overdue === true) and.push({ dueDate: { lt: new Date() }, status: { notIn: ['DONE', 'CANCELLED'] } });
    if (q.dueBefore) and.push({ dueDate: { lte: q.dueBefore } });
    if (q.dueAfter) and.push({ dueDate: { gte: q.dueAfter } });
    if (q.search) {
      const m = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(q.search);
      and.push(
        m
          ? { project: { key: m[1]!.toUpperCase() }, number: Number(m[2]) }
          : {
              OR: [
                { title: { contains: q.search, mode: 'insensitive' } },
                { description: { contains: q.search, mode: 'insensitive' } },
              ],
            },
      );
    }
    return { AND: and };
  },

  async list(where: Prisma.TaskWhereInput, q: ListTasksQuery) {
    const orderBy: Prisma.TaskOrderByWithRelationInput[] =
      q.sort.field === 'dueDate'
        ? [{ dueDate: { sort: q.sort.direction, nulls: 'last' } }, { number: 'asc' }]
        : [{ [q.sort.field]: q.sort.direction }, { number: 'asc' }];
    const [items, total] = await Promise.all([
      prisma.task.findMany({ where, select: taskSelect, orderBy, ...toSkipTake(q) }),
      prisma.task.count({ where }),
    ]);
    // Note: Postgres orders enum values by declaration order (LOW < MEDIUM < HIGH < URGENT),
    // so sorting by priority in SQL is already semantically correct.
    return { items: items.map(toTaskDto), total };
  },

  /** Allocate the next per-project task number. The row lock serialises concurrent creators. */
  async nextNumber(tx: Tx, organizationId: string, projectId: string) {
    const p = await tx.project.update({
      where: { id: projectId, organizationId },
      data: { taskSequence: { increment: 1 } },
      select: { taskSequence: true },
    });
    return p.taskSequence;
  },
};
