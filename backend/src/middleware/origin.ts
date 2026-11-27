import type { RequestHandler } from 'express';
import { corsOrigins, env } from '../config/env';
import { forbidden } from '../lib/errors';

/**
 * For endpoints authenticated by cookie (refresh/logout): if the browser sent
 * an Origin header it must be one of the allowed front-end origins. Requests
 * without Origin (curl, Postman, server-to-server) are allowed because they
 * cannot carry a victim's cookies cross-site.
 */
export const verifyOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.header('origin');
  if (!origin) return next();
  const allowed = new Set([...corsOrigins, env.FRONTEND_URL]);
  if (!allowed.has(origin)) return next(forbidden('Origin not allowed'));
  next();
};
