'use client';
import { Button, EmptyState } from '@crew/ui';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { reportPageErrorAction } from './page-error-actions';

/** A short code for an error that happened in the browser (server errors carry Next.js's digest instead). */
const browserReference = () => `WEB-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Issue #197: always a reference to share, never "n/a". A browser error is written to the Web Portal's log with it.
  const [reference] = useState(() => error.digest ?? browserReference());
  useEffect(() => {
    if (error.digest) return;
    console.error(`Page error, reference ${reference}:`, error);
    void reportPageErrorAction({ reference, message: error.message, stack: error.stack, path: window.location.pathname + window.location.search }).catch(() => undefined);
  }, [error, reference]);
  return (
    <div className="py-16">
      <EmptyState
        icon={<TriangleAlert className="size-6" />}
        title="Something went wrong loading this page"
        description={<>Try again in a moment. If it keeps happening, share this reference with support: <code className="font-mono text-xs" data-testid="error-reference">{reference}</code></>}
        action={<Button onClick={reset}>Try again</Button>}
      />
    </div>
  );
}
