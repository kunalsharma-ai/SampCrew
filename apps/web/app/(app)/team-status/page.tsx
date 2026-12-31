import {
  TEAM_MOOD, TEAM_STATUS_META, TEAM_STATUSES, deepen, teamMood,
  type TeamCounts, type TeamDepartmentView, type TeamGroup, type TeamHighlights, type TeamMemberView, type TeamStatus, type TeamStatusView,
} from '@crew/contracts';
import { Avatar, Button, EmptyState, Input, cn } from '@crew/ui';
import { ArrowLeft, ArrowRight, Search, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { inMyDay } from '@/lib/my-day';
import type { Me } from '@/lib/types';
import { TeamLive } from './team-live';
import { departmentTheme } from './team-theme';
import { RoleTags } from '@/components/role-tags';
import { LocalTime } from '@/components/local-time';

export const metadata: Metadata = { title: 'Team Status' };

const ORDER = [...TEAM_STATUSES].sort((a, b) => TEAM_STATUS_META[a].order - TEAM_STATUS_META[b].order);
const STATUS_EMOJI: Record<TeamStatus, string> = { checked_in: '🟢', wfh: '🏡', on_break: '☕', on_leave: '🌴', not_checked_in: '⏳', absent: '😶', checked_out: '👋', day_off: '🛋️' };
const SECTION_TITLE: Record<TeamStatus, string> = {
  checked_in: 'Checked in and working', wfh: 'Working from home', on_break: 'On a break', on_leave: 'On leave today',
  not_checked_in: 'Not checked in yet', absent: 'Absent today', checked_out: 'Checked out', day_off: 'Day off',
};

type Params = { department?: string | null; status?: string | null; q?: string | null; group?: TeamGroup | null };
function href(p: Params) {
  const qs = new URLSearchParams();
  if (p.group && p.group !== 'all') qs.set('group', p.group);
  if (p.department) qs.set('department', p.department);
  if (p.status) qs.set('status', p.status);
  if (p.q) qs.set('q', p.q);
  const s = qs.toString();
  return `/team-status${s ? `?${s}` : ''}`;
}

/** A check-in or check-out time in the viewer's device zone (the workspace's on the first render). */
const clockIn = (iso: string | null, tz: string) => (iso ? <LocalTime value={iso} preset="clock12" fallbackTimeZone={tz} /> : null);
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`);

/** A thin bar split by status, in the status colours. */
function StatusBar({ counts, className }: { counts: TeamCounts; className?: string }) {
  return (
    <div className={cn('flex h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10', className)} role="img" aria-label={ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${TEAM_STATUS_META[s].label.toLowerCase()}`).join(', ') || 'Nobody yet'}>
      {ORDER.map((s) => (counts[s] ? <span key={s} className="h-full transition-[width] duration-700" style={{ width: `${(counts[s] / Math.max(1, counts.total)) * 100}%`, background: TEAM_STATUS_META[s].color }} /> : null))}
    </div>
  );
}

