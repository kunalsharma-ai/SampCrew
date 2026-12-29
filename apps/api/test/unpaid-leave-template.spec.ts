import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, PASSWORD, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const Y = new Date().getUTCFullYear();
/** A Monday next year, so notice rules and holidays never get in the way. */
const nextYearMonday = (month: number) => {
  const d = new Date(Date.UTC(Y + 1, month - 1, 1));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Kunal, 29 December 2026: an unpaid leave (loss of pay) condition people can apply for without any leave quota. It
 * is one common leave template that only the HR manager (HR Workspace) or the SAMPLEDGE Console main user switches
 * on; every day of it is unpaid (LWP) and comes off salary as loss of pay.
 */
describe('unpaid leave (loss of pay) common template', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hr: string;
  let hrWsId: string;
  let consoleToken: string;
  let lopId: string;
  const people: Record<string, { email: string; membershipId: string; employeeId: string; token: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const lopRow = async (who: string, year = Y) => ((ok(await api(app, people[who]!.token).get(`/leave/balances?year=${year}`)).balances as Any[]).find((b) => b.leaveTypeId === lopId || b.code === 'LOP'));

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Pune', code: 'PUNE', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [h.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (who: string, first: string, body: Record<string, unknown>) => {
      const m = await addMember(pool, t, { name: `${first} Test` });
      const res = ok(await api(app, sup).post('/employees').send({
        legalEntityId: t.legalEntityId, dateOfJoining: `${Y - 2}-04-01`, probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test',
        membershipId: m.membershipId, employmentType: 'full_time', ...body,
      }), 201);
      people[who] = { ...m, employeeId: res.employee.id, token: (await login(app, m.email)).accessToken };
    };
    await hire('asha', 'Asha', { hrWorkspaceId: hrWsId });
    await hire('ravi', 'Ravi', {});
    // Still on probation: unpaid leave is open to them too.
    await hire('bala', 'Bala', { hrWorkspaceId: hrWsId, probationMonths: 24, dateOfJoining: `${Y - 1}-06-01` });

    const email = `console-${Date.now()}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Console main user', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    consoleToken = (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken as string;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('starts off; the Super Workspace sees it but only the HR manager or Console may switch it', async () => {
    const view = ok(await api(app, sup).get('/leave/lop-template'));
    expect(view).toMatchObject({ leaveTypeId: null, code: 'LOP', enabledForAll: false, canSwitch: false, canSwitchAll: false });
    const refused = await api(app, sup).put('/leave/lop-template').send({ enabled: true });
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toContain('lop_hr_only');
    // An employee neither sees nor switches it.
    expect((await api(app, people.asha!.token).put('/leave/lop-template').send({ enabled: true })).status).toBe(403);
    expect(await lopRow('asha')).toBeUndefined();
  });

  it('the HR manager switches it on for their HR Workspace: its people apply without any quota and every day is unpaid', async () => {
    const view = ok(await api(app, hr).put('/leave/lop-template').send({ enabled: true }));
    lopId = view.leaveTypeId;
    expect(view).toMatchObject({ enabledForAll: false, canSwitch: true, canSwitchAll: false, hrWorkspaces: [{ id: hrWsId, enabled: true, canSwitch: true }] });
    expect(view.changedBy).toMatchObject({ level: 'hr', name: expect.any(String) });
    // The HR manager of one HR Workspace cannot switch it for the whole company or another HR Workspace.
    expect((await api(app, hr).put('/leave/lop-template').send({ enabled: true, hrWorkspaceId: '00000000-0000-4000-8000-000000000000' })).status).toBe(403);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave_type.lop_switched', resource_id: lopId })).toBe(1);
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'leave.lop_switched', membership_id: people.asha!.membershipId })).toBe(1);

    // Asha (in Pune) sees it with no quota; Ravi (no HR Workspace) does not.
    expect(await lopRow('asha')).toMatchObject({ code: 'LOP', paid: false, quotaFree: true, notAssigned: false, tracked: false, assigned: null });
    expect(await lopRow('ravi')).toBeUndefined();

    // No quantity was assigned, and she still applies: 2 days, unpaid, loss of pay.
    const day = nextYearMonday(2);
    const preview = ok(await api(app, people.asha!.token).post('/leave/requests/preview').send({ leaveTypeId: lopId, startDate: day, endDate: addDays(day, 1) }), 201);
    expect(preview).toMatchObject({ unpaid: true, unpaidReason: 'lop', available: null, balanceAfter: null });
    expect(preview.warnings.join(' ')).toContain('loss of pay');
    const req = ok(await api(app, people.asha!.token).post('/leave/requests').send({ leaveTypeId: lopId, startDate: day, endDate: addDays(day, 1), reason: 'Family function' }), 201);
    expect(req).toMatchObject({ paid: false, unpaidReason: 'lop', days: '2.00' });
    expect(await pool.one('leave_requests', { id: req.id })).toMatchObject({ unpaid: true, unpaid_reason: 'lop' });
    ok(await api(app, hr).post(`/approvals/${req.approvalId}/approve`).send({}));
    expect(await pool.one('leave_requests', { id: req.id })).toMatchObject({ status: 'approved' });
    // Nothing comes off any balance: no ledger line at all.
    expect(await pool.count('leave_ledger', { tenant_id: t.id, leave_type_id: lopId })).toBe(0);
    expect(await lopRow('asha', Y + 1)).toMatchObject({ quotaFree: true, used: '2.00', balance: null, available: null });

    // On probation too.
    const prob = ok(await api(app, people.bala!.token).post('/leave/requests').send({ leaveTypeId: lopId, startDate: addDays(day, 7), endDate: addDays(day, 7) }), 201);
    expect(prob).toMatchObject({ paid: false, unpaidReason: 'lop' });
  });

  it('it has no quota, rules or edits: quantities, adjustments, rules, edit and delete are refused', async () => {
    const q = await api(app, hr).put('/leave/quantities').send({ employeeId: people.asha!.employeeId, leaveTypeId: lopId, year: Y, quantity: '5' });
    expect(q.status).toBe(400);
    expect(JSON.stringify(q.body)).toContain('quota_free');
    expect((await api(app, sup).post('/leave/adjustments').send({ employeeId: people.asha!.employeeId, leaveTypeId: lopId, quantity: '2', note: 'Try' })).status).toBe(400);
    expect((await api(app, sup).patch(`/leave/types/${lopId}`).send({ name: 'Renamed' })).status).toBe(403);
    expect((await api(app, sup).post(`/leave/types/${lopId}/status`).send({ active: false, reason: 'Not needed' })).status).toBe(403);
    expect((await api(app, sup).delete(`/leave/types/${lopId}`)).status).toBe(403);
    expect((await api(app, hr).put(`/leave/status-rules/${lopId}`).send({ probation: 'no_leave', onConfirmationDays: null, prorate: false })).status).toBe(400);
    // It is listed as the common template, which nobody manages like other types.
    const types = ok(await api(app, sup).get('/leave/types')) as Any[];
    expect(types.find((x) => x.id === lopId)).toMatchObject({ systemKey: 'lop', quotaFree: true, canManage: false, paid: false });
    // The quantities grid has no column for it.
    const grid = ok(await api(app, hr).get(`/leave/quantities?year=${Y}`));
    expect(grid.types.some((x: Any) => x.id === lopId)).toBe(false);
  });

  it('the Console main user switches it for the whole company and off again', async () => {
    const view = ok(await api(app, consoleToken).get(`/platform/tenants/${t.id}/leave/lop-template`));
    expect(view).toMatchObject({ leaveTypeId: lopId, enabledForAll: false, canSwitchAll: true });
    const on = ok(await api(app, consoleToken).put(`/platform/tenants/${t.id}/leave/lop-template`).send({ enabled: true }));
    expect(on).toMatchObject({ enabledForAll: true, changedBy: { level: 'console' } });
    expect(await lopRow('ravi')).toMatchObject({ quotaFree: true });
    // Recorded in the company's activity and in the Console's own log.
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave_type.lop_switched' })).toBe(2);
    expect(await pool.count('audit_events', { tenant_id: null, action: 'platform.leave_lop_switched', resource_id: t.id })).toBe(1);
    // A tenant user cannot reach the Console route, and an unknown company is not found.
    expect((await api(app, sup).put(`/platform/tenants/${t.id}/leave/lop-template`).send({ enabled: false })).status).toBe(401);
    expect((await api(app, consoleToken).get('/platform/tenants/00000000-0000-4000-8000-000000000000/leave/lop-template')).status).toBe(404);

    ok(await api(app, consoleToken).put(`/platform/tenants/${t.id}/leave/lop-template`).send({ enabled: false }));
    expect(await lopRow('ravi')).toBeUndefined();
    // Pune keeps it: its HR manager switched it on for them.
    expect(await lopRow('asha')).toMatchObject({ quotaFree: true });
    ok(await api(app, hr).put('/leave/lop-template').send({ enabled: false }));
    expect(await lopRow('asha')).toBeUndefined();
    // Applications already made stay.
    expect(await pool.count('leave_requests', { tenant_id: t.id, leave_type_id: lopId, status: 'approved' })).toBe(1);
  });

  it('unpaid leave days come off salary as loss of pay and show as unpaid in attendance', async () => {
    const m = await addMember(pool, t, { name: 'Sal Lop' });
    const comp = {
      currency: 'INR', effectiveFrom: '2024-01-15', payDayFrom: 1, payDayTo: 7, lines: [
        { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '15000' }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: '6000' },
        { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: '9000' },
      ],
    };
    const e = ok(await api(app, sup).post('/employees').send({
      legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: 'Sal', lastName: 'Lop', membershipId: m.membershipId,
      employmentType: 'full_time', compensation: comp, hrWorkspaceId: hrWsId,
    }), 201).employee;
    await pool.insert('leave_requests', {
      tenant_id: t.id, employee_id: e.id, leave_type_id: lopId, start_date: '2026-10-12', end_date: '2026-10-14', days: '3', status: 'approved', reason: 'Sample', unpaid: true, unpaid_reason: 'lop',
    });
    const s = ok(await api(app, sup).get(`/salary/employees/${e.id}?month=2026-10`)).selected.statement;
    expect(s.days.unpaidLeave).toBe('3');
    expect(s.days.paidLeave).toEqual([]);
    const tok = (await login(app, m.email)).accessToken;
    const cal = ok(await api(app, tok).get('/attendance/calendar?month=2026-10'));
    expect(JSON.stringify(cal)).toContain('Unpaid Leave (Loss of Pay) (unpaid)');
  });
});
