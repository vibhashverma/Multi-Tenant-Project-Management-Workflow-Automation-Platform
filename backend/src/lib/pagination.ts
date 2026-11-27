import { z } from 'zod';
import type { PaginationMeta } from '@worksphere/shared';

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type Pagination = z.infer<typeof paginationQuery>;

export function toSkipTake(p: Pagination) {
  return { skip: (p.page - 1) * p.pageSize, take: p.pageSize };
}

export function buildMeta(p: Pagination, total: number): PaginationMeta {
  return { page: p.page, pageSize: p.pageSize, total, totalPages: Math.max(1, Math.ceil(total / p.pageSize)) };
}

/**
 * `sort=-createdAt` style parameter restricted to an allow-list of fields, so
 * clients can never sort by (and thereby probe) arbitrary columns.
 */
export function sortQuery<F extends string>(fields: readonly F[], fallback: string) {
  const allowed = new Set<string>(fields.flatMap((f) => [f, `-${f}`]));
  return z
    .string()
    .default(fallback)
    .refine((s) => allowed.has(s), { message: `sort must be one of: ${[...allowed].join(', ')}` })
    .transform((s) => {
      const desc = s.startsWith('-');
      return { field: (desc ? s.slice(1) : s) as F, direction: (desc ? 'desc' : 'asc') as 'asc' | 'desc' };
    });
}

/** Comma-separated enum list, e.g. `status=TODO,IN_PROGRESS`. */
export function csvEnum<T extends string>(values: readonly [T, ...T[]]) {
  return z
    .string()
    .transform((s) => s.split(',').map((v) => v.trim()).filter(Boolean))
    .pipe(z.array(z.enum(values)).min(1));
}
