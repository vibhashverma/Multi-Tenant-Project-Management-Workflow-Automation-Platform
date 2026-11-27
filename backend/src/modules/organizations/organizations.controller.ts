import type { Request, Response } from 'express';
import { z } from 'zod';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { requestMeta } from '../audit/audit.service';
import { authRepository } from '../auth/auth.repository';
import { organizationsService as svc } from './organizations.service';
import * as s from './organizations.schemas';

const id = z.string().uuid();

export const organizationsController = {
  async listMine(req: Request, res: Response) {
    const memberships = await authRepository.memberships(requireAuth(req).userId);
    return ok(res, memberships.map((m) => ({ ...m.organization, role: m.role })));
  },

  async create(req: Request, res: Response) {
    const { name } = s.createOrganizationBody.parse(req.body);
    const org = await svc.create(requireAuth(req).userId, name, requestMeta(req));
    return created(res, { ...org, role: 'OWNER' });
  },

  async get(req: Request, res: Response) {
    const tenant = requireTenant(req);
    const org = await svc.get(tenant.organizationId);
    return ok(res, { ...org, role: tenant.role });
  },

  async update(req: Request, res: Response) {
    const input = s.updateOrganizationBody.parse(req.body);
    return ok(res, await svc.update(requireTenant(req), requireAuth(req).userId, input, requestMeta(req)));
  },

  async listMembers(req: Request, res: Response) {
    const q = s.listMembersQuery.parse(req.query);
    const { items, meta } = await svc.listMembers(requireTenant(req).organizationId, q);
    return ok(res, items, meta);
  },

  async updateMember(req: Request, res: Response) {
    const { role } = s.updateMemberBody.parse(req.body);
    const membershipId = id.parse(req.params.membershipId);
    return ok(res, await svc.changeRole(requireTenant(req), requireAuth(req).userId, membershipId, role, requestMeta(req)));
  },

  async removeMember(req: Request, res: Response) {
    const membershipId = id.parse(req.params.membershipId);
    await svc.removeMember(requireTenant(req), requireAuth(req).userId, membershipId, requestMeta(req));
    return noContent(res);
  },

  async leave(req: Request, res: Response) {
    await svc.leave(requireTenant(req), requireAuth(req).userId, requestMeta(req));
    return noContent(res);
  },
};
