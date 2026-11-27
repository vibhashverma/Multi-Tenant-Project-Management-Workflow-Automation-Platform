import { prisma } from '../../lib/prisma';
import { notFound } from '../../lib/errors';
import { recordActivity } from '../activity/activity.service';
import { getProjectAccess } from '../projects/project.access';
import { milestonesRepository as repo, milestoneSelect } from './milestones.repository';
import type { CreateMilestoneInput, UpdateMilestoneInput } from './milestones.schemas';

export const milestonesService = {
  async list(tenant: Express.TenantContext, userId: string, projectId: string) {
    await getProjectAccess(tenant, userId, projectId, 'read');
    const [items, progress] = await Promise.all([
      repo.list(tenant.organizationId, projectId),
      repo.progress(tenant.organizationId, projectId),
    ]);
    return items.map((m) => {
      const p = progress.get(m.id) ?? { total: 0, done: 0 };
      return { ...m, progress: { ...p, percent: p.total ? Math.round((p.done / p.total) * 100) : 0 } };
    });
  },

  async create(tenant: Express.TenantContext, userId: string, projectId: string, input: CreateMilestoneInput) {
    await getProjectAccess(tenant, userId, projectId, 'manage');
    return prisma.$transaction(async (tx) => {
      const m = await tx.milestone.create({
        data: { organizationId: tenant.organizationId, projectId, name: input.name, description: input.description ?? null, dueDate: input.dueDate ?? null },
        select: milestoneSelect,
      });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId, actorId: userId, type: 'milestone.created', payload: { milestoneId: m.id, name: m.name } });
      return m;
    });
  },

  async update(tenant: Express.TenantContext, userId: string, projectId: string, milestoneId: string, input: UpdateMilestoneInput) {
    await getProjectAccess(tenant, userId, projectId, 'manage');
    return prisma.$transaction(async (tx) => {
      const existing = await tx.milestone.findFirst({ where: { id: milestoneId, organizationId: tenant.organizationId, projectId } });
      if (!existing) throw notFound('Milestone');
      const completedAt =
        input.status === 'COMPLETED' && existing.status !== 'COMPLETED' ? new Date() : input.status === 'OPEN' ? null : undefined;
      const m = await tx.milestone.update({
        where: { id: milestoneId },
        data: { ...input, ...(completedAt !== undefined ? { completedAt } : {}) },
        select: milestoneSelect,
      });
      await recordActivity(tx, {
        organizationId: tenant.organizationId,
        projectId,
        actorId: userId,
        type: input.status === 'COMPLETED' ? 'milestone.completed' : 'milestone.updated',
        payload: { milestoneId, fields: Object.keys(input) },
      });
      return m;
    });
  },

  /** Tasks are detached from the milestone (not deleted) in the same transaction. */
  async remove(tenant: Express.TenantContext, userId: string, projectId: string, milestoneId: string) {
    await getProjectAccess(tenant, userId, projectId, 'manage');
    await prisma.$transaction(async (tx) => {
      const existing = await tx.milestone.findFirst({ where: { id: milestoneId, organizationId: tenant.organizationId, projectId }, select: { id: true, name: true } });
      if (!existing) throw notFound('Milestone');
      await tx.task.updateMany({ where: { organizationId: tenant.organizationId, milestoneId }, data: { milestoneId: null, version: { increment: 1 } } });
      await tx.milestone.delete({ where: { id: milestoneId } });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId, actorId: userId, type: 'milestone.deleted', payload: { milestoneId, name: existing.name } });
    });
  },
};
