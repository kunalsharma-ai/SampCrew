'use client';
import {
  ESTABLISHMENT_LABEL, ESTABLISHMENT_TYPES, INDIAN_STATES, POLICY_ACK_STATUSES, POLICY_ACK_STATUS_INFO, POLICY_CATEGORIES, POLICY_CATEGORY_INFO,
  POLICY_COMPLIANCE_RATINGS, POLICY_CONCERN_KIND_LABEL, POLICY_LEVELS, POLICY_LEVEL_LABEL, POLICY_STATUSES, POLICY_SUBJECT_LABEL, POLICY_TEMPLATE_DISCLAIMER, appraisalParameterLabel,
  salaryAreaLabel, versionLabel,
  type PolicyAckRecordView, type PolicyAdminRow, type PolicyAppraisalParameter, type PolicyConcernView, type PolicyDashboard, type PolicyObservationView, type PolicyRecordRow,
  type PolicySalaryReviewView, type PolicySettingsInput, type PolicyTemplateView,
} from '@crew/contracts';
import { Alert, Button, Dialog, EmptyState, Field, Input, Switch, Textarea, cn } from '@crew/ui';
import {
  AlertTriangle, BadgeCheck, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Copy, Download, Eye, EyeOff, FileSpreadsheet, FileText, Filter, Gavel, Hourglass, Library, MessageCircleQuestion,
  Pencil, RotateCcw, Archive, Scale, ScrollText, Search, Star, Trash2, TrendingUp, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import Link from '@/components/app-link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import {
  commentObservationAction, deletePolicyAction, duplicatePolicyAction, fromTemplateAction, observeAction, policyStatusAction, quickPolicyAction, replyConcernAction, salaryReviewDoneAction,
  saveSettingsAction,
} from './actions';
import { AckChip, Bar, CategoryTile, Chip, Ring, Tile3D, fmtDay, fmtSeconds, fmtTime } from './policy-ui';

type Named = { id: string; name: string };
export interface ReportOptions { departments: Named[]; designations: Named[]; hrWorkspaces: Named[] }
type Result = { ok: boolean; message?: string; code?: string };

const selectClass = 'h-9 rounded-md border border-border bg-surface px-2 text-[0.8125rem] text-fg';

function useNotice() {
  const router = useRouter();
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const done = (r: Result) => { setNotice(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message ?? 'Something went wrong.' }); if (r.ok) router.refresh(); return r.ok; };
  const view = notice ? <Alert tone={notice.tone} data-testid="policy-notice">{notice.text}</Alert> : null;
  return { done, view };
}

/** Filters kept in the address (so a report link can be shared), with the Excel and PDF downloads using the same filters. */
function FilterBar({ options, filters, fields, download = true, policies }: { options: ReportOptions; filters: Record<string, string>; fields: string[]; download?: boolean; policies?: Named[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(filters.q ?? '');
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    n.delete('page');
    router.push(`${path}?${n}`);
  };
  const dl = (format: 'xlsx' | 'pdf') => {
    const n = new URLSearchParams(filters);
    n.delete('page');
    n.set('format', format);
    return `/policy-report?${n}`;
  };
  const sel = (k: string, label: string, list: Named[]) => fields.includes(k) && (
    <select aria-label={label} value={filters[k] ?? ''} onChange={(e) => set(k, e.target.value)} className={selectClass} data-testid={`filter-${k}`}>
      <option value="">{label}: all</option>
      {list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface p-3 shadow-card" data-testid="policy-filters">
      <Filter className="size-4 text-fg-muted" aria-hidden />
      {fields.includes('q') && (
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim()); }} className="relative">
          <Search className="pointer-events-none absolute left-2 top-2.5 size-4 text-fg-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, code or policy" className="h-9 w-48 pl-8 text-[0.8125rem]" aria-label="Search" />
        </form>
      )}
      {sel('hrWorkspaceId', 'HR Workspace', options.hrWorkspaces)}
      {sel('level', 'Workspace', POLICY_LEVELS.map((l) => ({ id: l, name: POLICY_LEVEL_LABEL[l] })))}
      {sel('departmentId', 'Department', options.departments)}
      {sel('designationId', 'Designation', options.designations)}
      {policies && sel('policyId', 'Policy', policies)}
      {sel('category', 'Category', POLICY_CATEGORIES.map((c) => ({ id: c, name: POLICY_CATEGORY_INFO[c].short })))}
      {sel('policyStatus', 'Policy status', POLICY_STATUSES.map((s) => ({ id: s, name: s[0]!.toUpperCase() + s.slice(1) })))}
      {sel('status', 'Acknowledgment', POLICY_ACK_STATUSES.map((s) => ({ id: s, name: POLICY_ACK_STATUS_INFO[s].label })))}
      {fields.includes('from') && <Input type="date" aria-label="Acknowledged from" value={filters.from ?? ''} onChange={(e) => set('from', e.target.value)} className="h-9 w-36 text-[0.8125rem]" />}
      {fields.includes('to') && <Input type="date" aria-label="Acknowledged to" value={filters.to ?? ''} onChange={(e) => set('to', e.target.value)} className="h-9 w-36 text-[0.8125rem]" />}
      {Object.keys(filters).some((k) => k !== 'page') && <Button variant="ghost" size="sm" onClick={() => router.push(`${path}?tab=${sp.get('tab') ?? ''}`)}>Clear</Button>}
      {download && (
        <span className="ml-auto flex gap-2">
          <a href={dl('xlsx')} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-[0.8125rem] font-semibold text-white shadow-card hover:bg-emerald-700" data-testid="download-xlsx"><FileSpreadsheet className="size-4" /> Excel</a>
          <a href={dl('pdf')} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-rose-600 px-3 text-[0.8125rem] font-semibold text-white shadow-card hover:bg-rose-700" data-testid="download-pdf"><FileText className="size-4" /> PDF</a>
        </span>
      )}
    </div>
  );
}

