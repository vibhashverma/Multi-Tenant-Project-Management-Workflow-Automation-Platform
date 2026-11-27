import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { AppError, conflict, unauthenticated, forbidden } from '../../lib/errors';
import { randomToken, sha256 } from '../../lib/crypto';
import { logger } from '../../lib/logger';
import { metrics } from '../../lib/metrics';
import { enqueueEmail } from '../../jobs/queues';
import { passwordResetEmail } from '../../integrations/email/templates';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import { createOrganizationTx } from '../organizations/organizations.service';
import { getPlatformSettings } from '../admin/platformSettings';
import { authRepository as repo } from './auth.repository';
import { hashPassword, verifyPassword, dummyHash } from './password';
import { signAccessToken } from './tokens';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const RESET_TTL_MINUTES = 60;

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  sessionId: string;
}

function publicUser(u: { id: string; email: string; name: string; platformRole: string; createdAt: Date }) {
  return { id: u.id, email: u.email, name: u.name, platformRole: u.platformRole, createdAt: u.createdAt };
}

export async function issueSession(
  user: { id: string; platformRole: 'USER' | 'PLATFORM_ADMIN' },
  meta: RequestMeta,
): Promise<IssuedTokens> {
  const refreshExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  const refreshToken = randomToken();
  const session = await prisma.$transaction(async (tx) => {
    const s = await repo.createSession({ userId: user.id, userAgent: meta.userAgent, ipAddress: meta.ip, expiresAt: refreshExpiresAt }, tx);
    await repo.createRefreshToken({ sessionId: s.id, tokenHash: sha256(refreshToken), expiresAt: refreshExpiresAt }, tx);
    return s;
  });
  const access = signAccessToken({ sub: user.id, sid: session.id, prole: user.platformRole });
  return { accessToken: access.token, expiresIn: access.expiresIn, refreshToken, refreshExpiresAt, sessionId: session.id };
}

