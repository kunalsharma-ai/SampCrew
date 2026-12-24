import type { StudioAnalyticsView, StudioLogRow } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { AuditView, CompaniesView, ReportsView, SettingsView, TemplatesView, type ConsoleStudioCompany, type ConsoleStudioSettings, type ConsoleStudioTemplate } from './studio-view';

export const metadata: Metadata = { title: 'Email Studio' };

const TABS = [
  { key: 'settings', label: 'Global controls', cap: 'settings:manage' },
  { key: 'companies', label: 'Companies', cap: 'settings:manage' },
  { key: 'templates', label: 'Default templates', cap: 'settings:manage' },
  { key: 'reports', label: 'Delivery reports', cap: 'reports:read' },
  { key: 'audit', label: 'Audit', cap: 'reports:read' },
] as const;

/**
 * Console > Email Studio (23 December 2026, Kunal): switch Email Studio on or off for everyone or one company, decide
 * what the Super Workspace may hand to the HR and Employee Workspaces, set the default templates new companies start
 * from, and read delivery across every company.
 */
export default async function ConsoleEmailStudioPage({ searchParams }: { searchParams: Promise<{ tab?: string; tenantId?: string; status?: string; from?: string; to?: string; q?: string }> }) {
  const sp = await searchParams;
  const me = await load<Admin>('/platform/auth/me');
  const tabs = TABS.filter((t) => hasCap(me, t.cap));
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key;
  const query = new URLSearchParams(Object.entries({ tenantId: sp.tenantId, status: sp.status, from: sp.from, to: sp.to, q: sp.q }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <>
      <PageHeader title="Email Studio" description="Branded templates for every SampCrew email, controlled here for every company: who may change what, default designs, limits and delivery." />
      <nav className="mb-5 flex flex-wrap gap-1 border-b border-border" aria-label="Email Studio">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/email-studio?tab=${t.key}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.key ? 'border-accent font-medium text-accent' : 'border-transparent text-fg-muted hover:text-fg'}`}
            data-testid={`console-studio-tab-${t.key}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === 'settings' && <SettingsView data={await load<ConsoleStudioSettings>('/platform/email-studio/settings')} />}
      {tab === 'companies' && <CompaniesView rows={await load<ConsoleStudioCompany[]>('/platform/email-studio/companies')} />}
      {tab === 'templates' && <TemplatesView rows={await load<ConsoleStudioTemplate[]>('/platform/email-studio/templates')} />}
      {tab === 'reports' && (
        <ReportsView
          analytics={await load<StudioAnalyticsView>(`/platform/email-studio/analytics?${query}`)}
          logs={await load<{ rows: StudioLogRow[]; total: number }>(`/platform/email-studio/logs?limit=100&${query}`)}
          query={query}
          companies={hasCap(me, 'settings:manage') ? (await load<ConsoleStudioCompany[]>('/platform/email-studio/companies')).map((c) => ({ id: c.id, name: c.name })) : []}
          filters={{ tenantId: sp.tenantId ?? '', status: sp.status ?? '', from: sp.from ?? '', to: sp.to ?? '' }}
        />
      )}
      {tab === 'audit' && (
        <AuditView
          data={await load<{
            total: number;
            rows: { id: string; at: string; action: string; company: string | null; actor: string | null; resource: string | null; details: Record<string, unknown> | null }[];
          }>('/platform/email-studio/audit')}
        />
      )}
    </>
  );
}
