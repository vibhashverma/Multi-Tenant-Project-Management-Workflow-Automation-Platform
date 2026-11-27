import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildMeta, toSkipTake } from '../../lib/pagination';
import { notFound, unprocessable } from '../../lib/errors';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import type { CreateRuleInput, UpdateRuleInput, WorkflowAction, listExecutionsQuery, listRulesQuery } from './workflows.schemas';
import type { z } from 'zod';

const ruleSelect = {
  id: true,
  name: true,
  description: true,
  trigger: true,
  conditions: true,
  actions: true,
  isEnabled: true,
  createdAt: true,
  updatedAt: true,
  project: { select: { id: true, key: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { executions: true } },
} satisfies Prisma.WorkflowRuleSelect;

/** Validate that every id referenced by a rule belongs to this organization. */
async function assertReferences(organizationId: string, projectId: string | null | undefined, actions: WorkflowAction[] | undefined) {
  if (projectId) {
    const p = await prisma.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } });
    if (!p) throw unprocessable('VALIDATION_ERROR', 'Project not found in this organization');
  }
  const userIds = (actions ?? []).flatMap((a) => (a.type === 'ASSIGN_USER' ? [a.userId] : a.type === 'NOTIFY_USERS' ? (a.userIds ?? []) : []));
  if (userIds.length) {
    const found = await prisma.organizationMembership.count({ where: { organizationId, status: 'ACTIVE', userId: { in: userIds } } });
    if (found !== new Set(userIds).size) throw unprocessable('VALIDATION_ERROR', 'Every referenced user must be an active member of this organization');
  }
  for (const a of actions ?? []) {
    if (a.type === 'NOTIFY_USERS' && a.target === 'users' && !a.userIds?.length) {
      throw unprocessable('VALIDATION_ERROR', "NOTIFY_USERS with target 'users' needs userIds");
    }
  }
}

export const workflowsService = {
  async list(organizationId: string, q: z.infer<typeof listRulesQuery>) {
    const where: Prisma.WorkflowRuleWhereInput = {
      organizationId,
      ...(q.trigger ? { trigger: q.trigger } : {}),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.enabled !== undefined ? { isEnabled: q.enabled } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.workflowRule.findMany({ where, select: ruleSelect, orderBy: { createdAt: 'desc' }, ...toSkipTake(q) }),
      prisma.workflowRule.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  async get(organizationId: string, ruleId: string) {
    const rule = await prisma.workflowRule.findFirst({ where: { id: ruleId, organizationId }, select: ruleSelect });
    if (!rule) throw notFound('Workflow rule');
    return rule;
  },

  async create(tenant: Express.TenantContext, userId: string, input: CreateRuleInput, meta: RequestMeta) {
    await assertReferences(tenant.organizationId, input.projectId, input.actions);
    return prisma.$transaction(async (tx) => {
      const rule = await tx.workflowRule.create({
        data: {
          organizationId: tenant.organizationId,
          projectId: input.projectId ?? null,
          name: input.name,
          description: input.description ?? null,
          trigger: input.trigger,
          conditions: input.conditions,
          actions: input.actions,
          isEnabled: input.isEnabled,
          createdById: userId,
        },
        select: ruleSelect,
      });
      await recordAudit({ organizationId: tenant.organizationId, actorId: userId, action: 'workflow.created', entityType: 'workflow_rule', entityId: rule.id }, meta, tx);
      return rule;
    });
  },

  async update(tenant: Express.TenantContext, userId: string, ruleId: string, input: UpdateRuleInput, meta: RequestMeta) {
    await this.get(tenant.organizationId, ruleId);
    await assertReferences(tenant.organizationId, input.projectId, input.actions);
    return prisma.$transaction(async (tx) => {
      const rule = await tx.workflowRule.update({ where: { id: ruleId }, data: input as Prisma.WorkflowRuleUpdateInput, select: ruleSelect });
      await recordAudit(
        { organizationId: tenant.organizationId, actorId: userId, action: 'workflow.updated', entityType: 'workflow_rule', entityId: ruleId, metadata: { fields: Object.keys(input) } },
        meta,
        tx,
      );
      return rule;
    });
  },

  async remove(tenant: Express.TenantContext, userId: string, ruleId: string, meta: RequestMeta) {
    await this.get(tenant.organizationId, ruleId);
    await prisma.$transaction(async (tx) => {
      await tx.workflowRule.delete({ where: { id: ruleId } });
      await recordAudit({ organizationId: tenant.organizationId, actorId: userId, action: 'workflow.deleted', entityType: 'workflow_rule', entityId: ruleId }, meta, tx);
    });
  },

  async executions(organizationId: string, q: z.infer<typeof listExecutionsQuery>) {
    const where: Prisma.WorkflowExecutionWhereInput = {
      organizationId,
      ...(q.ruleId ? { ruleId: q.ruleId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.workflowExecution.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        select: { id: true, eventId: true, taskId: true, status: true, result: true, error: true, startedAt: true, finishedAt: true, rule: { select: { id: true, name: true, trigger: true } } },
        ...toSkipTake(q),
      }),
      prisma.workflowExecution.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },
};
