import { z } from 'zod';

export const id = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00.000Z`));

export const createMilestoneBody = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(5000).nullable().optional(),
  dueDate: isoDate.nullable().optional(),
});

export const updateMilestoneBody = createMilestoneBody
  .partial()
  .extend({ status: z.enum(['OPEN', 'COMPLETED']).optional() })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export type CreateMilestoneInput = z.infer<typeof createMilestoneBody>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneBody>;
