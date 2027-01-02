import type { WebsiteEnquiry, WebsiteSettings } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { WebsiteView } from './website-view';

export const metadata: Metadata = { title: 'Website & SEO' };

type EnquiryPage = { items: WebsiteEnquiry[]; total: number; page: number; pageSize: number; newCount: number };

/**
 * The public SampCrew website's SEO and lead settings (Kunal, 2 January 2027): page titles and descriptions, keywords,
 * canonical addresses, noindex, social cards, image alt text, redirects, sitemap, analytics and verification tags,
 * contact details, and the enquiries sent from the website's contact form. Changes go live within a minute.
 */
export default async function WebsitePage({ searchParams }: { searchParams: Promise<{ tab?: string; status?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.status) qs.set('status', sp.status);
  if (sp.q) qs.set('q', sp.q);
  if (sp.page) qs.set('page', sp.page);
  const [me, settings, enquiries] = await Promise.all([
    load<Admin>('/platform/auth/me'),
    load<WebsiteSettings>('/platform/website'),
    load<EnquiryPage>(`/platform/website/enquiries${qs.size ? `?${qs}` : ''}`),
  ]);
  return (
    <>
      <PageHeader title="Website & SEO" description="Search and social settings for the public SampCrew website, and the enquiries it receives. Each section saves on its own, is recorded in the audit log, and goes live within a minute. An empty field keeps the page's built-in text." />
      <WebsiteView
        settings={settings}
        enquiries={enquiries}
        filters={{ status: sp.status ?? '', q: sp.q ?? '' }}
        initialTab={sp.tab ?? (sp.status || sp.q || sp.page ? 'enquiries' : 'pages')}
        canManage={hasCap(me, 'settings:manage')}
        canHandleEnquiries={hasCap(me, 'tenants:manage')}
      />
    </>
  );
}
