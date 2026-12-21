import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leaveMath, plannedDay, scheduleFor, scheduleProblems, type ScheduleRule } from '@crew/contracts';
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
/**
 * Monday about two weeks ahead, for leave counted around a future holiday. Its Monday-to-Friday stays inside one
 * year, because leave that crosses 31 December is refused (spans_years) and must be split.
 */
const N = (() => {
  let d = plus(todayUtc, 14);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = plus(d, 1);
  // Late December: use the week before (still a week or more ahead) rather than one in a year without balances yet.
  if (d.slice(0, 4) !== plus(d, 4).slice(0, 4)) d = plus(d, -7) >= plus(todayUtc, 7) ? plus(d, -7) : plus(d, 7);
  // A Monday-to-Friday leave must stay in one year (leave across 31 December is split per year).
  while (d.slice(0, 4) !== plus(d, 4).slice(0, 4)) d = plus(d, 7);
  return d;
})();

/**
 * Issue #93 (28 November 2026 feedback) through the API: deleting a custom field and an asset, adjusting a leave
 * balance from the Super Workspace, leave applied only by the employee, HR's own attendance kept apart from the
 * attendance they look after, and work schedule & holiday management (holidays, weekly offs, WFH and special
 * working days for everyone, selected people or one person) feeding attendance, leave and calendars.
 */
