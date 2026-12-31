import {
  FEATURES, PERMISSIONS, designLevelOf, workspaceLevelLabel,
  type AttendanceCalendarMonth, type DashboardDesignView, type EmployeeHome, type HolidayGreetings, type HomeCountCard, type TeamStatusView, type HomeSection, type MemberPreferences, type OrganizationHome, type WorkforceHome, type WorkforceTrend, dashboardName,
} from '@crew/contracts';
import { cookies } from 'next/headers';
import Link from '@/components/app-link';
import { redirect } from 'next/navigation';
import { ClientRedirect } from '@/components/client-redirect';
import { Suspense } from 'react';
import { EmployeeHomeView } from '@/components/home/employee-home';
import { TeamAttendanceCalendar, type TeamCalendarMonth } from '@/components/attendance-calendar/team-calendar';
import { HolidayGreetingBanner } from '@/components/holiday-greeting';
import { HomeRefresh } from '@/components/home/home-refresh';
import { MyShiftStrip } from '@/components/attendance/my-shift-strip';
import { DashboardRemindersLoader } from '@/components/attendance/dashboard-reminders-loader';
import { ConfirmationsPopupLoader } from '@/components/home/confirmations-popup-loader';
import { OrganizationHomeView } from '@/components/home/organization-home';
import { HomeHeader, SectionSkeleton, StatSkeletonRow } from '@/components/home/ui';
import { WorkforceHomeView } from '@/components/home/workforce-home';
import { load, loadOptional } from '@/lib/api';
import { HOME_VIEW_COOKIE, can, canSwitchWorkView, homeActions, openCalendar, openHome, pageOpen, quickActions, workflowActions } from '@/lib/nav';
import { SetupPrompt } from '@/components/home/setup-prompt';
import { teamMoods } from '@/components/home/moods';
import type { AttendanceToday, LeaveBalance, LeaveDashboard, Me, MyCalendar, MyRewards } from '@/lib/types';
import type { Announcement, Summary } from './helpdesk/types';
import type { RequestSummary } from './requests/types';
import { HomeDashboard, type Dashboard } from './home-dashboard';

interface Overview { legalEntities: number; businessUnits: number; locations: number; departments: number; activeMembers: number; pendingInvites: number; countries: number; shiftTemplates?: number; leaveTypes?: number; paidLeaveTypes?: number; employees?: number }
type Search = { welcome?: string; month?: string; view?: string; hrWorkspace?: string; department?: string; location?: string; date?: string; trend?: string };

