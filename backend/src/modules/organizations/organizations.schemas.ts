import { z } from 'zod';
import { ORG_ROLES, TASK_PRIORITIES } from '@worksphere/shared';
import { paginationQuery, sortQuery } from '../../lib/pagination';
import { emailSchema } from '../auth/auth.schemas';

export const orgSettingsSchema = z
  .object({
    timezone: z.string().min(1).max(64).default('UTC'),
    defaultTaskPriority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
    description: z.string().max(500).default(''),
    weekStartsOn: z.enum(['MONDAY', 'SUNDAY']).default('MONDAY'),
  })
  .strict();

export const createOrganizationBody = z.object({ name: z.string().trim().min(2).max(120) });

export const updateOrganizationBody = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    settings: orgSettingsSchema.partial().optional(),
  })
  .refine((v) => v.name !== undefined || v.settings !== undefined, 'Provide at least one field to update');

export const listMembersQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ORG_ROLES).optional(),
  sort: sortQuery(['name', 'email', 'createdAt', 'role'] as const, 'name'),
});

export const updateMemberBody = z.object({ role: z.enum(ORG_ROLES) });

export const createInvitationBody = z.object({ email: emailSchema, role: z.enum(ORG_ROLES) });

export const listInvitationsQuery = paginationQuery.extend({
  status: z.enum(['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED']).optional(),
});

export const acceptInvitationBody = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    password: z.string().min(10).max(128).optional(),
  })
  .default({});