function Pager({ total, page, pageSize }: { total: number; page: number; pageSize: number }) {
  const sp = useSearchParams();
  const path = usePathname();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="text-xs text-fg-muted">{total} {total === 1 ? 'row' : 'rows'}</p>;
  const href = (p: number) => { const n = new URLSearchParams(sp.toString()); n.set('page', String(p)); return `${path}?${n}`; };
  return (
    <div className="flex items-center gap-2 text-xs text-fg-muted">
      <span>{total} rows · page {page} of {pages}</span>
      {page > 1 && <Link href={href(page - 1)} className="rounded-md border border-border px-2 py-1 hover:bg-bg-subtle">Previous</Link>}
      {page < pages && <Link href={href(page + 1)} className="rounded-md border border-border px-2 py-1 hover:bg-bg-subtle">Next</Link>}
    </div>
  );
}

function Kpi({ icon, tone, label, value, hint, testId }: { icon: LucideIcon; tone: string; label: string; value: React.ReactNode; hint?: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card transition-transform hover:-translate-y-0.5" data-testid={testId}>
      <Tile3D icon={icon} tone={tone} />
      <div className="min-w-0">
        <div className="text-2xl font-bold leading-tight text-fg tabular">{value}</div>
        <div className="text-xs font-medium text-fg-muted">{label}</div>
        {hint && <div className="text-[0.6875rem] text-fg-subtle">{hint}</div>}
      </div>
    </div>
  );
}

