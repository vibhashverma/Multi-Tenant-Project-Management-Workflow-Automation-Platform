import type { OrgRole } from '@prisma/client';
import { ASSIGNABLE_ROLES } from '@worksphere/shared';
import { prisma, type Tx } from '../../lib/prisma';
import { forbidden, notFound, unprocessable } from '../../lib/errors';
import { buildMeta, type Pagination } from '../../lib/pagination';
import { randomToken } from '../../lib/crypto';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import { organizationsRepository as repo } from './organizations.repository';
import { orgSettingsSchema } from './organizations.schemas';
import { getPlatformSettings } from '../admin/platformSettings';
import { invalidateMembershipCache } from '../../middleware/tenant';

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'org'
  );
}

/**
 * Create an organization and make `ownerId` its first OWNER, atomically.
 * Exported for reuse by registration ("sign up and create workspace").
 */
export async function createOrganizationTx(tx: Tx, input: { name: string; ownerId: string }, meta: RequestMeta) {
  let slug = slugify(input.name);
  if (await repo.slugExists(slug, tx)) slug = `${slug}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`;
  const org = await tx.organization.create({
    data: { name: input.name, slug, settings: orgSettingsSchema.parse({}) },
  });
  await tx.organizationMembership.create({ data: { organizationId: org.id, userId: input.ownerId, role: 'OWNER' } });
  await recordAudit(
    { organizationId: org.id, actorId: input.ownerId, action: 'organization.created', entityType: 'organization', entityId: org.id },
    meta,
    tx,
  );
  return org;
}

export const organizationsService = {
  async create(userId: string, name: string, meta: RequestMeta) {
    const { maxOrganizationsPerUser } = await getPlatformSettings();
    const owned = await prisma.organizationMembership.count({ where: { userId, role: 'OWNER', status: 'ACTIVE' } });
    if (owned >= maxOrganizationsPerUser) {
      throw unprocessable('VALIDATION_ERROR', `You can own at most ${maxOrganizationsPerUser} organizations`);
    }
    return prisma.$transaction((tx) => createOrganizationTx(tx, { name, ownerId: userId }, meta));
  },

  async get(organizationId: string) {
    const org = await repo.findById(organizationId);
    if (!org) throw notFound('Organization');
    return { ...org, stats: await repo.counts(organizationId) };
  },

  async update(
    tenant: Express.TenantContext,
    actorId: string,
    input: { name?: string; settings?: Record<string, unknown> },
    meta: RequestMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const current = await repo.findById(tenant.organizationId, tx);
      if (!current) throw notFound('Organization');
      const settings = input.settings
        ? orgSettingsSchema.parse({ ...(current.settings as object), ...input.settings })
        : undefined;
      const updated = await repo.update(
        tenant.organizationId,
        { ...(input.name ? { name: input.name } : {}), ...(settings ? { settings } : {}) },
        tx,
      );
      await recordAudit(
        {
          organizationId: tenant.organizationId,
          actorId,
          action: 'organization.updated',
          entityType: 'organization',
          entityId: tenant.organizationId,
          metadata: { fields: Object.keys(input) },
        },
        meta,
        tx,
      );
      return updated;
    });
  },

  async listMembers(organizationId: string, q: Parameters<typeof repo.listMembers>[1]) {
    const { items, total } = await repo.listMembers(organizationId, q);
    return { items, meta: buildMeta(q as Pagination, total) };
  },

  /**
   * Change a member's role. Escalation rules (all enforced server-side):
   *  - Only roles in ASSIGNABLE_ROLES[actorRole] may be granted.
   *  - Nobody may change their own role.
   *  - The last OWNER can never be demoted.
   */
  async changeRole(tenant: Express.TenantContext, actorId: string, membershipId: string, role: OrgRole, meta: RequestMeta) {
    if (!ASSIGNABLE_ROLES[tenant.role].includes(role)) throw forbidden(`Your role cannot grant ${role}`);
    return prisma.$transaction(async (tx) => {
      const member = await repo.findMembership(tenant.organizationId, membershipId, tx);
      if (!member) throw notFound('Member');
      if (member.user.id === actorId) throw forbidden('You cannot change your own role');
      if (member.role === 'OWNER' && role !== 'OWNER' && (await repo.countOwners(tenant.organizationId, tx)) <= 1) {
        throw unprocessable('VALIDATION_ERROR', 'An organization must keep at least one owner');
      }
      const updated = await tx.organizationMembership.update({ where: { id: membershipId }, data: { role } });
      invalidateMembershipCache(tenant.organizationId);
      await recordAudit(
        {
          organizationId: tenant.organizationId,
          actorId,
          action: 'member.role_changed',
          entityType: 'membership',
          entityId: membershipId,
          metadata: { userId: member.user.id, from: member.role, to: role },
        },
        meta,
        tx,
      );
      return updated;
    });
  },

  /**
   * Remove a member. The membership is soft-removed so authored comments,
   * activity and audit history keep valid references; open assignments are
   * released and team/project memberships deleted in the same transaction.
   */
  async removeMember(tenant: Express.TenantContext, actorId: string, membershipId: string, meta: RequestMeta) {
    await prisma.$transaction(async (tx) => {
      const member = await repo.findMembership(tenant.organizationId, membershipId, tx);
      if (!member) throw notFound('Member');
      if (member.role === 'OWNER' && (await repo.countOwners(tenant.organizationId, tx)) <= 1) {
        throw unprocessable('VALIDATION_ERROR', 'The last owner cannot be removed');
      }
      const userId = member.user.id;
      await tx.organizationMembership.update({
        where: { id: membershipId },
        data: { status: 'REMOVED', removedAt: new Date() },
      });
      invalidateMembershipCache(tenant.organizationId);
      const released = await tx.task.updateMany({
        where: { organizationId: tenant.organizationId, assigneeId: userId, status: { notIn: ['DONE', 'CANCELLED'] } },
        data: { assigneeId: null, version: { increment: 1 } },
      });
      await tx.teamMember.deleteMany({ where: { organizationId: tenant.organizationId, userId } });
      await tx.projectMember.deleteMany({ where: { organizationId: tenant.organizationId, userId } });
      await recordAudit(
        {
          organizationId: tenant.organizationId,
          actorId,
          action: 'member.removed',
          entityType: 'membership',
          entityId: membershipId,
          metadata: { userId, releasedTasks: released.count },
        },
        meta,
        tx,
      );
    });
  },

  async leave(tenant: Express.TenantContext, userId: string, meta: RequestMeta) {
    if (tenant.role === 'OWNER' && (await repo.countOwners(tenant.organizationId)) <= 1) {
      throw unprocessable('VALIDATION_ERROR', 'Transfer ownership before leaving: you are the last owner');
    }
    await this.removeMember(tenant, userId, tenant.membershipId, meta);
  },
};
