import { z } from 'zod';
import { TASK_PRIORITIES, TASK_STATUSES } from '@worksphere/shared';
import { csvEnum, paginationQuery, sortQuery } from '../../lib/pagination';

export const id = z.string().uuid();

const isoDateTime = z
  .string()
  .datetime({ offset: true, message: 'Use an ISO-8601 date-time, e.g. 2026-12-01T17:00:00Z' })
  .transform((s) => new Date(s));

const taskFields = {
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: z.string().trim().max(20000).nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  milestoneId: z.string().uuid().nullable().optional(),
  dueDate: isoDateTime.nullable().optional(),
  estimateHours: z.number().min(0).max(9999).nullable().optional(),
};

export const createTaskBody = z.object({
  ...taskFields,
  status: z.enum(TASK_STATUSES).default('TODO'),
});

/**
 * Every update must carry the `version` the client last saw. The server
 * applies the change only if the stored version still matches.
 */
export const updateTaskBody = z
  .object({
    ...taskFields,
    title: taskFields.title.optional(),
    status: z.enum(TASK_STATUSES).optional(),
    position: z.number().finite().optional(),
    version: z.number({ error: 'version is required for optimistic concurrency control' }).int().positive(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'version'), 'Provide at least one field to update');

export const deleteTaskQuery = z.object({ version: z.coerce.number().int().positive().optional() });

const assigneeFilter = z.union([z.literal('me'), z.literal('unassigned'), z.string().uuid()]);

export const listTasksQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  status: csvEnum(TASK_STATUSES).optional(),
  priority: csvEnum(TASK_PRIORITIES).optional(),
  assigneeId: assigneeFilter.optional(),
  milestoneId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  dueBefore: isoDateTime.optional(),
  dueAfter: isoDateTime.optional(),
  sort: sortQuery(['createdAt', 'updatedAt', 'dueDate', 'priority', 'position', 'number', 'title'] as const, '-createdAt'),
});

export type CreateTaskInput = z.infer<typeof createTaskBody>;
export type UpdateTaskInput = z.infer<typeof updateTaskBody>;
export type ListTasksQuery = z.infer<typeof listTasksQuery>;
