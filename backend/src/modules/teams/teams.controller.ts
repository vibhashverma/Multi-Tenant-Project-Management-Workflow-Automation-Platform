import type { Request, Response } from 'express';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { teamsService } from './teams.service';
import { id, teamBody, listQuery, addMemberBody } from './teams.schemas';

// ── Controller ──────────────────────────────────────────────────────────────
export const teamsController = {
  async list(req: Request, res: Response) {
    const { items, meta } = await teamsService.list(requireTenant(req).organizationId, listQuery.parse(req.query));
    return ok(res, items, meta);
  },
  async get(req: Request, res: Response) {
    return ok(res, await teamsService.get(requireTenant(req).organizationId, id.parse(req.params.teamId)));
  },
  async create(req: Request, res: Response) {
    return created(res, await teamsService.create(requireTenant(req), requireAuth(req).userId, teamBody.parse(req.body), req));
  },
  async update(req: Request, res: Response) {
    const input = teamBody.partial().parse(req.body);
    return ok(res, await teamsService.update(requireTenant(req), requireAuth(req).userId, id.parse(req.params.teamId), input, req));
  },
  async remove(req: Request, res: Response) {
    await teamsService.remove(requireTenant(req), requireAuth(req).userId, id.parse(req.params.teamId), req);
    return noContent(res);
  },
  async addMember(req: Request, res: Response) {
    const { userId } = addMemberBody.parse(req.body);
    return created(res, await teamsService.addMember(requireTenant(req), requireAuth(req).userId, id.parse(req.params.teamId), userId, req));
  },
  async removeMember(req: Request, res: Response) {
    await teamsService.removeMember(requireTenant(req), requireAuth(req).userId, id.parse(req.params.teamId), id.parse(req.params.userId), req);
    return noContent(res);
  },
};

