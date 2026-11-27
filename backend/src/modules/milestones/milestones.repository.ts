import { prisma } from '../../lib/prisma';

export const milestoneSelect = {
  id: true,
  projectId: true,
  name: true,
  description: true,
  dueDate: true,
  status: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const milestonesRepository = {
  list(organizationId: string, projectId: string) {
    return prisma.milestone.findMany({
      where: { organizationId, projectId },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      select: milestoneSelect,
    });
  },

  find(organizationId: string, projectId: string, milestoneId: string) {
    return prisma.milestone.findFirst({ where: { id: milestoneId, organizationId, projectId }, select: milestoneSelect });
  },

  /** Task progress for all milestones of a project in one grouped query. */
  async progress(organizationId: string, projectId: string) {
    const rows = await prisma.task.groupBy({
      by: ['milestoneId', 'status'],
      where: { organizationId, projectId, deletedAt: null, milestoneId: { not: null }, status: { not: 'CANCELLED' } },
      _count: { _all: true },
    });
    const map = new Map<string, { total: number; done: number }>();
    for (const r of rows) {
      const k = r.milestoneId as string;
      const m = map.get(k) ?? { total: 0, done: 0 };
      m.total += r._count._all;
      if (r.status === 'DONE') m.done += r._count._all;
      map.set(k, m);
    }
    return map;
  },
};
