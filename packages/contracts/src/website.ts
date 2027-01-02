import { z } from 'zod';

/**
 * The public SampCrew website's settings, managed by the SampCrew team in the Console (Console > Website). Kunal,
 * 2 January 2027: SEO is part of the website itself, and routine SEO changes must not need a developer.
 *
 * - seo.pages: per-page overrides of the title, description, keywords, canonical address, robots and social sharing.
 *   Pages are named by their key (SITE_PAGES below); an empty field keeps the page's own text.
 * - seo.imageAlts: alternative text for the website's product screenshots, by picture key.
 * - redirects: old addresses of the website answered with a 301 (or 302) to the new one.
 * - analytics: Google Analytics 4, Google Tag Manager and site verification codes. Nothing loads until one is set.
 * - contact: the company details and social links shown on the website. Empty = not shown (nothing is invented).
 * - sitemap: pages left out of the XML sitemap.
 *
 * Stored in platform_settings under the key "website". Website enquiries (the contact form) are rows of
 * website_enquiries, answered in the Console.
 */

const trimmed = (max: number) => z.string().trim().max(max);
const optionalUrl = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(500)]);
const sitePath = z.string().trim().max(300).regex(/^\/[A-Za-z0-9\-._~/%?=&]*$/, 'Start with / and use a website address path');

export const WEBSITE_PAGE_KEY = /^[a-z][a-z0-9-]*(?::[a-z0-9-]+)?$/;

export const websitePageSeo = z
  .object({
    title: trimmed(70).default(''),
    description: trimmed(180).default(''),
    keywords: trimmed(400).default(''),
    canonical: optionalUrl.default(''),
    noindex: z.boolean().default(false),
    ogTitle: trimmed(90).default(''),
    ogDescription: trimmed(200).default(''),
    ogImage: optionalUrl.default(''),
  })
  .strict();
export type WebsitePageSeo = z.infer<typeof websitePageSeo>;

export const websiteRedirect = z
  .object({
    from: sitePath,
    to: z.union([sitePath, z.url({ protocol: /^https?$/ }).max(500)]),
    permanent: z.boolean().default(true),
  })
  .strict()
  .refine((r) => r.from !== r.to, { message: 'A redirect cannot point to itself', path: ['to'] })
  .refine((r) => !['/login', '/', '/website'].includes(r.from.replace(/\/+$/, '') || '/'), { message: 'The home page and the sign-in page cannot be redirected', path: ['from'] });
export type WebsiteRedirect = z.infer<typeof websiteRedirect>;

export const websiteSettings = z
  .object({
    seo: z
      .object({
        siteName: trimmed(60).default('SampCrew'),
        titleSuffix: trimmed(40).default('SampCrew'),
        defaultDescription: trimmed(180).default(''),
        defaultOgImage: optionalUrl.default(''),
        pages: z.record(z.string().regex(WEBSITE_PAGE_KEY), websitePageSeo).default({}),
        imageAlts: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/), trimmed(200)).default({}),
      })
      .strict()
      .default({ siteName: 'SampCrew', titleSuffix: 'SampCrew', defaultDescription: '', defaultOgImage: '', pages: {}, imageAlts: {} }),
    redirects: z.array(websiteRedirect).max(300).default([]),
    analytics: z
      .object({
        ga4Id: z.union([z.literal(''), z.string().trim().regex(/^G-[A-Z0-9]{4,16}$/, 'A GA4 measurement ID looks like G-XXXXXXX')]).default(''),
        gtmId: z.union([z.literal(''), z.string().trim().regex(/^GTM-[A-Z0-9]{4,12}$/, 'A Tag Manager ID looks like GTM-XXXXXX')]).default(''),
        googleVerification: z.union([z.literal(''), z.string().trim().regex(/^[A-Za-z0-9_-]{10,100}$/, 'Paste only the content value of the meta tag')]).default(''),
        bingVerification: z.union([z.literal(''), z.string().trim().regex(/^[A-Za-z0-9_-]{10,100}$/, 'Paste only the content value of the meta tag')]).default(''),
      })
      .strict()
      .default({ ga4Id: '', gtmId: '', googleVerification: '', bingVerification: '' }),
    contact: z
      .object({
        email: z.union([z.literal(''), z.email().max(200)]).default(''),
        phone: trimmed(40).default(''),
        address: trimmed(300).default(''),
        linkedin: optionalUrl.default(''),
        x: optionalUrl.default(''),
        youtube: optionalUrl.default(''),
        instagram: optionalUrl.default(''),
        facebook: optionalUrl.default(''),
      })
      .strict()
      .default({ email: '', phone: '', address: '', linkedin: '', x: '', youtube: '', instagram: '', facebook: '' }),
    sitemap: z.object({ exclude: z.array(z.string().regex(WEBSITE_PAGE_KEY)).max(200).default([]) }).strict().default({ exclude: [] }),
  })
  .strict();
