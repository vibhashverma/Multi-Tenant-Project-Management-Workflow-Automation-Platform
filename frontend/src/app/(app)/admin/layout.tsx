'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { RequirePlatformAdmin } from '@/components/layout/guards';

/** Platform administrator interface (API enforces PLATFORM_ADMIN on every /admin endpoint). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell variant="admin">
      <RequirePlatformAdmin>{children}</RequirePlatformAdmin>
    </AppShell>
  );
}
