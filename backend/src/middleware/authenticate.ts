import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma';
import { AppError, forbidden } from '../lib/errors';
import { metrics } from '../lib/metrics';
import { verifyAccessToken } from '../modules/auth/tokens';
import { asyncHandler } from '../lib/http';

/**
 * Bearer-token authentication.
 * 1. Verify signature, issuer, audience and expiry of the JWT.
 * 2. Confirm the referenced session is still active (not revoked/expired) and
 *    the account is not suspended — this is what makes logout and "revoke
 *    session" effective immediately instead of after the token's TTL.
 * 3. Take the platform role from the database, never from the token.
 */
export const authenticate: RequestHandler = asyncHandler(async (req, _res, next) => {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    metrics.authFailures.inc({ reason: 'missing_token' });
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  let claims;
  try {
    claims = verifyAccessToken(header.slice(7).trim());
  } catch (err) {
    metrics.authFailures.inc({ reason: err instanceof AppError && err.code === 'TOKEN_EXPIRED' ? 'expired' : 'invalid' });
    throw err;
  }

  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    select: {
      userId: true,
      revokedAt: true,
      expiresAt: true,
      user: { select: { id: true, email: true, name: true, status: true, platformRole: true } },
    },
  });
  if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt < new Date()) {
    metrics.authFailures.inc({ reason: 'session_revoked' });
    throw new AppError(401, 'UNAUTHENTICATED', 'Session is no longer valid');
  }
  if (session.user.status !== 'ACTIVE') {
    metrics.authFailures.inc({ reason: 'suspended' });
    throw forbidden('Account suspended');
  }

  req.auth = {
    userId: session.user.id,
    sessionId: claims.sid,
    platformRole: session.user.platformRole,
    email: session.user.email,
    name: session.user.name,
  };
  req.log = req.log.child({ userId: session.user.id });
  next();
});

export function requireAuth(req: Express.Request): Express.AuthContext {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth;
}