/** The highlight chips: on time, late, WFH, breaks, leave by type (CL, PL ...), half days, early out, absent. */
function Highlights({ counts, h, tone = 'light' }: { counts: TeamCounts; h: TeamHighlights; tone?: 'light' | 'dark' }) {
  const chips: { k: string; emoji: string; label: string; n: number; color?: string | null }[] = [
    { k: 'on-time', emoji: '😄', label: 'On time', n: h.onTime },
    { k: 'late', emoji: '😟', label: 'Late today', n: h.late },
    { k: 'wfh', emoji: '🏡', label: 'Work from home', n: counts.wfh },
    { k: 'break', emoji: '☕', label: 'On a break', n: counts.on_break },
    ...h.leaveTypes.map((t) => ({ k: `leave-${t.code}`, emoji: '🌴', label: `${t.code} · ${t.name}`, n: t.count, color: t.color })),
    { k: 'half-day', emoji: '🌗', label: 'Half day', n: h.halfDay },
    { k: 'early-out', emoji: '😕', label: 'Left early', n: h.earlyOut },
    { k: 'absent', emoji: '😶', label: 'Absent', n: counts.absent },
  ];
  // Only the chips somebody is in (3 December 2026): a chip with nobody under it is hidden.
  const shown = chips.filter((c) => c.n > 0);
  if (!shown.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" data-testid="team-highlights">
      {shown.map((c) => (
        <li key={c.k} data-testid={`team-highlight-${c.k}`}
          className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.75rem] font-semibold shadow-sm backdrop-blur',
            tone === 'dark' ? 'bg-black/20 text-white ring-1 ring-white/25' : 'bg-surface text-fg ring-1 ring-border')}>
          <span aria-hidden className="text-[0.95rem] leading-none">{c.emoji}</span>
          {c.color && <span aria-hidden className="size-2 rounded-full" style={{ background: c.color }} />}
          <span className="tabular">{c.n}</span><span className="font-medium">{c.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** The status legend, each a filter with its count. */
function StatusFilters({ counts, active, params }: { counts: TeamCounts; active: string | null; params: Params }) {
  return (
    <nav aria-label="Filter by status" className="flex flex-wrap gap-2" data-testid="team-status-filters">
      <Link href={href({ ...params, status: null })} aria-current={!active ? 'page' : undefined} data-testid="team-filter-all"
        className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors', !active ? 'border-transparent bg-fg text-bg' : 'border-border bg-surface text-fg hover:bg-bg-subtle')}>
        👥 Everyone <span className="tabular opacity-70">{counts.total}</span>
      </Link>
      {ORDER.map((s) => {
        const m = TEAM_STATUS_META[s];
        const on = active === s;
        return (
          <Link key={s} href={href({ ...params, status: on ? null : s })} aria-current={on ? 'page' : undefined} data-testid={`team-filter-${s}`}
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-[background,transform] hover:-translate-y-px', on ? 'border-transparent text-white shadow-card' : 'border-border bg-surface text-fg hover:bg-bg-subtle')}
            style={on ? { background: m.color } : undefined}>
            <span aria-hidden>{STATUS_EMOJI[s]}</span>{m.label} <span className="tabular opacity-70">{counts[s]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** One department as a card in its own colours and emoji, with live counts and a few faces. */
function DepartmentCard({ d, group, index }: { d: TeamDepartmentView; group: TeamGroup; index: number }) {
  const t = departmentTheme(d.name);
  const h = d.highlights;
  const leave = h.leaveTypes.map((x) => `${x.count} ${x.code}`).join(' · ');
  const stats: { k: string; emoji: string; label: string; n: number }[] = [
    { k: 'in', emoji: '🟢', label: 'In', n: d.counts.checked_in },
    { k: 'wfh', emoji: '🏡', label: 'WFH', n: d.counts.wfh },
    { k: 'break', emoji: '☕', label: 'Break', n: d.counts.on_break },
    { k: 'late', emoji: '😟', label: 'Late', n: h.late },
    { k: 'leave', emoji: '🌴', label: leave || 'Leave', n: d.counts.on_leave },
    { k: 'absent', emoji: '😶', label: 'Absent', n: d.counts.absent },
  ];
  const shown = stats.filter((s) => s.n > 0);
  return (
    <Link href={href({ group, department: d.id ?? 'none' })} data-testid="team-department" data-department={d.id ?? 'none'}
      className="md-rise group relative flex flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-card transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-pop"
      style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}>
      <div className="relative overflow-hidden px-4 pb-4 pt-4 text-white" style={{ background: `linear-gradient(135deg, ${t.from}, ${t.to})` }}>
        <span aria-hidden className="absolute -right-6 -top-10 size-36 rounded-full bg-black/20 blur-2xl" />
        <span aria-hidden className="absolute -bottom-12 left-6 size-28 rounded-full bg-black/10 blur-2xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[1.0625rem] font-bold drop-shadow-sm">{d.name}</h3>
            <p className="mt-0.5 truncate text-[0.75rem] text-white/95">{d.head ? `Head: ${d.head}` : 'No head set'} · {d.counts.total} {d.counts.total === 1 ? 'person' : 'people'}</p>
            <div className="mt-3 flex -space-x-2" aria-hidden>
              {d.faces.map((f) => (
                <span key={f.name} className="relative rounded-full ring-2 ring-white/80">
                  <Avatar name={f.name} src={f.photoUrl} size={28} />
                  <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-white" style={{ background: TEAM_STATUS_META[f.status].color }} />
                </span>
              ))}
              {d.counts.total > d.faces.length && <span className="grid size-7 place-items-center rounded-full bg-white/25 text-[0.625rem] font-bold ring-2 ring-white/80">+{d.counts.total - d.faces.length}</span>}
            </div>
          </div>
          {/* A raised "3D" badge: the department's emoji on a glossy orb that floats. */}
          <span aria-hidden className="md-float relative grid size-16 shrink-0 place-items-center rounded-2xl bg-white/25 text-[2.1rem] shadow-[inset_0_2px_6px_rgba(255,255,255,0.6),0_14px_24px_-8px_rgba(0,0,0,0.45)] ring-1 ring-white/40"
            style={{ animationDelay: `${index * 0.3}s`, filter: 'drop-shadow(0 6px 8px rgba(0,0,0,0.25))' }}>{t.emoji}</span>
        </div>
      </div>
      <div className="relative flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <div className="relative grid size-14 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${t.from} ${d.availablePercent * 3.6}deg, var(--color-bg-subtle, #e5e7eb) 0)` }} aria-label={`${d.availablePercent}% available`}>
            <span className="grid size-11 place-items-center rounded-full bg-surface text-xs font-bold tabular text-fg" data-testid="team-department-available">{d.availablePercent}%</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[0.8125rem] font-semibold text-fg"><span className="tabular">{d.counts.available}</span> of {d.counts.total} available now</p>
            <StatusBar counts={d.counts} className="mt-1.5" />
          </div>
        </div>
        {/* Kunal, 3 December 2026: only the tiles somebody is in; a tile with nobody under it is hidden. */}
        {shown.length ? (
          <ul className="grid grid-cols-3 gap-2" data-testid="team-department-stats">
            {shown.map((s) => (
              <li key={s.k} className="rounded-xl bg-bg-subtle/70 px-2 py-1.5 text-center" data-testid={`team-department-${s.k}`}>
                <div className="text-[0.95rem] font-bold tabular text-fg"><span aria-hidden className="mr-1 text-[0.8rem]">{s.emoji}</span>{s.n}</div>
                <div className="truncate text-[0.625rem] font-medium text-fg-subtle">{s.label}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-bg-subtle/70 px-3 py-2 text-[0.75rem] text-fg-muted" data-testid="team-department-quiet">{d.counts.checked_out ? 'Everyone here has checked out.' : 'Nobody has checked in yet.'}</p>
        )}
        <span className="mt-auto inline-flex items-center gap-1 text-[0.75rem] font-semibold text-[var(--dept)] dark:text-[color-mix(in_oklab,var(--dept)_40%,white)]" style={{ ['--dept' as string]: t.from }}>Open the department <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" /></span>
      </div>
    </Link>
  );
}

/** One person: name, designation, department, status, mood, and their day (in, breaks, out, leave). */
function MemberCard({ m, tz, index }: { m: TeamMemberView; tz: string; index: number }) {
  const meta = TEAM_STATUS_META[m.status];
  const mood = TEAM_MOOD[teamMood(m)];
  const inAt = clockIn(m.checkedInAt, tz);
  const outAt = clockIn(m.checkedOutAt, tz);
  const breakAt = clockIn(m.breakStartedAt, tz);
  return (
    <li className="md-rise group relative flex gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-3.5 shadow-card transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-pop"
      style={{ animationDelay: `${Math.min(index, 15) * 35}ms` }}
      data-testid="team-member" data-status={m.status} data-employee-id={m.employeeId} data-mood={teamMood(m)}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ background: meta.color }} />
      <span aria-hidden className="absolute -right-8 -top-8 size-24 rounded-full opacity-15 blur-xl" style={{ background: meta.color }} />
      <span className="relative shrink-0">
        <span className={cn('block rounded-full p-0.5', (m.status === 'checked_in' || m.status === 'wfh') && 'md-glow')} style={{ boxShadow: `0 0 0 2px ${meta.color}`, ['--md-tone' as string]: meta.color }}><Avatar name={m.name} src={m.photoUrl} size={48} /></span>
        <span className="absolute -bottom-1 -right-1.5 grid size-6 place-items-center rounded-full bg-surface text-[0.9rem] shadow-card ring-1 ring-border" title={mood.label} data-testid="team-member-mood">{mood.emoji}</span>
      </span>
      <div className="relative min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[0.9rem] font-semibold text-fg" data-testid="team-member-name">{m.name}</span>
          {m.isMe && <span className="rounded-full bg-accent-subtle px-1.5 text-[0.625rem] font-bold text-accent">You</span>}
        </div>
        <p className="truncate text-[0.6875rem] text-fg-subtle" data-testid="team-member-role">{[m.designation, m.department, m.employeeCode].filter(Boolean).join(' · ') || '—'}</p>
        <RoleTags tags={m.roleTags} size="xs" max={1} className="mt-0.5" />
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold text-white shadow-sm" style={{ background: meta.color }} data-testid="team-member-status">{meta.label}</span>
          {m.late && <span className="rounded-full bg-rose-500/12 px-1.5 py-0.5 text-[0.625rem] font-bold text-rose-800 dark:text-rose-300" data-testid="team-member-late">😟 Late{m.lateMinutes ? ` ${mins(m.lateMinutes)}` : ''}</span>}
          {m.earlyOutMinutes > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-bold text-amber-700 dark:text-amber-300" data-testid="team-member-early">😕 Left {mins(m.earlyOutMinutes)} early</span>}
          {m.leave && <span className="rounded-full px-1.5 py-0.5 text-[0.625rem] font-bold text-white" style={{ background: m.leave.color ?? '#9333ea' }} data-testid="team-member-leave">🌴 {m.leave.code}{m.halfDay ? ' · half day' : ''}</span>}
          {m.status === 'wfh' && <span className="rounded-full bg-blue-500/12 px-1.5 py-0.5 text-[0.625rem] font-bold text-blue-700 dark:text-blue-300">🏡 WFH</span>}
        </p>
        {/* Issue #171: no check-in or check-out times for colleagues; a person sees only their own. */}
        {m.isMe ? (
          <dl className="mt-2 grid grid-cols-3 gap-1.5 text-[0.6875rem]" data-testid="team-member-day">
            <div className="rounded-lg bg-bg-subtle/70 px-1.5 py-1"><dt className="text-fg-subtle">Check in</dt><dd className="font-semibold tabular text-fg" data-testid="team-member-in">{inAt ?? '—'}</dd></div>
            <div className="rounded-lg bg-bg-subtle/70 px-1.5 py-1"><dt className="text-fg-subtle">{breakAt ? 'Break since' : 'Breaks'}</dt><dd className="font-semibold tabular text-fg" data-testid="team-member-break">{breakAt ?? (m.breaks ? `${m.breaks} · ${mins(m.breakMinutes)}` : '—')}</dd></div>
            <div className="rounded-lg bg-bg-subtle/70 px-1.5 py-1"><dt className="text-fg-subtle">Check out</dt><dd className="font-semibold tabular text-fg" data-testid="team-member-out">{outAt ?? '—'}</dd></div>
          </dl>
        ) : null}
        <p className="mt-1.5 truncate text-[0.6875rem] text-fg-muted" data-testid="team-member-detail">{m.detail}</p>
      </div>
    </li>
  );
}

/** People in sections by status (checked in, on a break, WFH, on leave ...), each section with its count. */
function MemberSections({ members, tz }: { members: TeamMemberView[]; tz: string }) {
  let n = 0;
  return (
    <div className="space-y-6" data-testid="team-members">
      {ORDER.filter((s) => members.some((m) => m.status === s)).map((s) => {
        const list = members.filter((m) => m.status === s);
        return (
          <section key={s} aria-label={SECTION_TITLE[s]} data-testid={`team-section-${s}`}>
            <h3 className="mb-2.5 flex items-center gap-2 text-[0.875rem] font-bold text-fg">
              <span aria-hidden className="grid size-7 place-items-center rounded-lg text-[0.95rem] shadow-sm" style={{ background: `color-mix(in srgb, ${TEAM_STATUS_META[s].color} 16%, transparent)` }}>{STATUS_EMOJI[s]}</span>
              {SECTION_TITLE[s]}
              <span className="rounded-full px-2 py-0.5 text-[0.6875rem] font-bold text-white" style={{ background: TEAM_STATUS_META[s].color }}>{list.length}</span>
            </h3>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((m) => <MemberCard key={m.employeeId} m={m} tz={tz} index={n++} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}

const GROUPS: { key: TeamGroup; label: string; emoji: string; hint: string }[] = [
  { key: 'all', label: 'Organization', emoji: '🏢', hint: 'Every department' },
  { key: 'hr', label: 'HR Workspaces', emoji: '🧑‍💼', hint: 'People in HR and Super Workspaces' },
  { key: 'employee', label: 'Employee Workspaces', emoji: '👩‍🔧', hint: 'People in Employee Workspaces' },
];

/**
 * Team Status (30 November 2026, Kunal's spec; issue #171). Employee Workspace, and HR in My Day, see their own department
 * only: every colleague's name, designation, status, WFH and leave, but no check-in or check-out times (only their own). HR and Super Workspace see a
 * card per department in its own colours; opening one lists its people in sections by status. The Super Workspace also
 * splits people into HR Workspaces and Employee Workspaces. The page updates live.
 */
export default async function TeamStatusPage({ searchParams }: { searchParams: Promise<{ department?: string; status?: string; q?: string; group?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>('/me');
  const myDay = await inMyDay(me);
  const status = TEAM_STATUSES.includes(sp.status as TeamStatus) ? (sp.status as TeamStatus) : null;
  const group: TeamGroup = sp.group === 'hr' || sp.group === 'employee' ? sp.group : 'all';
  const q = sp.q?.trim() || null;
  const qs = new URLSearchParams();
  if (myDay) qs.set('mine', '1');
  if (group !== 'all') qs.set('group', group);
  if (sp.department) qs.set('department', sp.department);
  if (status) qs.set('status', status);
  if (q) qs.set('q', q);
  const v = await load<TeamStatusView>(`/team-status${qs.size ? `?${qs}` : ''}`);
  const org = v.scope === 'organization';
  // Kunal, 3 December 2026: a department with nobody in it gets no card.
  const cards = v.departments.filter((d) => d.counts.total > 0);
  const openDept = v.department;
  const listing = !org || Boolean(openDept) || Boolean(q) || Boolean(status);
  const counts = openDept ? openDept.counts : v.counts;
  const highlights = openDept ? openDept.highlights : v.highlights;
  const deptKey = openDept ? (openDept.id ?? 'none') : null;
  const params: Params = { group, department: org ? deptKey : null, q };
  const theme = openDept ? departmentTheme(openDept.name) : null;
  const date = new Date(`${v.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const pct = counts.total ? Math.round((counts.available / counts.total) * 100) : 0;
  const heroFrom = theme?.from ?? deepen(v.viewerLevel === 'super' ? '#4f46e5' : v.viewerLevel === 'hr' ? '#0d9488' : '#7c3aed', 6.5);
  const heroTo = theme?.to ?? deepen(v.viewerLevel === 'super' ? '#db2777' : v.viewerLevel === 'hr' ? '#2563eb' : '#f97316', 6.5);
  const scopeName = openDept ? openDept.name : org ? (GROUPS.find((g) => g.key === group)!.label === 'Organization' ? 'Whole organization' : GROUPS.find((g) => g.key === group)!.label) : 'Your department';

  return (
    <>
      <section aria-label="Today at a glance" data-testid="team-summary"
        className="md-rise relative mb-5 overflow-hidden rounded-3xl p-5 text-white shadow-pop sm:p-6" style={{ background: `linear-gradient(125deg, ${heroFrom}, ${heroTo})` }}>
        <span aria-hidden className="absolute -right-16 -top-20 size-64 rounded-full bg-white/15 blur-3xl" />
        <span aria-hidden className="absolute -bottom-24 left-1/3 size-56 rounded-full bg-black/15 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-white/95">{date}</p>
            <h1 className="mt-1 flex items-center gap-2 text-[1.75rem] font-extrabold leading-tight drop-shadow-sm">
              <span aria-hidden className="md-float inline-block" style={{ filter: 'drop-shadow(0 6px 8px rgba(0,0,0,0.3))' }}>{theme?.emoji ?? '👥'}</span> Team Status
            </h1>
            <p className="mt-1 max-w-xl text-[0.875rem] text-white">
              {org && !openDept ? 'Who is in, on a break, working from home, on leave or not in yet, department by department.' : `Everyone in ${openDept?.name ?? 'your department'} today: who is in, on a break, working from home or on leave.`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <TeamLive serverTime={v.serverTime} />
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-5">
          <div className="relative grid size-24 shrink-0 place-items-center rounded-full bg-white/15 shadow-[inset_0_2px_10px_rgba(255,255,255,0.35)]" style={{ background: `conic-gradient(rgba(255,255,255,0.95) ${pct * 3.6}deg, rgba(255,255,255,0.18) 0)` }}>
            <span className="grid size-[4.75rem] place-items-center rounded-full text-center" style={{ background: `linear-gradient(135deg, ${heroFrom}, ${heroTo})` }}>
              <span><span className="block text-2xl font-extrabold tabular leading-none">{pct}%</span><span className="text-[0.625rem] font-semibold uppercase tracking-wide text-white/95">available</span></span>
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-white/95">{scopeName}</p>
            <p className="text-3xl font-extrabold tabular"><span data-testid="team-available">{counts.available}</span><span className="text-lg font-semibold text-white/95"> / {counts.total} available now</span></p>
            <div className="mt-2 grid grid-cols-4 gap-x-4 gap-y-1 sm:grid-cols-8">
              {ORDER.map((s) => (
                <div key={s} className="text-center" data-testid={`team-count-${s}`}>
                  <div className="text-lg font-extrabold tabular">{counts[s]}</div>
                  <div className="text-[0.625rem] font-medium text-white/95">{STATUS_EMOJI[s]} {TEAM_STATUS_META[s].short}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="relative mt-4"><Highlights counts={counts} h={highlights} tone="dark" /></div>
        <StatusBar counts={counts} className="relative mt-4 bg-black/20" />
      </section>

      {v.groups && !openDept && (
        <nav aria-label="Whose status" className="mb-5 grid gap-3 sm:grid-cols-3" data-testid="team-groups">
          {GROUPS.map((g) => {
            const c = v.groups!.find((x) => x.key === g.key);
            const on = group === g.key;
            return (
              <Link key={g.key} href={href({ group: g.key })} aria-current={on ? 'page' : undefined} data-testid={`team-group-${g.key}`}
                className={cn('flex items-center gap-3 rounded-2xl border p-3.5 shadow-card transition-[transform,box-shadow] hover:-translate-y-0.5', on ? 'border-transparent bg-fg text-bg' : 'border-border bg-surface text-fg')}>
                <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500/20 to-fuchsia-500/20 text-[1.4rem]">{g.emoji}</span>
                <span className="min-w-0">
                  <span className="block text-[0.875rem] font-bold">{g.label}</span>
                  <span className={cn('block text-[0.6875rem]', on ? 'opacity-95' : 'text-fg-subtle')}>{c ? `${c.available} of ${c.total} available` : g.hint}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {org && listing && (
          <Link href={href({ group })} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-[0.8125rem] font-semibold text-accent shadow-sm hover:bg-bg-subtle" data-testid="team-back"><ArrowLeft className="size-4" /> All departments</Link>
        )}
        <form action="/team-status" className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-sm" role="search">
          {group !== 'all' && <input type="hidden" name="group" value={group} />}
          {deptKey && org && <input type="hidden" name="department" value={deptKey} />}
          {status && <input type="hidden" name="status" value={status} />}
          <Input name="q" defaultValue={q ?? ''} placeholder="Search by name, code or designation" aria-label="Search people" data-testid="team-search" />
          <Button type="submit" variant="secondary" size="sm" aria-label="Search"><Search className="size-4" /></Button>
        </form>
      </div>

      <div className="mb-5"><StatusFilters counts={counts} active={status} params={params} /></div>

      {!listing ? (
        cards.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="team-departments">{cards.map((d, i) => <DepartmentCard key={d.id ?? 'none'} d={d} group={group} index={i} />)}</div>
        ) : <EmptyState icon={<Users className="size-5" />} title="No departments yet" description="People appear here by department once they have one." />
      ) : v.members.length ? (
        <MemberSections members={v.members} tz={v.timeZone} />
      ) : (
        <EmptyState icon={<Users className="size-5" />} title={status ? `Nobody is ${TEAM_STATUS_META[status].label.toLowerCase()}` : q ? 'Nobody matches the search' : 'Nobody here yet'} description={status || q ? 'Try another filter or clear the search.' : undefined} />
      )}
    </>
  );
}