export type WebsiteSettings = z.infer<typeof websiteSettings>;

export const DEFAULT_WEBSITE_SETTINGS: WebsiteSettings = websiteSettings.parse({});

/** A save from the Console: any section, whole. */
/**
 * A change to one or more sections. Each section given replaces that section whole; sections left out keep their saved
 * value. (Not `.partial()`: zod 4 fills a left-out section with its default, which would wipe saved redirects.)
 */
const S = websiteSettings.shape;
export const websiteSettingsInput = z
  .object({ seo: S.seo.unwrap().optional(), redirects: S.redirects.unwrap().optional(), analytics: S.analytics.unwrap().optional(), contact: S.contact.unwrap().optional(), sitemap: S.sitemap.unwrap().optional() })
  .strict();
export type WebsiteSettingsInput = z.infer<typeof websiteSettingsInput>;

/** What the website reads (public): the settings plus the Console's own address for the footer's staff link. */
export interface PublicWebsiteConfig extends WebsiteSettings {
  consoleUrl: string | null;
}

/** First matching redirect for a path (trailing slash ignored), or null. */
export function findWebsiteRedirect(redirects: readonly WebsiteRedirect[], pathname: string): WebsiteRedirect | null {
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p).toLowerCase();
  const path = norm(pathname);
  return redirects.find((r) => norm(r.from.split('?')[0]!) === path) ?? null;
}

// ---- The website's pages ------------------------------------------------------------------------------------------
// Every indexable page, keyed for the Console's SEO settings and listed in the sitemap. A new website page is added
// here first (Kunal, 2 January 2027: every new page follows the same SEO framework automatically).

export const FEATURE_SLUGS = [
  'employee-management',
  'attendance-time-tracking',
  'leave-holiday-management',
  'recruitment-onboarding',
  'payroll-compensation',
  'performance-management',
  'learning-development',
  'training-assessments',
  'employee-engagement',
  'hr-analytics-reporting',
  'document-management',
  'employee-self-service',
  'organizational-communication',
  'workflow-automation',
  'workforce-planning',
] as const;
export type FeatureSlug = (typeof FEATURE_SLUGS)[number];

export const ARTICLE_SLUGS = [
  'one-sign-in-every-workspace',
  'how-to-choose-hrms-software',
  'attendance-management-geofencing-office-network-wfh',
  'leave-management-best-practices',
  'employee-self-service-portal-guide',
  'role-based-access-hr-software',
] as const;
export type ArticleSlug = (typeof ARTICLE_SLUGS)[number];

/** Every indexable page of the website, keyed for the Console's SEO settings. */
export const SITE_PAGES = [
  { key: 'home', path: '/', priority: 1.0, changeFrequency: 'weekly' },
  { key: 'platform', path: '/platform', priority: 0.9, changeFrequency: 'monthly' },
  { key: 'features', path: '/features', priority: 0.9, changeFrequency: 'monthly' },
  ...FEATURE_SLUGS.map((s) => ({ key: `feature:${s}`, path: `/features/${s}`, priority: 0.8, changeFrequency: 'monthly' as const })),
  { key: 'ecosystem', path: '/ecosystem', priority: 0.8, changeFrequency: 'monthly' },
  { key: 'solutions', path: '/solutions', priority: 0.8, changeFrequency: 'monthly' },
  { key: 'pricing', path: '/pricing', priority: 0.9, changeFrequency: 'weekly' },
  { key: 'why', path: '/why-sampcrew', priority: 0.8, changeFrequency: 'monthly' },
  { key: 'security', path: '/security', priority: 0.7, changeFrequency: 'monthly' },
  { key: 'resources', path: '/resources', priority: 0.7, changeFrequency: 'weekly' },
  ...ARTICLE_SLUGS.map((s) => ({ key: `article:${s}`, path: `/resources/${s}`, priority: 0.6, changeFrequency: 'monthly' as const })),
  { key: 'faq', path: '/faq', priority: 0.6, changeFrequency: 'monthly' },
  { key: 'about', path: '/about', priority: 0.6, changeFrequency: 'yearly' },
  { key: 'contact', path: '/contact', priority: 0.7, changeFrequency: 'yearly' },
  { key: 'privacy', path: '/privacy-policy', priority: 0.3, changeFrequency: 'yearly' },
  { key: 'terms', path: '/terms', priority: 0.3, changeFrequency: 'yearly' },
] as const satisfies readonly { key: string; path: string; priority: number; changeFrequency: 'weekly' | 'monthly' | 'yearly' }[];

