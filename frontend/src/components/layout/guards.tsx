'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { OrgRole, Permission } from '@worksphere/shared';
import { useAuth } from '@/providers/auth-provider';
import { useOrg } from '@/hooks/use-org';
import { Spinner, EmptyState } from '@/components/feedback/states';
import { Lock } from 'lucide-react';

/** Client-side session gate. The API still authenticates every request. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (status === 'unauthenticated') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);
  if (status !== 'authenticated') return <Spinner label="Checking your session…" className="min-h-[60vh]" />;
  return <>{children}</>;
}

export function Forbidden({ message = 'Your role does not include access to this page.' }: { message?: string }) {
  return <EmptyState icon={<Lock className="size-5" aria-hidden />} title="Access denied" description={message} />;
}

export function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.platformRole !== 'PLATFORM_ADMIN') return <Forbidden message="Platform administrator access is required." />;
  return <>{children}</>;
}

/** Renders children only if the caller is a member of the URL's organization (and holds `permission` / one of `roles`). */
export function RequireOrg({ children, permission, roles }: { children: ReactNode; permission?: Permission; roles?: OrgRole[] }) {
  const { isMember, role, can } = useOrg();
  if (!isMember) return <EmptyState title="Organization not found" description="It doesn't exist or you are not a member." />;
  if (permission && !can(permission)) return <Forbidden />;
  if (roles && (!role || !roles.includes(role))) return <Forbidden />;
  return <>{children}</>;
}
