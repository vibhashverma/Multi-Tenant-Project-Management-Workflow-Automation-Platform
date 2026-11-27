import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ok } from '../../lib/http';
import { notFound } from '../../lib/errors';
import { buildMeta, paginationQuery, toSkipTake } from '../../lib/pagination';
import { requireTenant } from '../../middleware/tenant';

export const listAuditQuery = paginationQuery.extend({
  action: z.string().max(80).optional(),
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  actorId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  from: z.string().datetime({ offset: true }).transform((s) => new Date(s)).optional(),
  to: z.string().datetime({ offset: true }).transform((s) => new Date(s)).optional(),
});

export function auditWhere(base: Prisma.AuditLogWhereInput, q: z.infer<typeof listAuditQuery>): Prisma.AuditLogWhereInput {
  return {
    ...base,
    ...(q.action ? { action: q.action } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.search
      ? {
          OR: [
            { action: { contains: q.search, mode: 'insensitive' } },
            { actor: { email: { contains: q.search, mode: 'insensitive' } } },
            { actor: { name: { contains: q.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
  };
}

export const auditSelect = {
  id: true,
  organizationId: true,
  action: true,
  entityType: true,
  entityId: true,
  metadata: true,
  ipAddress: true,
  userAgent: true,
  requestId: true,
  createdAt: true,
  actor: { select: { id: true, name: true, email: true } },
} as const;

/** Read-only audit API (OWNER and AUDITOR). There is intentionally no write/delete endpoint. */
export const auditController = {
  async list(req: Request, res: Response) {
    const tenant = requireTenant(req);
    const q = listAuditQuery.parse(req.query);
    const where = auditWhere({ organizationId: tenant.organizationId }, q);
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, select: auditSelect, ...toSkipTake(q) }),
      prisma.auditLog.count({ where }),
    ]);
    return ok(res, items, buildMeta(q, total));
  },

  async get(req: Request, res: Response) {
    const tenant = requireTenant(req);
    const id = z.string().uuid().parse(req.params.auditId);
    const entry = await prisma.auditLog.findFirst({ where: { id, organizationId: tenant.organizationId }, select: auditSelect });
    if (!entry) throw notFound('Audit entry');
    return ok(res, entry);
  },
};
