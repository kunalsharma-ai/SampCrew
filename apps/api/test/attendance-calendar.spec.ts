import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkModeService } from '../src/modules/attendance/work-mode.service';
import { readXlsx } from '../src/platform/export/tabular';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const IST = '+05:30';
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Monday two weeks back (India): every day of that week is in the past. */
const W = (() => {
  let d = plus(istToday(), -14);
  while (dow(d) !== 1) d = plus(d, -1);
  return d;
})();
const PUNE = { latitude: 18.5204, longitude: 73.8567 };
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/**
 * Attendance calendar and weekly offs (1 December 2026): the Super Workspace's company weekly off on any days, an HR
 * Workspace's own, the attendance engine following them, the month calendar with hours, breaks and colours for every
 * level, and "Update my location" capturing coordinates that settle the day at once and show in the export.
 */
describe('attendance calendar, weekly offs and location updates', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let ws: string;
  let office: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const code = (res: { body: Any }) => res.body?.error?.code as string | undefined;
  const dayOf = async (who: string, date: string) => (await pool.one('attendance_days', { employee_id: ids[who], work_date: date })) as Any | null;
  const punch = async (who: string, date: string, time: string, direction: 'in' | 'out') => {
    await pool.insert('attendance_events', { tenant_id: t.id, employee_id: ids[who], source: 'import', source_event_id: randomUUID(), captured_at: new Date(`${date}T${time}:00${IST}`), direction });
  };
  const recompute = async (who: string) => ok(await api(app, owner).post('/attendance/recompute').send({ employeeId: ids[who], from: W, to: plus(W, 13) }));

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    office = (await pool.insert('locations', { tenant_id: t.id, legal_entity_id: t.legalEntityId, name: 'Pune Office', kind: 'office', timezone: 'Asia/Kolkata', country_code: 'IN', latitude: PUNE.latitude, longitude: PUNE.longitude, geofence_radius_m: 200 })).id as string;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Pune', code: 'PUN', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (key: string, first: string, body: Record<string, unknown>) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', locationId: office, ...body }), 201).employee.id;
    };
    const m1 = await addMember(pool, t, { name: 'Esha Staff' });
    const m2 = await addMember(pool, t, { name: 'Cyra Central' });
    await hire('hr', 'Hema', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('e1', 'Esha', { membershipId: m1.membershipId, hrWorkspaceId: ws });
    await hire('c1', 'Cyra', { membershipId: m2.membershipId, hrWorkspaceId: null });
    tokens.e1 = (await login(app, m1.email)).accessToken;
    tokens.c1 = (await login(app, m2.email)).accessToken;
    await pool.tenant(t.id, async (tx) => {
      await app.get(WorkModeService).settings(tx);
      await tx.collection('work_mode_settings').updateOne({}, { $set: { classify_from: '2020-01-01', max_accuracy_m: 100 } });
    });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('the Super Workspace sets the company weekly off on any day; attendance follows from its start date', async () => {
    // Before: the holiday calendar's Saturday and Sunday.
    await recompute('c1');
    expect((await dayOf('c1', plus(W, 6)))?.status).toBe('weekly_off'); // Sunday
    expect((await dayOf('c1', plus(W, 1)))?.status).toBe('absent'); // Tuesday
    // Tuesday only, from that Monday on.
    const saved = ok(await api(app, owner).put('/attendance/weekly-off').send({ scope: 'company', days: [{ weekday: 2, weeks: [] }], effectiveFrom: W, note: 'Market closes on Tuesday' }));
    expect(saved.description).toBe('Tuesday');
    expect((await dayOf('c1', plus(W, 1)))?.status).toBe('weekly_off');
    expect((await dayOf('c1', plus(W, 6)))?.status).toBe('absent');
    expect((await dayOf('c1', plus(W, 5)))?.status).toBe('absent'); // Saturday is a working day now
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'weekly_off.changed' })).toBe(1);
    // Only the Super Workspace sets the company's; an Employee Workspace cannot set any.
    expect(code(await api(app, hr).put('/attendance/weekly-off').send({ scope: 'company', days: [], effectiveFrom: W }))).toBe('super_workspace_only');
    expect(code(await api(app, tokens.e1!).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: ws, days: [], effectiveFrom: W }))).toBe('weekly_off_not_allowed');
    const view = ok(await api(app, owner).get('/attendance/weekly-off'));
    expect(view.company.description).toBe('Tuesday');
    expect(view.canEditCompany).toBe(true);
  });

  it('an HR Workspace sets its own people\'s weekly off (Monday and the 2nd and 4th Saturday); others keep the company\'s', async () => {
    const r = ok(await api(app, hr).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: ws, days: [{ weekday: 1, weeks: [] }, { weekday: 6, weeks: [2, 4] }], effectiveFrom: W }));
    expect(r.description).toBe('Monday and the 2nd and 4th Saturday');
    expect((await dayOf('e1', W))?.status).toBe('weekly_off');
    expect((await dayOf('e1', plus(W, 1)))?.status).not.toBe('weekly_off');
    expect((await dayOf('c1', W))?.status).not.toBe('weekly_off');
    const view = ok(await api(app, hr).get('/attendance/weekly-off'));
    expect(view.hrWorkspaces.find((g: Any) => g.id === ws)).toMatchObject({ canEdit: true, effective: 'Monday and the 2nd and 4th Saturday' });
    expect(view.canEditCompany).toBe(false);
    // The Super Workspace can stop HR Workspaces changing days off (the holiday calendar switch).
    ok(await api(app, owner).put('/holiday-calendar/settings').send({ hrMayMark: false, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true }));
    expect(code(await api(app, hr).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: ws, days: null, effectiveFrom: W }))).toBe('weekly_off_not_allowed');
    ok(await api(app, owner).put('/holiday-calendar/settings').send({ hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true }));
  });

  it('the month calendar shows each day: in and out, hours against the target, breaks and its colour', async () => {
    const tue = plus(W, 1);
    const wed = plus(W, 2);
    const thu = plus(W, 3);
    // Tuesday: on time, a full day with one short break.
    await punch('e1', tue, '09:00', 'in');
    await punch('e1', tue, '13:00', 'out');
    await punch('e1', tue, '13:30', 'in');
    await punch('e1', tue, '18:30', 'out');
    // Wednesday: late in, early out, two long breaks.
    await punch('e1', wed, '11:00', 'in');
    await punch('e1', wed, '12:00', 'out');
    await punch('e1', wed, '13:00', 'in');
    await punch('e1', wed, '14:00', 'out');
    await punch('e1', wed, '14:45', 'in');
    await punch('e1', wed, '16:00', 'out');
    await recompute('e1');
    // The month of Tuesday: when the week starts on the last day of a month, Monday is in the month before.
    const cal = ok(await api(app, tokens.e1!).get(`/attendance/calendar?month=${tue.slice(0, 7)}`));
    expect(cal.weeklyOff).toMatchObject({ description: 'Monday and the 2nd and 4th Saturday', source: 'hr_workspace' });
    const cell = (d: string) => cal.days.find((x: Any) => x.date === d);
    if (cell(W)) expect(cell(W)).toMatchObject({ tone: 'weekly_off', off: { kind: 'weekly_off', name: 'Weekly off' } });
    if (cell(tue)) expect(cell(tue)).toMatchObject({ breakCount: 1, breakMinutes: 30, workedMinutes: 510 });
    if (cell(wed)) {
      expect(cell(wed).breakCount).toBe(2);
      expect(cell(wed).breakMinutes).toBe(105);
      expect(cell(wed).issues).toEqual(expect.arrayContaining(['short_hours', 'excess_break']));
    }
    if (cell(thu)) expect(cell(thu).tone).toBe('absent');
    expect(cal.summary.breakCount).toBeGreaterThanOrEqual(1);
    // HR sees the same month; someone else's Employee Workspace does not.
    const other = ok(await api(app, hr).get(`/attendance/calendar?month=${tue.slice(0, 7)}&employeeId=${ids.e1}`));
    expect(other.days.length).toBe(cal.days.length);
    expect((await api(app, tokens.c1!).get(`/attendance/calendar?employeeId=${ids.e1}`)).status).toBe(404);
    // The team month for the Super Workspace.
    const team = ok(await api(app, owner).get(`/attendance/calendar/team?month=${W.slice(0, 7)}`));
    expect(team.weeklyOff).toBe('Tuesday');
    expect((await api(app, tokens.e1!).get('/attendance/calendar/team')).status).toBe(403);
  });

  it('Update my location captures the coordinates and settles a day waiting for verification at once', async () => {
    // A laptop check-in whose location could not be read in time: waiting for verification. (Issue #216: a vague
    // reading centred on the office now counts the same on a check-in as on an update, so the check-in sends none.)
    const p = await api(app, tokens.c1!).post('/attendance/punch').send({ clientEventId: 'cal-test-0001', locationStatus: 'timeout' });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const before = ok(await api(app, tokens.c1!).get('/attendance/today'));
    expect(before.workMode.state).toBe('pending_verification');
    // Pressing Update my location: a vague reading centred on the office is judged by where it is (issue #183).
    const cp = ok(await api(app, tokens.c1!).post('/attendance/work-mode/checkpoint').send({ ...PUNE, accuracyM: 4000 }), 201);
    expect(cp.zone).toMatchObject({ zone: 'office', place: { name: 'Pune Office' } });
    expect(cp.settled).toBe(1);
    expect(cp.location).toMatchObject({ latitude: PUNE.latitude, longitude: PUNE.longitude });
    const after = ok(await api(app, tokens.c1!).get('/attendance/today'));
    expect(after.workMode.state).toBe('office');
    expect(after.workMode.lastLocation).toMatchObject({ latitude: PUNE.latitude, longitude: PUNE.longitude, kind: 'update' });
    // No coordinates and no permission: a clear refusal, nothing stored.
    expect(code(await api(app, tokens.c1!).post('/attendance/work-mode/checkpoint').send({ locationStatus: 'denied' }))).toBe('location_not_read');
    // The calendar shows the day's location to the person and to HR and the Super Workspace; the export carries it.
    const today = istToday();
    const mine = ok(await api(app, tokens.c1!).get(`/attendance/calendar?month=${today.slice(0, 7)}`));
    expect(mine.days.find((d: Any) => d.date === today)?.location).toMatchObject({ latitude: PUNE.latitude, kind: 'update' });
    const sup = ok(await api(app, owner).get(`/attendance/calendar?month=${today.slice(0, 7)}&employeeId=${ids.c1}`));
    expect(sup.days.find((d: Any) => d.date === today)?.location).toMatchObject({ longitude: PUNE.longitude });
    const r = (await api(app, owner).get(`/attendance/export.xlsx?from=${today}&to=${today}&employeeId=${ids.c1}`).buffer(true).parse(binary as never)) as unknown as { status: number; body: Buffer };
    expect(r.status).toBe(200);
    const rows = readXlsx(r.body, 50, 2);
    const header = rows[0] as string[];
    expect(header).toEqual(expect.arrayContaining(['Check-in GPS', 'Check-out GPS', 'Location Update GPS', 'Map']));
    const row = rows[1] as string[];
    expect(String(row[header.indexOf('Location Update GPS')])).toContain('18.520400, 73.856700');
    expect(String(row[header.indexOf('Map')])).toContain('https://www.google.com/maps?q=18.520400,73.856700');
    // Issue #183: a reading about 1 km away whose accuracy circle (1323 m) still reaches the office is too vague to
    // call the person away. It is saved as unverified, settles nothing, and the day stays at the office.
    const vague = ok(await api(app, tokens.c1!).post('/attendance/work-mode/checkpoint').send({ latitude: PUNE.latitude + 0.009, longitude: PUNE.longitude, accuracyM: 1323 }), 201);
    expect(vague.zone).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy', nearest: { name: 'Pune Office', radiusM: 200 } });
    expect(vague.zone.nearest.distanceM).toBeGreaterThan(950);
    expect(vague.settled).toBe(0);
    expect(ok(await api(app, tokens.c1!).get('/attendance/today')).workMode.state).toBe('office');
  });
});