export const authService = {
  async register(
    input: { name: string; email: string; password: string; organizationName?: string },
    meta: RequestMeta,
  ) {
    if (!(await getPlatformSettings()).allowRegistrations) {
      throw forbidden('Self-service registration is currently disabled. Ask an organization owner for an invitation.');
    }
    const existing = await repo.findUserByEmail(input.email);
    if (existing) throw conflict('An account with this e-mail already exists');
    const passwordHash = await hashPassword(input.password);

    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({ data: { email: input.email, name: input.name, passwordHash } });
      if (input.organizationName) {
        await createOrganizationTx(tx, { name: input.organizationName, ownerId: u.id }, meta);
      }
      await recordAudit({ actorId: u.id, action: 'user.registered', entityType: 'user', entityId: u.id }, meta, tx);
      return u;
    });
    const tokens = await issueSession(user, meta);
    return { user: publicUser(user), tokens };
  },

  async login(input: { email: string; password: string }, meta: RequestMeta) {
    const user = await repo.findUserByEmail(input.email);
    if (!user) {
      await verifyPassword(await dummyHash(), input.password); // equalise timing
      metrics.authFailures.inc({ reason: 'invalid_credentials' });
      throw unauthenticated('Invalid e-mail or password');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      metrics.authFailures.inc({ reason: 'locked' });
      throw new AppError(429, 'RATE_LIMITED', 'Too many failed attempts. Try again later.');
    }
    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      const failed = user.failedLoginCount + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: lock ? 0 : failed,
          lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null,
        },
      });
      await recordAudit(
        { actorId: user.id, action: lock ? 'auth.account_locked' : 'auth.login_failed', entityType: 'user', entityId: user.id },
        meta,
      );
      metrics.authFailures.inc({ reason: 'invalid_credentials' });
      throw unauthenticated('Invalid e-mail or password');
    }
    if (user.status !== 'ACTIVE') throw forbidden('Account suspended');

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const tokens = await issueSession(user, meta);
    await recordAudit({ actorId: user.id, action: 'auth.login', entityType: 'session', entityId: tokens.sessionId }, meta);
    return { user: publicUser(user), tokens };
  },

  /**
   * Refresh-token rotation with reuse detection.
   *  - Each refresh token is single-use; a successful refresh consumes it and
   *    issues a new one in the same session.
   *  - Presenting an already-consumed token means it was copied (or replayed):
   *    the entire session is revoked and the user must log in again.
   */
  async refresh(rawToken: string | undefined, meta: RequestMeta) {
    if (!rawToken) throw unauthenticated('Refresh token missing');
    const record = await repo.findRefreshToken(sha256(rawToken));
    if (!record) {
      metrics.authFailures.inc({ reason: 'refresh_unknown' });
      throw unauthenticated('Invalid refresh token');
    }
    const { session } = record;

    if (record.usedAt || record.revokedAt) {
      if (!session.revokedAt) {
        await repo.revokeSession(session.id, 'refresh_token_reuse');
        await recordAudit(
          { actorId: session.userId, action: 'auth.refresh_reuse_detected', entityType: 'session', entityId: session.id },
          meta,
        );
        logger.warn({ sessionId: session.id, userId: session.userId }, 'refresh token reuse detected; session revoked');
      }
      metrics.authFailures.inc({ reason: 'refresh_reuse' });
      throw unauthenticated('Refresh token has already been used; session revoked');
    }
    if (record.expiresAt < new Date() || session.revokedAt || session.expiresAt < new Date()) {
      metrics.authFailures.inc({ reason: 'refresh_expired' });
      throw unauthenticated('Session expired');
    }
    if (session.user.status !== 'ACTIVE') throw forbidden('Account suspended');

    const newToken = randomToken();
    await prisma.$transaction(async (tx) => {
      const consumed = await repo.consumeRefreshToken(record.id, tx);
      if (!consumed) throw unauthenticated('Refresh token has already been used');
      const next = await repo.createRefreshToken({ sessionId: session.id, tokenHash: sha256(newToken), expiresAt: session.expiresAt }, tx);
      await repo.linkReplacement(record.id, next.id, tx);
      await tx.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } });
    });

    const access = signAccessToken({ sub: session.userId, sid: session.id, prole: session.user.platformRole });
    return {
      user: publicUser(session.user),
      tokens: {
        accessToken: access.token,
        expiresIn: access.expiresIn,
        refreshToken: newToken,
        refreshExpiresAt: session.expiresAt,
        sessionId: session.id,
      } satisfies IssuedTokens,
    };
  },

  async logout(input: { sessionId?: string; rawRefreshToken?: string; userId?: string }, meta: RequestMeta) {
    let sessionId = input.sessionId;
    if (!sessionId && input.rawRefreshToken) {
      sessionId = (await repo.findRefreshToken(sha256(input.rawRefreshToken)))?.sessionId;
    }
    if (!sessionId) return;
    await repo.revokeSession(sessionId, 'logout');
    await recordAudit({ actorId: input.userId ?? null, action: 'auth.logout', entityType: 'session', entityId: sessionId }, meta);
  },

  async logoutAll(userId: string, meta: RequestMeta) {
    const count = await repo.revokeAllSessions(userId, 'logout_all');
    await recordAudit({ actorId: userId, action: 'auth.logout_all', entityType: 'user', entityId: userId, metadata: { count } }, meta);
    return count;
  },

  listSessions: (userId: string) => repo.listActiveSessions(userId),

  async revokeSession(userId: string, sessionId: string, meta: RequestMeta) {
    const s = await prisma.session.findUnique({ where: { id: sessionId }, select: { userId: true } });
    // Another user's session id is reported as not found.
    if (!s || s.userId !== userId) throw new AppError(404, 'NOT_FOUND', 'Session not found');
    await repo.revokeSession(sessionId, 'user_revoked');
    await recordAudit({ actorId: userId, action: 'auth.session_revoked', entityType: 'session', entityId: sessionId }, meta);
  },

  async me(userId: string) {
    const user = await repo.findUserById(userId);
    if (!user) throw unauthenticated();
    const memberships = await repo.memberships(userId);
    return {
      ...publicUser(user),
      memberships: memberships.map((m) => ({ role: m.role, organization: m.organization })),
    };
  },

  async updateProfile(userId: string, name: string) {
    const u = await prisma.user.update({ where: { id: userId }, data: { name } });
    return publicUser(u);
  },

  /** Always resolves the same way whether or not the account exists (no user enumeration). */
  async forgotPassword(email: string, meta: RequestMeta) {
    const user = await repo.findUserByEmail(email);
    if (!user || user.status !== 'ACTIVE') return;
    const token = randomToken();
    const reset = await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000) },
    });
    const mail = passwordResetEmail({ name: user.name, token });
    try {
      await enqueueEmail({ kind: 'direct', to: user.email, ...mail, idempotencyKey: `password-reset:${reset.id}` }, `password-reset:${reset.id}`);
    } catch (err) {
      logger.error({ err: (err as Error).message, userId: user.id }, 'could not enqueue password reset e-mail');
    }
    await recordAudit({ actorId: user.id, action: 'auth.password_reset_requested', entityType: 'user', entityId: user.id }, meta);
  },

  async resetPassword(token: string, password: string, meta: RequestMeta) {
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'This reset link is invalid or has expired');
    }
    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      const r = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (r.count !== 1) throw new AppError(400, 'VALIDATION_ERROR', 'This reset link has already been used');
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } });
      // A password reset signs the user out everywhere.
      await repo.revokeAllSessions(record.userId, 'password_reset', tx);
      await recordAudit({ actorId: record.userId, action: 'auth.password_reset', entityType: 'user', entityId: record.userId }, meta, tx);
    });
  },

  async changePassword(userId: string, sessionId: string, current: string, next: string, meta: RequestMeta) {
    const user = await repo.findUserById(userId);
    if (!user || !(await verifyPassword(user.passwordHash, current))) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Current password is incorrect');
    }
    const passwordHash = await hashPassword(next);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await repo.revokeAllSessions(userId, 'password_changed', tx, sessionId);
      await recordAudit({ actorId: userId, action: 'auth.password_changed', entityType: 'user', entityId: userId }, meta, tx);
    });
  },
};
