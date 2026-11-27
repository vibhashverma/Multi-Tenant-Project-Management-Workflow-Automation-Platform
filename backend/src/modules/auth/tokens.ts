import jwt from 'jsonwebtoken';
import type { PlatformRole } from '@worksphere/shared';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';

export interface AccessClaims {
  sub: string;
  sid: string;
  prole: PlatformRole;
}

/**
 * Short-lived (default 15 min) HS256 access token. It only identifies the user
 * and session; the role and session validity are re-checked against the
 * database on every request, so revocation and role changes apply immediately.
 */
export function signAccessToken(claims: AccessClaims): { token: string; expiresIn: number } {
  const token = jwt.sign({ sid: claims.sid, prole: claims.prole }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: claims.sub,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_ACCESS_TTL_SECONDS,
  });
  return { token, expiresIn: env.JWT_ACCESS_TTL_SECONDS };
}

export function verifyAccessToken(token: string): AccessClaims {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }) as jwt.JwtPayload;
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      throw new AppError(401, 'UNAUTHENTICATED', 'Invalid access token');
    }
    return { sub: payload.sub, sid: payload.sid, prole: payload.prole as PlatformRole };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof jwt.TokenExpiredError) throw new AppError(401, 'TOKEN_EXPIRED', 'Access token expired');
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid access token');
  }
}
