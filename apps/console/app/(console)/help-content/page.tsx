import type { HelpAnalytics, HelpFeedbackRow, HelpInsights, HelpNoticeAdminView, HelpOrgSettingsRow, HelpWalkthroughView } from '@crew/contracts';
import { PageHeader, buttonClass } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import type { ReviewRow } from './extra-tabs';
import { type ExtraData, HelpContentManager, type ManageData } from './manager';
import { MANAGER_TABS, type ManagerTab } from './tabs';

export const metadata: Metadata = { title: 'Help content' };

type Search = { tab?: string; from?: string; to?: string; tenantId?: string; level?: string; feature?: string; status?: string };

export default async function HelpContentPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const tab: ManagerTab = (MANAGER_TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as ManagerTab) : 'articles';
  const data = await load<ManageData>('/platform/help/manage');
  const insights = await load<HelpInsights>('/platform/help/manage/insights');
  // Each tab loads only what it shows.
  const extra: ExtraData = {};
  if (tab === 'notices' || tab === 'companies' || tab === 'analytics') extra.orgs = await load<HelpOrgSettingsRow[]>('/platform/help/manage/organizations');
  if (tab === 'notices') extra.notices = await load<HelpNoticeAdminView[]>('/platform/help/manage/notices');
  if (tab === 'walkthroughs') extra.walkthroughs = await load<HelpWalkthroughView[]>('/platform/help/manage/walkthroughs');
  if (tab === 'companies') extra.reviews = await load<ReviewRow[]>('/platform/help/manage/reviews');
  if (tab === 'feedback') extra.feedback = await load<HelpFeedbackRow[]>('/platform/help/manage/feedback');
  if (tab === 'analytics') {
    const filters = { from: sp.from, to: sp.to, tenantId: sp.tenantId, level: sp.level, feature: sp.feature, status: sp.status };
    const p = new URLSearchParams(Object.entries(filters).filter(([, v]) => typeof v === 'string' && v) as [string, string][]);
    extra.filters = filters;
    extra.analytics = await load<HelpAnalytics>(`/platform/help/manage/analytics?${p}`);
  }
  return (
    <>
      <PageHeader
        title="Help content"
        description="Everything in Help & Support at every level: articles, FAQs and troubleshooting, categories, Known issues & maintenance, walkthroughs, company content approvals, reader feedback and analytics."
        actions={<Link href="/help" className={buttonClass('secondary', 'sm')}>Open Help &amp; Support</Link>}
      />
      <HelpContentManager data={data} insights={insights} tab={tab} extra={extra} />
    </>
  );
}
