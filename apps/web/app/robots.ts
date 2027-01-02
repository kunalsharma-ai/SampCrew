import type { MetadataRoute } from 'next';
import { absoluteUrl, siteUrl } from '@/lib/site/config';

export const dynamic = 'force-dynamic';

/**
 * robots.txt: search engines may read the website and the one sign-in page; workspaces, files, exports and the API are
 * closed (the middleware also sends "noindex" on every one of those pages, which is what keeps them out of results).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/platform', '/features', '/ecosystem', '/solutions', '/why-sampcrew', '/security', '/resources', '/faq', '/about', '/contact', '/privacy-policy', '/terms', '/login', '/help-and-support', '/site/', '/brand/'],
        disallow: ['/api/', '/website', '/settings', '/employees', '/people', '/payroll', '/salary', '/payslips', '/documents', '/files/', '/requests', '/approvals', '/attendance', '/leave', '/recruitment', '/profile', '/setup', '/imports', '/accept-invite', '/reset-password', '/forgot-password', '/signed-out', '/verify/', '/kiosk', '/proposal', '/sso/'],
      },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: siteUrl(),
  };
}
