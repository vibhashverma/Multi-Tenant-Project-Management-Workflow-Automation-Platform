import { z } from 'zod';
import { PROJECT_ROLES, PROJECT_STATUSES } from '@worksphere/shared';
import { csvEnum, paginationQuery, sortQuery } from '../../lib/pagination';

export const id = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00.000Z`));

const projectFields = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(5000).nullable().optional(),
  teamId: z.string().uuid().nullable().optional(),
  startDate: isoDate.nullable().optional(),
  dueDate: isoDate.nullable().optional(),
};

const datesInOrder = (v: { startDate?: Date | null; dueDate?: Date | null }) =>
  !v.startDate || !v.dueDate || v.dueDate >= v.startDate;

export const createProjectBody = z
  .object({
    ...projectFields,
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Key must be 2-10 letters/digits starting with a letter'),
    status: z.enum(PROJECT_STATUSES).default('PLANNING'),
  })
  .refine(datesInOrder, { message: 'dueDate must be on or after startDate', path: ['dueDate'] });

export const updateProjectBody = z
  .object({ ...projectFields, name: projectFields.name.optional(), status: z.enum(PROJECT_STATUSES).optional() })
  .refine(datesInOrder, { message: 'dueDate must be on or after startDate', path: ['dueDate'] })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const listProjectsQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  status: csvEnum(PROJECT_STATUSES).optional(),
  teamId: z.string().uuid().optional(),
  includeArchived: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  sort: sortQuery(['name', 'createdAt', 'dueDate', 'status'] as const, '-createdAt'),
});

export const addProjectMemberBody = z.object({ userId: z.string().uuid(), role: z.enum(PROJECT_ROLES).default('CONTRIBUTOR') });
export const updateProjectMemberBody = z.object({ role: z.enum(PROJECT_ROLES) });

export type CreateProjectInput = z.infer<typeof createProjectBody>;
export type UpdateProjectInput = z.infer<typeof updateProjectBody>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuery>;
