import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { buildMeta } from '../../lib/pagination';
import { notFound, unprocessable } from '../../lib/errors';
import { recordAudit, requestMeta } from '../audit/audit.service';
import { teamsRepository, teamSelect } from './teams.repository';
import type { TeamInput, TeamListQuery } from './teams.schemas';

// ── Service ─────────────────────────────────────────────────────────────────
export const teamsService = {
  async list(organizationId: string, q: TeamListQuery) {
    const [items, total] = await teamsRepository.list(organizationId, q);
    return { items, meta: buildMeta(q, total) };
  },
  async get(organizationId: string, teamId: string) {
    const team = await teamsRepository.get(organizationId, teamId);
    if (!team) throw notFound('Team');
    return team;
  },
  async create(tenant: Express.TenantContext, actorId: string, input: TeamInput, req: Request) {
    return prisma.$transaction(async (tx) => {
      const team = await tx.team.create({
        data: { organizationId: tenant.organizationId, name: input.name, description: input.description ?? null },
        select: teamSelect,
      });
      await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'team.created', entityType: 'team', entityId: team.id }, requestMeta(req), tx);
      return team;
    });
  },
  async update(tenant: Express.TenantContext, actorId: string, teamId: string, input: Partial<TeamInput>, req: Request) {
    return prisma.$transaction(async (tx) => {
      const r = await tx.team.updateMany({ where: { id: teamId, organizationId: tenant.organizationId }, data: input });
      if (r.count === 0) throw notFound('Team');
      await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'team.updated', entityType: 'team', entityId: teamId }, requestMeta(req), tx);
      return tx.team.findUniqueOrThrow({ where: { id: teamId }, select: teamSelect });
    });
  },
  async remove(tenant: Express.TenantContext, actorId: string, teamId: string, req: Request) {
    await prisma.$transaction(async (tx) => {
      const team = await tx.team.findFirst({ where: { id: teamId, organizationId: tenant.organizationId }, select: { id: true } });
      if (!team) throw notFound('Team');
      // Projects keep existing; they just lose their team link.
      await tx.project.updateMany({ where: { organizationId: tenant.organizationId, teamId }, data: { teamId: null } });
      await tx.team.delete({ where: { id: teamId } });
      await recordAudit({ organizationId: tenant.organizationId, actorId, action: 'team.deleted', entityType: 'team', entityId: teamId }, requestMeta(req), tx);
    });
  },
  async addMember(tenant: Express.TenantContext, actorId: string, teamId: string, userId: string, req: Request) {
    return prisma.$transaction(async (tx) => {
      const team = await tx.team.findFirst({ where: { id: teamId, organizationId: tenant.organizationId }, select: { id: true } });
      if (!team) throw notFound('Team');
      const member = await tx.organizationMembership.findFirst({
        where: { organizationId: tenant.organizationId, userId, status: 'ACTIVE' },
        select: { id: true },
      });
      // A user from another organization is indistinguishable from a non-existent one.
      if (!member) throw unprocessable('VALIDATION_ERROR', 'User is not a member of this organization');
      const tm = await tx.teamMember.create({ data: { organizationId: tenant.organizationId, teamId, userId } });
      await recordAudit(
        { organizationId: tenant.organizationId, actorId, action: 'team.member_added', entityType: 'team', entityId: teamId, metadata: { userId } },
        requestMeta(req),
        tx,
      );
      return tm;
    });
  },
  async removeMember(tenant: Express.TenantContext, actorId: string, teamId: string, userId: string, req: Request) {
    const r = await prisma.teamMember.deleteMany({ where: { organizationId: tenant.organizationId, teamId, userId } });
    if (r.count === 0) throw notFound('Team member');
    await recordAudit(
      { organizationId: tenant.organizationId, actorId, action: 'team.member_removed', entityType: 'team', entityId: teamId, metadata: { userId } },
      requestMeta(req),
    );
  },
};

