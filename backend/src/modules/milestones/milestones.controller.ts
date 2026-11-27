import type { Request, Response } from 'express';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { milestonesService as svc } from './milestones.service';
import * as s from './milestones.schemas';

export const milestonesController = {
  async list(req: Request, res: Response) {
    return ok(res, await svc.list(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId)));
  },
  async create(req: Request, res: Response) {
    const input = s.createMilestoneBody.parse(req.body);
    return created(res, await svc.create(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), input));
  },
  async update(req: Request, res: Response) {
    const input = s.updateMilestoneBody.parse(req.body);
    return ok(res, await svc.update(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), s.id.parse(req.params.milestoneId), input));
  },
  async remove(req: Request, res: Response) {
    await svc.remove(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), s.id.parse(req.params.milestoneId));
    return noContent(res);
  },
};
