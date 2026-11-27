'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';

export default function AccountLayout({ children }: { children: ReactNode }) {
  return <AppShell variant="org">{children}</AppShell>;
}
