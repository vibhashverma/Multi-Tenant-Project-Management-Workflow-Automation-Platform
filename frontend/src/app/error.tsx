'use client';

import { Button } from '@/components/ui/button';

/** Route-level error boundary: shows a safe message, never the stack trace. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main role="alert" className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted">An unexpected error occurred while rendering this page.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
