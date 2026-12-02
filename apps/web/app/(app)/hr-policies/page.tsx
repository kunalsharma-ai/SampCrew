import type {
  MyPolicies, PolicyAckRecordView, PolicyAckStatus, PolicyAdminRow, PolicyConcernView, PolicyDashboard, PolicyObservationView, PolicyRecordRow, PolicySalaryReviewView,
  PolicySettingsInput, PolicyTemplateView,
} from '@crew/contracts';
import { cn } from '@crew/ui';
import { BookOpenCheck, ClipboardList, FileClock, History, IndianRupee, LayoutDashboard, Library, MessageCircleQuestion, Plus, ScrollText, Settings2, ShieldCheck, Sparkles, Star } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import type { Department, Me } from '@/lib/types';
import { AckLogView, ConcernsView, DashboardView, ObservationsView, PolicyListView, RecordsView, SalaryReviewsView, SettingsView, TemplatesView } from './admin-views';
import { MyHistoryView, MyPoliciesView, type MyAckRow } from './my-policies';
import { Ring } from './policy-ui';

export const metadata: Metadata = { title: 'HR Policies' };

type Tab = 'mine' | 'history' | 'concerns' | 'observations' | 'dashboard' | 'policies' | 'templates' | 'records' | 'log' | 'salary' | 'settings';
const REPORT_KEYS = ['hrWorkspaceId', 'level', 'departmentId', 'designationId', 'employeeId', 'policyId', 'category', 'policyStatus', 'status', 'from', 'to', 'q', 'page'] as const;

/**
 * HR Policies & Compliance (1 December 2026, Kunal's spec). One page for every level: the policies that apply to the
 * person, to read, tick and acknowledge; and, for the Super Workspace (or an HR Workspace it handed parts to), the
 * compliance dashboard, the policy list and editor, the template library, reports and settings.
 */