function Panel({ title, icon: Icon, children, action, className, testId }: { title: string; icon?: LucideIcon; children: React.ReactNode; action?: React.ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn('rounded-2xl border border-border bg-surface p-4 shadow-card', className)} data-testid={testId}>
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-fg">{Icon && <Icon className="size-4 text-accent" />}{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

// =====================================================================================================================
// Dashboard

export function DashboardView({ data, options, filters, canManage, isSuper }: { data: PolicyDashboard; options: ReportOptions; filters: Record<string, string>; canManage: boolean; isSuper: boolean }) {
  const t = data.totals;
  const open = t.pending + t.reack + t.expired;
  const maxTrend = Math.max(1, ...data.trend.map((d) => d.count));
  return (
    <div className="grid gap-4" data-testid="policy-dashboard">
      <FilterBar options={options} filters={filters} fields={['hrWorkspaceId', 'level', 'departmentId', 'designationId', 'category']} />
      {data.scope === 'hr_workspaces' && <Alert tone="info">You see the people your HR Workspace looks after. The Super Workspace sees the whole company.</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
        <section className="relative flex items-center gap-5 overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-5 text-white shadow-pop">
          <span aria-hidden className="absolute -right-10 -top-10 size-40 rounded-full bg-white/20 blur-2xl" />
          <Ring percent={t.percent} light size={128} label="compliance" />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/80">Company compliance</p>
            <p className="mt-1 text-3xl font-bold tabular" data-testid="dash-people-done">{t.peopleDone}<span className="text-lg text-white/70">/{t.people}</span></p>
            <p className="text-sm text-white/85">people have acknowledged everything</p>
          </div>
        </section>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Kpi icon={ScrollText} tone="sky" label="Published policies" value={t.published} hint={`${t.drafts} drafts · ${t.archived} archived`} testId="kpi-published" />
          <Kpi icon={Users} tone="violet" label="Assignments" value={t.assignments} hint="person × policy needing acknowledgment" />
          <Kpi icon={BadgeCheck} tone="emerald" label="Acknowledged" value={t.accepted} testId="kpi-accepted" />
          <Kpi icon={Hourglass} tone="amber" label="Pending" value={open} hint={`${t.reack} re-acknowledge · ${t.expired} past deadline`} testId="kpi-pending" />
          <Kpi icon={MessageCircleQuestion} tone="rose" label="Concerns raised" value={t.disputed} hint={`${t.openConcerns} open`} testId="kpi-disputed" />
          <Kpi icon={Wallet} tone="slate" label="Salary reviews open" value={t.salaryReviews} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="dash-categories">
        {data.byCategory.map((c) => (
          <Link key={c.category} href={`/hr-policies?tab=records&category=${c.category}`} className="group rounded-2xl border border-border bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-pop">
            <div className="flex items-center gap-3"><CategoryTile category={c.category} /><div className="min-w-0"><p className="truncate text-[0.8125rem] font-semibold text-fg">{POLICY_CATEGORY_INFO[c.category].short}</p><p className="text-xs text-fg-muted">{c.policies} {c.policies === 1 ? 'policy' : 'policies'}</p></div></div>
            <div className="mt-3 flex items-center justify-between text-xs"><span className="font-semibold text-fg tabular">{c.percent}%</span><span className="text-fg-muted">{c.open} open</span></div>
            <div className="mt-1.5"><Bar percent={c.percent} /></div>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="By department" icon={Users} testId="dash-departments">
          {data.byDepartment.length ? (
            <ul className="grid gap-2.5">
              {data.byDepartment.slice(0, 12).map((d) => (
                <li key={d.id ?? 'none'} className="grid grid-cols-[minmax(0,1fr)_7rem_3rem] items-center gap-3 text-[0.8125rem]">
                  <span className="truncate text-fg">{d.name}</span><Bar percent={d.percent} /><span className="text-right font-semibold tabular text-fg">{d.percent}%</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-fg-muted">No assignments yet.</p>}
        </Panel>
        <Panel title="Acknowledgments, last 30 days" icon={TrendingUp}>
          <div className="flex h-36 items-end gap-1" role="img" aria-label="Acknowledgments per day">
            {data.trend.map((d) => (
              <span key={d.day} title={`${fmtDay(d.day)}: ${d.count}`} className="flex-1 rounded-t-md bg-gradient-to-t from-emerald-500 to-teal-300 dark:from-emerald-600 dark:to-teal-400" style={{ height: `${Math.max(3, (d.count / maxTrend) * 100)}%`, opacity: d.count ? 1 : 0.25 }} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[0.6875rem] text-fg-subtle"><span>{fmtDay(data.trend[0]?.day)}</span><span>{fmtDay(data.trend[data.trend.length - 1]?.day)}</span></div>
        </Panel>
      </div>

      {data.byHrWorkspace.length > 0 && (
        <Panel title="By HR Workspace" icon={Users}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.byHrWorkspace.map((h) => (
              <div key={h.id} className="flex items-center gap-3 rounded-xl bg-bg-subtle/60 p-3"><Ring percent={h.percent} size={52} /><div className="min-w-0"><p className="truncate text-[0.8125rem] font-semibold text-fg">{h.name}</p><p className="text-xs text-fg-muted">{h.accepted} done · {h.open} open</p></div></div>
            ))}
          </div>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Deadlines coming up" icon={CalendarClock}>
          {data.deadlines.length ? <ul className="grid gap-2">{data.deadlines.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 text-[0.8125rem]"><Link href={`/hr-policies?tab=records&policyId=${d.id}`} className="truncate text-fg hover:text-accent">{d.code} · {d.title}</Link><Chip tone={d.open ? 'amber' : 'emerald'}>{fmtDay(d.deadline)} · {d.open} open</Chip></li>
          ))}</ul> : <p className="text-sm text-fg-muted">No deadlines set.</p>}
        </Panel>
        <Panel title="Reviews due" icon={Gavel}>
          {data.reviewsDue.length ? <ul className="grid gap-2">{data.reviewsDue.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 text-[0.8125rem]">{canManage ? <Link href={`/hr-policies/manage/${d.id}`} className="truncate text-fg hover:text-accent">{d.code} · {d.title}</Link> : <span className="truncate">{d.code} · {d.title}</span>}<Chip tone="sky">{fmtDay(d.reviewOn)}</Chip></li>
          ))}</ul> : <p className="text-sm text-fg-muted">No reviews due in the next 60 days.</p>}
        </Panel>
        <Panel title="Latest acknowledgments" icon={CheckCircle2}>
          {data.recent.length ? <ul className="grid gap-2">{data.recent.slice(0, 8).map((r, i) => (
            <li key={i} className="text-[0.8125rem]"><span className="font-medium text-fg">{r.name}</span> <span className="text-fg-muted">· {r.policy} v{versionLabel(r.version)} · {fmtTime(r.at)}</span></li>
          ))}</ul> : <p className="text-sm text-fg-muted">None yet.</p>}
        </Panel>
      </div>

      <Panel title="Policies" icon={ScrollText} action={<Link href="/hr-policies?tab=policies" className="text-xs font-semibold text-accent">All policies</Link>}>
        <PolicyTable rows={data.policies.slice(0, 12)} canManage={canManage} isSuper={isSuper} compact />
      </Panel>
    </div>
  );
}

// =====================================================================================================================
// Policies

function PolicyTable({ rows, canManage, isSuper, compact }: { rows: PolicyAdminRow[]; canManage: boolean; isSuper: boolean; compact?: boolean }) {
  const { done, view } = useNotice();
  const withPassword = useDeleteRetry();
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!rows.length) return <EmptyState icon={<ScrollText className="size-6" />} title="No policies yet" description={canManage ? 'Start from the template library or write a new policy.' : undefined} />;
  return (
    <div className="grid gap-3">
      {view}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[0.8125rem]" data-testid="policy-table">
          <thead><tr className="border-b border-border text-left text-xs text-fg-muted"><th className="py-2 pr-3 font-medium">Policy</th><th className="px-3 font-medium">Status</th><th className="px-3 font-medium">Applies to</th><th className="px-3 font-medium">Acknowledged</th>{!compact && <th className="px-3 font-medium">Dates</th>}<th className="pl-3 text-right font-medium">Actions</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => (
              <tr key={p.id} data-testid={`row-${p.code}`} className="align-top hover:bg-bg-subtle/50">
                <td className="py-3 pr-3">
                  <div className="flex items-start gap-2.5">
                    <CategoryTile category={p.category} size="sm" />
                    <div className="min-w-0">
                      <p className="font-mono text-[0.6875rem] text-fg-muted">{p.code} · v{versionLabel(Math.max(p.version, 1))}{p.unpublishedChanges && p.version > 0 ? ' · unpublished changes' : ''}</p>
                      {canManage ? <Link href={`/hr-policies/manage/${p.id}`} className="font-semibold text-fg hover:text-accent">{p.title}</Link> : <span className="font-semibold text-fg">{p.title}</span>}
                      <p className="text-xs text-fg-muted">{POLICY_SUBJECT_LABEL[p.subject]} · {p.clauseCount} clauses</p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    <Chip tone={p.status === 'published' ? 'emerald' : p.status === 'draft' ? 'amber' : 'slate'}>{p.status[0]!.toUpperCase() + p.status.slice(1)}</Chip>
                    {p.reviewState === 'in_review' && <Chip tone="sky">In review</Chip>}
                    {p.reviewState === 'changes_requested' && <Chip tone="rose">Changes asked</Chip>}
                    {!p.visible && <Chip tone="slate">Hidden</Chip>}
                    <Chip tone={p.priority === 'mandatory' ? 'violet' : 'slate'}>{p.priority === 'mandatory' ? 'Mandatory' : 'Optional'}</Chip>
                  </div>
                </td>
                <td className="max-w-[14rem] px-3 py-3 text-xs text-fg-muted">{p.audience}</td>
                <td className="w-40 px-3 py-3">
                  {p.status === 'published' && p.ackRequired ? (
                    <Link href={`/hr-policies?tab=records&policyId=${p.id}`} className="block">
                      <div className="flex justify-between text-xs"><span className="font-semibold text-fg tabular">{p.stats.percent}%</span><span className="text-fg-muted tabular">{p.stats.accepted}/{p.stats.assigned}</span></div>
                      <div className="mt-1"><Bar percent={p.stats.percent} /></div>
                      {(p.stats.pending + p.stats.reack + p.stats.expired + p.stats.disputed) > 0 && <p className="mt-1 text-[0.6875rem] text-fg-muted">{p.stats.pending + p.stats.reack + p.stats.expired} open · {p.stats.disputed} concerns</p>}
                    </Link>
                  ) : <span className="text-xs text-fg-subtle">{p.ackRequired ? 'Not published' : 'For information'}</span>}
                </td>
                {!compact && <td className="px-3 py-3 text-xs text-fg-muted">{p.effectiveFrom && <div>From {fmtDay(p.effectiveFrom)}</div>}{p.reviewOn && <div>Review {fmtDay(p.reviewOn)}</div>}{p.expiresOn && <div>Expires {fmtDay(p.expiresOn)}</div>}{p.ackDeadline && <div>Deadline {fmtDay(p.ackDeadline)}</div>}</td>}
                <td className="py-3 pl-3">
                  {canManage && (
                    <div className="flex justify-end gap-1">
                      <Link href={`/hr-policies/manage/${p.id}`} aria-label={`Edit ${p.title}`} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"><Pencil className="size-4" /></Link>
                      <button type="button" disabled={pending} aria-label={p.visible ? `Hide ${p.title}` : `Show ${p.title}`} title={p.visible ? 'Hide from HR and Employee Workspaces' : 'Show again'} data-testid={`visible-${p.code}`}
                        onClick={() => start(async () => { done(await quickPolicyAction(p.id, { visible: !p.visible })); })} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg">
                        {p.visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                      </button>
                      <button type="button" disabled={pending} aria-label={`Copy ${p.title}`} title="Copy into a new draft" onClick={() => start(async () => { const r = await duplicatePolicyAction(p.id); if (done(r) && r.ok && r.data) router.push(`/hr-policies/manage/${r.data.id}`); })} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"><Copy className="size-4" /></button>
                      {isSuper && p.status !== 'archived' && <button type="button" disabled={pending} aria-label={`Archive ${p.title}`} title="Archive" onClick={() => start(async () => { done(await policyStatusAction(p.id, 'archive')); })} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"><Archive className="size-4" /></button>}
                      {isSuper && p.status === 'archived' && <button type="button" disabled={pending} aria-label={`Restore ${p.title}`} title="Restore as a draft" onClick={() => start(async () => { done(await policyStatusAction(p.id, 'restore')); })} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"><RotateCcw className="size-4" /></button>}
                      {(isSuper || p.status === 'draft') && <button type="button" disabled={pending} aria-label={`Delete ${p.title}`} title="Delete (history stays)" data-testid={`delete-${p.code}`} onClick={() => start(async () => { done(await withPassword(() => deletePolicyAction(p.id), p.title)); })} className="rounded-md p-1.5 text-fg-muted hover:bg-danger-subtle hover:text-danger"><Trash2 className="size-4" /></button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PolicyListView({ rows, canManage, isSuper, filters }: { rows: PolicyAdminRow[]; canManage: boolean; isSuper: boolean; filters: Record<string, string> }) {
  return (
    <div className="grid gap-4" data-testid="policy-list">
      <FilterBar options={{ departments: [], designations: [], hrWorkspaces: [] }} filters={filters} fields={['q', 'category', 'policyStatus']} download={false} />
      <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
        <PolicyTable rows={rows} canManage={canManage} isSuper={isSuper} />
      </section>
    </div>
  );
}

// =====================================================================================================================
// Template library

export function TemplatesView({ rows }: { rows: PolicyTemplateView[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const [open, setOpen] = useState<string | null>(null);
  const [use, setUse] = useState<PolicyTemplateView | null>(null);
  const [states, setStates] = useState<string[]>(['IN']);
  const [est, setEst] = useState<string>('any');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = rows.filter((t) => (!cat || t.category === cat) && (!q || `${t.title} ${t.description} ${t.legalReference ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const counts = useMemo(() => Object.fromEntries(POLICY_CATEGORIES.map((c) => [c, rows.filter((r) => r.category === c).length])), [rows]);
  return (
    <div className="grid gap-4" data-testid="policy-templates">
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-50 to-orange-50 p-4 shadow-card dark:from-amber-500/10 dark:to-orange-500/10">
        <Tile3D icon={Library} tone="amber" size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-fg">Indian HR policy library · {rows.length} templates</h2>
          <p className="text-[0.8125rem] text-fg-muted">{POLICY_TEMPLATE_DISCLAIMER} Library last updated {fmtDay(rows[0]?.libraryUpdatedOn)}.</p>
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative"><Search className="pointer-events-none absolute left-2 top-2.5 size-4 text-fg-subtle" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates or laws" className="h-9 w-60 pl-8 text-[0.8125rem]" aria-label="Search templates" /></div>
        <button type="button" onClick={() => setCat('')} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium', !cat ? 'border-transparent bg-fg text-bg' : 'border-border text-fg-muted')}>All ({rows.length})</button>
        {POLICY_CATEGORIES.filter((c) => counts[c]).map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium', cat === c ? 'border-transparent bg-fg text-bg' : 'border-border text-fg-muted')}>{POLICY_CATEGORY_INFO[c].short} ({counts[c]})</button>
        ))}
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((t) => (
          <li key={t.key} className="flex flex-col rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid={`template-${t.key}`}>
            <div className="flex items-start gap-3">
              <CategoryTile category={t.category} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-fg">{t.title}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {t.statutory && <Chip tone="amber"><Scale className="size-3" />Statutory</Chip>}
                  <Chip tone={t.recommended === 'mandatory' ? 'violet' : 'slate'}>{t.recommended === 'mandatory' ? 'Mandatory' : 'Optional'}</Chip>
                  {t.stateConfigurable && <Chip tone="sky">State rules</Chip>}
                  {t.salaryAreas.length > 0 && <Chip tone="emerald"><Wallet className="size-3" />Salary</Chip>}
                </div>
              </div>
            </div>
            <p className="mt-2 line-clamp-3 text-[0.8125rem] text-fg-muted">{t.description}</p>
            {t.legalReference && <p className="mt-2 flex gap-1.5 text-xs text-fg-muted"><Gavel className="mt-0.5 size-3.5 shrink-0" />{t.legalReference}</p>}
            <p className="mt-1 text-xs text-fg-subtle">Applies to: {t.appliesTo}</p>
            <button type="button" onClick={() => setOpen(open === t.key ? null : t.key)} className="mt-2 inline-flex items-center gap-1 self-start text-xs font-semibold text-accent">
              {open === t.key ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}{t.clauses.length} clauses
            </button>
            {open === t.key && <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-xs text-fg-muted">{t.clauses.map((c, i) => <li key={i}><span className="font-semibold text-fg">{c.title}.</span> {c.body}</li>)}</ol>}
            <div className="mt-auto flex items-center justify-between gap-2 pt-3">
              {t.usedBy ? <Link href={`/hr-policies/manage/${t.usedBy.id}`} className="text-xs font-medium text-emerald-700 dark:text-emerald-300">In use: {t.usedBy.code} ({t.usedBy.status})</Link> : <span />}
              <Button size="sm" onClick={() => { setUse(t); setError(null); setStates(['IN']); setEst('any'); }} data-testid={`use-${t.key}`}>Use template</Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={Boolean(use)} onClose={() => setUse(null)} title={`Use "${use?.title ?? ''}"`} description="A draft is created for you to review and adjust before publishing." size="lg"
        footer={<><Button variant="ghost" onClick={() => setUse(null)}>Cancel</Button><Button loading={pending} data-testid="create-from-template" onClick={() => start(async () => {
          const r = await fromTemplateAction(use!.key, states, est);
          if (!r.ok) { setError(r.message ?? 'Something went wrong'); return; }
          router.push(`/hr-policies/manage/${r.data!.id}`);
        })}>Create draft</Button></>}>
        <div className="grid gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Alert tone="warning">{POLICY_TEMPLATE_DISCLAIMER}</Alert>
          <Field label="Establishment type">
            {(f) => <select {...f} value={est} onChange={(e) => setEst(e.target.value)} className={selectClass}>{ESTABLISHMENT_TYPES.map((x) => <option key={x} value={x}>{ESTABLISHMENT_LABEL[x]}</option>)}</select>}
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-fg">States it applies in</legend>
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              {INDIAN_STATES.map(([code, name]) => {
                const on = states.includes(code);
                return (
                  <button key={code} type="button" aria-pressed={on} onClick={() => setStates((s) => code === 'IN' ? ['IN'] : on ? (s.filter((x) => x !== code).length ? s.filter((x) => x !== code) : ['IN']) : [...s.filter((x) => x !== 'IN'), code])}
                    className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:text-fg')}>{name}</button>
                );
              })}
            </div>
          </fieldset>
        </div>
      </Dialog>
    </div>
  );
}

// =====================================================================================================================
// Reports

export function RecordsView({ data, options, filters, policies }: { data: { total: number; page: number; pageSize: number; rows: PolicyRecordRow[]; counts: Record<string, number> }; options: ReportOptions; filters: Record<string, string>; policies: Named[] }) {
  const sp = useSearchParams();
  const path = usePathname();
  const statusHref = (s: string) => { const n = new URLSearchParams(sp.toString()); if (filters.status === s) n.delete('status'); else n.set('status', s); n.delete('page'); return `${path}?${n}`; };
  return (
    <div className="grid gap-4" data-testid="policy-records">
      <FilterBar options={options} filters={filters} fields={['q', 'hrWorkspaceId', 'level', 'departmentId', 'designationId', 'category', 'status']} policies={policies} />
      <div className="flex flex-wrap gap-2">
        {POLICY_ACK_STATUSES.filter((s) => s !== 'not_required').map((s) => (
          <Link key={s} href={statusHref(s)} className={cn('rounded-full transition-transform hover:-translate-y-0.5', filters.status === s && 'ring-2 ring-accent ring-offset-2 ring-offset-bg')} data-testid={`count-${s}`}>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface py-0.5 pl-0.5 pr-2.5 shadow-card"><AckChip status={s} className="px-2.5 py-1 text-xs" /><span className="text-sm font-bold tabular text-fg">{data.counts[s === 'reack_required' ? 'reack' : s] ?? 0}</span></span>
          </Link>
        ))}
      </div>
      <section className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
        <table className="w-full min-w-[960px] text-[0.8125rem]">
          <thead><tr className="border-b border-border bg-bg-subtle/50 text-left text-xs text-fg-muted">{['Person', 'Workspace', 'Department', 'Policy', 'Version', 'Status', 'Acknowledged', 'Open for', 'IP / device'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {data.rows.map((r) => (
              <tr key={`${r.membershipId}:${r.policyId}`} className="hover:bg-bg-subtle/50">
                <td className="px-3 py-2.5"><p className="font-medium text-fg">{r.name}</p><p className="text-xs text-fg-muted">{r.code ?? ''}{r.designation ? ` · ${r.designation}` : ''}</p></td>
                <td className="px-3 py-2.5 text-xs text-fg-muted">{POLICY_LEVEL_LABEL[r.level]}{r.hrWorkspace ? <><br />{r.hrWorkspace}</> : null}</td>
                <td className="px-3 py-2.5 text-xs text-fg-muted">{r.department ?? ''}</td>
                <td className="px-3 py-2.5"><p className="font-mono text-[0.6875rem] text-fg-muted">{r.policyCode}</p><p className="text-fg">{r.policyTitle}</p></td>
                <td className="px-3 py-2.5 text-xs tabular">v{versionLabel(r.version)}{r.ackVersion && r.ackVersion !== r.version ? <span className="text-fg-muted"> (ack v{versionLabel(r.ackVersion)})</span> : null}</td>
                <td className="px-3 py-2.5"><AckChip status={r.status} />{r.deadline && r.status !== 'accepted' ? <p className="mt-1 text-[0.6875rem] text-fg-muted">by {fmtDay(r.deadline)}</p> : null}</td>
                <td className="px-3 py-2.5 text-xs text-fg-muted">{fmtTime(r.ackAt)}</td>
                <td className="px-3 py-2.5 text-xs text-fg-muted tabular">{fmtSeconds(r.seconds)}</td>
                <td className="max-w-[12rem] truncate px-3 py-2.5 text-xs text-fg-muted" title={r.device ?? ''}>{r.ip ?? ''}{r.device ? ` · ${r.device}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.rows.length && <p className="p-6 text-center text-sm text-fg-muted">Nobody matches these filters.</p>}
      </section>
      <Pager total={data.total} page={data.page} pageSize={data.pageSize} />
      <p className="text-xs text-fg-muted">The time a policy was open is measured by the server while the page is on screen. It shows the policy was available to read; it is not proof that it was read.</p>
    </div>
  );
}

export function AckLogView({ data, options, filters }: { data: { total: number; page: number; pageSize: number; rows: PolicyAckRecordView[] }; options: ReportOptions; filters: Record<string, string> }) {
  return (
    <div className="grid gap-4" data-testid="policy-ack-log">
      <FilterBar options={options} filters={filters} fields={['q', 'hrWorkspaceId', 'level', 'departmentId', 'designationId', 'category', 'from', 'to']} />
      <section className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
        <table className="w-full min-w-[960px] text-[0.8125rem]">
          <thead><tr className="border-b border-border bg-bg-subtle/50 text-left text-xs text-fg-muted">{['Server time', 'Person', 'Workspace', 'Policy', 'Version', 'Clauses', 'Open for', 'IP / device', 'Receipt'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border">
            {data.rows.map((r) => (
              <tr key={r.id} className="hover:bg-bg-subtle/50">
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-fg-muted">{fmtTime(r.at)}</td>
                <td className="px-3 py-2.5"><p className="font-medium text-fg">{r.name}</p><p className="text-xs text-fg-muted">{r.code ?? ''}{r.department ? ` · ${r.department}` : ''}</p></td>
                <td className="px-3 py-2.5 text-xs text-fg-muted">{POLICY_LEVEL_LABEL[r.level]}{r.hrWorkspace ? ` · ${r.hrWorkspace}` : ''}</td>
                <td className="px-3 py-2.5"><span className="font-mono text-[0.6875rem] text-fg-muted">{r.policyCode}</span> {r.policyTitle}</td>
                <td className="px-3 py-2.5 text-xs">v{versionLabel(r.version)}</td>
                <td className="px-3 py-2.5 text-xs text-fg-muted" title={r.clauseCodes.join(', ')}>{r.clauseCodes.length}{r.selectAll ? ' · Select all' : ''}</td>
                <td className="px-3 py-2.5 text-xs text-fg-muted tabular">{fmtSeconds(r.seconds)}</td>
                <td className="max-w-[12rem] truncate px-3 py-2.5 text-xs text-fg-muted" title={r.device ?? ''}>{r.ip ?? '—'}{r.device ? ` · ${r.device}` : ''}</td>
                <td className="px-3 py-2.5 font-mono text-[0.6875rem] text-fg-muted">{r.receipt}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.rows.length && <p className="p-6 text-center text-sm text-fg-muted">No acknowledgments match these filters.</p>}
      </section>
      <Pager total={data.total} page={data.page} pageSize={data.pageSize} />
      <p className="text-xs text-fg-muted">Every row is a separate record that cannot be changed or removed, linked to the signed-in account that submitted it.</p>
    </div>
  );
}

// =====================================================================================================================
// Concerns

export function ConcernsView({ rows, canAnswer }: { rows: PolicyConcernView[]; canAnswer: boolean }) {
  const { done, view } = useNotice();
  const [reply, setReply] = useState<PolicyConcernView | null>(null);
  const [text, setText] = useState('');
  const [pending, start] = useTransition();
  const sp = useSearchParams();
  const status = sp.get('status') ?? '';
  return (
    <div className="grid gap-4" data-testid="policy-concerns">
      {view}
      <div className="flex flex-wrap gap-2">
        {[['', 'All'], ['open', 'Open'], ['answered', 'Answered'], ['closed', 'Closed']].map(([k, l]) => (
          <Link key={k} href={`/hr-policies?tab=concerns${k ? `&status=${k}` : ''}`} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium', status === k ? 'border-transparent bg-fg text-bg' : 'border-border text-fg-muted')}>{l}</Link>
        ))}
      </div>
      {!rows.length ? <EmptyState icon={<MessageCircleQuestion className="size-6" />} title="No concerns" description="Concerns and questions about a policy appear here with HR's reply." /> : (
        <ul className="grid gap-3">
          {rows.map((c) => (
            <li key={c.id} className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid={`concern-row-${c.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={c.status === 'open' ? 'rose' : c.status === 'answered' ? 'emerald' : 'slate'}>{c.status[0]!.toUpperCase() + c.status.slice(1)}</Chip>
                <Chip tone="violet">{POLICY_CONCERN_KIND_LABEL[c.kind]}</Chip>
                <span className="font-mono text-xs text-fg-muted">{c.policyCode} v{versionLabel(c.version)}{c.clauseCode ? ` · ${c.clauseCode}` : ''}</span>
                <span className="ml-auto text-xs text-fg-muted">{fmtTime(c.createdAt)}</span>
              </div>
              <p className="mt-1.5 font-semibold text-fg">{c.policyTitle}</p>
              {c.person && <p className="text-xs text-fg-muted">From {c.person.name}{c.person.code ? ` (${c.person.code})` : ''}{c.person.department ? ` · ${c.person.department}` : ''}</p>}
              <p className="mt-2 whitespace-pre-line rounded-xl bg-bg-subtle/60 p-3 text-[0.8125rem] text-fg">{c.message}</p>
              {c.response && <div className="mt-2 rounded-xl border-l-4 border-emerald-500 bg-emerald-50/60 p-3 text-[0.8125rem] text-fg dark:bg-emerald-500/10"><p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">Reply from {c.respondedBy ?? 'HR'} · {fmtTime(c.respondedAt)}</p><p className="mt-1 whitespace-pre-line">{c.response}</p></div>}
              {canAnswer && c.status !== 'closed' && c.person && <div className="mt-3"><Button size="sm" variant="secondary" onClick={() => { setReply(c); setText(c.response ?? ''); }} data-testid={`reply-${c.id}`}>Reply</Button></div>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={Boolean(reply)} onClose={() => setReply(null)} title="Reply to the concern" description={reply ? `${reply.policyCode} · ${reply.policyTitle}` : undefined}
        footer={<>
          <Button variant="ghost" onClick={() => setReply(null)}>Cancel</Button>
          <Button variant="secondary" loading={pending} disabled={text.trim().length < 2} onClick={() => start(async () => { if (done(await replyConcernAction(reply!.id, text, 'answered'))) setReply(null); })} data-testid="reply-send">Reply, keep open</Button>
          <Button loading={pending} disabled={text.trim().length < 2} onClick={() => start(async () => { if (done(await replyConcernAction(reply!.id, text, 'closed'))) setReply(null); })} data-testid="reply-close">Reply and close</Button>
        </>}>
        <div className="grid gap-3">
          {reply && <p className="whitespace-pre-line rounded-xl bg-bg-subtle/60 p-3 text-[0.8125rem]">{reply.message}</p>}
          <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer" data-testid="reply-text" />
          <p className="text-xs text-fg-muted">While a concern is open the policy shows as &quot;Concern raised&quot; for this person. Closing it lets them acknowledge as usual.</p>
        </div>
      </Dialog>
    </div>
  );
}

// =====================================================================================================================
// Appraisal observations

type AppraisalMap = { policies: { id: string; code: string; title: string; parameters: string[] }[]; people: { id: string; name: string; code: string | null }[]; canObserve: boolean };

export function ObservationsView({ rows, map, myEmployeeId }: { rows: PolicyObservationView[]; map: AppraisalMap; myEmployeeId: string | null }) {
  const { done, view } = useNotice();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ employeeId: '', policyId: '', parameter: '', period: '', rating: '', positives: '', violations: '', evidence: '', recommendation: '', managerRemarks: '' });
  const [comment, setComment] = useState<PolicyObservationView | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const policy = map.policies.find((p) => p.id === form.policyId);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="grid gap-4" data-testid="policy-observations">
      {view}
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-violet-500/30 bg-gradient-to-r from-violet-50 to-fuchsia-50 p-4 shadow-card dark:from-violet-500/10 dark:to-fuchsia-500/10">
        <Tile3D icon={Star} tone="violet" size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-fg">Policy compliance in appraisals</h2>
          <p className="text-[0.8125rem] text-fg-muted">Managers and HR record what they observed, with evidence, against the appraisal parameters a policy is mapped to. Acknowledging a policy never changes a rating, and the employee can always add a comment.</p>
        </div>
        {map.canObserve && <Button onClick={() => { setOpen(true); setError(null); }} disabled={!map.policies.length} data-testid="new-observation">Record observation</Button>}
      </section>
      {map.canObserve && !map.policies.length && <Alert tone="info">No published policy is mapped to an appraisal parameter yet. Map one in the policy editor under Appraisal and salary.</Alert>}
      {!rows.length ? <EmptyState icon={<Star className="size-6" />} title="No observations yet" /> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((o) => (
            <li key={o.id} className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid={`observation-${o.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-fg">{o.employeeName}</p>
                <Chip tone="violet">{o.parameterLabel}</Chip>
                {o.rating && <Chip tone={o.rating >= 4 ? 'emerald' : o.rating === 3 ? 'sky' : 'rose'}>{'★'.repeat(o.rating)} {POLICY_COMPLIANCE_RATINGS.find((r) => r.value === o.rating)?.label}</Chip>}
                <span className="ml-auto text-xs text-fg-muted">{o.period || fmtDay(o.createdAt)}</span>
              </div>
              <p className="mt-1 text-xs text-fg-muted">{o.policyCode} · {o.policyTitle}{o.recordedBy ? ` · recorded by ${o.recordedBy}` : ''}</p>
              <dl className="mt-2 grid gap-1.5 text-[0.8125rem]">
                {([['Positive observations', o.positives], ['Violations', o.violations], ['Evidence', o.evidence], ['Recommendation', o.recommendation], ['Manager remarks', o.managerRemarks]] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}><dt className="text-xs font-semibold text-fg-muted">{k}</dt><dd className="whitespace-pre-line text-fg">{v}</dd></div>
                ))}
              </dl>
              {o.employeeComment && <div className="mt-2 rounded-xl bg-bg-subtle/60 p-3 text-[0.8125rem]"><p className="text-xs font-semibold text-fg-muted">Employee comment · {fmtTime(o.employeeCommentedAt)}</p><p className="whitespace-pre-line text-fg">{o.employeeComment}</p></div>}
              {o.employeeId === myEmployeeId && <Button size="sm" variant="secondary" className="mt-3" onClick={() => { setComment(o); setText(o.employeeComment ?? ''); }}>{o.employeeComment ? 'Edit my comment' : 'Add my comment'}</Button>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Record a policy observation" size="lg"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} data-testid="save-observation" onClick={() => start(async () => {
          const r = await observeAction({ employeeId: form.employeeId, policyId: form.policyId, parameter: form.parameter as PolicyAppraisalParameter, period: form.period, rating: form.rating ? Number(form.rating) : null, positives: form.positives, violations: form.violations, evidence: form.evidence, recommendation: form.recommendation, managerRemarks: form.managerRemarks });
          if (!r.ok) { setError(r.message); return; }
          done(r); setOpen(false);
        })}>Save observation</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {error && <div className="sm:col-span-2"><Alert tone="danger">{error}</Alert></div>}
          <Field label="Employee" required>{(f) => <select {...f} value={form.employeeId} onChange={set('employeeId')} className={selectClass} data-testid="obs-employee"><option value="">Choose</option>{map.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}</select>}</Field>
          <Field label="Policy" required>{(f) => <select {...f} value={form.policyId} onChange={(e) => setForm((f) => ({ ...f, policyId: e.target.value, parameter: '' }))} className={selectClass} data-testid="obs-policy"><option value="">Choose</option>{map.policies.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}</select>}</Field>
          <Field label="Appraisal parameter" required>{(f) => <select {...f} value={form.parameter} onChange={set('parameter')} className={selectClass} data-testid="obs-parameter"><option value="">Choose</option>{(policy?.parameters ?? []).map((k) => <option key={k} value={k}>{appraisalParameterLabel(k)}</option>)}</select>}</Field>
          <Field label="Period">{(f) => <Input {...f} value={form.period} onChange={set('period')} placeholder="e.g. Q3 2026" />}</Field>
          <Field label="Compliance rating (optional)" className="sm:col-span-2">{(f) => <select {...f} value={form.rating} onChange={set('rating')} className={selectClass}><option value="">No rating</option>{POLICY_COMPLIANCE_RATINGS.map((r) => <option key={r.value} value={r.value}>{r.value} · {r.label}</option>)}</select>}</Field>
          <Field label="Positive observations">{(f) => <Textarea {...f} rows={3} value={form.positives} onChange={set('positives')} data-testid="obs-positives" />}</Field>
          <Field label="Violations">{(f) => <Textarea {...f} rows={3} value={form.violations} onChange={set('violations')} />}</Field>
          <Field label="Evidence">{(f) => <Textarea {...f} rows={3} value={form.evidence} onChange={set('evidence')} data-testid="obs-evidence" />}</Field>
          <Field label="Recommendation">{(f) => <Textarea {...f} rows={3} value={form.recommendation} onChange={set('recommendation')} />}</Field>
          <Field label="Manager remarks" className="sm:col-span-2">{(f) => <Textarea {...f} rows={2} value={form.managerRemarks} onChange={set('managerRemarks')} />}</Field>
          <p className="text-xs text-fg-muted sm:col-span-2">A rating needs the conduct or evidence behind it. Whether the person acknowledged the policy is never used.</p>
        </div>
      </Dialog>
      <Dialog open={Boolean(comment)} onClose={() => setComment(null)} title="Your comment" footer={<><Button variant="ghost" onClick={() => setComment(null)}>Cancel</Button><Button loading={pending} disabled={text.trim().length < 2} onClick={() => start(async () => { if (done(await commentObservationAction(comment!.id, text))) setComment(null); })}>Save</Button></>}>
        <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </Dialog>
    </div>
  );
}

// =====================================================================================================================
// Salary reviews

export function SalaryReviewsView({ rows }: { rows: PolicySalaryReviewView[] }) {
  const { done, view } = useNotice();
  const [doing, setDoing] = useState<PolicySalaryReviewView | null>(null);
  const [note, setNote] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4" data-testid="policy-salary">
      {view}
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-50 to-teal-50 p-4 shadow-card dark:from-emerald-500/10 dark:to-teal-500/10">
        <Tile3D icon={Wallet} tone="emerald" size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-fg">Salary reviews from monetary policies</h2>
          <p className="text-[0.8125rem] text-fg-muted">Publishing a monetary policy linked to salary areas opens a review here. SampCrew never changes anyone&apos;s pay by itself: check the salary structure and payroll, then mark the review done with what you checked or changed.</p>
        </div>
        <Link href="/payroll" className="text-[0.8125rem] font-semibold text-accent">Open payroll</Link>
      </section>
      {!rows.length ? <EmptyState icon={<Wallet className="size-6" />} title="No salary reviews" /> : (
        <ul className="grid gap-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid={`salary-${r.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={r.status === 'open' ? 'amber' : 'emerald'}>{r.status === 'open' ? 'To review' : 'Reviewed'}</Chip>
                <span className="font-mono text-xs text-fg-muted">{r.policyCode} v{versionLabel(r.version)}</span>
                <span className="font-semibold text-fg">{r.policyTitle}</span>
                <span className="ml-auto text-xs text-fg-muted">{fmtTime(r.createdAt)}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">{r.areas.map((a) => <Chip key={a} tone="emerald">{salaryAreaLabel(a)}</Chip>)}</div>
              {r.note && <p className="mt-2 text-[0.8125rem] text-fg"><span className="text-xs font-semibold text-fg-muted">{r.reviewedBy} · {fmtTime(r.reviewedAt)}:</span> {r.note}</p>}
              {r.status === 'open' && <Button size="sm" className="mt-3" onClick={() => { setDoing(r); setNote(''); }} data-testid={`salary-done-${r.id}`}>Mark reviewed</Button>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={Boolean(doing)} onClose={() => setDoing(null)} title="Mark the salary review done" footer={<><Button variant="ghost" onClick={() => setDoing(null)}>Cancel</Button><Button loading={pending} disabled={note.trim().length < 2} onClick={() => start(async () => { if (done(await salaryReviewDoneAction(doing!.id, note))) setDoing(null); })}>Save</Button></>}>
        <Field label="What was checked or changed" required>{(f) => <Textarea {...f} rows={4} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </Dialog>
    </div>
  );
}

// =====================================================================================================================
// Settings

export function SettingsView({ settings }: { settings: PolicySettingsInput & { rev: number; canEdit: boolean } }) {
  const { done, view } = useNotice();
  const [s, setS] = useState(settings);
  const [pending, start] = useTransition();
  const ro = !settings.canEdit;
  return (
    <section className="grid max-w-3xl gap-5 rounded-2xl border border-border bg-surface p-5 shadow-card" data-testid="policy-settings">
      {view}
      <div>
        <h2 className="flex items-center gap-2 font-bold text-fg"><AlertTriangle className="size-4 text-amber-500" />Privacy on acknowledgment records</h2>
        <p className="text-[0.8125rem] text-fg-muted">Server time, the account, the policy and its version are always recorded. These add more detail to each new record.</p>
        <div className="mt-3 grid gap-2">
          <Switch checked={s.captureIp} onChange={(v) => setS({ ...s, captureIp: v })} label="Record the IP address" disabled={ro} testId="set-ip" />
          <Switch checked={s.captureDevice} onChange={(v) => setS({ ...s, captureDevice: v })} label="Record the device and browser" disabled={ro} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Remind people before a deadline (days, 0 = off)">{(f) => <Input {...f} type="number" min={0} max={60} value={s.deadlineReminderDays} disabled={ro} onChange={(e) => setS({ ...s, deadlineReminderDays: Number(e.target.value) })} />}</Field>
        <Field label="Remind the Super Workspace before a review date (days)">{(f) => <Input {...f} type="number" min={0} max={120} value={s.reviewReminderDays} disabled={ro} onChange={(e) => setS({ ...s, reviewReminderDays: Number(e.target.value) })} />}</Field>
      </div>
      <Switch checked={s.emailNotices} onChange={(v) => setS({ ...s, emailNotices: v })} label="Also email policy notices (where email is set up)" disabled={ro} />
      <Field label="Final declaration people confirm">{(f) => <Textarea {...f} rows={3} value={s.declaration} disabled={ro} onChange={(e) => setS({ ...s, declaration: e.target.value })} data-testid="set-declaration" />}</Field>
      {!ro && <div><Button loading={pending} onClick={() => start(async () => { done(await saveSettingsAction({ captureIp: s.captureIp, captureDevice: s.captureDevice, deadlineReminderDays: s.deadlineReminderDays, reviewReminderDays: s.reviewReminderDays, emailNotices: s.emailNotices, declaration: s.declaration, rev: s.rev })); })} data-testid="save-settings">Save settings</Button></div>}
      <p className="flex items-center gap-1.5 text-xs text-fg-muted"><Download className="size-3.5" />Acknowledgment records are kept for the life of the company account and appear in the Excel report.</p>
    </section>
  );
}

