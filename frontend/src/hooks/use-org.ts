'use client';

import { useParams } from 'next/navigation';
import { roleHas, type OrgRole, type Permission } from '@worksphere/shared';
import { useAuth } from '@/providers/auth-provider';

/**
 * Current organization from the URL (/orgs/[orgId]/…) plus the caller's role
 * in it. Used for navigation and to hide controls — the API re-checks every
 * permission server-side.
 */
export function useOrg() {
  const params = useParams<{ orgId?: string }>();
  const { user } = useAuth();
  const orgId = params.orgId ?? '';
  const membership = user?.memberships.find((m) => m.organization.id === orgId);
  const role = membership?.role as OrgRole | undefined;
  return {
    orgId,
    organization: membership?.organization,
    role,
    isMember: Boolean(membership),
    can: (p: Permission) => (role ? roleHas(role, p) : false),
    path: (sub = '') => `/orgs/${orgId}${sub}`,
  };
}

export function usePermission(p: Permission) {
  return useOrg().can(p);
}
