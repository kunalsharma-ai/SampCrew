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
 * Issue #191: work from home for one person (profile) and for many at once (Employees list), by the Super Workspace
 * and by HR Workspaces with their Workspace Permissions switches, for their own people only. Holiday / weekly off /
 * approved leave > work from home > office, in the one resolver every view reads.
 */
describe('work from home assignments, single and bulk (issue #191)', () => {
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
  const hrSwitches = async (on: Record<string, boolean>) => {
    const v = ok(await api(app, owner).get(`/workspace-permissions?level=hr&groupId=${ws}`));
    ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: ws, permissions: on, rev: v.rev }));
  };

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
    const m2 = await addMember(pool, t, { name: 'Esha Staff' });
    const m3 = await addMember(pool, t, { name: 'Chirag Central' });
    await hire('hr', 'Hari', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('e1', 'Ekta', { membershipId: m1.membershipId, hrWorkspaceId: ws });
    await hire('e2', 'Esha', { membershipId: m2.membershipId, hrWorkspaceId: ws });
    await hire('c1', 'Chirag', { membershipId: m3.membershipId, hrWorkspaceId: null });
    await hire('late', 'Lata', { hrWorkspaceId: ws, dateOfJoining: plus(istToday(), 30) });
    tokens.e1 = (await login(app, m1.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('an employee sees their own work from home read only and cannot change it', async () => {
    const mine = ok(await api(app, tokens.e1!).get('/attendance/wfh/mine'));
    expect(mine).toMatchObject({ employeeId: ids.e1, weekdays: [], entries: [], canEdit: false });
    expect(mine.next).toHaveLength(14);
    expect((await api(app, tokens.e1!).put(`/attendance/wfh/employees/${ids.e1}/weekly`).send({ weekdays: [3], effectiveFrom: W })).status).toBe(403);
    expect((await api(app, tokens.e1!).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e1], action: 'add', weekdays: [3], startDate: W, reason: 'Mine' })).status).toBe(403);
    expect((await api(app, tokens.e1!).get(`/attendance/wfh/employees/${ids.c1}`)).status).toBe(404);
  });

  it('the Super Workspace sets weekly work from home; attendance shows WFH, weekly offs and holidays stay off', async () => {
    // A holiday on the Wednesday of week W+7 (Holiday > WFH).
    ok(await api(app, owner).post('/attendance/schedules').send({ dayType: 'holiday', startDate: plus(W, 9), endDate: plus(W, 9), reason: 'Founders day' }), 201);
    const v = ok(await api(app, owner).put(`/attendance/wfh/employees/${ids.e1}/weekly`).send({ weekdays: [3, 6], effectiveFrom: W, reason: 'Hybrid team' }));
    expect(v).toMatchObject({ weekdays: [3, 6], canEdit: true, weeklySince: { from: W } });
    expect(v.entries[0]).toMatchObject({ kind: 'weekly', weekdays: [3, 6], startDate: W, endDate: null, state: 'current', reason: 'Hybrid team' });
    expect((await dayOf('e1', plus(W, 2)))!).toMatchObject({ schedule_kind: 'wfh' }); // Wednesday
    expect((await dayOf('e1', plus(W, 1)))!.schedule_kind).toBeNull(); // Tuesday: office
    expect((await dayOf('e1', plus(W, 5)))!).toMatchObject({ status: 'weekly_off', schedule_kind: null }); // Saturday off stays off
    expect((await dayOf('e1', plus(W, 9)))!).toMatchObject({ status: 'holiday', schedule_kind: null });
    // The same weekdays again change nothing.
    expect(code(await api(app, owner).put(`/attendance/wfh/employees/${ids.e1}/weekly`).send({ weekdays: [6, 3], effectiveFrom: W }))).toBe('wfh_unchanged');
    // The employee sees it, read only; the audit trail records it.
    expect(ok(await api(app, tokens.e1!).get('/attendance/wfh/mine')).weekdays).toEqual([3, 6]);
    expect(await pool.one('audit_events', { tenant_id: t.id, action: 'attendance.wfh.weekly_set', resource_id: ids.e1 })).toBeTruthy();
  });

  it('date ranges: reason, no overlap, not before joining, not too far back; ending one from today', async () => {
    const start = plus(istToday(), 3);
    const end = plus(istToday(), 5);
    expect((await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/ranges`).send({ startDate: end, endDate: start, reason: 'Back to front' })).status).toBe(422);
    expect((await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/ranges`).send({ startDate: start, endDate: end, reason: '' })).status).toBe(422);
    const v = ok(await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/ranges`).send({ startDate: start, endDate: end, reason: 'Flat move' }), 201);
    expect(v.entries).toHaveLength(1);
    expect(v.entries[0]).toMatchObject({ kind: 'range', startDate: start, endDate: end, state: 'upcoming' });
    expect(code(await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/ranges`).send({ startDate: end, endDate: plus(end, 2), reason: 'Again' }))).toBe('wfh_overlap');
    expect(code(await api(app, owner).post(`/attendance/wfh/employees/${ids.late}/ranges`).send({ startDate: start, endDate: end, reason: 'Before joining' }))).toBe('before_joining');
    expect(code(await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/ranges`).send({ startDate: plus(istToday(), -90), endDate: plus(istToday(), -89), reason: 'Long ago' }))).toBe('too_far_back');
    const gone = ok(await api(app, owner).post(`/attendance/wfh/employees/${ids.e2}/entries/${v.entries[0].id}/end`));
    expect(gone.entries).toHaveLength(0); // it had not started: removed
  });

  it('an HR Workspace needs its switches, and only reaches its own people', async () => {
    expect((await api(app, hr).put(`/attendance/wfh/employees/${ids.e2}/weekly`).send({ weekdays: [1], effectiveFrom: W })).status).toBe(403);
    expect(ok(await api(app, hr).get(`/attendance/wfh/employees/${ids.e2}`)).canEdit).toBe(false);
    await hrSwitches({ 'attendance.wfh_manage': true });
    expect(ok(await api(app, hr).get(`/attendance/wfh/employees/${ids.e2}`)).canEdit).toBe(true);
    ok(await api(app, hr).put(`/attendance/wfh/employees/${ids.e2}/weekly`).send({ weekdays: [1], effectiveFrom: W }));
    // Not the company-wide person, and not in bulk yet.
    expect((await api(app, hr).put(`/attendance/wfh/employees/${ids.c1}/weekly`).send({ weekdays: [1], effectiveFrom: W })).status).toBeGreaterThanOrEqual(403);
    expect((await api(app, hr).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e1], action: 'add', weekdays: [1], startDate: W, reason: 'Team' })).status).toBe(403);
    await hrSwitches({ 'attendance.wfh_manage': true, 'attendance.wfh_bulk': true });
    const preview = ok(await api(app, hr).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e1, ids.c1], action: 'add', weekdays: [1], startDate: W, reason: 'Team' }), 201);
    expect(preview.rows.find((r: Any) => r.employeeId === ids.c1)).toMatchObject({ status: 'skipped' });
    expect(preview.rows.find((r: Any) => r.employeeId === ids.e1)).toMatchObject({ status: 'ok' });
    const people = ok(await api(app, hr).get('/attendance/wfh/people')).map((p: Any) => p.id);
    expect(people).toEqual(expect.arrayContaining([ids.e1, ids.e2]));
    expect(people).not.toContain(ids.c1);
  });

  it('bulk: preview with conflicts changes nothing; apply adds, replaces and removes with a result per person', async () => {
    const body = { employeeIds: [ids.e1, ids.e2, ids.c1, ids.late], action: 'add', weekdays: [3], startDate: W, reason: 'Wednesday at home' };
    const preview = ok(await api(app, owner).post('/attendance/wfh/bulk').send(body), 201);
    expect(preview).toMatchObject({ dryRun: true, total: 4, ok: 2, skipped: 2 });
    const row = (r: Any, id: string) => r.rows.find((x: Any) => x.employeeId === id);
    expect(row(preview, ids.e1)).toMatchObject({ status: 'skipped' }); // already Wednesdays
    expect(row(preview, ids.late).reason).toMatch(/Joins on/);
    expect(row(preview, ids.c1).conflicts.find((c: Any) => c.kind === 'holiday')?.dates).toEqual([plus(W, 9)]);
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.c1}`)).weekdays).toEqual([]);

    const done = ok(await api(app, owner).post('/attendance/wfh/bulk').send({ ...body, dryRun: false }), 201);
    expect(done).toMatchObject({ dryRun: false, ok: 2, skipped: 2 });
    expect(row(done, ids.c1).status).toBe('done');
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.e2}`)).weekdays).toEqual([1, 3]);
    expect((await dayOf('c1', plus(W, 2)))!.schedule_kind).toBe('wfh');

    // Replace: Ekta works from home on Fridays only.
    ok(await api(app, owner).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e1], action: 'replace', weekdays: [5], startDate: W, reason: 'Friday only', dryRun: false }), 201);
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.e1}`)).weekdays).toEqual([5]);
    expect((await dayOf('e1', plus(W, 2)))!.schedule_kind).toBeNull();
    expect((await dayOf('e1', plus(W, 4)))!.schedule_kind).toBe('wfh');

    // Remove Wednesdays: Esha keeps Mondays; Chirag has none left.
    const removed = ok(await api(app, owner).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e2, ids.c1, ids.e1], action: 'remove', weekdays: [3], startDate: W, dryRun: false }), 201);
    expect(removed).toMatchObject({ ok: 2, skipped: 1 });
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.e2}`)).weekdays).toEqual([1]);
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.c1}`)).weekdays).toEqual([]);
    expect(await pool.one('audit_events', { tenant_id: t.id, action: 'attendance.wfh.bulk' })).toBeTruthy();
  });

  it('bulk applies all or none: an invalid list changes nobody', async () => {
    const res = await api(app, owner).post('/attendance/wfh/bulk').send({ employeeIds: [ids.e2, ids.e2], action: 'add', weekdays: [2], startDate: W, reason: 'Twice', dryRun: false });
    expect(res.status).toBe(422);
    expect(ok(await api(app, owner).get(`/attendance/wfh/employees/${ids.e2}`)).weekdays).toEqual([1]);
  });
});
