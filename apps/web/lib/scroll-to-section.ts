import type { MouseEvent } from 'react';

/**
 * Issue #175: moving to a section on the same page scrolls smoothly to it and never reloads or re-renders the page.
 * Finds the element by id, scrolls it into view (respecting each section's scroll-margin-top, so a sticky header
 * does not cover its heading) and puts #id in the address bar with history.pushState, so Back returns to where the
 * person was and a shared link still opens at that section. Returns false when there is no such element.
 */
export function scrollToSection(id: string, opts: { updateHash?: boolean } = {}): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  if (!el) return false;
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  if (opts.updateHash !== false && window.location.hash !== `#${id}`) window.history.pushState(window.history.state, '', `#${id}`);
  return true;
}

/**
 * onClick for an <a href="#id"> (or a link to the current page plus #id): plain left clicks scroll smoothly instead of
 * letting the browser or the router handle the jump. Modified clicks (new tab, new window) keep their normal behaviour.
 */
export function onSectionLinkClick(e: MouseEvent<HTMLAnchorElement>, then?: () => void): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const url = new URL(e.currentTarget.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname !== window.location.pathname || url.search !== window.location.search || !url.hash) return;
  then?.();
  if (scrollToSection(decodeURIComponent(url.hash.slice(1)))) e.preventDefault();
}
