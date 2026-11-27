import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { toSkipTake } from '../../lib/pagination';
import type { ListProjectsQuery } from './projects.schemas';

export const projectSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  status: true,
  startDate: true,
  dueDate: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  team: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { members: true, milestones: true } },
} satisfies Prisma.ProjectSelect;

export const projectsRepository = {
  async list(where: Prisma.ProjectWhereInput, q: ListProjectsQuery) {
    const filter: Prisma.ProjectWhereInput = {
      ...where,
      ...(q.includeArchived ? {} : { archivedAt: null }),
      ...(q.status ? { status: { in: q.status } } : {}),
      ...(q.teamId ? { teamId: q.teamId } : {}),
      ...(q.search
        ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { key: { contains: q.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.project.findMany({
        where: filter,
        select: projectSelect,
        // `nulls` is only valid on nullable columns (dueDate).
        orderBy: q.sort.field === 'dueDate' ? { dueDate: { sort: q.sort.direction, nulls: 'last' } } : { [q.sort.field]: q.sort.direction },
        ...toSkipTake(q),
      }),
      prisma.project.count({ where: filter }),
    ]);
    return { items, total };
  },

  /** Task counts per status for many projects in ONE grouped query (no N+1). */
  async taskStatusCounts(organizationId: string, projectIds: string[]) {
    if (projectIds.length === 0) return new Map<string, Record<string, number>>();
    const rows = await prisma.task.groupBy({
      by: ['projectId', 'status'],
      where: { organizationId, projectId: { in: projectIds }, deletedAt: null },
      _count: { _all: true },
    });
    const map = new Map<string, Record<string, number>>();
    for (const r of rows) {
      const m = map.get(r.projectId) ?? {};
      m[r.status] = r._count._all;
      map.set(r.projectId, m);
    }
    return map;
  },

  async overdueCounts(organizationId: string, projectIds: string[]) {
    if (projectIds.length === 0) return new Map<string, number>();
    const rows = await prisma.task.groupBy({
      by: ['projectId'],
      where: {
        organizationId,
        projectId: { in: projectIds },
        deletedAt: null,
        status: { notIn: ['DONE', 'CANCELLED'] },
        dueDate: { lt: new Date() },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.projectId, r._count._all]));
  },

  get(organizationId: string, projectId: string) {
    return prisma.project.findFirst({ where: { id: projectId, organizationId }, select: projectSelect });
  },

  members(organizationId: string, projectId: string) {
    return prisma.projectMember.findMany({
      where: { organizationId, projectId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, createdAt: true, membership: { select: { role: true, user: { select: { id: true, name: true, email: true } } } } },
    });
  },
};

export function progressFrom(counts: Record<string, number> = {}) {
  const total = Object.entries(counts)
    .filter(([s]) => s !== 'CANCELLED')
    .reduce((a, [, n]) => a + n, 0);
  const done = counts.DONE ?? 0;
  return { total, done, percent: total === 0 ? 0 : Math.round((done / total) * 100), byStatus: counts };
}
