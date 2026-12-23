import {
  STUDIO_DESIGN_LIST,
  type StudioAccessView,
  type StudioAnalyticsView,
  type StudioBrandingView,
  type StudioLibraryView,
  type StudioLogRow,
  type StudioRuleView,
  type StudioSenderView,
  type StudioTemplateDetail,
} from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SubNav } from '@/components/sub-nav';
import { inlineEmailImages } from '@/lib/inline-email-images';
import { api, load, loadOptional } from '@/lib/api';
import { AccessTab, AnalyticsTab, ApprovalsTab, AutomationTab, BrandingTab, DesignsTab, LibraryTab, SenderTab } from './studio-views';

export const metadata: Metadata = { title: 'Email Studio' };

const TABS = [
  { key: 'library', label: 'Email library', cap: 'view' },
  { key: 'designs', label: 'Designs', cap: 'view' },
  { key: 'automation', label: 'Automation rules', cap: 'automation' },
  { key: 'branding', label: 'Branding & identity', cap: 'view' },
  { key: 'sender', label: 'Sender', cap: 'view' },
  { key: 'analytics', label: 'Analytics & logs', cap: 'logs' },
  { key: 'access', label: 'HR & Employee access', cap: 'super' },
  { key: 'approvals', label: 'Approvals', cap: 'super' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/**
 * Email Studio (23 December 2026, Kunal): templates for every email SampCrew sends, at every level. The Console
 * switches it on and sets the limits, the Super Workspace designs, brands and automates, and hands parts of it to the
 * HR and Employee Workspaces. What each person sees here comes from the server (/email-studio/access).
 */
export default async function EmailStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; category?: string; q?: string; from?: string; to?: string; status?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const access = await loadOptional<StudioAccessView>('/email-studio/access');
  if (!access) {
    return (
      <>
        <PageHeader title="Email Studio" />
        <Alert tone="info" title="Not part of your plan">
          Email Studio is not switched on for your workspace. Your Super Workspace can ask SAMPLEDGE to turn it on.
        </Alert>
      </>
    );
  }
  if (!access.available) {
    return (
      <>
        <PageHeader title="Email Studio" />
        <Alert tone="warning" title="Email Studio is switched off" data-testid="studio-off">
          {access.reason ?? 'SAMPLEDGE switched Email Studio off for your company.'} Emails still go out in SampCrew’s standard design.
        </Alert>
      </>
    );
  }
  const has = (cap: string) =>
    cap === 'super' ? access.level === 'super' : cap === 'logs' ? access.level === 'super' || access.capabilities.includes('logs') : access.capabilities.includes(cap as never);
  const tabs = TABS.filter((t) => has(t.cap));
  if (!tabs.length || (access.level === 'employee' && !access.capabilities.includes('view'))) redirect('/email-studio/mine');
  const tab: Tab = tabs.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : tabs[0]!.key;
  const library = tab === 'library' || tab === 'automation' ? await load<StudioLibraryView>('/email-studio/library') : null;
  const approvals = access.level === 'super' ? await loadOptional<StudioTemplateDetail[]>('/email-studio/approvals') : null;
  const levelName = access.level === 'super' ? 'Super Workspace' : access.level === 'hr' ? 'HR Workspace' : 'Employee Workspace';
  const query = new URLSearchParams(
    Object.entries({ from: sp.from, to: sp.to, status: sp.status, category: sp.category, q: sp.q, page: sp.page }).filter(([, v]) => v) as [string, string][],
  ).toString();

  return (
    <>
      <PageHeader
        eyebrow={levelName}
        title="Email Studio"
        description="Every email SampCrew sends, in designs you choose: branding, which emails go out, automation rules, and the real delivery of each email."
        actions={
          <Link href="/email-studio/mine" className="text-sm text-accent hover:underline">
            My emails
          </Link>
        }
      />
      <SubNav
        label="Email Studio"
        current={`/email-studio?tab=${tab}`}
        items={tabs.map((t) => ({
          href: `/email-studio?tab=${t.key}`,
          label: t.label,
          testId: `studio-tab-${t.key}`,
          count: t.key === 'approvals' ? approvals?.length || undefined : undefined,
          alert: t.key === 'approvals',
        }))}
      />
      {tab === 'library' && library && <LibraryTab data={library} category={sp.category ?? null} q={sp.q ?? ''} />}
      {tab === 'designs' && <DesignsTab designs={await designPreviews()} canCreate={access.capabilities.includes('create')} />}
      {tab === 'automation' && library && <AutomationTab rules={await load<StudioRuleView[]>('/email-studio/rules')} library={library} />}
      {tab === 'branding' && <BrandingTab data={await load<StudioBrandingView>('/email-studio/branding')} />}
      {tab === 'sender' && <SenderTab rows={await load<StudioSenderView[]>('/email-studio/senders')} access={access} />}
      {tab === 'analytics' && (
        <AnalyticsTab
          analytics={await load<StudioAnalyticsView>(`/email-studio/analytics?${query}`)}
          logs={await load<{ rows: StudioLogRow[]; total: number; page: number; pages: number }>(`/email-studio/logs?limit=50&${query}`)}
          query={query}
          filters={{ from: sp.from ?? '', to: sp.to ?? '', status: sp.status ?? '', category: sp.category ?? '', q: sp.q ?? '' }}
        />
      )}
      {tab === 'access' && <AccessTab data={await load<Parameters<typeof AccessTab>[0]['data']>('/email-studio/distribution')} />}
      {tab === 'approvals' && <ApprovalsTab rows={approvals ?? []} />}
    </>
  );
}

/** Each of the 12 designs rendered with the same sample email, through the same renderer real emails use. */
async function designPreviews() {
  const out: { key: string; name: string; description: string; html: string }[] = [];
  for (const d of STUDIO_DESIGN_LIST) {
    const r = await api<{ html: string }>('/email-studio/preview', {
      method: 'POST',
      body: {
        name: d.name,
        subject: 'Your leave is approved',
        preheader: '',
        design: d.key,
        useBrandColours: false,
        eventKey: null,
        membershipId: null,
        html: null,
        blocks: [
          { type: 'hero', art: d.key === 'dark_premium' ? 'wallet' : d.key === 'colourful' ? 'cake' : d.key === 'white_gold' ? 'trophy' : 'beach', title: '', subtitle: '' },
          { type: 'heading', text: 'Your leave is approved', size: 'l', align: 'left' },
          { type: 'status', label: 'Approved', tone: 'success' },
          { type: 'text', text: 'Hello {{recipient_first_name}}, enjoy your time off. Here are the details:', align: 'left', size: 15 },
          {
            type: 'info',
            title: '',
            rows: [
              { label: 'Dates', value: '{{leave_start_date}} to {{leave_end_date}}' },
              { label: 'Type', value: '{{leave_type}}' },
            ],
          },
          { type: 'button', label: 'Open in SampCrew', url: '{{app_url}}', align: 'left' },
          { type: 'signature' },
        ],
      },
    }).catch(() => ({ html: '' }));
    out.push({ key: d.key, name: d.name, description: d.description, html: await inlineEmailImages(r.html) });
  }
  return out;
}
