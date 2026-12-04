import { workspaceLevelLabel, dashboardName, type HolidayGreetings } from '@crew/contracts';
import { HolidayFlash } from '../../src/ui/holiday-greeting';
import { PunchDock } from '../../src/ui/punch-dock';
import { Rise, Wave } from '../../src/ui/motion';
import { onLive } from '../../src/lib/live';
import { useEffect } from 'react';
import { DashboardReminders } from '../../src/ui/dashboard-reminders';
import { AttendanceMonthCard } from '../../src/ui/attendance-calendar';
import { useRouter } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';
import { useBadges } from '../../src/lib/badges';
import { dayStatus, leaveStatus } from '../../src/lib/labels';
import { useMobileApp } from '../../src/lib/mobile-app';
import { dashboardLevelOf, useDashboardDesign, widgetDesign } from '../../src/lib/company-settings';
import { dayPunches, dayView } from '../../src/lib/punch';
import { useSession } from '../../src/lib/session';
import { usePunch } from '../../src/lib/use-punch';
import { useDayView } from '../../src/ui/punch-card';
import type { Announcement, AppraisalBrief, AttendanceRange, Balance, Conversation, EmployeeDocument, InboxItem, LearningAssignment, LeaveRequest, MyRewards, Notification, TaskCounts, TeamAttendance, Today } from '../../src/lib/types';
import { Avatar, Badge, Button, Card, CardTitle, DemoBanner, Empty, fmt, ListItem, Meter, Notice, QuickActions, Screen, Text, Tile, TileGrid, useLoad, useReloadOnFocus, useTheme } from '../../src/ui';
import { alpha } from '../../src/lib/theme';
import { CountBadge, IconRow, MODULE_TONE, Section, SkeletonCard } from '../../src/ui/kit';

