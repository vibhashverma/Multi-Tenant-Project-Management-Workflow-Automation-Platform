import type { RequestHandler } from 'express';
import { roleHas, type Permission } from '@worksphere/shared';
import { forbidden, AppError } from '../lib/errors';

/** Route-level RBAC check against the caller's role in the resolved tenant. */
export function requirePermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next) => {
    const tenant = req.tenant;
    if (!tenant) return next(new AppError(500, 'INTERNAL_ERROR', 'Tenant context missing'));
    const missing = permissions.filter((p) => !roleHas(tenant.role, p));
    if (missing.length > 0) {
      req.log.warn({ role: tenant.role, missing }, 'permission denied');
      return next(forbidden());
    }
    next();
  };
}

export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  if (req.auth?.platformRole !== 'PLATFORM_ADMIN') return next(forbidden('Platform administrator access required'));
  next();
};
