import type { Request, Response } from 'express';
import { z } from 'zod';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { requestMeta } from '../audit/audit.service';
import { issueSession } from '../auth/auth.service';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { REFRESH_COOKIE, SESSION_HINT_COOKIE } from '../auth/auth.controller';
import { createInvitationBody, listInvitationsQuery, acceptInvitationBody } from '../organizations/organizations.schemas';
import { invitationsService as svc } from './invitations.service';

const id = z.string().uuid();
const token = z.string().min(20).max(200);

export const invitationsController = {
  async create(req: Request, res: Response) {
    const input = createInvitationBody.parse(req.body);
    return created(res, await svc.create(requireTenant(req), requireAuth(req).userId, input, requestMeta(req)));
  },

  async list(req: Request, res: Response) {
    const q = listInvitationsQuery.parse(req.query);
    const { items, meta } = await svc.list(requireTenant(req).organizationId, q);
    return ok(res, items, meta);
  },

  async revoke(req: Request, res: Response) {
    await svc.revoke(requireTenant(req), requireAuth(req).userId, id.parse(req.params.invitationId), requestMeta(req));
    return noContent(res);
  },

  async resend(req: Request, res: Response) {
    await svc.resend(requireTenant(req), requireAuth(req).userId, id.parse(req.params.invitationId), requestMeta(req));
    return ok(res, { message: 'Invitation re-sent' });
  },

  async preview(req: Request, res: Response) {
    return ok(res, await svc.preview(token.parse(req.params.token)));
  },

  async accept(req: Request, res: Response) {
    const body = acceptInvitationBody.parse(req.body ?? {});
    const result = await svc.accept(token.parse(req.params.token), req.auth, body, requestMeta(req));
    if (!result.createdUser) return ok(res, result);

    // New account: sign the user in straight away.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });
    const tokens = await issueSession(user, requestMeta(req));
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api/v1/auth',
      expires: tokens.refreshExpiresAt,
    });
    res.cookie(SESSION_HINT_COOKIE, '1', { secure: env.COOKIE_SECURE, sameSite: 'lax', path: '/', expires: tokens.refreshExpiresAt });
    return created(res, {
      ...result,
      accessToken: tokens.accessToken,
      tokenType: 'Bearer',
      expiresIn: tokens.expiresIn,
      user: { id: user.id, email: user.email, name: user.name, platformRole: user.platformRole },
    });
  },
};