describe('Issue #93', () => {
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
  const statusOf = async (who: string, date: string) => (await dayOf(who, date))?.status as string | undefined;
  const recompute = async (who: string, from = W, to = plus(W, 6)) => ok(await api(app, owner).post('/attendance/recompute').send({ employeeId: ids[who], from, to }));
  const schedule = (token: string, body: Record<string, unknown>) => api(app, token).post('/attendance/schedules').send({ pattern: 'dates', appliesTo: 'all', ...body });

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
    await hire('owner', 'Omar', { membershipId: t.ownerMembershipId, hrWorkspaceId: null });
    await hire('hr', 'Hema', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('e1', 'Esha', { membershipId: m1.membershipId, hrWorkspaceId: ws });
    await hire('e2', 'Farid', { membershipId: m2.membershipId, hrWorkspaceId: ws });
    await hire('c1', 'Cyra', { hrWorkspaceId: null });
    tokens.e1 = (await login(app, m1.email)).accessToken;
    tokens.e2 = (await login(app, m2.email)).accessToken;
    for (const who of ['e1', 'e2', 'c1']) await recompute(who);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('1. deletes a custom field (and an asset) instead of failing with a server error', async () => {
    const f = ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Blood Group', type: 'short_text', required: true }), 201);
    const g = ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Shirt', type: 'dropdown', options: [{ value: 's', label: 'S' }, { value: 'm', label: 'M' }], viewRoles: ['hr_workspace'], editRoles: ['hr_workspace'] }), 201);
    expect(ok(await api(app, owner).delete(`/custom-fields/${f.id}`))).toEqual({ archived: false, valuesKept: 0 });
    expect(ok(await api(app, owner).delete(`/custom-fields/${g.id}`))).toEqual({ archived: false, valuesKept: 0 });
    const left = ok(await api(app, owner).get('/custom-fields?entity=employee')) as unknown as Any[];
    expect(left.map((x) => x.id)).not.toContain(f.id);
    expect(await pool.one('custom_fields', { id: f.id })).toBeFalsy();
    expect(await pool.one('audit_events', { tenant_id: t.id, action: 'custom_field.deleted', resource_id: f.id })).toBeTruthy();

    const cats = ok(await api(app, owner).get('/assets/categories')) as unknown as Any[];
    const a = ok(await api(app, owner).post('/assets').send({ name: 'Spare mouse', categoryId: cats[0]!.id }), 201);
    expect((await api(app, owner).delete(`/assets/${a.id}`)).status).toBe(204);
    expect(await pool.one('assets', { id: a.id })).toBeFalsy();
  });

  it('2. the Super Workspace adjusts a leave balance; rows say who may be adjusted', async () => {
    const types = ok(await api(app, owner).get('/leave/types')) as unknown as Any[];
    const cl = types.find((x) => x.code === 'CL')!;
    const r = ok(await api(app, owner).post('/leave/adjustments').send({ employeeId: ids.e1, leaveTypeId: cl.id, quantity: '3', note: 'Opening days' }), 201);
    expect(r.balances.find((b: Any) => b.leaveTypeId === cl.id).available).toBe('3.00');
    // HR of the Pune HR Workspace adjusts their own people too, but not their own balance.
    ok(await api(app, hr).post('/leave/adjustments').send({ employeeId: ids.e2, leaveTypeId: cl.id, quantity: '2', note: 'Opening days' }), 201);
    const self = await api(app, hr).post('/leave/adjustments').send({ employeeId: ids.hr, leaveTypeId: cl.id, quantity: '2', note: 'For me' });
    expect(self.status).toBe(403);
    const overview = ok(await api(app, owner).get('/leave/balances/overview'));
    const row = (id: string) => overview.rows.find((x: Any) => x.employeeId === id);
    expect(row(ids.e1).canAdjust).toBe(true);
    expect(row(ids.owner).canAdjust).toBe(false);
    // Someone the person cannot see at all is still "not found".
    expect((await api(app, tokens.e1!).post('/leave/adjustments').send({ employeeId: ids.c1, leaveTypeId: cl.id, quantity: '1', note: 'Nope nope' })).status).toBe(404);
  });

  it('3. only the employee applies for their own leave; HR and the Super Workspace cannot apply for someone else', async () => {
    const types = ok(await api(app, owner).get('/leave/types')) as unknown as Any[];
    const cl = types.find((x) => x.code === 'CL')!;
    const behalf = await api(app, owner).post('/leave/requests').send({ employeeId: ids.e1, leaveTypeId: cl.id, startDate: plus(N, 1), endDate: plus(N, 1), reason: 'For them' });
    expect(behalf.status).toBe(403);
    expect(code(behalf)).toBe('leave_self_only');
    expect(code(await api(app, hr).post('/leave/requests/preview').send({ employeeId: ids.e2, leaveTypeId: cl.id, startDate: plus(N, 1), endDate: plus(N, 1) }))).toBe('leave_self_only');
    const own = await api(app, tokens.e1!).post('/leave/requests').send({ leaveTypeId: cl.id, startDate: plus(N, 1), endDate: plus(N, 1), reason: 'Family visit' });
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    ok(await api(app, tokens.e1!).post(`/leave/requests/${own.body.id}/cancel`).send({ reason: 'Plans changed' }), 201);
  });

  it('5/4. the attendance HR looks after never includes their own; their own is asked for by itself', async () => {
    const o = ok(await api(app, hr).get(`/attendance/overview?from=${W}&to=${plus(W, 4)}`));
    expect(o.me.employeeId).toBe(ids.hr);
    const people = ok(await api(app, hr).get(`/attendance/overview/people?from=${W}&to=${plus(W, 4)}&pageSize=200`));
    const names = people.rows.map((r: Any) => r.employeeId);
    expect(names).toEqual(expect.arrayContaining([ids.e1, ids.e2]));
    expect(names).not.toContain(ids.hr);
    expect(o.cards.employees).toBe(people.total);
    const mine = ok(await api(app, hr).get(`/attendance/overview/records?from=${W}&to=${plus(W, 4)}&employeeId=${ids.hr}&pageSize=31`));
    expect(mine.rows.every((r: Any) => r.employeeId === ids.hr)).toBe(true);
  });

  describe('work schedule & holiday management', () => {
    let holiday: string;
    let fridays: string;

    it('only HR Workspace and the Super Workspace manage it, with the rules checked', async () => {
      expect((await schedule(tokens.e1!, { dayType: 'holiday', startDate: plus(W, 1), endDate: plus(W, 1), reason: 'My own holiday' })).status).toBe(403);
      expect((await api(app, tokens.e1!).get('/attendance/schedules')).status).toBe(403);
      const bad = await schedule(owner, { dayType: 'holiday', startDate: plus(W, 2), endDate: plus(W, 1), reason: 'x' });
      expect(bad.status).toBe(422);
      const fields = Object.fromEntries((bad.body.error.details as { path: string; message: string }[]).map((d) => [d.path, d.message]));
      expect(fields).toMatchObject({ endDate: 'The last date is before the first', reason: 'Give a reason of at least 3 characters' });
      expect((await schedule(owner, { dayType: 'wfh', pattern: 'weekly', startDate: W, weekdays: [], reason: 'Weekly WFH' })).status).toBe(422);
      expect((await schedule(owner, { dayType: 'wfh', startDate: W, endDate: W, reason: 'Some people', appliesTo: 'selected', employeeIds: [] })).status).toBe(422);
    });

    it('a company holiday for everyone: nobody is absent that day, and leave around it does not count it', async () => {
      expect(await statusOf('e1', plus(W, 1))).toBe('absent');
      const h = ok(await schedule(owner, { dayType: 'holiday', holidayKind: 'company', startDate: plus(W, 1), endDate: plus(W, 1), reason: 'Founders day' }), 201);
      holiday = h.id;
      expect(h).toMatchObject({ dayType: 'holiday', holidayKind: 'company', appliesTo: 'all', hrWorkspaces: null, canManage: true });
      // The past day is recomputed at once, for everyone.
      for (const who of ['e1', 'e2', 'c1']) expect(await statusOf(who, plus(W, 1))).toBe('holiday');
      expect((await dayOf('e1', plus(W, 1)))!.explanation[0]).toBe('Holiday: Founders day.');
      // The people covered are told.
      const note = await pool.one('notifications', { kind: 'attendance.schedule' }, { sort: { created_at: -1 } });
      expect(note?.title).toContain('Holiday on your schedule');

      // A future holiday on Wednesday: leave from Monday to Friday counts 4 days.
      ok(await schedule(owner, { dayType: 'holiday', holidayKind: 'public', startDate: plus(N, 2), endDate: plus(N, 2), reason: 'Festival' }), 201);
      const types = ok(await api(app, owner).get('/leave/types')) as unknown as Any[];
      const cl = types.find((x) => x.code === 'CL')!;
      const preview = ok(await api(app, tokens.e2!).post('/leave/requests/preview').send({ leaveTypeId: cl.id, startDate: N, endDate: plus(N, 4) }), 201);
      expect(preview.days).toBe('4.00');
    });

    it('a weekly off on Fridays for one person, a special working day on Saturday, and WFH by rule', async () => {
      const fri = plus(W, 4);
      const sat = plus(W, 5);
      fridays = ok(await schedule(owner, { dayType: 'weekly_off', pattern: 'weekly', weekdays: [5], startDate: W, reason: 'Friday off (4-day week)', appliesTo: 'selected', employeeIds: [ids.e2] }), 201).id;
      expect(await statusOf('e2', fri)).toBe('weekly_off');
      expect(await statusOf('e1', fri)).toBe('absent');
      expect(await statusOf('e1', sat)).toBe('weekly_off');
      ok(await schedule(owner, { dayType: 'working', startDate: sat, endDate: sat, reason: 'Make-up day for the stock count' }), 201);
      expect(await statusOf('e1', sat)).toBe('absent');
      expect((await dayOf('e1', sat))!).toMatchObject({ day_type: 'working', schedule_kind: 'special' });
      // An entry for one person beats the one for everyone: Esha works the holiday.
      ok(await schedule(owner, { dayType: 'working', startDate: plus(W, 1), endDate: plus(W, 1), reason: 'On call for the release', appliesTo: 'selected', employeeIds: [ids.e1] }), 201);
      expect(await statusOf('e1', plus(W, 1))).toBe('absent');
      expect(await statusOf('e2', plus(W, 1))).toBe('holiday');
      // WFH: counted present without a check-in for Esha; Farid checks in from home, so with no check-in he is absent.
      ok(await schedule(owner, { dayType: 'wfh', wfhAttendance: 'auto_present', startDate: plus(W, 2), endDate: plus(W, 2), reason: 'Office painting', appliesTo: 'selected', employeeIds: [ids.e1] }), 201);
      ok(await schedule(owner, { dayType: 'wfh', startDate: plus(W, 2), endDate: plus(W, 2), reason: 'Office painting', appliesTo: 'selected', employeeIds: [ids.e2] }), 201);
      expect((await dayOf('e1', plus(W, 2)))!).toMatchObject({ status: 'present', schedule_kind: 'wfh' });
      expect((await dayOf('e2', plus(W, 2)))!).toMatchObject({ status: 'absent', schedule_kind: 'wfh' });
    });

    it('everyone sees the same calendar: the employee their own, HR the people they look after', async () => {
      const mine = ok(await api(app, tokens.e2!).get(`/attendance/schedules/calendar?from=${W}&to=${plus(W, 6)}`));
      expect(mine.employeeId).toBe(ids.e2);
      expect(mine.days.map((d: Any) => d.kind)).toEqual(['working', 'holiday', 'wfh', 'working', 'weekly_off', 'working', 'weekly_off']);
      expect(mine.days[1]).toMatchObject({ source: 'schedule', label: 'Founders day' });
      expect(mine.days[5]).toMatchObject({ special: true, label: 'Make-up day for the stock count' });
      expect(mine.days[6]).toMatchObject({ source: 'weekly', special: false });
      const byHr = ok(await api(app, hr).get(`/attendance/schedules/calendar?from=${W}&to=${plus(W, 6)}&employeeId=${ids.e2}`));
      expect(byHr.days).toEqual(mine.days);
      // An employee cannot read someone else's.
      expect((await api(app, tokens.e2!).get(`/attendance/schedules/calendar?from=${W}&to=${plus(W, 6)}&employeeId=${ids.e1}`)).status).toBe(404);
    });

    it('changing or removing an entry recomputes the days it touched', async () => {
      const moved = ok(await api(app, owner).put(`/attendance/schedules/${holiday}`).send({ dayType: 'holiday', pattern: 'dates', startDate: plus(W, 3), endDate: plus(W, 3), reason: 'Founders day (moved)', appliesTo: 'all' }));
      expect(moved.reason).toBe('Founders day (moved)');
      expect(await statusOf('e2', plus(W, 1))).toBe('absent');
      expect(await statusOf('e2', plus(W, 3))).toBe('holiday');
      expect((await api(app, owner).delete(`/attendance/schedules/${fridays}`)).status).toBe(204);
      expect(await statusOf('e2', plus(W, 4))).toBe('absent');
      // Removed entries are kept as history and leave the list.
      expect((await pool.one('work_schedule_rules', { id: fridays }))?.removed_at).toBeTruthy();
      const list = ok(await api(app, owner).get('/attendance/schedules')) as unknown as Any[];
      expect(list.map((x) => x.id)).not.toContain(fridays);
      expect(await pool.one('audit_events', { tenant_id: t.id, action: 'work_schedule.removed', resource_id: fridays })).toBeTruthy();
    });

    it('an HR Workspace admin schedules only their own people; company-wide entries are read only for them', async () => {
      const mine = ok(await schedule(hr, { dayType: 'wfh', pattern: 'weekly', weekdays: [3], startDate: W, endDate: plus(W, 6), reason: 'Pune works from home on Wednesdays' }), 201);
      expect(mine.hrWorkspaces).toEqual([{ id: ws, name: 'Pune' }]);
      // It covers Pune's people, not Cyra of the central group.
      expect((await dayOf('e2', plus(W, 2)))!.schedule_kind).toBe('wfh');
      expect((await dayOf('c1', plus(W, 2)))!.schedule_kind ?? null).toBeNull();
      const outside = await schedule(hr, { dayType: 'wfh', startDate: plus(W, 2), endDate: plus(W, 2), reason: 'Cyra too', appliesTo: 'selected', employeeIds: [ids.c1] });
      expect(code(outside)).toBe('people_out_of_scope');
      const list = ok(await api(app, hr).get('/attendance/schedules')) as unknown as Any[];
      const companyWide = list.find((x) => x.reason === 'Founders day (moved)')!;
      expect(companyWide.canManage).toBe(false);
      expect(code(await api(app, hr).put(`/attendance/schedules/${companyWide.id}`).send({ dayType: 'working', pattern: 'dates', startDate: plus(W, 3), endDate: plus(W, 3), reason: 'Not a holiday', appliesTo: 'all' }))).toBe('schedule_not_yours');
      const picks = ok(await api(app, hr).get('/attendance/schedules/people')) as unknown as Any[];
      expect(picks.map((p) => p.id)).toEqual(expect.arrayContaining([ids.e1, ids.e2]));
      expect(picks.map((p) => p.id)).not.toContain(ids.c1);
    });

    it('comp-off follows the schedule: a weekly off set for the person counts as an off day', async () => {
      const recent = plus(todayUtc, -3);
      ok(await schedule(owner, { dayType: 'weekly_off', startDate: recent, endDate: recent, reason: 'Inventory closure', appliesTo: 'selected', employeeIds: [ids.e1] }), 201);
      // The day passes the "is it an off day" check (this workspace has no Compensatory Off type, which comes next).
      const r = await api(app, tokens.e1!).post('/leave/comp-off').send({ workDate: recent, days: '1', reason: 'Came in for the inventory closure' });
      expect(code(r)).toBe('no_comp_off_type');
      let working = plus(todayUtc, -4);
      while ([0, 6].includes(new Date(`${working}T00:00:00Z`).getUTCDay())) working = plus(working, -1);
      expect(code(await api(app, tokens.e2!).post('/leave/comp-off').send({ workDate: working, days: '1', reason: 'An ordinary working day' }))).toBe('working_day');
    });
  });
});

/** The pure schedule rules shared by the API, the leave count and every calendar (issue #93). */
describe('Issue #93 schedule rules', () => {
  const rule = (r: Partial<ScheduleRule>): ScheduleRule => ({
    id: r.id ?? 'r', day_type: 'holiday', pattern: 'dates', start_date: '2026-12-01', end_date: '2026-12-31', weekdays: [], reason: 'Test',
    wfh_attendance: null, applies_to: 'all', employee_ids: [], hr_workspace_ids: null, created_at: '2026-11-01T00:00:00Z', ...r,
  });
  const asha = { id: 'asha', hrWorkspaceId: 'hr-a' };
  const bina = { id: 'bina', hrWorkspaceId: 'hr-b' };

  it('picks the most specific entry: named people, then dates, then the newest', () => {
    const weeklyAll = rule({ id: 'w', day_type: 'weekly_off', pattern: 'weekly', weekdays: [5], end_date: null });
    const datesAll = rule({ id: 'd', day_type: 'working', start_date: '2026-12-04', end_date: '2026-12-04' });
    const named = rule({ id: 'n', day_type: 'wfh', applies_to: 'selected', employee_ids: ['asha'], pattern: 'weekly', weekdays: [5], end_date: null });
    // Friday 4 Dec 2026.
    expect(scheduleFor([weeklyAll], asha, '2026-12-04')?.id).toBe('w');
    expect(scheduleFor([weeklyAll, datesAll], asha, '2026-12-04')?.id).toBe('d');
    expect(scheduleFor([weeklyAll, datesAll, named], asha, '2026-12-04')?.id).toBe('n');
    expect(scheduleFor([weeklyAll, datesAll, named], bina, '2026-12-04')?.id).toBe('d');
    expect(scheduleFor([weeklyAll], asha, '2026-12-03')).toBeNull();
    const older = rule({ id: 'old', created_at: '2026-10-01T00:00:00Z' });
    const newer = rule({ id: 'new', day_type: 'wfh', created_at: '2026-11-20T00:00:00Z' });
    // Issue #191: Holiday / weekly off > WFH, whichever is newer (WFH is how a working day is worked).
    expect(scheduleFor([newer, older], asha, '2026-12-10')?.id).toBe('old');
    const newerOff = rule({ id: 'off', day_type: 'weekly_off', created_at: '2026-11-25T00:00:00Z' });
    const work = rule({ id: 'work', day_type: 'working', created_at: '2026-10-01T00:00:00Z' });
    expect(scheduleFor([newer, newerOff], asha, '2026-12-10')?.id).toBe('off');
    expect(scheduleFor([newer, work], asha, '2026-12-10')?.id).toBe('new');
  });

  it("limits an HR Workspace's entry to its people", () => {
    const own = rule({ hr_workspace_ids: ['hr-a'] });
    expect(scheduleFor([own], asha, '2026-12-10')).not.toBeNull();
    expect(scheduleFor([own], bina, '2026-12-10')).toBeNull();
    expect(scheduleFor([own], { id: 'c', hrWorkspaceId: null }, '2026-12-10')).toBeNull();
  });

  it('plans the day: special working on an off day, WFH rule default, calendar when no entry', () => {
    const off = { dayType: 'weekly_off' as const, holidayName: null, fromCalendar: false };
    expect(plannedDay(off, rule({ day_type: 'working' }))).toMatchObject({ kind: 'working', special: true, source: 'schedule' });
    expect(plannedDay({ ...off, dayType: 'working' }, rule({ day_type: 'working' }))).toMatchObject({ special: false });
    expect(plannedDay({ ...off, dayType: 'working' }, rule({ day_type: 'wfh' }))).toMatchObject({ kind: 'wfh', wfhAttendance: 'check_in' });
    expect(plannedDay({ dayType: 'holiday', holidayName: 'Diwali', fromCalendar: true }, null)).toMatchObject({ kind: 'holiday', source: 'calendar', label: 'Diwali' });
  });

  it('checks every entry before it is saved', () => {
    const base = { dayType: 'holiday' as const, pattern: 'dates' as const, startDate: '2026-12-10', endDate: '2026-12-09', weekdays: [], reason: 'Bad', appliesTo: 'all' as const, employeeIds: [] };
    expect(scheduleProblems(base).map((p) => p.path)).toEqual(['endDate']);
    expect(scheduleProblems({ ...base, endDate: '2026-12-10', pattern: 'weekly' }).map((p) => p.path)).toEqual(['weekdays']);
    expect(scheduleProblems({ ...base, endDate: '2026-12-10', appliesTo: 'selected' }).map((p) => p.path)).toEqual(['employeeIds']);
    expect(scheduleProblems({ ...base, endDate: '2026-12-10', wfhAttendance: 'auto_present' }).map((p) => p.path)).toEqual(['wfhAttendance']);
    expect(scheduleProblems({ ...base, endDate: '2027-12-31' }).map((p) => p.path)).toEqual(['endDate']);
    expect(scheduleProblems({ ...base, endDate: '2026-12-10' })).toEqual([]);
  });

  it('leave skips scheduled holidays and weekly offs and counts special working days', () => {
    // Mon 7 to Sun 13 Dec 2026, Saturday and Sunday off by the calendar.
    const req = { startDate: '2026-12-07', endDate: '2026-12-13', startHalf: 'full' as const, endHalf: 'full' as const };
    const cal = { weeklyOffs: [0, 6], holidays: new Set<string>() };
    expect(leaveMath.countLeaveDays(req, cal)).toBe(500);
    const override = (d: string) => (d === '2026-12-09' ? false : d === '2026-12-12' ? true : undefined);
    expect(leaveMath.countLeaveDays(req, { ...cal, dayOverride: override })).toBe(500 - 100 + 100);
    expect(leaveMath.countLeaveDays(req, { ...cal, dayOverride: (d) => (d === '2026-12-08' ? false : undefined) })).toBe(400);
  });
});
