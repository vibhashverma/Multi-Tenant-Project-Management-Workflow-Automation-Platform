import type { RequestHandler } from 'express';
import { authenticate } from './authenticate';

/** Authenticate when a bearer token is present; otherwise continue anonymously. */
export const optionalAuthenticate: RequestHandler = (req, res, next) => {
  if (!req.header('authorization')) return next();
  return authenticate(req, res, next);
};
