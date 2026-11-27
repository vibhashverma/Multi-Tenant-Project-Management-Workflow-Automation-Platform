import type { Prisma, OrgRole } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import type { Pagination } from '../../lib/pagination';
import { toSkipTake } from '../../lib/pagination';

type Db = Tx | typeof prisma;

const memberSelect = {
  id: true,
  role: true,
  status: true,
  createdAt: true,
  user: { select: { id: true, name: true, email: true, lastLoginAt: true } },
} satisfies Prisma.OrganizationMembershipSelect;

/** All queries take the organization id explicitly; nothing here can read across tenants. */
export const organizationsRepository = {
  findById(organizationId: string, db: Db = prisma) {
    return db.organization.findUnique({ where: { id: organizationId } });
  },

  slugExists(slug: string, db: Db = prisma) {
    return db.organization.findUnique({ where: { slug }, select: { id: true } }).then(Boolean);
  },

  update(organizationId: string, data: Prisma.OrganizationUpdateInput, db: Db = prisma) {
    return db.organization.update({ where: { id: organizationId }, data });
  },

  async counts(organizationId: string) {
    const [members, teams, projects, openTasks, overdueTasks] = await Promise.all([
      prisma.organizationMembership.count({ where: { organizationId, status: 'ACTIVE' } }),
      prisma.team.count({ where: { organizationId } }),
      prisma.project.count({ where: { organizationId, archivedAt: null } }),
      prisma.task.count({ where: { organizationId, deletedAt: null, status: { notIn: ['DONE', 'CANCELLED'] } } }),
      prisma.task.count({
        where: { organizationId, deletedAt: null, status: { notIn: ['DONE', 'CANCELLED'] }, dueDate: { lt: new Date() } },
      }),
    ]);
    return { members, teams, projects, openTasks, overdueTasks };
  },

  async listMembers(
    organizationId: string,
    q: Pagination & { search?: string; role?: OrgRole; sort: { field: string; direction: 'asc' | 'desc' } },
  ) {
    const where: Prisma.OrganizationMembershipWhereInput = {
      organizationId,
      status: 'ACTIVE',
      ...(q.role ? { role: q.role } : {}),
      ...(q.search
        ? {
            user: {
              OR: [
                { name: { contains: q.search, mode: 'insensitive' } },
                { email: { contains: q.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    const orderBy: Prisma.OrganizationMembershipOrderByWithRelationInput =
      q.sort.field === 'name' || q.sort.field === 'email'
        ? { user: { [q.sort.field]: q.sort.direction } }
        : { [q.sort.field]: q.sort.direction };
    const [items, total] = await Promise.all([
      prisma.organizationMembership.findMany({ where, orderBy, select: memberSelect, ...toSkipTake(q) }),
      prisma.organizationMembership.count({ where }),
    ]);
    return { items, total };
  },

  findMembership(organizationId: string, membershipId: string, db: Db = prisma) {
    return db.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, status: 'ACTIVE' },
      select: memberSelect,
    });
  },

  countOwners(organizationId: string, db: Db = prisma) {
    return db.organizationMembership.count({ where: { organizationId, role: 'OWNER', status: 'ACTIVE' } });
  },

  isActiveMember(organizationId: string, userId: string, db: Db = prisma) {
    return db.organizationMembership
      .findFirst({ where: { organizationId, userId, status: 'ACTIVE' }, select: { id: true } })
      .then(Boolean);
  },
};
