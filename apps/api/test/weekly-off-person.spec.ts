import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Monday two weeks back (India): every day of that week is in the past. */
const W = (() => {
  let d = plus(istToday(), -14);
  while (dow(d) !== 1) d = plus(d, -1);
  return d;
})();

/**
 * Issue #145: weekly offs set centrally (company and HR Workspace defaults on the holiday calendar) with an exception
 * for one person from their profile. Employees see theirs and cannot change it.
 */
describe('weekly off: defaults and one person\'s own exception (issue #145)', () => {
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
  const recompute = async (who: string) => ok(await api(app, owner).post('/attendance/recompute').send({ employeeId: ids[who], from: W, to: plus(W, 6) }));

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hari HR' });
    ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Delhi', code: 'DEL', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (key: string, first: string, body: Record<string, unknown>) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', ...body }), 201).employee.id;
    };
    const m1 = await addMember(pool, t, { name: 'Ekta Staff' });
    const m2 = await addMember(pool, t, { name: 'Chirag Central' });
    await hire('hr', 'Hari', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('e1', 'Ekta', { membershipId: m1.membershipId, hrWorkspaceId: ws });
    await hire('c1', 'Chirag', { membershipId: m2.membershipId, hrWorkspaceId: null });
    tokens.e1 = (await login(app, m1.email)).accessToken;
    tokens.c1 = (await login(app, m2.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('an employee sees the default weekly off they follow and cannot change it', async () => {
    const mine = ok(await api(app, tokens.e1!).get('/attendance/weekly-off/mine'));
    expect(mine).toMatchObject({ employeeId: ids.e1, offDays: [0, 6], description: 'Saturday and Sunday', own: null, canEdit: false, defaultSource: 'holiday_calendar' });
    expect(mine.blockedReason).toMatch(/set by HR/);
    expect(code(await api(app, tokens.e1!).put(`/attendance/weekly-off/people/${ids.e1}`).send({ offDays: [5], effectiveFrom: W }))).toBe('weekly_off_not_allowed');
    // Another person's weekly off is not theirs to see.
    expect((await api(app, tokens.e1!).get(`/attendance/weekly-off/people/${ids.c1}`)).status).toBe(404);
  });

  it('the company default applies to everyone; the Super Workspace gives one person their own weekly off', async () => {
    ok(await api(app, owner).put('/attendance/weekly-off').send({ scope: 'company', days: [{ weekday: 0, weeks: [] }, { weekday: 6, weeks: [] }], effectiveFrom: W }));
    expect(ok(await api(app, tokens.c1!).get('/attendance/weekly-off/mine'))).toMatchObject({ description: 'Saturday and Sunday', defaultSource: 'company', own: null });

    // Chirag works Saturdays and has Friday off instead.
    const saved = ok(await api(app, owner).put(`/attendance/weekly-off/people/${ids.c1}`).send({ offDays: [5, 0], effectiveFrom: W, note: 'Weekend shop cover' }));
    expect(saved).toMatchObject({ offDays: [0, 5], description: 'Friday and Sunday', followsDefault: false });
    expect(saved.own).toMatchObject({ offDays: [0, 5], effectiveFrom: W });
    await recompute('c1');
    expect((await dayOf('c1', plus(W, 4)))?.status).toBe('weekly_off'); // Friday
    expect((await dayOf('c1', plus(W, 5)))?.status).not.toBe('weekly_off'); // Saturday is a working day for him
    expect((await dayOf('c1', plus(W, 6)))?.status).toBe('weekly_off'); // Sunday
    // Others keep the default.
    await recompute('e1');
    expect((await dayOf('e1', plus(W, 5)))?.status).toBe('weekly_off');
    expect((await dayOf('e1', plus(W, 4)))?.status).not.toBe('weekly_off');
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'weekly_off.person_changed' })).toBe(1);
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'attendance.weekly_off', title: { $regex: '^Your weekly off is now Friday and Sunday' } })).toBe(1);

    // He sees it in his Employee Workspace, view only.
    const mine = ok(await api(app, tokens.c1!).get('/attendance/weekly-off/mine'));
    expect(mine).toMatchObject({ description: 'Friday and Sunday', defaultDescription: 'Saturday and Sunday', canEdit: false });
    // The weekly off page lists him as an exception.
    const view = ok(await api(app, owner).get('/attendance/weekly-off?people=1'));
    expect(view.exceptions.map((p: Any) => p.employeeId)).toEqual([ids.c1]);
    expect(ok(await api(app, tokens.c1!).get('/attendance/weekly-off')).mine).toBe('Friday and Sunday');
  });

  it('a change from a later date ends the earlier exception the day before; following the default removes it', async () => {
    const later = plus(W, 3);
    ok(await api(app, owner).put(`/attendance/weekly-off/people/${ids.c1}`).send({ offDays: [3], effectiveFrom: later }));
    await recompute('c1');
    expect((await dayOf('c1', plus(W, 4)))?.status).not.toBe('weekly_off'); // Friday: the new week has Wednesday off only
    expect((await dayOf('c1', plus(W, 6)))?.status).not.toBe('weekly_off');
    const rules = (await pool.find('work_schedule_rules', { tenant_id: t.id, employee_ids: [ids.c1], removed_at: null, pattern: 'weekly' })) as Any[];
    expect(rules.filter((r) => r.start_date === W).every((r) => r.end_date === plus(later, -1))).toBe(true);

    // Back to the company weekly off from the same day.
    const back = ok(await api(app, owner).put(`/attendance/weekly-off/people/${ids.c1}`).send({ offDays: null, effectiveFrom: later }));
    expect(back).toMatchObject({ followsDefault: true, own: null, description: 'Saturday and Sunday' });
    await recompute('c1');
    expect((await dayOf('c1', plus(W, 6)))?.status).toBe('weekly_off');
    expect((await dayOf('c1', plus(W, 2)))?.status).not.toBe('weekly_off'); // Wednesday
  });

  it('an HR Workspace changes its own people\'s weekly off only', async () => {
    const r = ok(await api(app, hr).put(`/attendance/weekly-off/people/${ids.e1}`).send({ offDays: [1], effectiveFrom: W }));
    expect(r).toMatchObject({ description: 'Monday', canEdit: true });
    expect(ok(await api(app, hr).get(`/attendance/weekly-off/people/${ids.e1}`)).own).toMatchObject({ offDays: [1] });
    // Chirag is not in the HR Workspace's people.
    expect((await api(app, hr).put(`/attendance/weekly-off/people/${ids.c1}`).send({ offDays: [1], effectiveFrom: W })).status).toBeGreaterThanOrEqual(403);
    // With HR Workspaces not allowed to change days off, the profile switch is closed too.
    ok(await api(app, owner).put('/holiday-calendar/settings').send({ hrMayMark: false, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true }));
    expect(code(await api(app, hr).put(`/attendance/weekly-off/people/${ids.e1}`).send({ offDays: null, effectiveFrom: W }))).toBe('weekly_off_not_allowed');
    ok(await api(app, owner).put('/holiday-calendar/settings').send({ hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true }));
    // At least one working day; no day twice.
    expect((await api(app, owner).put(`/attendance/weekly-off/people/${ids.e1}`).send({ offDays: [0, 1, 2, 3, 4, 5, 6], effectiveFrom: W })).status).toBe(422);
    expect((await api(app, owner).put(`/attendance/weekly-off/people/${ids.e1}`).send({ offDays: [1, 1], effectiveFrom: W })).status).toBe(422);
  });
});