export default async function HrPoliciesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [mine, me] = await Promise.all([load<MyPolicies>('/hr-policies/mine'), load<Me>('/me')]);
  const isSuper = mine.level === 'super';
  const payroll = isSuper || Boolean(me.permissions['payroll:configure']);
  const tabs: { key: Tab; label: string; icon: typeof ShieldCheck; show: boolean; count?: number }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: mine.can.reports },
    { key: 'mine', label: 'My policies', icon: BookOpenCheck, show: true, count: mine.pending },
    { key: 'policies', label: 'Policies', icon: ScrollText, show: mine.can.manage || mine.can.reports },
    { key: 'templates', label: 'Template library', icon: Library, show: mine.can.manage },
    { key: 'records', label: 'Who acknowledged', icon: ClipboardList, show: mine.can.reports },
    { key: 'log', label: 'Acknowledgment log', icon: FileClock, show: mine.can.reports },
    { key: 'concerns', label: 'Concerns', icon: MessageCircleQuestion, show: true },
    { key: 'observations', label: 'Appraisal observations', icon: Star, show: true },
    { key: 'salary', label: 'Salary reviews', icon: IndianRupee, show: payroll },
    { key: 'history', label: 'My acknowledgments', icon: History, show: true },
    { key: 'settings', label: 'Settings', icon: Settings2, show: isSuper },
  ];
  const visible = tabs.filter((t) => t.show);
  const requested = visible.find((t) => t.key === sp.tab)?.key;
  const tab: Tab = requested ?? (mine.can.reports && !mine.policies.length ? 'dashboard' : 'mine');

  const filters = Object.fromEntries(REPORT_KEYS.map((k) => [k, sp[k]]).filter(([, v]) => v)) as Record<string, string>;
  const qs = new URLSearchParams(filters).toString();
  const needsOptions = ['dashboard', 'records', 'log', 'policies'].includes(tab) && mine.can.reports;
  const [departments, designations, hrWorkspaces] = needsOptions
    ? await Promise.all([
      loadOptional<Department[]>('/org/departments'),
      loadOptional<{ id: string; name: string }[]>('/designations'),
      loadOptional<{ items: { id: string; name: string }[] }>('/hr-workspaces?status=active'),
    ])
    : [null, null, null];
  const flat: { id: string; name: string }[] = [];
  const walk = (list: Department[] | null | undefined) => { for (const d of list ?? []) { flat.push({ id: d.id, name: d.name }); walk(d.children); } };
  walk(departments);
  const options = { departments: flat, designations: designations ?? [], hrWorkspaces: hrWorkspaces?.items ?? [] };

  let body: React.ReactNode = null;
  if (tab === 'mine') body = <MyPoliciesView data={mine} />;
  else if (tab === 'history') body = <MyHistoryView rows={await load<MyAckRow[]>('/hr-policies/mine/history')} />;
  else if (tab === 'concerns') body = <ConcernsView rows={await load<PolicyConcernView[]>(`/hr-policies/concerns${sp.status ? `?status=${encodeURIComponent(sp.status)}` : ''}`)} canAnswer={mine.can.concerns} />;
  else if (tab === 'observations') {
    const [rows, map] = await Promise.all([
      load<PolicyObservationView[]>('/hr-policies/observations'),
      load<{ policies: { id: string; code: string; title: string; parameters: string[] }[]; people: { id: string; name: string; code: string | null }[]; canObserve: boolean }>('/hr-policies/appraisal'),
    ]);
    body = <ObservationsView rows={rows} map={map} myEmployeeId={me.employee?.id ?? null} />;
  } else if (tab === 'dashboard') body = <DashboardView data={await load<PolicyDashboard>(`/hr-policies/dashboard${qs ? `?${qs}` : ''}`)} options={options} filters={filters} canManage={mine.can.manage} isSuper={isSuper} />;
  else if (tab === 'policies') {
    const rows = await load<PolicyAdminRow[]>(`/hr-policies/policies${sp.category || sp.policyStatus || sp.q ? `?${new URLSearchParams(Object.entries({ category: sp.category, status: sp.policyStatus, q: sp.q }).filter(([, v]) => v) as [string, string][])}` : ''}`);
    body = <PolicyListView rows={rows} canManage={mine.can.manage} isSuper={isSuper} filters={filters} />;
  } else if (tab === 'templates') body = <TemplatesView rows={await load<PolicyTemplateView[]>('/hr-policies/templates')} />;
  else if (tab === 'records') {
    const data = await load<{ total: number; page: number; pageSize: number; rows: PolicyRecordRow[]; counts: Record<string, number> }>(`/hr-policies/records${qs ? `?${qs}` : ''}`);
    const policies = await load<PolicyAdminRow[]>('/hr-policies/policies');
    body = <RecordsView data={data} options={options} filters={filters} policies={policies.map((p) => ({ id: p.id, name: `${p.code} ${p.title}` }))} />;
  } else if (tab === 'log') {
    const data = await load<{ total: number; page: number; pageSize: number; rows: PolicyAckRecordView[] }>(`/hr-policies/acknowledgments${qs ? `?${qs}` : ''}`);
    body = <AckLogView data={data} options={options} filters={filters} />;
  } else if (tab === 'salary') body = <SalaryReviewsView rows={await load<PolicySalaryReviewView[]>('/hr-policies/salary-reviews')} />;
  else if (tab === 'settings') body = <SettingsView settings={await load<PolicySettingsInput & { rev: number; canEdit: boolean }>('/hr-policies/settings')} />;

  const total = mine.policies.filter((p) => p.ackRequired).length;
  const done = mine.counts.accepted;
  const percent = total ? Math.round((done / total) * 100) : 100;
  const counts: { key: PolicyAckStatus; label: string }[] = [
    { key: 'pending', label: 'Pending' }, { key: 'reack_required', label: 'Re-acknowledge' }, { key: 'accepted', label: 'Acknowledged' }, { key: 'disputed', label: 'Concern raised' },
  ];

  return (
    <div className="grid gap-5" data-testid="hr-policies">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-700 p-5 text-white shadow-pop sm:p-7" data-testid="hr-policies-hero">
        <span aria-hidden className="absolute -right-16 -top-20 size-64 rounded-full bg-white/15 blur-3xl" />
        <span aria-hidden className="absolute -bottom-24 left-1/3 size-56 rounded-full bg-fuchsia-400/30 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <span aria-hidden className="relative hidden size-20 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-white/40 to-white/5 shadow-[0_18px_35px_-12px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/40 backdrop-blur sm:inline-flex" style={{ transform: 'perspective(400px) rotateX(10deg) rotateY(-14deg)' }}>
            <span className="absolute inset-x-2 top-1 h-1/2 rounded-3xl bg-gradient-to-b from-white/50 to-transparent" />
            <ShieldCheck className="relative size-10 drop-shadow-[0_4px_6px_rgba(0,0,0,0.3)]" strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/80"><Sparkles className="size-3.5" /> HR Policies & Compliance</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{mine.pending ? `${mine.pending} ${mine.pending === 1 ? 'policy needs' : 'policies need'} your acknowledgment` : mine.policies.length ? 'You are up to date' : 'HR Policies'}</h1>
            <p className="mt-1 max-w-2xl text-sm text-white/85">
              {mine.can.manage ? 'Create, publish and track the company\'s policies, and read the ones that apply to you.' : 'Read the company policies that apply to you, tick them and submit one acknowledgment. Acknowledging is not agreement; raise a concern any time.'}
            </p>
            {mine.policies.length > 0 && <div className="mt-3 flex flex-wrap gap-2">
              {counts.map((c) => (
                <span key={c.key} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-white/25" data-testid={`hero-${c.key}`}>
                  <span className="tabular">{mine.counts[c.key]}</span> {c.label}
                </span>
              ))}
            </div>}
          </div>
          {mine.policies.length > 0 && <Ring percent={percent} light label="my policies" />}
        </div>
      </section>

      <nav aria-label="HR Policies sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" data-testid="hr-policies-tabs">
        {visible.map((t) => (
          <Link key={t.key} href={`/hr-policies?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined} data-testid={`tab-${t.key}`}
            className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors',
              t.key === tab ? 'border-transparent bg-fg text-bg shadow-card' : 'border-border bg-surface text-fg-muted hover:border-border-strong hover:text-fg')}>
            <t.icon className="size-4" /> {t.label}
            {t.count ? <span className={cn('rounded-full px-1.5 text-[0.6875rem] font-bold tabular', t.key === tab ? 'bg-bg/20' : 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200')}>{t.count}</span> : null}
          </Link>
        ))}
        {mine.can.manage && (
          <Link href="/hr-policies/manage/new" className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-1.5 text-[0.8125rem] font-semibold text-white shadow-card hover:opacity-95" data-testid="new-policy">
            <Plus className="size-4" /> New policy
          </Link>
        )}
      </nav>

      {body}
    </div>
  );
}
