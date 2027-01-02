/**
 * The public SampCrew website's addresses. Shared by the middleware (which lets these through without a session and
 * marks every other page "noindex"), the sitemap and the page metadata. No server-only imports: the middleware runs
 * on the Edge runtime.
 *
 * The website lives on the same address as the one Web Portal sign-in (2 January 2027, Kunal): "/" is the website for
 * visitors and the signed-in home for members; /login is the single sign-in for Super, HR and Employee Workspaces. The
 * Console has its own address (CONSOLE_PUBLIC_URL) and is never linked as an admin tool from here.
 */

/** The page that renders the website's home; "/" is rewritten to it for visitors without a session. */
export const SITE_HOME_ROUTE = '/website';

export { FEATURE_SLUGS, ARTICLE_SLUGS, SITE_PAGES, type FeatureSlug, type ArticleSlug, type SitePageKey } from '@crew/contracts';

/** Path prefixes of the website (besides "/"), open without a session and indexable. */
export const SITE_PUBLIC_PREFIXES = [SITE_HOME_ROUTE, '/platform', '/features', '/ecosystem', '/solutions', '/pricing', '/why-sampcrew', '/security', '/resources', '/faq', '/about', '/contact', '/privacy-policy', '/terms', '/sitemap.xml', '/robots.txt', '/site', '/manifest.webmanifest', '/opengraph-image'];

export function isSitePath(pathname: string): boolean {
  return SITE_PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Indexable: the website's pages and the one sign-in page. Everything else (workspaces, files, exports) is noindex. */
export function isIndexablePath(pathname: string): boolean {
  if (pathname === '/' || pathname === '/login' || pathname === '/help-and-support' || pathname.startsWith('/help-and-support/')) return true;
  if (pathname === SITE_HOME_ROUTE || pathname.startsWith('/site/') || pathname === '/site') return false;
  return isSitePath(pathname) && !pathname.endsWith('.xml') && !pathname.endsWith('.txt');
}
