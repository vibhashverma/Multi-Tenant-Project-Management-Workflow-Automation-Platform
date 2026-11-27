import type { RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError, notFound } from '../lib/errors';
import { asyncHandler } from '../lib/http';

const uuid = z.string().uuid();

/**
 * Incident 1 corrective action: every tenant request did 3 serial DB round
 * trips (session → membership → data), multiplying any DB latency. Membership
 * lookups are cached for 2 s per process and invalidated immediately when the
 * membership changes on this instance (role change / removal). Session
 * validity is NOT cached, so logout and revocation stay immediate.
 */
const MEMBERSHIP_TTL_MS = 2000;
type CachedMembership = { id: string; role: Express.TenantContext['role']; status: string; organization: { status: string } };
const membershipCache = new Map<string, { at: number; value: CachedMembership | null }>();

export function invalidateMembershipCache(organizationId?: string) {
  if (!organizationId) return membershipCache.clear();
  for (const k of membershipCache.keys()) if (k.startsWith(`${organizationId}:`)) membershipCache.delete(k);
}

async function loadMembership(organizationId: string, userId: string): Promise<CachedMembership | null> {
  const key = `${organizationId}:${userId}`;
  const hit = membershipCache.get(key);
  if (hit && Date.now() - hit.at < MEMBERSHIP_TTL_MS) return hit.value;
  const value = await prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { id: true, role: true, status: true, organization: { select: { status: true } } },
  });
  membershipCache.set(key, { at: Date.now(), value });
  if (membershipCache.size > 10_000) membershipCache.clear();
  return value;
}

/**
 * Resolves the tenant from the `:orgId` path parameter and verifies the
 * authenticated user holds an ACTIVE membership in an ACTIVE organization.
 *
 * Non-members receive 404 (not 403) so that organization ids cannot be
 * enumerated. Every downstream repository query is then scoped with
 * `req.tenant.organizationId` — the org id from the URL is never trusted on
 * its own, and ids inside request bodies are always re-checked against it.
 */
export const resolveTenant: RequestHandler = asyncHandler(async (req, _res, next) => {
  const auth = req.auth;
  if (!auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  const parsed = uuid.safeParse(req.params.orgId);
  if (!parsed.success) throw notFound('Organization');

  const membership = await loadMembership(parsed.data, auth.userId);
  if (!membership || membership.status !== 'ACTIVE') throw notFound('Organization');
  if (membership.organization.status !== 'ACTIVE') {
    throw new AppError(403, 'FORBIDDEN', 'This organization has been suspended');
  }

  req.tenant = { organizationId: parsed.data, membershipId: membership.id, role: membership.role };
  req.log = req.log.child({ organizationId: parsed.data });
  next();
});

export function requireTenant(req: Express.Request): Express.TenantContext {
  if (!req.tenant) throw new AppError(500, 'INTERNAL_ERROR', 'Tenant context missing');
  return req.tenant;
}
