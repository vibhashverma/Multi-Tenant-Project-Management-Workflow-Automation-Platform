import type { ReactNode } from 'react';
import { RequireAuth } from '@/components/layout/guards';

/** Everything under (app) needs a signed-in user. */
export default function AuthenticatedLayout({ children }: { children: ReactNode }) {
  return <RequireAuth>{children}</RequireAuth>;
}
