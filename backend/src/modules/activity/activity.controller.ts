import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ORG_WIDE_PROJECT_VISIBILITY } from '@worksphere/shared';
import { prisma } from '../../lib/prisma';
import { ok } from '../../lib/http';
import { buildMeta, paginationQuery, toSkipTake } from '../../lib/pagination';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';

export const listActivityQuery = paginationQuery.extend({
  projectId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  actorId: z.string().uuid().optional(),
  type: z.string().max(64).optional(),
  from: z.string().datetime({ offset: true }).transform((s) => new Date(s)).optional(),
  to: z.string().datetime({ offset: true }).transform((s) => new Date(s)).optional(),
});

/** Activity timeline across the projects the caller may see. */
export const activityController = {
  async list(req: Request, res: Response) {
    const tenant = requireTenant(req);
    const userId = requireAuth(req).userId;
    const q = listActivityQuery.parse(req.query);
    const where: Prisma.ActivityEventWhereInput = {
      organizationId: tenant.organizationId,
      ...(ORG_WIDE_PROJECT_VISIBILITY.includes(tenant.role)
        ? {}
        : { OR: [{ projectId: null, actorId: userId }, { project: { members: { some: { userId } } } }] }),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.taskId ? { taskId: q.taskId } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.type ? { type: { startsWith: q.type } } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.activityEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          payload: true,
          createdAt: true,
          projectId: true,
          taskId: true,
          actor: { select: { id: true, name: true } },
          project: { select: { id: true, key: true, name: true } },
          task: { select: { id: true, number: true, title: true } },
        },
        ...toSkipTake(q),
      }),
      prisma.activityEvent.count({ where }),
    ]);
    return ok(res, items, buildMeta(q, total));
  },
};
