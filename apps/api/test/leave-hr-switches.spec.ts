import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Issue #140, item 7: the Super Workspace decides, per HR Workspace, which Leave Management operations HR may do
 * (leave rules, credits, approving leave types, carry forward, weekly off, unpaid leave rules, quantities). Off, the
 * API refuses the change, GET /leave/manage-access says so (the screens show it read-only), and unchanged values can
 * still be saved back.
 */
describe('Super Workspace permission controls for HR Workspace Leave Management (issue #140)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let noida: string;
  let pune: string;
  let hrA: string;
  let hrB: string;
  let cl: Any;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const code = (res: { body: Any }) => res.body?.error?.code;
  const setSwitches = (groupId: string, permissions: Record<string, boolean>) => api(app, sup).put('/workspace-permissions').send({ level: 'hr', groupId, permissions });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const a = await addMember(pool, t, { name: 'Anil HR' });
    const b = await addMember(pool, t, { name: 'Bina HR' });
    noida = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Noida', code: 'NOIDA', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [a.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    pune = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Pune', code: 'PUNE', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [b.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    hrA = (await login(app, a.email)).accessToken;
    hrB = (await login(app, b.email)).accessToken;
    cl = ok(await api(app, sup).post('/leave/types').send({ code: 'CLX', name: 'Casual Leave X', visibility: 'both' }), 201);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('lists the new switches under Leave Management, on by default except approving leave types', async () => {
    const v = ok(await api(app, sup).get(`/workspace-permissions?level=hr&groupId=${noida}`));
    const leave = v.categories.find((c: Any) => c.key === 'leave_management');
    const items = new Map(leave.items.map((i: Any) => [i.key, i]));
    for (const k of ['leave.rules', 'leave.credit', 'leave.type_approval', 'leave.carry_forward', 'leave.weekly_off', 'leave.unpaid', 'leave.assign']) expect(items.has(k), k).toBe(true);
    expect((items.get('leave.type_approval') as Any).default).toBe(false);
    expect((items.get('leave.rules') as Any).default).toBe(true);
  });

  it('with every switch on, HR changes leave rules, credits and carry forward', async () => {
    ok(await setSwitches(noida, { 'leave.rules': true, 'leave.credit': true, 'leave.carry_forward': true, 'leave.unpaid': true, 'leave.weekly_off': true, 'leave.type_approval': false }));
    expect(ok(await api(app, hrA).get('/leave/manage-access'))).toEqual({ rules: true, credit: true, typeApproval: false, carryForward: true, weeklyOff: true, unpaid: true, quantities: true });
    ok(await api(app, hrA).put(`/leave/status-rules/${cl.id}`).send({ probation: 'allowed', onConfirmationDays: '2', prorate: false, carryForwardPercent: 50, carryForwardMaxDays: null, carryForwardProbation: 'exclude' }));
    // The Super Workspace may always.
    expect(ok(await api(app, sup).get('/leave/manage-access'))).toEqual({ rules: true, credit: true, typeApproval: true, carryForward: true, weeklyOff: true, unpaid: true, quantities: true });
  });

  it('switched off, each part is refused, unchanged values still save, and the access says so', async () => {
    ok(await setSwitches(noida, { 'leave.rules': false, 'leave.credit': false, 'leave.carry_forward': false, 'leave.unpaid': false, 'leave.weekly_off': false }));
    expect(ok(await api(app, hrA).get('/leave/manage-access'))).toMatchObject({ rules: false, credit: false, carryForward: false, weeklyOff: false, unpaid: false, quantities: true });
    const same = { probation: 'allowed', onConfirmationDays: '2', prorate: false, carryForwardPercent: 50, carryForwardMaxDays: null, carryForwardProbation: 'exclude' };
    ok(await api(app, hrA).put(`/leave/status-rules/${cl.id}`).send(same));
    expect(code(await api(app, hrA).put(`/leave/status-rules/${cl.id}`).send({ ...same, onConfirmationDays: '3' }))).toBe('leave_switched_off');
    expect(code(await api(app, hrA).put(`/leave/status-rules/${cl.id}`).send({ ...same, probation: 'no_leave' }))).toBe('leave_switched_off');
    expect(code(await api(app, hrA).put(`/leave/status-rules/${cl.id}`).send({ ...same, carryForwardPercent: 25 }))).toBe('leave_switched_off');
    expect(code(await api(app, hrA).post('/leave/carry-forward').send({ dryRun: true }))).toBe('leave_switched_off');
    // A leave type with an automatic credit is refused; the same without a credit is created (and waits for approval).
    expect(code(await api(app, hrA).post('/leave/types').send({ name: 'Noida Credit', code: 'NCR', visibility: 'both', status: 'active', creditFrequency: 'monthly', creditDays: '1' }))).toBe('leave_switched_off');
    ok(await api(app, hrA).post('/leave/types').send({ name: 'Noida Local', code: 'NLOC', visibility: 'both', status: 'active' }), 201);
    // Weekly off for its own HR Workspace.
    const wo = await api(app, hrA).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: noida, days: [{ weekday: 0, weeks: [] }], effectiveFrom: today() });
    expect(code(wo)).toBe('weekly_off_not_allowed');
    expect(wo.body.error.message).toMatch(/weekly off settings/);
    // Pune keeps its switches: the same changes go through there.
    ok(await api(app, hrB).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: pune, days: [{ weekday: 0, weeks: [] }], effectiveFrom: today() }));
    ok(await api(app, hrB).post('/leave/carry-forward').send({ dryRun: true }));
    // The Super Workspace is never limited by them.
    ok(await api(app, sup).put(`/leave/status-rules/${cl.id}`).send({ ...same, onConfirmationDays: '3' }));
  });

  it('approving leave types: only with the switch, and never an HR Workspace\'s own types', async () => {
    const puneType = ok(await api(app, hrB).post('/leave/types').send({ name: 'Pune Festival', code: 'PFES', visibility: 'both', status: 'active' }), 201);
    expect(puneType.approvalState).toBe('pending');
    expect((await api(app, hrA).post(`/leave/types/${puneType.id}/decision`).send({ decision: 'approve' })).status).toBe(403);
    ok(await setSwitches(noida, { 'leave.type_approval': true }));
    expect(ok(await api(app, hrA).get('/leave/manage-access')).typeApproval).toBe(true);
    // Its own type still goes to the Super Workspace.
    const own = (ok(await api(app, hrA).get('/leave/types?includeArchived=true')) as Any[]).find((x) => x.code === 'NLOC');
    expect(own.canDecide).toBe(false);
    expect(code(await api(app, hrA).post(`/leave/types/${own.id}/decision`).send({ decision: 'approve' }))).toBe('own_leave_type');
    // Pune's is decided by Noida, and Pune hears who decided.
    const decided = ok(await api(app, hrA).post(`/leave/types/${puneType.id}/decision`).send({ decision: 'hold', comment: 'Name the festival' }));
    expect(decided.approvalState).toBe('held');
    const audit = await pool.one('audit_events', { tenant_id: t.id, resource_id: puneType.id, action: 'leave_type.held' });
    expect(audit).toBeTruthy();
    const versions = await pool.find('leave_type_versions', { tenant_id: t.id, leave_type_id: puneType.id });
    expect(versions.some((x: Any) => x.by_level === 'hr' && /Put on hold: Name the festival/.test(String(x.note)))).toBe(true);
  });
});