const SCOPE_LABEL: Record<string, string> = { own: 'Yourself', team: 'Your team', department: 'Your department', entity: 'Your legal entity', tenant: 'Whole organization' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Home, one per level. The Super Workspace sees its organisation (and can open any HR Workspace's workforce view), an
 * HR Workspace person the workforce they look after, an employee their own day. Anyone with an employee record also has
 * "My day" for their own attendance. The API decides what each person may see; this page only picks the view.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const [me, prefs] = await Promise.all([load<Me>('/me'), loadOptional<MemberPreferences>('/me/preferences')]);
  const experience = prefs?.experience;
  // First sign-in to a new workspace: its administrators set up the company before anything else (unless they chose "Finish later").
  if (!me.tenant.setupCompletedAt && can(me, 'org:manage') && !(await cookies()).get('crew_setup_later')) redirect('/setup');

  const level = designLevelOf(me.levels);
  // The Super Workspace and HR Workspaces look after a workforce; an Employee Workspace (managers included) sees their own day.
  const seesWorkforce = level !== 'employee' && (me.permissions['employees:read'] ?? 'own') !== 'own';
  // My Workforce / My Day is switched at the top of the sidebar (issue #89); Home follows it. My Day is the person's own day.
  const switchable = canSwitchWorkView(me);
  const myDay = switchable && experience?.workView === 'myday';
  // My Day has its own page (28 November 2026): the Dashboard opens it while the person is in My Day.
  if (myDay) return <ClientRedirect to="/my-day" message="Opening My Day…" />;
  const views = myDay ? [{ key: 'me', label: 'My day' }] : [
    ...(level === 'super' && me.levels?.super ? [{ key: 'organization', label: 'Organization' }] : []),
    ...(seesWorkforce ? [{ key: 'workforce', label: level === 'super' ? 'Workforce' : 'My workforce' }] : []),
    // The Super Workspace has no day of its own (1 December 2026): it is the client's super admin.
    ...(me.employee && !switchable && level !== 'super' ? [{ key: 'me', label: 'My day' }] : []),
  ];
  // The view is switched at the top of the sidebar (issue #89); it is remembered so Home opens where it was left.
  const remembered = (await cookies()).get(HOME_VIEW_COOKIE)?.value;
  const fallback = sp.hrWorkspace && views.some((v) => v.key === 'workforce') ? 'workforce' : views.some((v) => v.key === remembered) ? remembered! : (views[0]?.key ?? 'me');
  const view = views.some((v) => v.key === sp.view) ? sp.view! : fallback;

  const trendDays = sp.trend === '7' ? 7 : sp.trend === '30' ? 30 : 14;
  // My Day is the person's own Employee Workspace, whatever level they hold.
  const levelLabel = myDay ? 'Employee Workspace · My Day' : workspaceLevelLabel(me.levels, { withName: true });
  const firstName = dashboardName(me);
  const renderedAt = Date.now();
  // The Super and HR Workspace dashboards open with a hero: who is in today and what waits for the person.
  const hero = view !== 'me';
  // Speed (30 November 2026): the setup steps, today's pulse and the approvals count load together, not one after another.
  // Holiday calendar (1 December 2026): today's festive greeting, or tomorrow's reminder, on every dashboard.
  const [steps, pulse, reqSummary, greetings, myToday] = await Promise.all([
    myDay ? [] : setupSteps(me),
    hero && me.features.includes('attendance_basic') ? loadOptional<TeamStatusView>('/team-status') : null,
    hero ? loadOptional<RequestSummary>('/requests/summary') : null,
    loadOptional<HolidayGreetings>('/holiday-calendar/greetings'),
    // Their own shift and breaks today, in bold above the workforce figures (1 December 2026).
    hero && me.employee && me.features.includes('attendance_basic') && can(me, 'attendance:punch') ? loadOptional<AttendanceToday>('/attendance/today') : null,
  ]);
  const heroStats = hero ? [
    ...(pulse ? [
      { label: 'available now', value: `${pulse.counts.available}/${pulse.counts.total}`, href: '/team-status' },
      { label: 'on leave', value: pulse.counts.on_leave, href: '/team-status?status=on_leave' },
      { label: 'not in yet', value: pulse.counts.not_checked_in, href: '/team-status?status=not_checked_in' },
      { label: 'absent', value: pulse.counts.absent, href: '/team-status?status=absent' },
    ] : []),
    ...(reqSummary ? [{ label: 'waiting for you', value: reqSummary.toDecide, href: '/requests/approvals?tab=decide' }] : []),
  ] : undefined;
  const moods = teamMoods(pulse);

  return (
    <>
      <HomeRefresh poll={view !== 'me'} />
      <HolidayGreetingBanner greetings={greetings} />
      {/* Check-in reminder and comp-off pop-ups (3 December 2026), for anyone with their own attendance. */}
      <Suspense fallback={null}><DashboardRemindersLoader me={me} /></Suspense>
      {/* Probation ending and new permanents for HR (10 December 2026). */}
      <Suspense fallback={null}><ConfirmationsPopupLoader me={me} /></Suspense>
      <HomeHeader name={dashboardName(me)} level={levelLabel} workspace={me.tenant.name} timeZone={me.tenant.timezone} renderedAt={renderedAt} hero={hero} stats={heroStats} theme={level === 'super' ? 'super' : 'hr'} moods={moods} />
      {myToday && <MyShiftStrip today={myToday} />}
      {steps.length > 0 && !steps.every((s) => s.done) && !experience?.setupPromptSeenAt && <SetupPrompt steps={steps} />}
      {level !== 'employee' && !myDay && (
        <Suspense fallback={null}>
          <SetupGaps me={me} />
        </Suspense>
      )}
      <Suspense key={`${view}:${JSON.stringify(sp)}`} fallback={<div className="grid grid-cols-1 gap-5"><StatSkeletonRow count={view === 'me' ? 4 : 8} /><SectionSkeleton rows={4} /><div className="grid grid-cols-1 gap-5 lg:grid-cols-2"><SectionSkeleton /><SectionSkeleton /></div></div>}>
        {view === 'organization' && <OrganizationSection me={me} trendDays={trendDays} />}
        {view === 'workforce' && <WorkforceSection me={me} sp={sp} trendDays={trendDays} level={level === 'super' ? 'super' : 'hr'} hiddenCards={experience?.hiddenCards ?? []} hiddenSections={experience?.hiddenSections ?? []} />}
        {view === 'me' && <MySection me={me} month={sp.month} renderedAt={renderedAt} />}
      </Suspense>
      {view !== 'me' && me.features.includes('attendance_basic') && (
        <Suspense fallback={<SectionSkeleton rows={5} />}>
          <TeamCalendarSection month={sp.month} view={view} />
        </Suspense>
      )}
      {!myDay && (
        <Suspense fallback={null}>
          <MoreWidgets me={me} prefs={prefs} steps={steps} firstName={firstName} welcome={Boolean(sp.welcome)} />
        </Suspense>
      )}
    </>
  );
}

/**
 * Asks HR to define the basics a new workspace cannot run without (issue #83): at least one shift and one paid leave
 * type, before people are added and start punching or applying for leave. Only shows what is missing and what this
 * person may fix.
 */
async function SetupGaps({ me }: { me: Me }) {
  if (!can(me, 'org:read')) return null;
  const o = await loadOptional<Overview>('/org/overview');
  if (!o) return null;
  const gaps: { key: string; text: string; href: string; action: string }[] = [];
  if (me.features.includes('attendance_basic') && can(me, 'attendance:configure') && o.shiftTemplates === 0)
    gaps.push({ key: 'shift', text: 'No shift types yet. Add at least one shift (for example General, 09:30 to 18:30) so attendance knows when people should work.', href: '/settings/attendance', action: 'Add a shift' });
  if (me.features.includes('leave') && can(me, 'leavetypes:create') && o.paidLeaveTypes === 0)
    gaps.push({ key: 'leave', text: o.leaveTypes ? 'There is no paid leave type yet. Add one (for example Casual Leave) and say how many days people get.' : 'No leave types yet. Add at least one paid leave type and say how many days people get, so they can apply for leave.', href: '/leave/manage?tab=types', action: 'Add a leave type' });
  if (!gaps.length) return null;
  return (
    <section aria-label="Finish setting up" data-testid="setup-gaps" className="mb-5 rounded-xl border border-warning/40 bg-warning-subtle/40 p-4">
      <h2 className="text-[0.9375rem] font-semibold">Finish setting up{o.employees ? '' : ' before you add people'}</h2>
      <ul className="mt-2 grid gap-2">
        {gaps.map((g) => (
          <li key={g.key} className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]" data-testid={`setup-gap-${g.key}`}>
            <span className="min-w-0 flex-1 text-fg-muted">{g.text}</span>
            <Link href={g.href} className="rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-fg hover:bg-accent-hover">{g.action}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function OrganizationSection({ me, trendDays }: { me: Me; trendDays: number }) {
  const attendanceOn = me.features.includes('attendance_basic');
  const [o, trend, leave] = await Promise.all([
    loadOptional<OrganizationHome>('/home/organization'),
    attendanceOn ? loadOptional<WorkforceTrend>(`/home/workforce/trend?days=${trendDays}`) : null,
    me.features.includes('leave') && can(me, 'leave:allocate') ? loadOptional<LeaveDashboard>('/leave/dashboard') : null,
  ]);
  return <OrganizationHomeView o={o} trend={trend} trendDays={trendDays} actions={homeActions(me, 'super')} leave={leave} />;
}

async function WorkforceSection({ me, sp, trendDays, level, hiddenCards, hiddenSections }: { me: Me; sp: Search; trendDays: number; level: 'super' | 'hr'; hiddenCards: HomeCountCard[]; hiddenSections: HomeSection[] }) {
  const q = new URLSearchParams();
  if (sp.hrWorkspace && (uuid.test(sp.hrWorkspace) || sp.hrWorkspace === 'central')) q.set('hrWorkspaceId', sp.hrWorkspace);
  if (sp.department && uuid.test(sp.department)) q.set('departmentId', sp.department);
  if (sp.location && uuid.test(sp.location)) q.set('locationId', sp.location);
  const t = new URLSearchParams(q);
  if (sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date)) q.set('date', sp.date);
  t.set('days', String(trendDays));
  const attendanceOn = me.features.includes('attendance_basic');
  const [w, trend, design] = await Promise.all([
    loadOptional<WorkforceHome>(`/home/workforce?${q}`),
    attendanceOn ? loadOptional<WorkforceTrend>(`/home/workforce/trend?${t}`) : null,
    loadOptional<DashboardDesignView>('/admin-centre/dashboard-design'),
  ]);
  const base = new URLSearchParams({ view: 'workforce' });
  for (const k of ['hrWorkspace', 'department', 'location', 'date'] as const) if (sp[k]) base.set(k, sp[k]!);
  return <WorkforceHomeView w={w} trend={trend} trendDays={trendDays} actions={homeActions(me, level)} base={`/?${base}`} extraParams={{ view: 'workforce' }} hiddenCards={hiddenCards} hiddenSections={hiddenSections} design={design?.design ?? null} />;
}

async function MySection({ me, month, renderedAt }: { me: Me; month?: string; renderedAt: number }) {
  if (!me.employee) return null;
  const has = (f: string) => me.features.includes(f);
  const m = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined;
  const year = new Date(renderedAt + 330 * 60_000).toISOString().slice(0, 4);
  const [home, today, balances, rewards, team, design] = await Promise.all([
    loadOptional<EmployeeHome>(`/home/employee${m ? `?month=${m}` : ''}`),
    has('attendance_basic.mine') && can(me, 'attendance:punch') ? loadOptional<AttendanceToday>('/attendance/today') : null,
    has('leave.requests') && can(me, 'leave:read') ? loadOptional<{ balances: LeaveBalance[] }>(`/leave/balances?year=${year}`).then((b) => b?.balances ?? null) : null,
    has('attendance_basic.mine') ? loadOptional<MyRewards>('/workspace/rewards?history=0') : null,
    has('attendance_basic.mine') ? loadOptional<TeamStatusView>('/team-status?mine=1') : null,
    loadOptional<DashboardDesignView>('/admin-centre/dashboard-design'),
  ]);
  // Deadlines and holidays for the calendar, for the month the attendance calendar shows.
  const [calendar, attendanceCalendar] = home ? await Promise.all([
    loadOptional<MyCalendar>(`/workspace/calendar?month=${home.month}`),
    has('attendance_basic.mine') ? loadOptional<AttendanceCalendarMonth>(`/attendance/calendar?month=${home.month}`) : null,
  ]) : [null, null];
  return <EmployeeHomeView home={openHome(me, home)} today={today} balances={balances} rewards={rewards} calendar={openCalendar(me, calendar)} attendanceCalendar={attendanceCalendar} monthLink="/?view=me&month={month}" renderedAt={renderedAt} firstName={dashboardName(me)} teamMoods={teamMoods(team, true)} teamName={team?.departments[0]?.name} design={design?.design ?? null} />;
}

/** The month of everyone the Super or HR Workspace looks after, on the attendance calendar (1 December 2026). */
async function TeamCalendarSection({ month, view }: { month?: string; view: string }) {
  const m = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined;
  const data = await loadOptional<TeamCalendarMonth>(`/attendance/calendar/team${m ? `?month=${m}` : ''}`);
  if (!data) return null;
  return <div className="mt-5"><TeamAttendanceCalendar data={data} monthLink={`/?view=${view}&month={month}`} title={view === 'organization' ? 'Company attendance calendar' : 'Team attendance calendar'} /></div>;
}

/** The steps of "Set up your workspace" for the people who set it up (shown on top of Home until done or opened). */
async function setupSteps(me: Me) {
  const isAdmin = can(me, 'org:manage') || can(me, 'users:invite');
  if (!isAdmin || !can(me, 'org:read')) return [];
  const overview = await loadOptional<Overview>('/org/overview');
  if (!overview) return [];
  return [
    { done: !!me.tenant.setupCompletedAt, label: 'Finish the company setup', href: '/setup' },
    { done: overview.legalEntities > 0, label: 'Add your legal entities', href: '/organization?tab=entities' },
    { done: overview.locations > 0, label: 'Add offices, plants or sites', href: '/organization?tab=locations' },
    { done: overview.departments > 0, label: 'Build your department structure', href: '/organization?tab=departments' },
    { done: overview.activeMembers + overview.pendingInvites > 1, label: 'Invite your HR team', href: '/people' },
  ];
}

/** The customisable widgets (notes, recently viewed, helpdesk ...), loaded after the level's Home. */
async function MoreWidgets({ me, prefs, steps, firstName, welcome }: { me: Me; prefs: MemberPreferences | null; steps: Awaited<ReturnType<typeof setupSteps>>; firstName: string; welcome: boolean }) {
  // A widget of a page switched off for the person (Page access ...) is not loaded, so it never shows.
  const hasAnnouncements = me.features.includes('announcements') && pageOpen(me, '/announcements');
  const hasHelpdesk = me.features.includes('helpdesk') && pageOpen(me, '/helpdesk');
  const [dashboard, news, helpdesk] = await Promise.all([
    loadOptional<Dashboard>('/dashboard'),
    hasAnnouncements && can(me, 'announcements:read') ? loadOptional<Announcement[]>('/announcements') : null,
    hasHelpdesk && (can(me, 'helpdesk:use') || can(me, 'helpdesk:manage')) ? loadOptional<Summary>('/helpdesk/summary') : null,
  ]);
  const access = Object.entries(me.permissions)
    .map(([key, scope]) => ({ key, def: PERMISSIONS.find((p) => p.key === key), scope }))
    .filter((x) => x.def)
    .map((x) => ({ key: x.key, description: x.def!.description, scope: SCOPE_LABEL[x.scope] ?? x.scope }));
  return (
    <HomeDashboard
      embedded
      timeZone={me.tenant.timezone}
      firstName={firstName}
      tenantName={me.tenant.name}
      welcome={welcome}
      dashboard={dashboard}
      layout={prefs?.dashboard ?? null}
      notes={prefs?.notes ?? ''}
      news={news}
      helpdesk={helpdesk}
      steps={steps}
      roles={[{ key: 'level', name: workspaceLevelLabel(me.levels, { withName: true }) }]}
      access={access}
      plan={{
        name: me.subscription?.plan ?? null,
        status: me.subscription?.status ?? null,
        included: me.features.length,
        total: FEATURES.filter((f) => f.kind === 'boolean').length,
        maxEmployees: me.limits.max_employees ?? 0,
        canView: can(me, 'billing:read'),
      }}
      actions={[...quickActions(me), ...workflowActions(me).filter((a) => a.key !== 'theme')]}
      recruiter={can(me, 'requisitions:read') || can(me, 'candidates:read')}
    />
  );
}
