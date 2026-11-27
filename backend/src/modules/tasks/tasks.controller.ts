import type { Request, Response } from 'express';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { badRequest } from '../../lib/errors';
import { tasksService as svc } from './tasks.service';
import * as s from './tasks.schemas';

/** Accept the version either in the body or as an `If-Match: "3"` header (HTTP-native optimistic locking). */
function withIfMatch(req: Request) {
  const body = { ...(req.body ?? {}) };
  const ifMatch = req.header('if-match');
  if (ifMatch && body.version === undefined) {
    const n = Number(ifMatch.replace(/^W\//, '').replace(/"/g, ''));
    if (!Number.isInteger(n) || n < 1) throw badRequest('If-Match must contain the task version, e.g. "3"');
    body.version = n;
  }
  return body;
}

export const tasksController = {
  async listForProject(req: Request, res: Response) {
    const q = s.listTasksQuery.parse(req.query);
    const { items, meta } = await svc.listForProject(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), q);
    return ok(res, items, meta);
  },
  async listForOrganization(req: Request, res: Response) {
    const q = s.listTasksQuery.parse(req.query);
    const { items, meta } = await svc.listForOrganization(requireTenant(req), requireAuth(req).userId, q);
    return ok(res, items, meta);
  },
  async get(req: Request, res: Response) {
    const task = await svc.get(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.taskId));
    res.setHeader('ETag', `"${task.version}"`);
    return ok(res, task);
  },
  async create(req: Request, res: Response) {
    const input = s.createTaskBody.parse(req.body);
    const task = await svc.create(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.projectId), input);
    res.setHeader('ETag', `"${task.version}"`);
    return created(res, task);
  },
  async update(req: Request, res: Response) {
    const input = s.updateTaskBody.parse(withIfMatch(req));
    const task = await svc.update(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.taskId), input);
    res.setHeader('ETag', `"${task.version}"`);
    return ok(res, task);
  },
  async remove(req: Request, res: Response) {
    const { version } = s.deleteTaskQuery.parse(req.query);
    await svc.remove(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.taskId), version);
    return noContent(res);
  },
  async activity(req: Request, res: Response) {
    return ok(res, await svc.activity(requireTenant(req), requireAuth(req).userId, s.id.parse(req.params.taskId)));
  },
};
