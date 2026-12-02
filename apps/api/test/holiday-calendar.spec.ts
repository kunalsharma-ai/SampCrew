import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarMarkInput, greetingFor, greetingsFrom, markToSchedule, occasionEmoji, occasionTheme, scheduleToMark, type CalendarDay } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const todayUtc = new Date().toISOString().slice(0, 10);
/** Monday two weeks back: every day of that week is in the past in every time zone. */
const W = (() => {
  let d = plus(todayUtc, -14);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = plus(d, -1);
  return d;
})();
/** A Wednesday at least three weeks ahead. */
const F = (() => {
  let d = plus(todayUtc, 21);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 3) d = plus(d, 1);
  return d;
})();

describe('holiday calendar: occasions and greetings (contracts)', () => {
  it('picks emojis and colours that fit the occasion', () => {
    expect(occasionTheme('Christmas', 'festival').emojis[0]).toBe('🎄');
    expect(occasionTheme('Diwali', 'festival').emojis[0]).toBe('🪔');
    expect(occasionTheme('Eid al-Fitr', 'public').emojis[0]).toBe('🌙');
    expect(occasionTheme('Annual Day', 'event').emojis[0]).toBe('🎉');
    expect(occasionTheme('Long weekend', 'weekend').emojis[0]).toBe('😎');
    // An emoji chosen by HR comes first.
    expect(occasionEmoji('Founders day', 'company', '🚀')).toBe('🚀');
  });

  it('says no check-in is needed on holidays and weekends, and to check in on a company event', () => {
    const xmas = greetingFor({ date: '2026-12-25', kind: 'festival', name: 'Christmas' }, 'today');
    expect(xmas.headline).toBe('Happy Christmas! 🎄');
    expect(xmas.message).toMatch(/don't need to check in or check out/);
    expect(xmas.checkInNeeded).toBe(false);
    const eve = greetingFor({ date: '2026-12-25', kind: 'festival', name: 'Christmas' }, 'tomorrow');
    expect(eve.headline).toBe('Tomorrow is Christmas! 🎄');
    expect(eve.message).toMatch(/No check-in or check-out needed tomorrow/);
    const event = greetingFor({ date: '2026-12-18', kind: 'event', name: 'Annual Day' }, 'today');
    expect(event.checkInNeeded).toBe(true);
    expect(event.message).toMatch(/check in as usual/);
    expect(greetingFor({ date: '2026-12-05', kind: 'weekly_off', name: 'Weekend' }, 'today').headline).toMatch(/It's the weekend/);
  });

  it('reminds the day before, counts long breaks and does not repeat the same break', () => {
    const day = (date: string, kind: CalendarDay['kind'], name: string): [string, CalendarDay] => [date, { date, kind, name, emoji: '', source: 'mark', markId: null }];
    // Thursday 24 Dec 2026 is a working day; Friday is Christmas, then the weekend: a 3-day break starts tomorrow.
    const days = new Map([day('2026-12-25', 'festival', 'Christmas'), day('2026-12-26', 'weekly_off', 'Weekend'), day('2026-12-27', 'weekly_off', 'Weekend')]);
    const on = { reminderDayBefore: true, weekendGreeting: true };
    const thu = greetingsFrom(days, '2026-12-24', on);
    expect(thu.today).toBeNull();
    expect(thu.tomorrow?.name).toBe('Christmas');
    expect(thu.tomorrow?.spanDays).toBe(3);
    expect(thu.tomorrow?.message).toMatch(/3-day break/);
    // On Christmas itself: today's greeting, and no "weekend starts tomorrow" (the break already started).
    const fri = greetingsFrom(days, '2026-12-25', on);
    expect(fri.today?.headline).toBe('Happy Christmas! 🎄');
    expect(fri.tomorrow).toBeNull();
    // Saturday: the weekend, once.
    expect(greetingsFrom(days, '2026-12-26', on).tomorrow).toBeNull();
    // Settings: no reminder the day before, no weekend greeting.
    expect(greetingsFrom(days, '2026-12-24', { reminderDayBefore: false, weekendGreeting: true }).tomorrow).toBeNull();
    expect(greetingsFrom(days, '2026-12-26', { reminderDayBefore: true, weekendGreeting: false }).today).toBeNull();
  });

  it('maps calendar kinds to schedule entries and back, and checks the input', () => {
    for (const k of ['festival', 'public', 'company', 'event', 'weekend'] as const) {
      const s = markToSchedule(k);
      expect(scheduleToMark(s.dayType, s.holidayKind)).toBe(k);
    }
    expect(calendarMarkInput.safeParse({ kind: 'festival', name: 'Diwali', startDate: '2026-11-08', endDate: '2026-11-07' }).success).toBe(false);
    expect(calendarMarkInput.safeParse({ kind: 'festival', name: 'Diwali', startDate: '2026-11-01', endDate: '2026-12-15' }).success).toBe(false);
    expect(calendarMarkInput.safeParse({ kind: 'festival', name: 'Diwali', startDate: '2026-11-08', emoji: '🪔' }).success).toBe(true);
  });
});

/**
 * The holiday calendar through the API (1 December 2026): who may mark days (Super always, HR while allowed, Employee
 * only when allowed), everyone sees the year, attendance never marks absent or late on a marked holiday, a company
 * event never changes the day, and the dashboard greeting.
 */
describe('holiday calendar (API)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let ws: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const code = (res: { body: Any }) => res.body?.error?.code as string | undefined;
  const dayOf = async (who: string, date: string) => (await pool.one('attendance_days', { employee_id: ids[who], work_date: date })) as Any | null;
  const recompute = async (who: string, from = W, to = plus(W, 6)) => ok(await api(app, owner).post('/attendance/recompute').send({ employeeId: ids[who], from, to }));
  const punchAt = async (who: string, date: string, time: string) => {
    await pool.insert('attendance_events', { tenant_id: t.id, employee_id: ids[who], source: 'import', source_event_id: randomUUID(), captured_at: new Date(`${date}T${time}:00+05:30`), direction: 'unknown' });
  };
  const settings = (body: Partial<Record<'hrMayMark' | 'employeeMayMark' | 'reminderDayBefore' | 'weekendGreeting', boolean>>) =>
    api(app, owner).put('/holiday-calendar/settings').send({ hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true, ...body });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Pune', code: 'PUN', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr', 'documents'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (key: string, first: string, body: Record<string, unknown>) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', ...body }), 201).employee.id;
    };
    const m1 = await addMember(pool, t, { name: 'Esha Staff' });
    const m2 = await addMember(pool, t, { name: 'Farid Staff' });
    await hire('hr', 'Hema', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('e1', 'Esha', { membershipId: m1.membershipId, hrWorkspaceId: ws });
    await hire('e2', 'Farid', { membershipId: m2.membershipId, hrWorkspaceId: ws });
    await hire('c1', 'Cyra', { hrWorkspaceId: null });
    tokens.e1 = (await login(app, m1.email)).accessToken;
    tokens.e2 = (await login(app, m2.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('1. every level sees the year; the defaults let the Super Workspace and HR mark days, not Employee Workspace', async () => {
    const year = Number(W.slice(0, 4));
    const sup = ok(await api(app, owner).get(`/holiday-calendar?year=${year}`));
    expect(sup.year).toBe(year);
    expect(sup.canMark).toBe(true);
    expect(sup.canChangeSettings).toBe(true);
    expect(sup.markScope).toBe('Everyone in the company');
    expect(sup.settings).toEqual({ hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true });
    // Weekends are on the calendar for everyone.
    expect(sup.days.some((d: Any) => d.kind === 'weekly_off')).toBe(true);
    const h = ok(await api(app, hr).get(`/holiday-calendar?year=${year}`));
    expect(h.canMark).toBe(true);
    expect(h.canChangeSettings).toBe(false);
    expect(h.markScope).toMatch(/Pune/);
    const e = ok(await api(app, tokens.e1!).get(`/holiday-calendar?year=${year}`));
    expect(e.canMark).toBe(false);
    expect(e.markBlockedReason).toMatch(/Super Workspace and HR Workspaces/);
    expect(code(await api(app, tokens.e1!).post('/holiday-calendar/marks').send({ kind: 'festival', name: 'Holi', startDate: F }))).toBe('calendar_marking_off');
    expect(code(await api(app, hr).put('/holiday-calendar/settings').send({ hrMayMark: true, employeeMayMark: true, reminderDayBefore: true, weekendGreeting: true }))).toBe('super_workspace_only');
  });

  it('2. a festival marked by the Super Workspace: nobody is absent or late that day, and everyone sees it', async () => {
    const day = plus(W, 2);
    // Before: Esha punched in at 11:30 (late), Farid did not come (absent).
    await punchAt('e1', day, '11:30');
    await punchAt('e1', day, '19:00');
    await recompute('e1');
    await recompute('e2');
    expect((await dayOf('e1', day))?.flags).toContain('late');
    expect((await dayOf('e2', day))?.status).toBe('absent');

    const mark = ok(await api(app, owner).post('/holiday-calendar/marks').send({ kind: 'festival', name: 'Diwali', startDate: day, emoji: '🪔' }), 201);
    expect(mark).toMatchObject({ kind: 'festival', name: 'Diwali', emoji: '🪔', startDate: day, endDate: day, covers: 'Everyone', canEdit: true });
    // Attendance is recomputed: a holiday, never absent or late.
    const e1 = await dayOf('e1', day);
    expect(e1?.status).toBe('holiday');
    expect(e1?.late_minutes).toBe(0);
    expect(e1?.flags).not.toContain('late');
    expect((await dayOf('e2', day))?.status).toBe('holiday');
    expect(await pool.one('late_reminders', { employee_id: ids.e1, work_date: day, status: 'sent' })).toBeFalsy();
    // Every level sees it, with its emoji; the employee was told.
    for (const token of [owner, hr, tokens.e2!]) {
      const v = ok(await api(app, token).get(`/holiday-calendar?year=${day.slice(0, 4)}`));
      expect(v.days.find((d: Any) => d.date === day)).toMatchObject({ kind: 'festival', name: 'Diwali', emoji: '🪔', source: 'mark' });
      expect(v.marks.find((m: Any) => m.id === mark.id)).toBeTruthy();
    }
    expect(await pool.one('notifications', { tenant_id: t.id, title: { $regex: 'Diwali added to the holiday calendar' } })).toBeTruthy();
    // A second mark on the same day for the same people is refused.
    expect(code(await api(app, owner).post('/holiday-calendar/marks').send({ kind: 'company', name: 'Another', startDate: day }))).toBe('calendar_day_taken');
    // HR of Pune may not change a company-wide day.
    const view = ok(await api(app, hr).get(`/holiday-calendar?year=${day.slice(0, 4)}`));
    expect(view.marks.find((m: Any) => m.id === mark.id).canEdit).toBe(false);
    expect(code(await api(app, hr).put(`/holiday-calendar/marks/${mark.id}`).send({ kind: 'festival', name: 'Deepavali', startDate: day }))).toBe('calendar_mark_not_yours');
    // Removing it puts attendance back.
    expect((await api(app, owner).delete(`/holiday-calendar/marks/${mark.id}`)).status).toBe(204);
    expect((await dayOf('e2', day))?.status).toBe('absent');
    expect((await dayOf('e1', day))?.flags).toContain('late');
  });

  it('3. HR marks days for its own HR Workspace only; a company event never changes the day', async () => {
    const day = plus(W, 3);
    const mark = ok(await api(app, hr).post('/holiday-calendar/marks').send({ kind: 'company', name: 'Pune foundation day', startDate: day }), 201);
    expect(mark.covers).toBe('Pune');
    await recompute('c1');
    expect((await dayOf('e2', day))?.status).toBe('holiday');
    // Cyra is not in Pune: an ordinary working day.
    expect((await dayOf('c1', day))?.status).toBe('absent');
    const cyra = ok(await api(app, owner).get(`/holiday-calendar?year=${day.slice(0, 4)}`));
    expect(cyra.marks.find((m: Any) => m.id === mark.id)).toMatchObject({ covers: 'Pune', canEdit: true });
    // Change the name and turn it into a festival.
    const changed = ok(await api(app, hr).put(`/holiday-calendar/marks/${mark.id}`).send({ kind: 'festival', name: 'Ganesh Chaturthi', startDate: day }));
    expect(changed).toMatchObject({ kind: 'festival', name: 'Ganesh Chaturthi', emoji: '🐘' });

    // A company event: shown and greeted, but Farid is still absent (a working day).
    const ev = ok(await api(app, owner).post('/holiday-calendar/marks').send({ kind: 'event', name: 'Annual Day', startDate: plus(W, 4) }), 201);
    await recompute('e2');
    expect((await dayOf('e2', plus(W, 4)))?.status).toBe('absent');
    const v = ok(await api(app, tokens.e2!).get(`/holiday-calendar?year=${day.slice(0, 4)}`));
    expect(v.days.find((d: Any) => d.date === plus(W, 4))).toMatchObject({ kind: 'event', name: 'Annual Day' });
    ok(await api(app, owner).delete(`/holiday-calendar/marks/${ev.id}`), 204);
  });

  it('4. the Super Workspace turns HR marking off and Employee marking on', async () => {
    ok(await settings({ hrMayMark: false, employeeMayMark: true }));
    expect(code(await api(app, hr).post('/holiday-calendar/marks').send({ kind: 'festival', name: 'Onam', startDate: F }))).toBe('calendar_marking_off');
    // The schedule page follows the same switch for holidays (WFH days are not affected).
    expect(code(await api(app, hr).post('/attendance/schedules').send({ dayType: 'holiday', pattern: 'dates', startDate: F, endDate: F, reason: 'Onam', appliesTo: 'all' }))).toBe('calendar_marking_off');
    expect((await api(app, hr).get(`/holiday-calendar?year=${F.slice(0, 4)}`)).body.canMark).toBe(false);

    // Esha (Employee Workspace) marks a festival: it covers Pune's people, and only she (or above) changes it.
    const mine = ok(await api(app, tokens.e1!).post('/holiday-calendar/marks').send({ kind: 'festival', name: 'Holi', startDate: F }), 201);
    expect(mine.covers).toBe('Pune');
    const farid = ok(await api(app, tokens.e2!).get(`/holiday-calendar?year=${F.slice(0, 4)}`));
    expect(farid.days.find((d: Any) => d.date === F)).toMatchObject({ kind: 'festival', name: 'Holi', emoji: '🎨' });
    expect(farid.marks.find((m: Any) => m.id === mine.id).canEdit).toBe(false);
    expect(code(await api(app, tokens.e2!).put(`/holiday-calendar/marks/${mine.id}`).send({ kind: 'festival', name: 'Holi!', startDate: F }))).toBe('calendar_mark_not_yours');
    ok(await api(app, tokens.e1!).put(`/holiday-calendar/marks/${mine.id}`).send({ kind: 'festival', name: 'Holi', startDate: F, endDate: plus(F, 1) }));
    // The Super Workspace changes or removes anyone's mark.
    ok(await api(app, owner).delete(`/holiday-calendar/marks/${mine.id}`), 204);
    ok(await settings({}));
  });

  it('5. greets today and reminds the day before', async () => {
    const tz = (await pool.one('tenants', { id: t.id }))?.timezone as string;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const tomorrow = plus(today, 1);
    // Nothing marked: whatever today is, tomorrow is a company holiday now.
    const m = ok(await api(app, owner).post('/holiday-calendar/marks').send({ kind: 'company', name: 'Founders Day', startDate: tomorrow }), 201).id as string;
    const g = ok(await api(app, tokens.e2!).get('/holiday-calendar/greetings'));
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      expect(g.today).toBeNull();
      expect(g.tomorrow).toMatchObject({ date: tomorrow, kind: 'company', name: 'Founders Day', when: 'tomorrow', checkInNeeded: false });
      expect(g.tomorrow.emojis[0]).toBe('🎂');
    }
    ok(await api(app, owner).put(`/holiday-calendar/marks/${m}`).send({ kind: 'festival', name: 'Christmas', startDate: today, endDate: tomorrow }));
    const now = ok(await api(app, tokens.e2!).get('/holiday-calendar/greetings'));
    expect(now.today).toMatchObject({ kind: 'festival', name: 'Christmas', headline: 'Happy Christmas! 🎄', checkInNeeded: false });
    expect(now.today.message).toMatch(/don't need to check in or check out/);
    expect(now.today.spanDays).toBeGreaterThanOrEqual(2);
    // The Super Workspace (no employee record needed) sees the company's greeting too.
    expect(ok(await api(app, owner).get('/holiday-calendar/greetings')).today?.name).toBe('Christmas');
    ok(await api(app, owner).delete(`/holiday-calendar/marks/${m}`), 204);
  });
});
