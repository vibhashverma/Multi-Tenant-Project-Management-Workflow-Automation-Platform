import type { Request, Response } from 'express';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { requestMeta } from '../audit/audit.service';
import { projectsService as svc } from './projects.service';
import * as s from './projects.schemas';

export const projectsController = {
  async list(req: Request, res: Response) {
    const { items, meta } = await svc.list(requireTenant(req), requireAuth(req).userId, s.listProjectsQuery.parse(req.query));
    return ok(res, items, meta);
  },
  async get(req: Request, res: Response) {
    return ok(res, await svc.get(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId)));
  },
  async create(req: Request, res: Response) {
    const input = s.createProjectBody.parse(req.body);
    return created(res, await svc.create(requireTenant(req), requireAuth(req).userId, input, requestMeta(req)));
  },
  async update(req: Request, res: Response) {
    const input = s.updateProjectBody.parse(req.body);
    return ok(res, await svc.update(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), input, requestMeta(req)));
  },
  async archive(req: Request, res: Response) {
    return ok(res, await svc.archive(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), requestMeta(req)));
  },
  async listMembers(req: Request, res: Response) {
    return ok(res, await svc.listMembers(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId)));
  },
  async addMember(req: Request, res: Response) {
    const input = s.addProjectMemberBody.parse(req.body);
    return created(res, await svc.addMember(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), input, requestMeta(req)));
  },
  async updateMember(req: Request, res: Response) {
    const { role } = s.updateProjectMemberBody.parse(req.body);
    await svc.updateMember(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), s.id.parse(req.params.userId), role, requestMeta(req));
    return noContent(res);
  },
  async removeMember(req: Request, res: Response) {
    await svc.removeMember(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), s.id.parse(req.params.userId), requestMeta(req));
    return noContent(res);
  },
};
