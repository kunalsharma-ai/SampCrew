import type { MetadataRoute } from 'next';
import { websiteConfig, absoluteUrl } from '@/lib/site/config';
import { ARTICLE_BY_SLUG, SHOTS } from '@/lib/site/content';
import { SITE_PAGES } from '@/lib/site/routes';

export const dynamic = 'force-dynamic';

/**
 * The website's XML sitemap (/sitemap.xml), generated from the page list (SITE_PAGES), so a new page is listed the
 * moment it is added there. Pages the SampCrew team excluded or marked noindex in the Console are left out. Each
 * page lists the product screenshots it shows (image sitemap). Workspaces and sign-in never appear here.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const cfg = await websiteConfig();
  const skip = new Set(cfg.sitemap.exclude);
  const now = new Date();
  return SITE_PAGES.filter((p) => !skip.has(p.key) && !cfg.seo.pages[p.key]?.noindex).map((p) => {
    const article = p.key.startsWith('article:') ? ARTICLE_BY_SLUG[p.key.slice(8) as keyof typeof ARTICLE_BY_SLUG] : null;
    const images = p.key === 'home' ? [SHOTS.superHome, SHOTS.hrHome, SHOTS.employeeHome, SHOTS.attendance] : p.key === 'platform' ? [SHOTS.superHome, SHOTS.hrHome, SHOTS.employeeHome] : [];
    return {
      url: absoluteUrl(p.path),
      lastModified: article ? new Date(article.published) : now,
      changeFrequency: p.changeFrequency,
      priority: p.priority,
      ...(images.length ? { images: images.map((s) => absoluteUrl(`${s.src}-1440.webp`)) } : {}),
    };
  });
}