/** The part of the day it is where the person is, for the greeting. */
function partOfDay(timeZone: string | undefined): string {
  let h = new Date().getHours();
  try {
    h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(new Date()));
  } catch {
    // An unknown zone name: use the phone's clock.
  }
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Test ids the quick actions had before they came from the configuration (kept so older flows still find them). */
const ACTION_ID: Record<string, string> = { 'attendance.punch': 'qa-punch', 'leave.apply': 'qa-leave', 'tasks.open': 'qa-tasks', 'help.ask': 'qa-askhr' };
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;
const ymd = (tz?: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

/**
 * Home for each level: the greeting with the person's level, the quick actions and widgets the Super Workspace chose
 * for that level (in its order), and only the data those widgets need. A widget whose module is off, or that the
 * person may not use, is not drawn and its data is never asked for.
 */
export default function Home() {
  const { api, me, queue } = useSession();
  const { app, has } = useMobileApp();
  const badges = useBadges();
  const router = useRouter();
  const t = useTheme();
  // The company's dashboard design (Admin Control Centre > Dashboard cards): removed cards are not drawn, renamed ones
  // carry the company's name and colour. It follows changes within seconds (see useDashboardDesign).
  const design = useDashboardDesign();
  const dLevel = dashboardLevelOf(me?.levels);
  const dsg = (k: string) => widgetDesign(design, dLevel, k);
  const widgets = (app?.widgets.map((w) => w.key) ?? []).filter((k) => !dsg(k).hidden);
  const on = (k: string) => widgets.includes(k);
  const isEmployee = !!me?.employee;
  const tz = me?.tenant.timezone;
  const month = ymd(tz).slice(0, 7);

  const { data, error, loading, reload } = useLoad(async () => {
    const safe = <T,>(p: Promise<T>) => p.catch(() => null);
    // One request per source, all at once; identical requests from other screens share the same answer.
    const [today, inbox, notes, news, balances, requests, taskCounts, appraisals, rewards, chats, learning, team, monthDays, docs, greetings] = await Promise.all([
      on('attendance.today') ? safe(api.get<Today>('/attendance/today')) : null,
      on('approvals.pending') ? safe(api.get<InboxItem[]>('/approvals/inbox')) : null,
      on('notifications.unread') ? safe(api.get<{ unread: number; items: Notification[] }>('/notifications?limit=5')) : null,
      on('announcements.latest') ? safe(api.get<Announcement[]>('/announcements')) : null,
      on('leave.balance') ? safe(api.get<{ balances: Balance[] }>('/leave/balances').then((b) => b.balances.filter((x) => x.tracked))) : null,
      on('leave.pending') ? safe(api.get<LeaveRequest[]>('/leave/requests')) : null,
      on('tasks.pending') && isEmployee ? safe(api.get<TaskCounts>('/tasks/counts')) : null,
      on('tasks.pending') && isEmployee && has('appraisal') ? safe(api.get<AppraisalBrief[]>('/appraisals/mine')) : null,
      on('tasks.pending') && isEmployee && has('attendance') ? safe(api.get<MyRewards>('/workspace/rewards?history=0')) : null,
      on('chat.recent') ? safe(api.get<{ items: Conversation[] }>('/communication/conversations')) : null,
      on('learning.assigned') ? safe(api.get<LearningAssignment[]>('/learning/assignments?view=mine')) : null,
      on('attendance.team') ? safe(api.get<TeamAttendance>(`/attendance/team?date=${ymd(tz)}`)) : null,
      on('attendance.summary') && isEmployee ? safe(api.get<AttendanceRange>(`/attendance/days?from=${month}-01&to=${ymd(tz)}`)) : null,
      on('documents.recent') && me?.employee ? safe(api.get<EmployeeDocument[]>(`/employees/${me.employee.id}/documents`)) : null,
      // Holiday calendar (1 December 2026): the festive greeting on a holiday or weekend, and the day before.
      safe(api.get<HolidayGreetings>('/holiday-calendar/greetings')),
    ]);
    return { today, inbox, notes, news, balances, requests, taskCounts, appraisals, rewards, chats, learning, team, monthDays, docs, greetings };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, widgets.join(','), isEmployee, has, tz, month]);
  useReloadOnFocus(() => {
    badges.refresh();
    return reload();
  });
  // A punch from another device (the Web Portal, a biometric) or an HR change shows here at once (live stream).
  useEffect(() => {
    // A short wait lets the change that caused the event finish on the server before Home reads it again.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void reload(), 700);
    };
    const stops = ['attendance.changed', 'announcements.changed', 'approvals.changed'].map((k) => onLive(k, later));
    return () => {
      stops.forEach((f) => f());
      if (timer) clearTimeout(timer);
    };
  }, [reload]);

  const firstName = (me ? dashboardName(me) : '');
  const level = app?.levelLabel ?? (me ? workspaceLevelLabel(me.levels, { withName: true }) : undefined);
  const toAck = data?.news?.filter((a) => a.requiresAck && !a.acknowledgedAt).length ?? 0;
  const leaveDays = data?.balances?.reduce((sum, b) => sum + Number(b.available ?? 0), 0);
  const pendingLeave = data?.requests?.filter((r) => r.status === 'pending') ?? [];
  const openLearning = data?.learning?.filter((a) => a.status === 'assigned' || a.status === 'in_progress') ?? [];
  const day = data?.today?.day;
  const go = (route: string) => router.push(route as never);
  // Check in, breaks and check out right on Home (the attendance.today widget), the same card as on Attendance.
  const punchNow = usePunch({ timeZone: data?.today?.timeZone, reload });
  const view = useDayView((now) => dayView(dayPunches(data?.today?.punches ?? [], queue.pending), data?.today?.shift ?? null, now, data?.today?.state), [data?.today, queue.pending]);

  const tile = (k: string) => {
    if (!data) return null;
    switch (k) {
      case 'approvals.pending':
        return data.inbox && <Tile key={k} testID="tile-approvals" tone="teal" color={dsg(k).color} icon="checkmark-done" value={String(data.inbox.length)} label={dsg(k).label ?? 'Approvals'} hint="Waiting for you" onPress={() => go('/approvals')} />;
      case 'leave.balance':
        return data.balances && <Tile key={k} testID="tile-leave" tone="orange" color={dsg(k).color} icon="sunny" value={String(Number((leaveDays ?? 0).toFixed(1)))} label={dsg(k).label ?? 'Leave days left'} hint={`${data.balances.length} leave type${data.balances.length === 1 ? '' : 's'}`} onPress={() => go('/leave')} />;
      case 'notifications.unread':
        return data.notes && <Tile key={k} testID="tile-notifications" tone="blue" color={dsg(k).color} icon="notifications" value={String(data.notes.unread)} label={dsg(k).label ?? 'Unread'} hint="Notifications" onPress={() => go('/notifications')} />;
      case 'learning.assigned':
        return data.learning && <Tile key={k} testID="tile-learning" tone="green" color={dsg(k).color} icon="school" value={String(openLearning.length)} label={dsg(k).label ?? 'Courses to do'} hint={openLearning.some((a) => a.overdue) ? 'Some are overdue' : 'Assigned to you'} onPress={() => go('/learning')} />;
      case 'attendance.team':
        return data.team && <Tile key={k} testID="tile-team" tone="pink" color={dsg(k).color} icon="people" value={`${(data.team.summary.present ?? 0) + (data.team.summary.in_progress ?? 0)}/${data.team.summary.total ?? 0}`} label={dsg(k).label ?? 'In today'} hint={`${data.team.summary.late ?? 0} late · ${data.team.summary.on_leave ?? 0} on leave`} onPress={() => go('/attendance/team')} />;
      default:
        return null;
    }
  };

  const card = (k: string) => {
    if (!data) return null;
    switch (k) {
      case 'attendance.today':
        // The dock is drawn at the top (see below); the month calendar stays with the other cards.
        return isEmployee ? <AttendanceMonthCard key={k} testID="home-attendance-calendar" title={`${fmt.month(month)} at a glance`} /> : null;
      case 'attendance.summary':
        return data.monthDays && (
          <Card key={k} testID="home-month">
            <CardTitle color={dsg(k).color}>{dsg(k).label ?? fmt.month(month)}</CardTitle>
            <Meter label="Days present" value={data.monthDays.summary.present} max={Math.max(1, data.monthDays.days.filter((d) => !['weekly_off', 'holiday'].includes(d.status)).length)} caption={`${data.monthDays.summary.present} present · ${data.monthDays.summary.late} late`} />
            <Text muted size={13}>{`${hours(data.monthDays.summary.workedMinutes)} worked · ${data.monthDays.summary.absent} absent · ${data.monthDays.summary.onLeave} on leave`}</Text>
            <Button title="My attendance" kind="secondary" onPress={() => go('/attendance/history')} />
          </Card>
        );

      case 'approvals.pending':
        return data.inbox && data.inbox.length > 0 && (
          <Card key={k}>
            <CardTitle help="home.approvals" color={dsg(k).color}>{dsg(k).label ?? 'Waiting for your approval'}</CardTitle>
            <Text muted size={14}>{`${data.inbox.length} request${data.inbox.length === 1 ? '' : 's'}`}</Text>
            <Button title="Review requests" kind="secondary" onPress={() => go('/approvals')} testID="home-approvals" />
          </Card>
        );
      case 'leave.pending':
        return data.requests && pendingLeave.length > 0 && (
          <Card key={k} testID="home-leave-pending">
            <CardTitle color={dsg(k).color}>{dsg(k).label ?? 'Leave waiting for approval'}</CardTitle>
            {pendingLeave.slice(0, 3).map((r) => (
              <ListItem key={r.id} title={r.leaveTypeName} subtitle={`${fmt.date(r.startDate)}${r.endDate !== r.startDate ? ` to ${fmt.date(r.endDate)}` : ''} · ${r.days} day${r.days === '1' ? '' : 's'}`} right={<Badge tone={leaveStatus[r.status]?.tone}>{leaveStatus[r.status]?.label ?? r.status}</Badge>} onPress={() => go('/leave')} />
            ))}
          </Card>
        );
      case 'tasks.pending':
        return (data.taskCounts || data.appraisals?.some((a) => a.stage === 'self') || data.rewards?.rewards.length) ? (
          <Card key={k} testID="home-workspace">
            <CardTitle help="home.workspace" color={dsg(k).color}>{dsg(k).label ?? 'My workspace'}</CardTitle>
            {data.taskCounts && (
              <ListItem
                testID="home-tasks"
                title={`${data.taskCounts.hr.open + data.taskCounts.manager.open} open task${data.taskCounts.hr.open + data.taskCounts.manager.open === 1 ? '' : 's'}`}
                subtitle={`${data.taskCounts.hr.open} from HR · ${data.taskCounts.manager.open} from your manager`}
                right={data.taskCounts.hr.overdue + data.taskCounts.manager.overdue > 0 ? <Badge tone="danger">{`${data.taskCounts.hr.overdue + data.taskCounts.manager.overdue} overdue`}</Badge> : undefined}
                onPress={() => go('/tasks')}
              />
            )}
            {data.appraisals?.filter((a) => a.stage === 'self').map((a) => (
              <ListItem key={a.id} testID="home-appraisal" title="Self-appraisal waiting" subtitle={`${a.cycleName}${a.selfDue ? ` · due ${fmt.date(a.selfDue)}` : ''}`} right={<Badge tone={a.overdue ? 'danger' : 'warn'}>{`${a.selfCompletion}% done`}</Badge>} onPress={() => go(`/appraisal/${a.id}`)} />
            ))}
            {data.rewards?.rewards.map((r) => (
              <ListItem
                key={r.id}
                testID={`home-reward-${r.kind}`}
                title={r.name}
                subtitle={r.reason ?? (r.description ?? undefined)}
                right={<Badge tone={r.status === 'earned' ? 'ok' : r.status === 'on_track' ? 'info' : r.status === 'missed' ? 'danger' : 'neutral'}>{r.status === 'earned' ? 'Earned' : r.status === 'on_track' ? 'On track' : r.status === 'missed' ? 'Missed this month' : 'Not eligible'}</Badge>}
              />
            ))}
          </Card>
        ) : null;
      case 'chat.recent':
        return data.chats && (
          <Card key={k} testID="home-chats">
            <CardTitle right={badges.chat ? <CountBadge n={badges.chat} /> : undefined} color={dsg(k).color}>{dsg(k).label ?? 'Recent messages'}</CardTitle>
            {data.chats.items.length === 0 && <Empty>No conversations yet.</Empty>}
            {data.chats.items.slice(0, 3).map((c) => (
              <IconRow key={c.id} icon={c.kind === 'direct' ? 'person' : 'people'} tone="blue" title={c.title} subtitle={c.lastMessage ? `${c.lastMessage.body || 'Attachment'} · ${fmt.dateTime(c.lastMessage.at)}` : undefined} badge={c.muted ? 0 : c.unread} onPress={() => go(`/chat/${c.id}`)} />
            ))}
          </Card>
        );
      case 'learning.assigned':
        return data.learning && openLearning.length > 0 && (
          <Card key={k} testID="home-learning">
            <CardTitle color={dsg(k).color}>{dsg(k).label ?? 'Learning to do'}</CardTitle>
            {openLearning.slice(0, 3).map((a) => (
              <IconRow key={a.id} icon="school" tone="green" title={a.courseTitle} subtitle={a.dueOn ? `Due ${fmt.date(a.dueOn)}` : 'No due date'} right={a.overdue ? <Badge tone="danger">Overdue</Badge> : undefined} onPress={() => go('/learning')} />
            ))}
          </Card>
        );
      case 'announcements.latest':
        return data.news && (
          <Card key={k} testID="home-announcements">
            <CardTitle right={toAck > 0 ? <Badge tone="warn">{`${toAck} to acknowledge`}</Badge> : undefined} help="home.announcements" color={dsg(k).color}>{dsg(k).label ?? 'Announcements'}</CardTitle>
            {data.news.length === 0 && <Empty>No announcements.</Empty>}
            {data.news.slice(0, 5).map((a) => (
              <ListItem
                key={a.id}
                title={a.title}
                subtitle={`${fmt.date(a.publishedAt)}${a.publishedByName ? ` · ${a.publishedByName}` : ''}`}
                right={a.requiresAck && !a.acknowledgedAt ? <Badge tone="warn">Please acknowledge</Badge> : !a.readAt ? <Badge tone="info">New</Badge> : a.pinned ? <Badge>Pinned</Badge> : undefined}
                onPress={() => go(`/announcements/${a.id}`)}
              />
            ))}
          </Card>
        );
      case 'documents.recent':
        return data.docs && data.docs.length > 0 && (
          <Card key={k} testID="home-documents">
            <CardTitle>Recent documents</CardTitle>
            {data.docs.slice(0, 3).map((d) => <IconRow key={d.id} icon="document-text" tone="pink" title={d.title} subtitle={fmt.date(d.createdAt)} onPress={() => go('/documents')} />)}
          </Card>
        );
      case 'notifications.unread':
        return data.notes && (
          <Card key={k}>
            <CardTitle right={data.notes.unread > 0 ? <Badge tone="info">{`${data.notes.unread} unread`}</Badge> : undefined} help="home.notifications" color={dsg(k).color}>{dsg(k).label ?? 'Notifications'}</CardTitle>
            {data.notes.items.length === 0 && <Empty>Nothing new.</Empty>}
            {data.notes.items.map((n) => (
              <ListItem key={n.id} title={n.title} subtitle={fmt.dateTime(n.createdAt)} right={!n.readAt ? <Badge tone="info">New</Badge> : undefined} />
            ))}
            <Button title="All notifications" kind="secondary" onPress={() => go('/notifications')} />
          </Card>
        );
      default:
        return null;
    }
  };

  const tiles = widgets.map(tile).filter(Boolean);
  const showDock = on('attendance.today') && !!data?.today;
  const rest = widgets.filter((k) => k !== 'attendance.today' || isEmployee);
  let n = 0;
  return (
    <View style={{ flex: 1 }}>
    <Screen onRefresh={reload} refreshing={loading && !!data}>
      {/* Check-in reminder and comp-off pop-ups (3 December 2026), for anyone with their own attendance. */}
      {isEmployee && <DashboardReminders attendance={has('attendance')} leave={has('leave')} timeZone={tz} onChanged={reload} />}
      <Greeting
        hello={partOfDay(tz)}
        name={firstName}
        fullName={me?.user.fullName ?? firstName}
        workspace={me?.tenant.name}
        level={level}
        line={app?.welcome || (data ? ((data.inbox?.length ?? 0) || toAck ? 'Here is what needs you today.' : 'You are all caught up.') : undefined)}
      />
      {/* Check in, breaks and check out first, one tap each, no scrolling (4 December 2026). */}
      {showDock ? (
        <PunchDock
          view={view}
          timeZone={data!.today!.timeZone}
          breaksOn={has('attendance.breaks')}
          punchOn={has('attendance.punch')}
          busy={punchNow.busy}
          pressed={punchNow.pressed}
          result={punchNow.result}
          done={punchNow.done}
          onPunch={(kind, direction) => void punchNow.run(kind, direction)}
          waiting={queue.pending.length}
        />
      ) : !app || (!data && loading) ? (
        <SkeletonCard lines={3} />
      ) : null}
      {day && day.status !== 'in_progress' && day.status !== 'not_in_yet' ? (
        <Notice tone="info">{`Today: ${dayStatus[day.status] ?? day.status}`}</Notice>
      ) : null}
      <DemoBanner show={!!me?.tenant.isDemo} />
      {error && <Notice tone={data ? 'warn' : 'danger'}>{data ? `Showing what was loaded earlier. ${error}` : error}</Notice>}
      {queue.pending.length > 0 && (
        <Notice tone="warn" testID="home-queue">{`${queue.pending.length} punch${queue.pending.length === 1 ? '' : 'es'} waiting to be sent. They are saved on this phone.`}</Notice>
      )}

      {tiles.length > 0 && <Rise index={n++}><TileGrid>{tiles}</TileGrid></Rise>}

      {app && app.quickActions.length > 0 && (
        <Rise index={n++} style={{ gap: 12 }}>
          <Section title="Quick actions" />
          <QuickActions
            actions={app.quickActions.map((a) => ({
              label: a.key === 'attendance.punch' && data?.today ? (view.state === 'on_break' ? 'End break' : view.next === 'out' ? 'Check out' : 'Check in') : a.name,
              icon: a.icon,
              tone: MODULE_TONE[a.module] ?? 'violet',
              onPress: () => go(a.route),
              testID: ACTION_ID[a.key] ?? `qa-${a.key.replace('.', '-')}`,
            }))}
          />
        </Rise>
      )}

      {rest.map((k) => {
        const c = card(k);
        return c ? <Rise key={k} index={n++}>{c}</Rise> : null;
      })}
      {app && app.widgets.length === 0 && app.quickActions.length === 0 && (
        <Card>
          <Text muted>Your company has not chosen anything for the Home screen yet. Use the bottom bar or More to open a module.</Text>
        </Card>
      )}
    </Screen>
    {/* Holiday, festival and weekend greetings: a quick picture when the app opens, gone within 4 seconds. */}
    <HolidayFlash greetings={data?.greetings} onOpenCalendar={() => go('/holidays')} />
    </View>
  );
}