export type SitePageKey = (typeof SITE_PAGES)[number]['key'];

/** A readable name for a page key, for the Console. */
export function websitePageLabel(key: string): string {
  const [kind, slug] = key.split(':');
  const words = (v: string) => v.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  if (kind === 'feature') return `Feature: ${words(slug ?? '')}`;
  if (kind === 'article') return `Article: ${words(slug ?? '')}`;
  return ({ home: 'Home', platform: 'Platform', features: 'Features', ecosystem: 'Workspaces', solutions: 'Solutions', why: 'Why SampCrew', security: 'Security', resources: 'Resources', faq: 'FAQ', about: 'About Us', contact: 'Contact Us', privacy: 'Privacy Policy', terms: 'Terms and Conditions' } as Record<string, string>)[key] ?? words(key);
}

/** The product screenshots on the website, by key, whose alternative text the Console can change. */
export const WEBSITE_IMAGE_KEYS = ['superHome', 'hrHome', 'employeeHome', 'attendance', 'leave', 'employees', 'recruitment', 'performance', 'learning', 'analytics', 'payroll', 'requests', 'documents', 'announcements', 'automation', 'planning', 'hierarchy', 'engagement', 'teamStatus', 'holidays', 'payslips', 'helpdesk', 'phoneHome'] as const;

// ---- Website enquiries (the contact form) -------------------------------------------------------------------------

export const WEBSITE_ENQUIRY_TOPICS = ['demo', 'pricing', 'partnership', 'support', 'other'] as const;
export const WEBSITE_ENQUIRY_TOPIC_LABELS: Record<(typeof WEBSITE_ENQUIRY_TOPICS)[number], string> = {
  demo: 'A product demo',
  pricing: 'Plans and pricing',
  partnership: 'Partnership',
  support: 'Help as an existing customer',
  other: 'Something else',
};
export const WEBSITE_ENQUIRY_SIZES = ['1-50', '51-200', '201-1000', '1001-5000', '5000+'] as const;
export const WEBSITE_ENQUIRY_STATUSES = ['new', 'contacted', 'qualified', 'closed', 'spam'] as const;

export const websiteEnquiryInput = z
  .object({
    name: z.string().trim().min(2, 'Enter your name').max(120),
    email: z.email('Enter a valid work email').max(200),
    company: z.string().trim().min(2, 'Enter your company name').max(160),
    phone: z.string().trim().max(40).default(''),
    companySize: z.enum(WEBSITE_ENQUIRY_SIZES).optional(),
    topic: z.enum(WEBSITE_ENQUIRY_TOPICS).default('demo'),
    message: z.string().trim().max(3000).default(''),
    /** The page the form was sent from and the campaign tags, for organic conversion tracking. */
    page: z.string().trim().max(300).default(''),
    utm: z.partialRecord(z.enum(['source', 'medium', 'campaign', 'term', 'content']), z.string().trim().max(120)).default({}),
    /** Must stay empty: filled only by bots (a field people never see). */
    website: z.string().max(0, 'Leave this field empty').default(''),
    consent: z.literal(true, { error: 'Please agree so we can contact you' }),
  })
  .strict();
export type WebsiteEnquiryInput = z.infer<typeof websiteEnquiryInput>;

export const websiteEnquiryUpdate = z.object({ status: z.enum(WEBSITE_ENQUIRY_STATUSES), note: z.string().trim().max(2000).optional() }).strict();
export const websiteEnquiryQuery = z.object({
  status: z.enum(WEBSITE_ENQUIRY_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export interface WebsiteEnquiry {
  id: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  companySize: string | null;
  topic: (typeof WEBSITE_ENQUIRY_TOPICS)[number];
  message: string;
  page: string;
  utm: Record<string, string>;
  status: (typeof WEBSITE_ENQUIRY_STATUSES)[number];
  note: string;
  createdAt: string;
  updatedAt: string;
}
