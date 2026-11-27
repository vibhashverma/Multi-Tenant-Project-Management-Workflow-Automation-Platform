import type { RequestHandler } from 'express';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes, type RateLimiterAbstract } from 'rate-limiter-flexible';
import { env } from '../config/env';
import { getRedis } from '../lib/redis';
import { AppError } from '../lib/errors';

/**
 * Redis-backed rate limiting shared across API replicas. If Redis is down the
 * limiter falls back to an in-process "insurance" limiter, so an outage
 * degrades limits to per-instance instead of disabling them or failing requests.
 */
function build(keyPrefix: string, points: number, duration: number): RateLimiterAbstract {
  const memory = new RateLimiterMemory({ keyPrefix, points, duration });
  if (env.NODE_ENV === 'test' || !env.QUEUES_ENABLED) return memory;
  return new RateLimiterRedis({
    storeClient: getRedis(),
    keyPrefix: `rl:${keyPrefix}`,
    points,
    duration,
    insuranceLimiter: memory,
  });
}

let general: RateLimiterAbstract | undefined;
let auth: RateLimiterAbstract | undefined;

function setHeaders(res: Parameters<RequestHandler>[1], limit: number, r: RateLimiterRes) {
  res.setHeader('RateLimit-Limit', String(limit));
  res.setHeader('RateLimit-Remaining', String(Math.max(0, r.remainingPoints)));
  res.setHeader('RateLimit-Reset', String(Math.ceil(r.msBeforeNext / 1000)));
}

function middleware(getLimiter: () => RateLimiterAbstract, points: number, key: (req: Express.Request) => string): RequestHandler {
  return (req, res, next) => {
    if (!env.RATE_LIMIT_ENABLED) return next();
    getLimiter()
      .consume(key(req))
      .then((r) => {
        setHeaders(res, points, r);
        next();
      })
      .catch((r: unknown) => {
        if (r instanceof RateLimiterRes) {
          setHeaders(res, points, r);
          res.setHeader('Retry-After', String(Math.ceil(r.msBeforeNext / 1000)));
          return next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please retry later'));
        }
        next(r);
      });
  };
}

/** General API limit: per authenticated user, else per IP. */
export const apiRateLimit = middleware(
  () => (general ??= build('api', env.RATE_LIMIT_POINTS, env.RATE_LIMIT_DURATION_SECONDS)),
  env.RATE_LIMIT_POINTS,
  (req) => req.auth?.userId ?? (req as unknown as { ip: string }).ip ?? 'unknown',
);

/** Strict limit for credential endpoints (brute-force protection): per IP. */
export const authRateLimit = middleware(
  () => (auth ??= build('auth', env.AUTH_RATE_LIMIT_POINTS, 60)),
  env.AUTH_RATE_LIMIT_POINTS,
  (req) => (req as unknown as { ip: string }).ip ?? 'unknown',
);

/** Test helper. */
export function resetRateLimiters() {
  general = undefined;
  auth = undefined;
}
