import { z } from 'zod';
import { TASK_PRIORITIES, TASK_STATUSES, WORKFLOW_TRIGGERS } from '@worksphere/shared';
import { paginationQuery } from '../../lib/pagination';

export const id = z.string().uuid();

export const CONDITION_FIELDS = ['status', 'priority', 'assigneeId', 'fromStatus', 'toStatus', 'title'] as const;
export const CONDITION_OPERATORS = ['equals', 'not_equals', 'in', 'contains', 'is_empty', 'is_not_empty'] as const;

export const conditionSchema = z
  .object({
    field: z.enum(CONDITION_FIELDS),
    operator: z.enum(CONDITION_OPERATORS),
    value: z.union([z.string().max(200), z.array(z.string().max(200)).max(20)]).optional(),
  })
  .refine((c) => ['is_empty', 'is_not_empty'].includes(c.operator) || c.value !== undefined, {
    message: 'value is required for this operator',
    path: ['value'],
  })
  .refine((c) => c.operator !== 'in' || Array.isArray(c.value), { message: "'in' requires an array value", path: ['value'] });

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SET_STATUS'), status: z.enum(TASK_STATUSES) }),
  z.object({ type: z.literal('SET_PRIORITY'), priority: z.enum(TASK_PRIORITIES) }),
  z.object({ type: z.literal('ASSIGN_USER'), userId: z.string().uuid() }),
  z.object({ type: z.literal('ADD_COMMENT'), body: z.string().trim().min(1).max(2000) }),
  z.object({
    type: z.literal('NOTIFY_USERS'),
    target: z.enum(['assignee', 'reporter', 'project_managers', 'users']),
    userIds: z.array(z.string().uuid()).max(20).optional(),
    message: z.string().trim().min(1).max(500),
  }),
]);

export type WorkflowCondition = z.infer<typeof conditionSchema>;
export type WorkflowAction = z.infer<typeof actionSchema>;

const ruleFields = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  projectId: z.string().uuid().nullable().optional(),
  trigger: z.enum(WORKFLOW_TRIGGERS),
  conditions: z.array(conditionSchema).max(10).default([]),
  actions: z.array(actionSchema).min(1, 'Add at least one action').max(10),
  isEnabled: z.boolean().default(true),
};

export const createRuleBody = z.object(ruleFields);
export const updateRuleBody = z
  .object({
    name: ruleFields.name.optional(),
    description: ruleFields.description,
    projectId: ruleFields.projectId,
    trigger: ruleFields.trigger.optional(),
    conditions: z.array(conditionSchema).max(10).optional(),
    actions: z.array(actionSchema).min(1).max(10).optional(),
    isEnabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const listRulesQuery = paginationQuery.extend({
  trigger: z.enum(WORKFLOW_TRIGGERS).optional(),
  projectId: z.string().uuid().optional(),
  enabled: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const listExecutionsQuery = paginationQuery.extend({
  ruleId: z.string().uuid().optional(),
  status: z.enum(['SUCCEEDED', 'FAILED', 'SKIPPED']).optional(),
});

export type CreateRuleInput = z.infer<typeof createRuleBody>;
export type UpdateRuleInput = z.infer<typeof updateRuleBody>;
