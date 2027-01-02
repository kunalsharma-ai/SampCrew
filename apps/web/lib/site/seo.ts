import 'server-only';
import type { Metadata } from 'next';
import { BRAND, SHOTS, type ShotKey } from './content';
import { absoluteUrl, siteUrl, websiteConfig } from './config';
import { SITE_PAGES, type SitePageKey } from './routes';

export interface PageSeo {
  key: SitePageKey;
  title: string;
  description: string;
  keywords?: string[];
  /** A screenshot for social sharing (defaults to the Super Workspace dashboard). */
  image?: ShotKey;
  type?: 'website' | 'article';
  publishedTime?: string;
}

export function pathOf(key: SitePageKey): string {
  return SITE_PAGES.find((p) => p.key === key)?.path ?? '/';
}

/**
 * One page's metadata: the page's own title, description and keywords, with any override the SampCrew team saved in
 * the Console (Console > Website > Page SEO). Canonical address, robots, Open Graph, X card and the English /
 * x-default language alternates come from the same place, so every page follows the same SEO framework.
 */
export async function pageMetadata(p: PageSeo): Promise<Metadata> {
  const cfg = await websiteConfig();
  const o = cfg.seo.pages[p.key];
  const path = pathOf(p.key);
  const canonical = o?.canonical || absoluteUrl(path);
  const title = o?.title || p.title;
  const description = o?.description || p.description || cfg.seo.defaultDescription || BRAND.description;
  const keywords = o?.keywords ? o.keywords.split(',').map((k) => k.trim()).filter(Boolean) : p.keywords;
  const shot = SHOTS[p.image ?? 'superHome'];
  const image = o?.ogImage || cfg.seo.defaultOgImage || absoluteUrl(`${shot.src}-1440.webp`);
  const suffix = cfg.seo.titleSuffix || 'SampCrew';
  const fullTitle = p.key === 'home' ? title : `${title} | ${suffix}`;
  return {
    metadataBase: new URL(siteUrl()),
    title: { absolute: fullTitle },
    description,
    keywords,
    applicationName: cfg.seo.siteName || 'SampCrew',
    authors: [{ name: BRAND.company }],
    creator: BRAND.company,
    publisher: BRAND.company,
    category: 'Business software',
    alternates: { canonical, languages: { en: canonical, 'x-default': canonical } },
    robots: o?.noindex ? { index: false, follow: true } : { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 } },
    openGraph: {
      type: p.type ?? 'website',
      url: canonical,
      siteName: cfg.seo.siteName || 'SampCrew',
      title: o?.ogTitle || fullTitle,
      description: o?.ogDescription || description,
      locale: 'en_IN',
      images: [{ url: image, width: 1440, height: 900, alt: cfg.seo.imageAlts[p.image ?? 'superHome'] || shot.alt }],
      ...(p.publishedTime ? { publishedTime: p.publishedTime } : {}),
    },
    twitter: { card: 'summary_large_image', title: o?.ogTitle || fullTitle, description: o?.ogDescription || description, images: [image] },
    formatDetection: { telephone: false, email: false, address: false },
    ...(p.key === 'home' && (cfg.analytics.googleVerification || cfg.analytics.bingVerification)
      ? { verification: { google: cfg.analytics.googleVerification || undefined, other: cfg.analytics.bingVerification ? { 'msvalidate.01': cfg.analytics.bingVerification } : undefined } }
      : {}),
  };
}

/** Alternative text for a screenshot, with the Console's override. */
export async function altFor(key: ShotKey): Promise<string> {
  const cfg = await websiteConfig();
  return cfg.seo.imageAlts[key] || SHOTS[key].alt;
}

// ---- structured data ----------------------------------------------------------------------------------------------

export function organizationLd(contact: { email: string; phone: string; address: string; linkedin: string; x: string; youtube: string; instagram: string; facebook: string }) {
  const sameAs = [contact.linkedin, contact.x, contact.youtube, contact.instagram, contact.facebook].filter(Boolean);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${siteUrl()}/#organization`,
    name: BRAND.company,
    brand: { '@type': 'Brand', name: BRAND.name, slogan: BRAND.tagline },
    url: siteUrl(),
    logo: absoluteUrl('/icon-512.png'),
    description: BRAND.description,
    ...(sameAs.length ? { sameAs } : {}),
    ...(contact.email || contact.phone
      ? { contactPoint: [{ '@type': 'ContactPoint', contactType: 'sales', ...(contact.email ? { email: contact.email } : {}), ...(contact.phone ? { telephone: contact.phone } : {}), availableLanguage: ['English', 'Hindi'] }] }
      : {}),
    ...(contact.address ? { address: { '@type': 'PostalAddress', streetAddress: contact.address } } : {}),
  };
}

export function websiteLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl()}/#website`,
    url: siteUrl(),
    name: BRAND.name,
    description: BRAND.description,
    publisher: { '@id': `${siteUrl()}/#organization` },
    inLanguage: 'en',
  };
}

export function softwareLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': `${siteUrl()}/#software`,
    name: BRAND.name,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Human Resource Management Software',
    operatingSystem: 'Web, Android',
    description: BRAND.description,
    url: siteUrl(),
    image: absoluteUrl(`${SHOTS.superHome.src}-1440.webp`),
    screenshot: [SHOTS.superHome, SHOTS.hrHome, SHOTS.employeeHome, SHOTS.attendance].map((s) => absoluteUrl(`${s.src}-1440.webp`)),
    featureList: ['Employee management', 'Attendance and time tracking', 'Leave and holiday management', 'Recruitment and onboarding', 'Payroll', 'Performance management', 'Learning and development', 'Employee self-service', 'HR analytics and reporting', 'Workflow automation'],
    publisher: { '@id': `${siteUrl()}/#organization` },
  };
}

export function webPageLd(p: { path: string; name: string; description: string; type?: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': p.type ?? 'WebPage',
    '@id': `${absoluteUrl(p.path)}#webpage`,
    url: absoluteUrl(p.path),
    name: p.name,
    description: p.description,
    isPartOf: { '@id': `${siteUrl()}/#website` },
    about: { '@id': `${siteUrl()}/#software` },
    inLanguage: 'en',
  };
}

export function breadcrumbLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
  };
}

export function faqLd(faqs: { q: string; a: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
}

export function serviceLd(p: { name: string; description: string; path: string; keyword: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: p.name,
    serviceType: p.keyword,
    description: p.description,
    url: absoluteUrl(p.path),
    provider: { '@id': `${siteUrl()}/#organization` },
    areaServed: 'Worldwide',
    audience: { '@type': 'BusinessAudience', audienceType: 'HR teams and company leadership' },
  };
}

export function articleLd(p: { title: string; description: string; path: string; published: string; image: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: p.title,
    description: p.description,
    url: absoluteUrl(p.path),
    mainEntityOfPage: absoluteUrl(p.path),
    datePublished: p.published,
    dateModified: p.published,
    image: absoluteUrl(p.image),
    author: { '@type': 'Organization', name: `${BRAND.name} team`, url: siteUrl() },
    publisher: { '@id': `${siteUrl()}/#organization` },
    inLanguage: 'en',
  };
}
