import { TEAM_STATUS_META, TEAM_STATUSES, type TeamCounts, type TeamDepartmentView, type TeamMemberView, type TeamStatus, type TeamStatusView } from '@crew/contracts';
import { Avatar, Button, EmptyState, Input, PageHeader, cn } from '@crew/ui';
import { ArrowLeft, Building2, Search, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { TeamLive } from './team-live';

export const metadata: Metadata = { title: 'Team Status' };

const ORDER = [...TEAM_STATUSES].sort((a, b) => TEAM_STATUS_META[a].order - TEAM_STATUS_META[b].order);

function href(p: { department?: string | null; status?: string | null; q?: string | null }) {
  const qs = new URLSearchParams();
  if (p.department) qs.set('department', p.department);
  if (p.status) qs.set('status', p.status);
  if (p.q) qs.set('q', p.q);
  const s = qs.toString();
  return `/team-status${s ? `?${s}` : ''}`;
}

/** A thin bar split by status, in the status colours. */
function StatusBar({ counts, className }: { counts: TeamCounts; className?: string }) {
  return (
    <div className={cn('flex h-2 overflow-hidden rounded-full bg-bg-subtle', className)} role="img" aria-label={ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${TEAM_STATUS_META[s].label.toLowerCase()}`).join(', ') || 'Nobody yet'}>
      {ORDER.map((s) => (counts[s] ? <span key={s} className="h-full" style={{ width: `${(counts[s] / Math.max(1, counts.total)) * 100}%`, background: TEAM_STATUS_META[s].color }} /> : null))}
    </div>
  );
}

/** The status legend, each a filter with its count. */
function StatusFilters({ counts, active, department, q }: { counts: TeamCounts; active: string | null; department: string | null; q: string | null }) {
  return (
    <nav aria-label="Filter by status" className="flex flex-wrap gap-2" data-testid="team-status-filters">
      <Link href={href({ department, q })} aria-current={!active ? 'page' : undefined} data-testid="team-filter-all"
        className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold', !active ? 'border-transparent bg-fg text-bg' : 'border-border bg-surface text-fg hover:bg-bg-subtle')}>
        Everyone <span className="tabular opacity-70">{counts.total}</span>
      </Link>
      {ORDER.map((s) => {
        const m = TEAM_STATUS_META[s];
        const on = active === s;
        return (
          <Link key={s} href={href({ department, q, status: on ? null : s })} aria-current={on ? 'page' : undefined} data-testid={`team-filter-${s}`}
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors', on ? 'border-transparent text-white' : 'border-border bg-surface text-fg hover:bg-bg-subtle')}
            style={on ? { background: m.color } : undefined}>
            <span className="size-2 rounded-full" style={{ background: on ? 'white' : m.color }} />{m.label} <span className="tabular opacity-70">{counts[s]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function DepartmentCard({ d }: { d: TeamDepartmentView }) {
  const lead = ORDER.filter((s) => d.counts[s]).slice(0, 4);
  return (
    <Link href={href({ department: d.id ?? 'none' })} data-testid="team-department" data-department={d.id ?? 'none'}
      className="group relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop">
      <span aria-hidden className="absolute -right-10 -top-10 size-28 rounded-full bg-gradient-to-br from-indigo-500 to-emerald-400 opacity-10 blur-2xl transition-opacity group-hover:opacity-25" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 truncate text-[0.9375rem] font-semibold text-fg"><Building2 className="size-4 shrink-0 text-accent" />{d.name}</h3>
          <p className="mt-0.5 truncate text-[0.6875rem] text-fg-subtle">{d.head ? `Head: ${d.head}` : 'No head set'} · {d.counts.total} {d.counts.total === 1 ? 'person' : 'people'}</p>
        </div>
        <div className="relative grid size-14 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#16a34a ${d.availablePercent * 3.6}deg, var(--color-bg-subtle, #e5e7eb) 0)` }} aria-label={`${d.availablePercent}% available`}>
          <span className="grid size-11 place-items-center rounded-full bg-surface text-xs font-bold tabular text-fg" data-testid="team-department-available">{d.availablePercent}%</span>
        </div>
      </div>
      <StatusBar counts={d.counts} className="relative" />
      <ul className="relative flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-fg-muted">
        {lead.length ? lead.map((s) => <li key={s} className="inline-flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: TEAM_STATUS_META[s].color }} />{d.counts[s]} {TEAM_STATUS_META[s].short}</li>) : <li>Nobody yet</li>}
      </ul>
    </Link>
  );
}

function MemberCard({ m, showsTimes }: { m: TeamMemberView; showsTimes: boolean }) {
  const meta = TEAM_STATUS_META[m.status];
  return (
    <li className="relative flex gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-3.5 shadow-card" data-testid="team-member" data-status={m.status} data-employee-id={m.employeeId}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: meta.color }} />
      <span className="relative shrink-0">
        <span className="block rounded-full p-0.5" style={{ boxShadow: `0 0 0 2px ${meta.color}` }}><Avatar name={m.name} src={m.photoUrl} size={44} /></span>
        <span className={cn('absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-surface', (m.status === 'checked_in' || m.status === 'wfh') && 'animate-pulse')} style={{ background: meta.color }} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[0.875rem] font-semibold text-fg">{m.name}</span>
          {m.isMe && <span className="rounded-full bg-accent-subtle px-1.5 text-[0.625rem] font-bold text-accent">You</span>}
        </div>
        <p className="truncate text-[0.6875rem] text-fg-subtle">{[m.designation, m.employeeCode].filter(Boolean).join(' · ') || '—'}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold text-white" style={{ background: meta.color }} data-testid="team-member-status">{meta.label}</span>
          {m.late && <span className="rounded-full bg-danger/10 px-1.5 py-0.5 text-[0.625rem] font-semibold text-danger">Late</span>}
        </p>
        <p className="mt-1 truncate text-[0.6875rem] text-fg-muted" data-testid="team-member-detail">{m.detail}{showsTimes && m.checkedInAt && !m.detail.includes(m.checkedInAt) ? ` · in at ${m.checkedInAt}` : ''}</p>
      </div>
    </li>
  );
}

