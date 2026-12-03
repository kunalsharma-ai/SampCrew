import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const IST = '+05:30';
const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const istNow = () => new Date(Date.now() + 330 * 60_000);
const istToday = () => istNow().toISOString().slice(0, 10);
const istMinute = () => istNow().getUTCHours() * 60 + istNow().getUTCMinutes();
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Monday two weeks back: every day of that week is in the past. */
const W = (() => {
  let d = plus(istToday(), -14);
  while (dow(d) !== 1) d = plus(d, -1);
  return d;
})();
const SAT = plus(W, 5);
const SUN = plus(W, 6);

/**
 * Kunal's list of 3 December 2026, items 7, 12, 15 and 16 through the API:
 * - a new hire (or anyone) with no check-in yet is "not in yet", never present in the register or reports;
 * - the Saturday / Sunday weekly off (WO) switches of Add Employee mark those days WO by themselves, a Saturday
 *   switched to a working day is worked, and a public holiday on it stays a holiday;
 * - comp-off needs an actual check-in on the weekly off or holiday, and the dashboard lists the days to apply for;
 * - the check-in reminder once the shift has started without a check-in.
 */
describe('attendance reminders, new hires, weekly off switches and comp-off', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const statusOf = async (who: string, date: string) => ((await pool.one('attendance_days', { employee_id: ids[who], work_date: date })) as Any | null)?.status as string | undefined;
  const punch = async (who: string, date: string, time: string, direction: 'in' | 'out') => {
    await pool.insert('attendance_events', { tenant_id: t.id, employee_id: ids[who], source: 'import', source_event_id: randomUUID(), captured_at: new Date(`${date}T${time}:00${IST}`), direction });
  };
  const recompute = async (who: string, from = W, to = plus(W, 6)) => ok(await api(app, owner).post('/attendance/recompute').send({ employeeId: ids[who], from, to }));
  const hire = async (key: string, first: string, body: Record<string, unknown>) => {
    const m = await addMember(pool, t, { name: `${first} Test` });
    ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: plus(W, -30), probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', membershipId: m.membershipId, ...body }), 201).employee.id;
    tokens[key] = (await login(app, m.email)).accessToken;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('item 7: someone added today with no check-in is "not in yet", not present, in the day and the register', async () => {
    await hire('fresh', 'Navya', { dateOfJoining: istToday() });
    const today = ok(await api(app, tokens.fresh!).get('/attendance/today'));
    // Until the day closes (no shift: midnight), a day without a check-in is never "in progress" or present.
    // Just after midnight the open work day can still be yesterday, before she joined: nothing to check then.
    if (today.dayType === 'working' && today.date === istToday()) {
      expect(today.day.status).toBe('not_in_yet');
      const reg = ok(await api(app, owner).get(`/attendance/register?month=${istToday().slice(0, 7)}`));
      const row = reg.rows.find((r: Any) => r.employeeId === ids.fresh);
      expect(row.totals.present).toBe(0);
      expect(row.cells.filter(Boolean).map((c: Any) => c.status)).toEqual(['not_in_yet']);
    }
    // Days before joining are not counted at all.
    const days = ok(await api(app, owner).get(`/attendance/days?employeeId=${ids.fresh}&from=${plus(istToday(), -3)}&to=${istToday()}`));
    expect(days.days.filter((d: Any) => d.workDate < istToday())).toEqual([]);
  });

  it('item 15: Saturday and Sunday weekly off switches at hire mark those days WO by themselves', async () => {
    // The company gives Saturday and Sunday off (the default calendar). Switching Saturday's weekly off off makes it a
    // working day for this person only; switching Wednesday off (a working day) makes it their weekly off.
    await hire('sixday', 'Sami', { schedule: { arrangement: 'office', workingDays: [1, 2, 3, 4, 5, 6], homeDays: [] } });
    await hire('normal', 'Nora', {});
    const rules = await pool.find('work_schedule_rules', { tenant_id: t.id, employee_ids: ids.sixday, removed_at: null });
    // Their own week is kept as chosen (Sunday off), and the Saturday the company gives off becomes a working day.
    expect(rules.map((r) => [r.day_type, r.weekdays]).sort()).toEqual([['weekly_off', [0]], ['working', [6]]]);
    const reason = rules.find((r) => r.day_type === 'working')!.reason;
    expect(reason).toMatch(/weekly off switched off at hire/);
    await punch('sixday', SAT, '09:30', 'in');
    await punch('sixday', SAT, '18:30', 'out');
    for (const who of ['sixday', 'normal']) await recompute(who);
    expect(await statusOf('sixday', SAT)).toBe('present');
    expect(await statusOf('sixday', SUN)).toBe('weekly_off');
    expect(await statusOf('normal', SAT)).toBe('weekly_off');
    expect(await statusOf('normal', SUN)).toBe('weekly_off');

    // A public holiday on that Saturday stays a holiday for the six-day person.
    const cal = await pool.one('holiday_calendars', { tenant_id: t.id, is_default: true });
    await pool.insert('holidays', { tenant_id: t.id, calendar_id: cal!.id, holiday_date: plus(SAT, 7), name: 'Founders Day', is_optional: false });
    await recompute('sixday', plus(W, 7), plus(W, 13));
    expect(await statusOf('sixday', plus(SAT, 7))).toBe('holiday');

    // Sunday switched on as a working day and Friday as a weekly off.
    await hire('sunworker', 'Suri', { schedule: { arrangement: 'office', workingDays: [0, 1, 2, 3, 4], homeDays: [] } });
    const r2 = await pool.find('work_schedule_rules', { tenant_id: t.id, employee_ids: ids.sunworker, removed_at: null }, { sort: { day_type: 1 } });
    expect(r2.map((r) => [r.day_type, r.weekdays]).sort()).toEqual([['weekly_off', [5, 6]], ['working', [0]]]);
    await recompute('sunworker');
    expect(await statusOf('sunworker', plus(W, 4))).toBe('weekly_off');
    expect(await statusOf('sunworker', SUN)).toBe('absent');
    expect(await statusOf('sunworker', SAT)).toBe('weekly_off');
  });

  it('item 12: comp-off needs a check-in on the day off; the dashboard lists the days worked and not asked for yet', async () => {
    ok(await api(app, owner).post('/leave/types').send({ code: 'CO', name: 'Compensatory Off', kind: 'comp_off' }), 201);
    await hire('weekend', 'Wira', {});
    // Nothing worked: nothing to offer, and asking for the Sunday is refused.
    expect(ok(await api(app, tokens.weekend!).get('/leave/comp-off/eligible'))).toEqual({ available: true, days: [] });
    const refused = await api(app, tokens.weekend!).post('/leave/comp-off').send({ workDate: SUN, days: '1', reason: 'Release night' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('not_worked');

    // Worked a full day on Saturday and three hours on Sunday.
    await punch('weekend', SAT, '10:00', 'in');
    await punch('weekend', SAT, '19:00', 'out');
    await punch('weekend', SUN, '11:00', 'in');
    await punch('weekend', SUN, '14:00', 'out');
    await recompute('weekend');
    const listed = ok(await api(app, tokens.weekend!).get('/leave/comp-off/eligible'));
    expect(listed.days.map((d: Any) => [d.workDate, d.dayKind, d.label, d.suggestedDays])).toEqual([
      [SUN, 'weekly_off', 'Sunday', '0.5'],
      [SAT, 'weekly_off', 'Saturday', '1'],
    ]);
    // Nine hours on the punches; the shift's unpaid break may come off.
    expect(listed.days[1].workedMinutes).toBeGreaterThanOrEqual(480);

    // Applying for the Sunday takes it off the list; the Saturday stays offered.
    ok(await api(app, tokens.weekend!).post('/leave/comp-off').send({ workDate: SUN, days: '0.5', reason: 'Release night support' }), 201);
    expect(ok(await api(app, tokens.weekend!).get('/leave/comp-off/eligible')).days.map((d: Any) => d.workDate)).toEqual([SAT]);
    // A working day with a check-in is still not comp-off.
    await punch('weekend', plus(W, 2), '09:30', 'in');
    await recompute('weekend');
    expect((await api(app, tokens.weekend!).post('/leave/comp-off').send({ workDate: plus(W, 2), days: '1', reason: 'Normal day' })).body.error.code).toBe('working_day');
    // Someone without an employee record gets nothing to apply for.
    expect(ok(await api(app, owner).get('/leave/comp-off/eligible'))).toEqual({ available: false, days: [] });
  });

  it('item 16 / issue #139: the check-in reminder shows in the first 30 minutes of the shift without a check-in, and goes after checking in', async () => {
    // Timings that started 5 minutes ago and 2 hours ago, so the test means the same at (almost) any hour.
    const minute = istMinute();
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (minute < 130 || minute > 1180) return;
    const shift = ok(await api(app, owner).post('/shifts/templates').send({ code: 'NOWISH', name: 'Just started', startTime: hhmm(minute - 5), endTime: hhmm(minute + 240), graceLateMinutes: 0 }), 201);
    const earlier = ok(await api(app, owner).post('/shifts/templates').send({ code: 'EARLIER', name: 'Started earlier', startTime: hhmm(minute - 120), endTime: hhmm(minute + 240), graceLateMinutes: 0 }), 201);
    ok(await api(app, owner).put('/attendance/policies').send({ locationId: null, geofenceMode: 'off', earlyWindowMinutes: 30 }));
    await hire('late', 'Lalit', { defaultShiftId: shift.id });
    const first = ok(await api(app, tokens.late!).get('/attendance/check-in-reminder'));
    const today = ok(await api(app, tokens.late!).get('/attendance/today'));
    if (today.dayType !== 'working') { expect(first.reminder).toBeNull(); return; }
    expect(first.reminder).toMatchObject({ date: istToday(), shiftName: 'Just started', startsAt: hhmm(minute - 5), late: true });
    expect(first.reminder.minutesPast).toBeGreaterThanOrEqual(4);
    // It stops 30 minutes after the start (10:00 to 10:30 for a 10:00 shift).
    expect(Date.parse(first.reminder.until) - Date.parse(first.reminder.dueSince)).toBe(30 * 60_000);
    // Someone whose shift started 2 hours ago is past the window: no pop-up any more.
    await hire('earlier', 'Esha', { defaultShiftId: earlier.id });
    expect(ok(await api(app, tokens.earlier!).get('/attendance/check-in-reminder')).reminder).toBeNull();
    ok(await api(app, tokens.late!).post('/attendance/punch').send({ direction: 'in', source: 'web', clientEventId: `test-${randomUUID()}` }), 201);
    expect(ok(await api(app, tokens.late!).get('/attendance/check-in-reminder')).reminder).toBeNull();
    // On approved leave for the day there is nothing to remind about either.
    await hire('away', 'Asha', { defaultShiftId: shift.id });
    expect(ok(await api(app, tokens.away!).get('/attendance/check-in-reminder')).reminder).not.toBeNull();
    const cl = (ok(await api(app, owner).get('/leave/types')) as unknown as Any[]).find((x) => x.code === 'CL')!;
    await pool.insert('leave_requests', { tenant_id: t.id, employee_id: ids.away, leave_type_id: cl.id, start_date: istToday(), end_date: istToday(), start_half: 'full', end_half: 'full', status: 'approved', days: '1.00', reason: 'Away' });
    expect(ok(await api(app, tokens.away!).get('/attendance/check-in-reminder')).reminder).toBeNull();
  });
});
