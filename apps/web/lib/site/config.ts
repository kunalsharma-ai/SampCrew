import 'server-only';
import { DEFAULT_WEBSITE_SETTINGS, websiteSettings, type PublicWebsiteConfig } from '@crew/contracts';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';

/** The website's own address (canonical links, sitemap, structured data), from WEB_PUBLIC_URL. */
export function siteUrl(): string {
  return (process.env.WEB_PUBLIC_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

let cached: { at: number; value: PublicWebsiteConfig } | null = null;

/**
 * The website settings the SampCrew team keeps in the Console (SEO overrides, analytics, contact details, redirects),
 * read from the API at most once every 30 seconds per server. While the API cannot be reached the last answer is kept;
 * before the first answer the defaults apply, so the website always renders.
 */
export async function websiteConfig(): Promise<PublicWebsiteConfig> {
  if (cached && Date.now() - cached.at < 30_000) return cached.value;
  try {
    const res = await fetch(`${API_URL}/api/v1/public/website`, { cache: 'no-store', signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const body = (await res.json()) as PublicWebsiteConfig;
      const parsed = websiteSettings.safeParse({ seo: body.seo, redirects: body.redirects, analytics: body.analytics, contact: body.contact, sitemap: body.sitemap });
      const value: PublicWebsiteConfig = { ...(parsed.success ? parsed.data : DEFAULT_WEBSITE_SETTINGS), consoleUrl: typeof body.consoleUrl === 'string' ? body.consoleUrl : null };
      cached = { at: Date.now(), value };
      return value;
    }
  } catch {
    /* keep the last answer */
  }
  if (cached) return cached.value;
  return { ...DEFAULT_WEBSITE_SETTINGS, consoleUrl: null };
}
