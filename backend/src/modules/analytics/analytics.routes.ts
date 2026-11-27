import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { asyncHandler, ok } from '../../lib/http';
import { requirePermission } from '../../middleware/authorize';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { getProjectAccess } from '../projects/project.access';
import { enqueue, QUEUES } from '../../jobs/queues';
import type { AnalyticsEndpoint } from '../../integrations/analyticsClient';
import { analyticsService as svc } from './analytics.service';

const query = z.object({ projectId: z.string().uuid().optional() });

function handler(endpoint: AnalyticsEndpoint) {
  return asyncHandler(async (req: Request, res: Response) => {
    const tenant = requireTenant(req);
    const userId = requireAuth(req).userId;
    const { projectId } = query.parse(req.query);
    if (projectId) await getProjectAccess(tenant, userId, projectId, 'read');
    return ok(res, await svc.compute(endpoint, tenant, userId, projectId, req.requestId));
  });
}

/** Mounted at /organizations/:orgId/analytics — all endpoints require analytics:read. */
export const analyticsRouter = Router({ mergeParams: true });
analyticsRouter.use(requirePermission('analytics:read'));
analyticsRouter.get('/project-health', handler('project-health'));
analyticsRouter.get('/workload', handler('workload'));
analyticsRouter.get('/cycle-time', handler('cycle-time'));
analyticsRouter.get('/delivery', handler('delivery'));
analyticsRouter.get('/overdue', handler('overdue'));
analyticsRouter.get('/productivity', handler('productivity'));

analyticsRouter.get(
  '/snapshots/latest',
  asyncHandler(async (req, res) => ok(res, await svc.latestSnapshot(requireTenant(req).organizationId))),
);

/** Ask the worker to recompute the org snapshot now (deduplicated: one pending job per org). */
analyticsRouter.post(
  '/snapshots/refresh',
  requirePermission('org:update'),
  asyncHandler(async (req, res) => {
    const orgId = requireTenant(req).organizationId;
    const queued = await enqueue(QUEUES.ANALYTICS, 'org-snapshot', { organizationId: orgId }, `snapshot:${orgId}:${Math.floor(Date.now() / 60000)}`);
    return res.status(202).json({ data: { queued } });
  }),
);
