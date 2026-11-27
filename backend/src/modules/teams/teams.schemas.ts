import { z } from 'zod';
import { paginationQuery, sortQuery } from '../../lib/pagination';

// ── Validators ──────────────────────────────────────────────────────────────
export const id = z.string().uuid();
export const teamBody = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional().nullable(),
});
export const listQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  sort: sortQuery(['name', 'createdAt'] as const, 'name'),
});
export const addMemberBody = z.object({ userId: z.string().uuid() });

export type TeamListQuery = z.infer<typeof listQuery>;
export type TeamInput = z.infer<typeof teamBody>;
