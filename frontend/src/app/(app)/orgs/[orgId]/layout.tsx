'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { RequireOrg } from '@/components/layout/guards';

/** Organization workspace: role-specific navigation; membership verified (and enforced again by the API). */
export default function OrgLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell variant="org">
      <RequireOrg>{children}</RequireOrg>
    </AppShell>
  );
}