/**
 * The greeting at the top of Home: the person's initials, "Good evening" with a waving hand, their first name large,
 * and their level and workspace. Compact, so the check-in dock below it is in sight without scrolling on any phone.
 */
function Greeting({ hello, name, fullName, workspace, level, line }: { hello: string; name: string; fullName: string; workspace?: string; level?: string; line?: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const small = width < 360;
  return (
    <Rise testID="home-hero" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 2 }}>
      <Avatar name={fullName || name || '?'} size={small ? 44 : 50} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {workspace ? <Text size={11} weight="800" numberOfLines={1} style={{ color: t.accent, letterSpacing: 1.1, textTransform: 'uppercase' }}>{workspace}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text accessibilityRole="header" size={small ? 19 : 22} weight="900" numberOfLines={2} style={{ letterSpacing: -0.4, flexShrink: 1 }}>{name ? `${hello}, ${name}` : hello}</Text>
          <Wave size={small ? 18 : 20} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 }}>
          {level ? (
            <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: alpha(t.accent, 0.12) }}>
              <Text size={11} weight="700" style={{ color: t.accent }} numberOfLines={1}>{level}</Text>
            </View>
          ) : null}
        </View>
        {line ? <Text size={12.5} muted numberOfLines={2} style={{ marginTop: 2 }}>{line}</Text> : null}
      </View>
    </Rise>
  );
}
