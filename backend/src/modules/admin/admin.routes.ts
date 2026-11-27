import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, ok } from '../../lib/http';
import { buildMeta, paginationQuery, toSkipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import { requirePlatformAdmin } from '../../middleware/authorize';
import { requireAuth } from '../../middleware/authenticate';
import { recordAudit, requestMeta } from '../audit/audit.service';
import { auditSelect, auditWhere, listAuditQuery } from '../audit/audit.controller';
import { adminService as svc } from './admin.service';
import { getPlatformSettings, updatePlatformSettings, platformSettingsSchema } from './platformSettings';

const id = z.string().uuid();
const status = z.enum(['ACTIVE', 'SUSPENDED']);

/** Platform administration (mounted at /admin). Every route requires platformRole = PLATFORM_ADMIN. */
export const adminRouter = Router();
adminRouter.use(requirePlatformAdmin);
const h = asyncHandler;

adminRouter.get('/overview', h(async (_req, res) => ok(res, await svc.overview())));

adminRouter.get(
  '/organizations',
  h(async (req, res) => {
    const q = paginationQuery.extend({ search: z.string().trim().max(100).optional(), status: status.optional() }).parse(req.query);
    const { items, meta } = await svc.listOrganizations(q);
    return ok(res, items, meta);
  }),
);
adminRouter.get('/organizations/:id', h(async (req, res) => ok(res, await svc.getOrganization(id.parse(req.params.id)))));
adminRouter.patch(
  '/organizations/:id',
  h(async (req, res) => {
    const body = z.object({ status }).parse(req.body);
    return ok(res, await svc.setOrganizationStatus(requireAuth(req).userId, id.parse(req.params.id), body.status, requestMeta(req)));
  }),
);

adminRouter.get(
  '/users',
  h(async (req, res) => {
    const q = paginationQuery
      .extend({ search: z.string().trim().max(100).optional(), status: status.optional(), platformRole: z.enum(['USER', 'PLATFORM_ADMIN']).optional() })
      .parse(req.query);
    const { items, meta } = await svc.listUsers(q);
    return ok(res, items, meta);
  }),
);
adminRouter.patch(
  '/users/:id',
  h(async (req, res) => {
    const body = z
      .object({ status: status.optional(), platformRole: z.enum(['USER', 'PLATFORM_ADMIN']).optional() })
      .refine((v) => v.status || v.platformRole, 'Provide status or platformRole')
      .parse(req.body);
    return ok(res, await svc.updateUser(requireAuth(req).userId, id.parse(req.params.id), body, requestMeta(req)));
  }),
);

/** Platform-wide audit trail (all tenants plus platform-level entries). */
adminRouter.get(
  '/audit-logs',
  h(async (req, res) => {
    const q = listAuditQuery.extend({ organizationId: z.string().uuid().optional(), platformOnly: z.enum(['true', 'false']).optional() }).parse(req.query);
    const base = q.platformOnly === 'true' ? { organizationId: null } : q.organizationId ? { organizationId: q.organizationId } : {};
    const where = auditWhere(base, q);
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, select: { ...auditSelect, organization: { select: { id: true, name: true } } }, ...toSkipTake(q) }),
      prisma.auditLog.count({ where }),
    ]);
    return ok(res, items, buildMeta(q, total));
  }),
);

adminRouter.get('/settings', h(async (_req, res) => ok(res, await getPlatformSettings())));
adminRouter.put(
  '/settings',
  h(async (req, res) => {
    const patch = platformSettingsSchema.partial().parse(req.body);
    const auth = requireAuth(req);
    const next = await updatePlatformSettings(patch, auth.userId);
    await recordAudit({ actorId: auth.userId, action: 'platform.settings_updated', entityType: 'platform_settings', entityId: 'platform', metadata: { fields: Object.keys(patch) } }, requestMeta(req));
    return ok(res, next);
  }),
);

adminRouter.get('/queues', h(async (_req, res) => ok(res, await svc.queueStats())));
adminRouter.get(
  '/jobs',
  h(async (req, res) => {
    const q = paginationQuery
      .extend({ status: z.enum(['QUEUED', 'ACTIVE', 'COMPLETED', 'FAILED', 'DEAD_LETTERED', 'REQUEUED']).optional(), queue: z.string().max(64).optional() })
      .parse(req.query);
    const { items, meta } = await svc.listJobs(q);
    return ok(res, items, meta);
  }),
);
adminRouter.post('/jobs/:id/requeue', h(async (req, res) => ok(res, await svc.requeueJob(requireAuth(req).userId, id.parse(req.params.id), requestMeta(req)))));
