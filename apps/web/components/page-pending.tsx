'use client';
import { Skeleton } from '@crew/ui';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';

/**
 * The loading screen shown the moment a page link is clicked, inside the menu and top bar that stay in place, while
 * the next page loads (issue #89 point 16: a click answers at once instead of waiting with the old page showing).
 *
 * This replaces the route-level loading.tsx (issue #93). A loading.tsx wraps every page in a Suspense boundary, so
 * the HTML has already started streaming when a page sends the person elsewhere (no access, a missing MFA step, a
 * page they cannot open): Next.js 15's app router then threw React error #310 ("Rendered more hooks than during the
 * previous render") on that page load and never moved on. Driven from link clicks on the client, the loading screen
 * keeps the same feel while server redirects happen before any HTML is sent.
 */
export function PagePending({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? '';
  const [pending, setPending] = useState<string | null>(null);

  // The new page arrived (or the person went back): show it.
  useEffect(() => setPending(null), [pathname, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noPending !== undefined) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (or only a #section): nothing loads.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setPending(`${url.pathname}${url.search}`);
    };
    // Capture phase: Next.js's Link cancels the click (preventDefault) to navigate itself, so the bubble phase is late.
    document.addEventListener('click', onClick, true);
    const back = () => setPending(null);
    window.addEventListener('popstate', back);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', back);
    };
  }, []);

  // A link that never becomes a page in this app (a file download answered by a route) must not hide the page.
  useEffect(() => {
    if (!pending) return;
    const t = window.setTimeout(() => setPending(null), 10_000);
    return () => window.clearTimeout(t);
  }, [pending]);

  return (
    <>
      {pending && <PageLoading />}
      <div hidden={Boolean(pending)}>{children}</div>
    </>
  );
}

export function PageLoading() {
  return (
    <div className="grid gap-5" aria-busy="true" aria-live="polite" data-testid="page-loading">
      <span className="sr-only">Loading…</span>
      <div className="grid gap-2">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}
