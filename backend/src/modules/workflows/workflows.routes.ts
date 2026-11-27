import { Router, type Request, type Response } from 'express';
import { asyncHandler, ok, created, noContent } from '../../lib/http';
import { requirePermission } from '../../middleware/authorize';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { requestMeta } from '../audit/audit.service';
import { workflowsService as svc } from './workflows.service';
import * as s from './workflows.schemas';

export const workflowsController = {
  async list(req: Request, res: Response) {
    const { items, meta } = await svc.list(requireTenant(req).organizationId, s.listRulesQuery.parse(req.query));
    return ok(res, items, meta);
  },
  async get(req: Request, res: Response) {
    return ok(res, await svc.get(requireTenant(req).organizationId, s.id.parse(req.params.ruleId)));
  },
  async create(req: Request, res: Response) {
    return created(res, await svc.create(requireTenant(req), requireAuth(req).userId, s.createRuleBody.parse(req.body), requestMeta(req)));
  },
  async update(req: Request, res: Response) {
    const input = s.updateRuleBody.parse(req.body);
    return ok(res, await svc.update(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.ruleId), input, requestMeta(req)));
  },
  async remove(req: Request, res: Response) {
    await svc.remove(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.ruleId), requestMeta(req));
    return noContent(res);
  },
  async executions(req: Request, res: Response) {
    const q = s.listExecutionsQuery.parse({ ...req.query, ...(req.params.ruleId ? { ruleId: req.params.ruleId } : {}) });
    const { items, meta } = await svc.executions(requireTenant(req).organizationId, q);
    return ok(res, items, meta);
  },
};

const c = workflowsController;
const h = asyncHandler;
/** Mounted at /organizations/:orgId/workflows */
export const workflowsRouter = Router({ mergeParams: true });
workflowsRouter.get('/', requirePermission('workflows:read'), h(c.list));
workflowsRouter.post('/', requirePermission('workflows:manage'), h(c.create));
workflowsRouter.get('/executions', requirePermission('workflows:read'), h(c.executions));
workflowsRouter.get('/:ruleId', requirePermission('workflows:read'), h(c.get));
workflowsRouter.patch('/:ruleId', requirePermission('workflows:manage'), h(c.update));
workflowsRouter.delete('/:ruleId', requirePermission('workflows:manage'), h(c.remove));
workflowsRouter.get('/:ruleId/executions', requirePermission('workflows:read'), h(c.executions));