/**
 * Team Status (30 November 2026, Kunal's spec). Employee Workspace sees its own department. HR and Super Workspace see a
 * card per department, open one for its people, and filter or search. Someone is "not checked in yet" until their
 * shift, grace period, holidays and weekly offs say they are absent. The page updates live.
 */
export default async function TeamStatusPage({ searchParams }: { searchParams: Promise<{ department?: string; status?: string; q?: string }> }) {
  const sp = await searchParams;
  const status = TEAM_STATUSES.includes(sp.status as TeamStatus) ? (sp.status as TeamStatus) : null;
  const q = sp.q?.trim() || null;
  const qs = new URLSearchParams();
  if (sp.department) qs.set('department', sp.department);
  if (status) qs.set('status', status);
  if (q) qs.set('q', q);
  const v = await load<TeamStatusView>(`/team-status${qs.size ? `?${qs}` : ''}`);
  const org = v.scope === 'organization';
  const openDept = v.department;
  const listing = !org || Boolean(openDept) || Boolean(q) || Boolean(status);
  const counts = openDept ? openDept.counts : v.counts;
  const deptKey = openDept ? (openDept.id ?? 'none') : null;
  const date = new Date(`${v.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <>
      <PageHeader title="Team Status" eyebrow={date}
        description={org ? 'Who is in, on a break, working from home, on leave or not in yet, across every department you look after.' : `Who is in today in ${openDept?.name ?? 'your department'}.`}
        actions={<TeamLive serverTime={v.serverTime} />} />

      <section aria-label="Today at a glance" className="mb-5 overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="team-summary">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">{openDept ? openDept.name : org ? 'Whole organization' : 'Your department'}</p>
            <p className="mt-1 text-3xl font-bold tabular text-fg"><span data-testid="team-available">{counts.available}</span><span className="text-lg font-medium text-fg-muted"> / {counts.total} available</span></p>
          </div>
          <div className="grid grid-cols-4 gap-x-5 gap-y-2 sm:grid-cols-8">
            {ORDER.map((s) => (
              <div key={s} className="text-center" data-testid={`team-count-${s}`}>
                <div className="text-lg font-bold tabular" style={{ color: TEAM_STATUS_META[s].color }}>{counts[s]}</div>
                <div className="text-[0.625rem] text-fg-subtle">{TEAM_STATUS_META[s].short}</div>
              </div>
            ))}
          </div>
        </div>
        <StatusBar counts={counts} className="mt-3" />
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {org && listing && (
          <Link href="/team-status" className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-accent hover:underline" data-testid="team-back"><ArrowLeft className="size-4" /> All departments</Link>
        )}
        <form action="/team-status" className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-sm" role="search">
          {deptKey && <input type="hidden" name="department" value={deptKey} />}
          {status && <input type="hidden" name="status" value={status} />}
          <Input name="q" defaultValue={q ?? ''} placeholder="Search by name, code or designation" aria-label="Search people" data-testid="team-search" />
          <Button type="submit" variant="secondary" size="sm" aria-label="Search"><Search className="size-4" /></Button>
        </form>
      </div>

      <div className="mb-4"><StatusFilters counts={counts} active={status} department={deptKey} q={q} /></div>

      {!listing ? (
        v.departments.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="team-departments">{v.departments.map((d) => <DepartmentCard key={d.id ?? 'none'} d={d} />)}</div>
        ) : <EmptyState icon={<Users className="size-5" />} title="No departments yet" description="People appear here by department once they have one." />
      ) : v.members.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="team-members">{v.members.map((m) => <MemberCard key={m.employeeId} m={m} showsTimes={v.showsTimes} />)}</ul>
      ) : (
        <EmptyState icon={<Users className="size-5" />} title={status ? `Nobody is ${TEAM_STATUS_META[status].label.toLowerCase()}` : q ? 'Nobody matches the search' : 'Nobody here yet'} description={status || q ? 'Try another filter or clear the search.' : undefined} />
      )}
    </>
  );
}
