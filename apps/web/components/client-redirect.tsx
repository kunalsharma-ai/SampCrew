'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Sends the person on to another page from the browser. Used where a page decides from the person's view (My Day or
 * their workspace) where they belong: a server redirect thrown while the app shell is already streaming trips the
 * Next.js router ("Rendered more hooks"), a client replace does not.
 */
export function ClientRedirect({ to, message }: { to: string; message?: string }) {
  const router = useRouter();
  useEffect(() => { router.replace(to); }, [router, to]);
  return <p className="py-10 text-center text-[0.8125rem] text-fg-muted" data-testid="client-redirect">{message ?? 'Opening…'}</p>;
}
