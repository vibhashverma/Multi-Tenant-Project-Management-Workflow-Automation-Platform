import type { Request, Response, CookieOptions } from 'express';
import { env } from '../../config/env';
import { ok, created, noContent } from '../../lib/http';
import { requireAuth } from '../../middleware/authenticate';
import { requestMeta } from '../audit/audit.service';
import { authService, type IssuedTokens } from './auth.service';
import * as s from './auth.schemas';

export const REFRESH_COOKIE = 'ws_refresh';
/** Non-sensitive presence flag read by the Next.js proxy for optimistic redirects. */
export const SESSION_HINT_COOKIE = 'ws_session';

const refreshCookieOptions = (expires?: Date): CookieOptions => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'lax',
  // Scoped to the auth routes so the refresh token is not sent with every request.
  path: '/api/v1/auth',
  expires,
});

function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions(tokens.refreshExpiresAt));
  res.cookie(SESSION_HINT_COOKIE, '1', {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    expires: tokens.refreshExpiresAt,
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  res.clearCookie(SESSION_HINT_COOKIE, { path: '/' });
}

/**
 * Browsers receive the refresh token only as an httpOnly cookie. Non-browser
 * clients (Postman, service tests) may opt in to receiving it in the body with
 * `X-Token-Transport: body`.
 */
function authPayload(req: Request, res: Response, user: unknown, tokens: IssuedTokens) {
  setAuthCookies(res, tokens);
  const bodyTransport = req.header('x-token-transport') === 'body';
  return {
    user,
    accessToken: tokens.accessToken,
    tokenType: 'Bearer',
    expiresIn: tokens.expiresIn,
    ...(bodyTransport ? { refreshToken: tokens.refreshToken } : {}),
  };
}

function readRefreshToken(req: Request): string | undefined {
  const body = s.refreshBody.parse(req.body ?? {});
  return (req.cookies?.[REFRESH_COOKIE] as string | undefined) ?? body.refreshToken;
}

export const authController = {
  async register(req: Request, res: Response) {
    const input = s.registerBody.parse(req.body);
    const { user, tokens } = await authService.register(input, requestMeta(req));
    return created(res, authPayload(req, res, user, tokens));
  },

  async login(req: Request, res: Response) {
    const input = s.loginBody.parse(req.body);
    const { user, tokens } = await authService.login(input, requestMeta(req));
    return ok(res, authPayload(req, res, user, tokens));
  },

  async refresh(req: Request, res: Response) {
    try {
      const { user, tokens } = await authService.refresh(readRefreshToken(req), requestMeta(req));
      return ok(res, authPayload(req, res, user, tokens));
    } catch (err) {
      clearAuthCookies(res);
      throw err;
    }
  },

  async logout(req: Request, res: Response) {
    await authService.logout({ sessionId: req.auth?.sessionId, rawRefreshToken: readRefreshToken(req), userId: req.auth?.userId }, requestMeta(req));
    clearAuthCookies(res);
    return noContent(res);
  },

  async logoutAll(req: Request, res: Response) {
    const auth = requireAuth(req);
    const revoked = await authService.logoutAll(auth.userId, requestMeta(req));
    clearAuthCookies(res);
    return ok(res, { revokedSessions: revoked });
  },

  async me(req: Request, res: Response) {
    return ok(res, await authService.me(requireAuth(req).userId));
  },

  async updateMe(req: Request, res: Response) {
    const { name } = s.updateProfileBody.parse(req.body);
    return ok(res, await authService.updateProfile(requireAuth(req).userId, name));
  },

  async sessions(req: Request, res: Response) {
    const auth = requireAuth(req);
    const sessions = await authService.listSessions(auth.userId);
    return ok(res, sessions.map((x) => ({ ...x, current: x.id === auth.sessionId })));
  },

  async revokeSession(req: Request, res: Response) {
    const auth = requireAuth(req);
    await authService.revokeSession(auth.userId, String(req.params.sessionId), requestMeta(req));
    return noContent(res);
  },

  async forgotPassword(req: Request, res: Response) {
    const { email } = s.forgotPasswordBody.parse(req.body);
    await authService.forgotPassword(email, requestMeta(req));
    return ok(res, { message: 'If an account exists for that e-mail, a reset link has been sent.' });
  },

  async resetPassword(req: Request, res: Response) {
    const { token, password } = s.resetPasswordBody.parse(req.body);
    await authService.resetPassword(token, password, requestMeta(req));
    return ok(res, { message: 'Password updated. Please sign in.' });
  },

  async changePassword(req: Request, res: Response) {
    const auth = requireAuth(req);
    const { currentPassword, newPassword } = s.changePasswordBody.parse(req.body);
    await authService.changePassword(auth.userId, auth.sessionId, currentPassword, newPassword, requestMeta(req));
    return ok(res, { message: 'Password changed. Other sessions were signed out.' });
  },
};
