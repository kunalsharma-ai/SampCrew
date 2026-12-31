import { dashboardName } from '@crew/contracts';
import type { AttendanceCalendarMonth, DashboardDesignView, HolidayGreetings, TeamStatusView } from '@crew/contracts';
import { HolidayGreetingBanner } from '@/components/holiday-greeting';
import { DashboardRemindersLoader } from '@/components/attendance/dashboard-reminders-loader';
import { Suspense } from 'react';
import type { EmployeeHome } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import { ArrowRight, Check, Inbox, ListChecks, RotateCcw, X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { EmployeeHomeView } from '@/components/home/employee-home';
import { teamMoods } from '@/components/home/moods';
import { RecentNotifications } from '@/components/notifications-widget';
import { load, loadOptional } from '@/lib/api';
import { cookies } from 'next/headers';
import { ClientRedirect } from '@/components/client-redirect';
import { WORKSPACE_CONTEXT_COOKIE, can, openCalendar, openHome, workspaceContextOf } from '@/lib/nav';
import { inMyDay } from '@/lib/my-day';
import type { AttendanceToday, LeaveBalance, Me, MyCalendar, MyRewards } from '@/lib/types';
import { RequestCard } from '../requests/request-card';
import type { MyDayRequests, RequestSummary } from '../requests/types';

export const metadata: Metadata = { title: 'My Day' };

const DECISION = { approved: { label: 'Approved', icon: Check, cls: 'bg-success text-on-success' }, rejected: { label: 'Rejected', icon: X, cls: 'bg-danger text-on-danger' }, changes_requested: { label: 'Asked for changes', icon: RotateCcw, cls: 'bg-info text-on-info' } } as const;

/**
 * My Day: the personal view of a Super or HR Workspace person (28 November 2026). An Employee Workspace has no My Day
 * (its whole app is the person's own), and outside My Day the page sends the person to their workspace's dashboard. Their attendance (check in and out, breaks, work
 * location), leave balances, their requests and leave applications, the approvals they made, and their own
 * notifications. No organization data: every number here is theirs.
 */
export default async function MyDayPage() {
  const me = await load<Me>('/me');
  // Outside My Day (and always for an Employee Workspace, which has none) the person goes to their dashboard.
  if (!(await inMyDay(me))) return <ClientRedirect to="/" message="My Day is part of the HR and Super Workspaces. Opening your dashboard…" />;
  const context = workspaceContextOf(me, (await cookies()).get(WORKSPACE_CONTEXT_COOKIE)?.value);
  const has = (f: string) => me.features.includes(f);
  const renderedAt = Date.now();
  const year = new Date(renderedAt + 330 * 60_000).toISOString().slice(0, 4);
  const [home, today, balances, rewards, requests, team, greetings, design, summary] = await Promise.all([
    me.employee ? loadOptional<EmployeeHome>('/home/employee') : null,
    me.employee && has('attendance_basic.mine') && can(me, 'attendance:punch') ? loadOptional<AttendanceToday>('/attendance/today') : null,
    me.employee && has('leave.requests') && can(me, 'leave:read') ? loadOptional<{ balances: LeaveBalance[] }>(`/leave/balances?year=${year}`).then((b) => b?.balances ?? null) : null,
    me.employee && has('attendance_basic.mine') ? loadOptional<MyRewards>('/workspace/rewards?history=0') : null,
    loadOptional<MyDayRequests>('/requests/my-day'),
    me.employee && has('attendance_basic.mine') ? loadOptional<TeamStatusView>('/team-status?mine=1') : null,
    loadOptional<HolidayGreetings>('/holiday-calendar/greetings'),
    loadOptional<DashboardDesignView>('/admin-centre/dashboard-design'),
    // HR My Day (30 November 2026): the same day as an Employee Workspace, plus the approvals waiting for the person.
    // Loaded with the rest, not after (1 December 2026).
    loadOptional<RequestSummary>('/requests/summary'),
  ]);
  const [calendar, attendanceCalendar] = home ? await Promise.all([
    loadOptional<MyCalendar>(`/workspace/calendar?month=${home.month}`),
    has('attendance_basic.mine') ? loadOptional<AttendanceCalendarMonth>(`/attendance/calendar?month=${home.month}`) : null,
  ]) : [null, null];
  return (
    <div data-testid="my-day-page" data-level="employee" data-context={context ?? ''}>
      <PageHeader title={`My Day, ${dashboardName(me)}`} eyebrow={`${context === 'super' ? 'Super Workspace' : 'HR Workspace'} · My Day`} description="Your own attendance, leave, requests, approvals and notifications. Nothing about anyone else's work." />
      <HolidayGreetingBanner greetings={greetings} />
      <Suspense fallback={null}><DashboardRemindersLoader me={me} /></Suspense>
      <div className="grid gap-5">
        {summary && summary.toDecide > 0 && (
          <Link href="/requests/approvals?tab=decide" className="group flex items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 shadow-card transition-transform hover:-translate-y-0.5" data-testid="my-day-pending-approvals">
            <span className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-card"><Inbox className="size-5" /></span>
              <span><span className="block text-[0.9375rem] font-semibold text-fg">{summary.toDecide} approval{summary.toDecide === 1 ? '' : 's'} waiting for you</span><span className="text-xs text-fg-muted">Requests and leave from the people you approve for.</span></span>
            </span>
            <span className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-accent">Review <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></span>
          </Link>
        )}
        {me.employee && <EmployeeHomeView home={openHome(me, home)} today={today} balances={balances} rewards={rewards} calendar={openCalendar(me, calendar)} attendanceCalendar={attendanceCalendar} renderedAt={renderedAt} firstName={dashboardName(me)} teamMoods={teamMoods(team, true)} teamName={team?.departments[0]?.name} design={design?.design ?? null} />}
        {requests && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <section aria-labelledby="my-requests" className="rounded-2xl border border-border bg-surface p-5 shadow-card" data-testid="my-day-requests">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="my-requests" className="flex items-center gap-2 text-[0.9375rem] font-semibold"><ListChecks className="size-4 text-accent" /> My requests and leave applications</h2>
                <Link href="/requests" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">All my requests <ArrowRight className="size-3.5" /></Link>
              </div>
              <div className="mb-4 grid grid-cols-3 gap-2 text-center">
                {[['Pending', requests.counts.pending], ['Changes asked', requests.counts.changesRequested], ['Approved', requests.counts.approved]].map(([l, n]) => (
                  <div key={l} className="rounded-xl bg-bg-subtle px-3 py-2"><div className="text-xl font-semibold tabular">{n}</div><div className="text-[0.6875rem] text-fg-muted">{l}</div></div>
                ))}
              </div>
              {requests.recent.length ? <ul className="grid gap-3">{requests.recent.map((r) => <RequestCard key={r.id} r={r} />)}</ul> : <p className="text-[0.8125rem] text-fg-muted">No requests yet. <Link href="/requests/new" className="font-medium text-accent hover:underline">Create one</Link> or <Link href="/leave/apply" className="font-medium text-accent hover:underline">apply for leave</Link>.</p>}
            </section>
            <div className="grid content-start gap-5">
              <section aria-labelledby="my-decisions" className="rounded-2xl border border-border bg-surface p-5 shadow-card" data-testid="my-day-decisions">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 id="my-decisions" className="flex items-center gap-2 text-[0.9375rem] font-semibold"><Inbox className="size-4 text-accent" /> My approval history</h2>
                  <Link href="/requests/approvals" className="text-xs font-medium text-accent hover:underline">My Approvals</Link>
                </div>
                {requests.decisions.length ? (
                  <ul className="grid gap-3">
                    {requests.decisions.map((d) => {
                      const v = DECISION[d.action as keyof typeof DECISION] ?? DECISION.approved;
                      const Icon = v.icon;
                      return (
                        <li key={d.id} className="flex gap-3">
                          <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full ${v.cls}`}><Icon className="size-3.5" /></span>
                          <div className="min-w-0 text-[0.8125rem]">
                            <Link href={`/requests/${d.requestId}`} className="font-semibold text-fg hover:underline">{v.label}: {d.title}</Link>
                            <div className="text-[0.6875rem] text-fg-muted"><span className="font-mono">{d.ref}</span> · {new Date(d.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-[0.8125rem] text-fg-muted">You have not decided any request yet.</p>}
              </section>
              <RecentNotifications limit={5} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
