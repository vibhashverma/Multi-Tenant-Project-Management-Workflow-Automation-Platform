import type { ProjectRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildMeta } from '../../lib/pagination';
import { forbidden, notFound, unprocessable } from '../../lib/errors';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import { recordActivity } from '../activity/activity.service';
import { writeEvents, DOMAIN_EVENTS } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { emitTo, rooms } from '../../realtime/emitter';
import { REALTIME_EVENTS } from '@worksphere/shared';
import { getProjectAccess, visibleProjectsWhere } from './project.access';
import { projectsRepository as repo, progressFrom, projectSelect } from './projects.repository';
import type { CreateProjectInput, ListProjectsQuery, UpdateProjectInput } from './projects.schemas';

async function assertTeamInTenant(organizationId: string, teamId: string | null | undefined) {
  if (!teamId) return;
  const t = await prisma.team.findFirst({ where: { id: teamId, organizationId }, select: { id: true } });
  if (!t) throw unprocessable('VALIDATION_ERROR', 'Team not found in this organization');
}

export const projectsService = {
  async list(tenant: Express.TenantContext, userId: string, q: ListProjectsQuery) {
    const { items, total } = await repo.list(visibleProjectsWhere(tenant, userId), q);
    const ids = items.map((p) => p.id);
    const [counts, overdue] = await Promise.all([
      repo.taskStatusCounts(tenant.organizationId, ids),
      repo.overdueCounts(tenant.organizationId, ids),
    ]);
    return {
      items: items.map((p) => ({ ...p, progress: progressFrom(counts.get(p.id)), overdueTasks: overdue.get(p.id) ?? 0 })),
      meta: buildMeta(q, total),
    };
  },

  async get(tenant: Express.TenantContext, userId: string, projectId: string) {
    const access = await getProjectAccess(tenant, userId, projectId, 'read');
    const [project, counts, overdue, milestones, members] = await Promise.all([
      repo.get(tenant.organizationId, projectId),
      repo.taskStatusCounts(tenant.organizationId, [projectId]),
      repo.overdueCounts(tenant.organizationId, [projectId]),
      prisma.milestone.findMany({
        where: { organizationId: tenant.organizationId, projectId },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        select: { id: true, name: true, status: true, dueDate: true },
      }),
      repo.members(tenant.organizationId, projectId),
    ]);
    if (!project) throw notFound('Project');
    return {
      ...project,
      progress: progressFrom(counts.get(projectId)),
      overdueTasks: overdue.get(projectId) ?? 0,
      milestones,
      members,
      viewer: { projectRole: access.projectRole, canContribute: access.canContribute, canManage: access.canManage },
    };
  },

  /** Creator automatically becomes the project's MANAGER (same transaction). */
  async create(tenant: Express.TenantContext, userId: string, input: CreateProjectInput, meta: RequestMeta) {
    await assertTeamInTenant(tenant.organizationId, input.teamId);
    return prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          organizationId: tenant.organizationId,
          key: input.key,
          name: input.name,
          description: input.description ?? null,
          status: input.status,
          teamId: input.teamId ?? null,
          startDate: input.startDate ?? null,
          dueDate: input.dueDate ?? null,
          createdById: userId,
        },
        select: projectSelect,
      });
      await tx.projectMember.create({ data: { organizationId: tenant.organizationId, projectId: project.id, userId, role: 'MANAGER' } });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId: project.id, actorId: userId, type: 'project.created', payload: { name: project.name, key: project.key } });
      await recordAudit({ organizationId: tenant.organizationId, actorId: userId, action: 'project.created', entityType: 'project', entityId: project.id }, meta, tx);
      return project;
    });
  },

  async update(tenant: Express.TenantContext, userId: string, projectId: string, input: UpdateProjectInput, meta: RequestMeta) {
    await getProjectAccess(tenant, userId, projectId, 'manage');
    await assertTeamInTenant(tenant.organizationId, input.teamId);
    const { project, events } = await prisma.$transaction(async (tx) => {
      const before = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
      const data = {
        ...input,
        ...(input.status === 'ARCHIVED' ? { archivedAt: new Date() } : input.status ? { archivedAt: null } : {}),
      };
      const project = await tx.project.update({ where: { id: projectId }, data, select: projectSelect });
      const changes = Object.fromEntries(
        Object.keys(input).map((k) => [k, { from: (before as Record<string, unknown>)[k] ?? null, to: (input as Record<string, unknown>)[k] ?? null }]),
      );
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId, actorId: userId, type: 'project.updated', payload: JSON.parse(JSON.stringify({ changes })) });
      await recordAudit({ organizationId: tenant.organizationId, actorId: userId, action: 'project.updated', entityType: 'project', entityId: projectId, metadata: { fields: Object.keys(input) } }, meta, tx);
      const events = await writeEvents(tx, [
        {
          organizationId: tenant.organizationId,
          type: DOMAIN_EVENTS.PROJECT_UPDATED,
          aggregateType: 'project',
          aggregateId: projectId,
          actorId: userId,
          payload: { projectId, fields: Object.keys(input), status: project.status },
        },
      ]);
      return { project, events };
    });
    await publishEvents(events);
    emitTo(rooms.project(projectId), REALTIME_EVENTS.PROJECT_UPDATED, { projectId, project });
    return project;
  },

  async archive(tenant: Express.TenantContext, userId: string, projectId: string, meta: RequestMeta) {
    return this.update(tenant, userId, projectId, { status: 'ARCHIVED' }, meta);
  },

  async listMembers(tenant: Express.TenantContext, userId: string, projectId: string) {
    await getProjectAccess(tenant, userId, projectId, 'read');
    return repo.members(tenant.organizationId, projectId);
  },

  async addMember(tenant: Express.TenantContext, actorId: string, projectId: string, input: { userId: string; role: ProjectRole }, meta: RequestMeta) {
    await getProjectAccess(tenant, actorId, projectId, 'manage');
    return prisma.$transaction(async (tx) => {
      const membership = await tx.organizationMembership.findFirst({
        where: { organizationId: tenant.organizationId, userId: input.userId, status: 'ACTIVE' },
        select: { role: true },
      });
      if (!membership) throw unprocessable('VALIDATION_ERROR', 'User is not a member of this organization');
      if (membership.role === 'AUDITOR' && input.role !== 'VIEWER') throw forbidden('Auditors can only be project viewers');
      if (input.role === 'MANAGER' && !['OWNER', 'PROJECT_MANAGER'].includes(membership.role)) {
        throw forbidden('Only owners and project managers can hold the project MANAGER role');
      }
      const pm = await tx.projectMember.create({
        data: { organizationId: tenant.organizationId, projectId, userId: input.userId, role: input.role },
      });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId, actorId, type: 'project.member_added', payload: { userId: input.userId, role: input.role } });
      await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'project.member_added', entityType: 'project', entityId: projectId, metadata: { userId: input.userId, role: input.role } }, meta, tx);
      return pm;
    });
  },

  async updateMember(tenant: Express.TenantContext, actorId: string, projectId: string, userId: string, role: ProjectRole, meta: RequestMeta) {
    await getProjectAccess(tenant, actorId, projectId, 'manage');
    if (role === 'MANAGER') {
      const m = await prisma.organizationMembership.findFirst({ where: { organizationId: tenant.organizationId, userId, status: 'ACTIVE' }, select: { role: true } });
      if (!m || !['OWNER', 'PROJECT_MANAGER'].includes(m.role)) throw forbidden('Only owners and project managers can hold the project MANAGER role');
    }
    const r = await prisma.projectMember.updateMany({ where: { organizationId: tenant.organizationId, projectId, userId }, data: { role } });
    if (r.count === 0) throw notFound('Project member');
    await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'project.member_role_changed', entityType: 'project', entityId: projectId, metadata: { userId, role } }, meta);
  },

  async removeMember(tenant: Express.TenantContext, actorId: string, projectId: string, userId: string, meta: RequestMeta) {
    await getProjectAccess(tenant, actorId, projectId, 'manage');
    await prisma.$transaction(async (tx) => {
      const r = await tx.projectMember.deleteMany({ where: { organizationId: tenant.organizationId, projectId, userId } });
      if (r.count === 0) throw notFound('Project member');
      const managers = await tx.projectMember.count({ where: { projectId, role: 'MANAGER' } });
      if (managers === 0 && tenant.role !== 'OWNER') throw unprocessable('VALIDATION_ERROR', 'A project must keep at least one manager');
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId, actorId, type: 'project.member_removed', payload: { userId } });
      await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'project.member_removed', entityType: 'project', entityId: projectId, metadata: { userId } }, meta, tx);
    });
  },
};
