import Link from 'next/link';
import type { ReactNode } from 'react';

/** Centered card layout for public auth pages (Server Component). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <Link href="/" className="mb-8 flex items-center gap-2 text-lg font-semibold">
        <span className="grid size-8 place-items-center rounded-lg bg-accent font-bold text-accent-foreground">W</span>
        WorkSphere
      </Link>
      <main className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8">{children}</main>
    </div>
  );
}
