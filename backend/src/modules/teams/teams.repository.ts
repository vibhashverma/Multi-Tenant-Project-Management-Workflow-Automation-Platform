import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { toSkipTake } from '../../lib/pagination';
import type { TeamListQuery } from './teams.schemas';

// ── Repository ──────────────────────────────────────────────────────────────
export const teamSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true, projects: true } },
} satisfies Prisma.TeamSelect;

export const teamsRepository = {
  list(organizationId: string, q: TeamListQuery) {
    const where: Prisma.TeamWhereInput = {
      organizationId,
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    return Promise.all([
      prisma.team.findMany({ where, select: teamSelect, orderBy: { [q.sort.field]: q.sort.direction }, ...toSkipTake(q) }),
      prisma.team.count({ where }),
    ]);
  },
  get(organizationId: string, teamId: string) {
    return prisma.team.findFirst({
      where: { id: teamId, organizationId },
      select: {
        ...teamSelect,
        members: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, createdAt: true, membership: { select: { role: true, user: { select: { id: true, name: true, email: true } } } } },
        },
        projects: { where: { archivedAt: null }, select: { id: true, key: true, name: true, status: true } },
      },
    });
  },
};

