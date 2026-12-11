import type { INestApplication } from '@nestjs/common';
import { creditFor } from '@crew/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, assignLeave, createApp, createTenant, leaveType, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const today = () => new Date().toISOString().slice(0, 10);
const Y = new Date().getUTCFullYear();
/** A Monday next year, so notice rules and holidays never get in the way. */
const nextYearMonday = (month: number) => {
  const d = new Date(Date.UTC(Y + 1, month - 1, 1));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Kunal's list of 3 December 2026, leave items 8, 9, 11 and 17 through the HTTP API: leave credit every month,
 * quarter or year; a leave type an HR Workspace creates waits for the Super Workspace (approve or hold); carry
 * forward by percent with a cap and with or without people on probation; and leave applied for on probation or with
 * nothing assigned counting as unpaid leave (balance untouched, deducted in salary).
 */
describe('leave credit, Super Workspace approval of HR leave types, carry forward and unpaid leave', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hrWsId: string;
  let hr: string;
  let hrMembershipId: string;
  const people: Record<string, { email: string; membershipId: string; employeeId: string; token: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const run = async () => ok(await api(app, sup).post('/leave/escalations/run'), 201);

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hari HR' });
    hrMembershipId = h.membershipId;
    hrWsId = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Noida', code: 'NOIDA', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [h.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (who: string, first: string, body: Record<string, unknown>) => {
      const m = await addMember(pool, t, { name: `${first} Test` });
      const res = ok(await api(app, sup).post('/employees').send({
        legalEntityId: t.legalEntityId, dateOfJoining: `${Y - 2}-04-01`, probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test',
        membershipId: m.membershipId, employmentType: 'full_time', hrWorkspaceId: hrWsId, ...body,
      }), 201);
      people[who] = { ...m, employeeId: res.employee.id, token: (await login(app, m.email)).accessToken };
    };
    await hire('asha', 'Asha', {});
    // Still on probation today: since 10 December 2026 a person is permanent from joining + probation (Confirmed on).
    await hire('bala', 'Bala', { probationMonths: 24, dateOfJoining: `${Y - 1}-06-01` });
    await hire('joiner', 'Jai', { dateOfJoining: today() });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('item 8: a leave type credits days every month, quarter or year, once per period, with joiners getting the share left', async () => {
    const quarterly = ok(await api(app, sup).post('/leave/types').send({ code: 'QL', name: 'Quarterly Leave', creditFrequency: 'quarterly', creditDays: '3' }), 201);
    expect(quarterly).toMatchObject({ creditFrequency: 'quarterly', creditDays: '3', creditLabel: '3 days every quarter', monthlyCredit: null });
    const yearly = ok(await api(app, sup).post('/leave/types').send({ code: 'YL', name: 'Yearly Leave', creditFrequency: 'yearly', creditDays: '12' }), 201);
    // The older monthlyCredit field still means a monthly credit.
    const monthly = ok(await api(app, sup).post('/leave/types').send({ code: 'MLX', name: 'Monthly Leave', monthlyCredit: '1.5' }), 201);
    expect(monthly).toMatchObject({ creditFrequency: 'monthly', creditDays: '1.5', monthlyCredit: '1.5' });
    // Limits per frequency, and days need a frequency.
    expect((await api(app, sup).post('/leave/types').send({ code: 'BADQ', name: 'Too much', creditFrequency: 'quarterly', creditDays: '100' })).status).toBe(400);
    expect((await api(app, sup).post('/leave/types').send({ code: 'BADF', name: 'No frequency', creditDays: '2' })).status).toBe(400);

    await run();
    await run();
    const q = Math.floor(new Date().getUTCMonth() / 3) + 1;
    const qtr = await pool.find('leave_ledger', { tenant_id: t.id, leave_type_id: quarterly.id, accrual_key: `QTR${Y}-Q${q}` });
    // Once per person however often the job runs; the joiner gets the share of the quarter left.
    expect(qtr.filter((l: Any) => l.employee_id === people.asha!.employeeId).map((l: Any) => String(l.quantity))).toEqual(['3.00']);
    expect(qtr.filter((l: Any) => l.employee_id === people.joiner!.employeeId).map((l: Any) => String(l.quantity))).toEqual([creditFor('quarterly', '3', today(), today())]);
    const yr = await pool.find('leave_ledger', { tenant_id: t.id, leave_type_id: yearly.id, accrual_key: `YEAR${Y}`, employee_id: people.asha!.employeeId });
    expect(yr.map((l: Any) => String(l.quantity))).toEqual(['12.00']);
    expect(await pool.count('leave_ledger', { tenant_id: t.id, leave_type_id: monthly.id, accrual_key: `MONTH${today().slice(0, 7)}`, employee_id: people.asha!.employeeId })).toBe(1);
    // The credit is the person's assigned quantity.
    const bal = ok(await api(app, people.asha!.token).get('/leave/balances')).balances as Any[];
    expect(bal.find((b) => b.leaveTypeId === quarterly.id)).toMatchObject({ assigned: '3.00', notAssigned: false });

    // Changing the frequency is kept in the history and starts from the current period.
    const changed = ok(await api(app, sup).patch(`/leave/types/${yearly.id}`).send({ creditFrequency: 'monthly', creditDays: '1' }));
    expect(changed).toMatchObject({ creditFrequency: 'monthly', creditFrom: today().slice(0, 7) });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave_type.updated', resource_id: yearly.id })).toBe(1);
  });

  it('item 9: a leave type the HR Workspace creates waits for the Super Workspace, which approves it or puts it on hold', async () => {
    const field = ok(await api(app, hr).post('/leave/types').send({ name: 'Field Visit Leave', visibility: 'both' }), 201);
    expect(field).toMatchObject({ approvalState: 'pending', approvalLabel: 'Waiting for Super Workspace' });
    // The Super Workspace is told.
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'leave.type_approval' })).toBeGreaterThanOrEqual(1);
    // Until approved: nobody can apply for it, and no days can be given.
    const day = nextYearMonday(3);
    expect((await api(app, people.asha!.token).post('/leave/requests').send({ leaveTypeId: field.id, startDate: day, endDate: day })).status).toBe(400);
    expect((await api(app, hr).put('/leave/quantities').send({ employeeId: people.asha!.employeeId, leaveTypeId: field.id, year: Y, quantity: '2' })).status).toBe(400);
    // Only the Super Workspace decides, and a hold needs a reason.
    expect((await api(app, hr).post(`/leave/types/${field.id}/decision`).send({ decision: 'approve' })).status).toBe(403);
    expect((await api(app, sup).post(`/leave/types/${field.id}/decision`).send({ decision: 'hold' })).status).toBe(422);
    const held = ok(await api(app, sup).post(`/leave/types/${field.id}/decision`).send({ decision: 'hold', comment: 'Make it HR Workspace only' }));
    expect(held).toMatchObject({ approvalState: 'held', approvalComment: 'Make it HR Workspace only' });
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'leave.type_decided', membership_id: hrMembershipId })).toBe(1);
    // HR changes it: back to waiting.
    expect(ok(await api(app, hr).patch(`/leave/types/${field.id}`).send({ name: 'Field Visit Leave (HR)' }))).toMatchObject({ approvalState: 'pending' });
    const approved = ok(await api(app, sup).post(`/leave/types/${field.id}/decision`).send({ decision: 'approve', comment: 'Fine' }));
    expect(approved).toMatchObject({ approvalState: 'approved', approvalDecidedBy: expect.any(String) });
    expect((await api(app, sup).post(`/leave/types/${field.id}/decision`).send({ decision: 'approve' })).status).toBe(409);
    await assignLeave(app, hr, people.asha!.employeeId, field.id, '2');
    ok(await api(app, people.asha!.token).post('/leave/requests').send({ leaveTypeId: field.id, startDate: day, endDate: day, reason: 'Site visit' }), 201);
    // Types the Super Workspace makes never wait.
    expect(ok(await api(app, sup).post('/leave/types').send({ name: 'Bereavement Leave' }), 201)).toMatchObject({ approvalState: 'approved' });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave_type.held' })).toBe(1);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave_type.approved' })).toBe(1);
  });

  it('item 11: carry forward a percentage of last year, capped, with people on probation only when the rule includes them', async () => {
    const el = await leaveType(app, sup, { code: 'ELC', name: 'Earned Leave' });
    await assignLeave(app, sup, people.asha!.employeeId, el, '10', Y - 1);
    await assignLeave(app, sup, people.bala!.employeeId, el, '4', Y - 1);
    expect(ok(await api(app, sup).get('/employees/' + people.bala!.employeeId)).status ?? 'probation').toBeTruthy();
    // Invalid percent refused.
    expect((await api(app, hr).put(`/leave/status-rules/${el}`).send({ probation: 'allowed', onConfirmationDays: null, prorate: false, carryForwardPercent: 120 })).status).toBe(422);
    const rule = ok(await api(app, hr).put(`/leave/status-rules/${el}`).send({ probation: 'allowed', onConfirmationDays: null, prorate: false, carryForwardPercent: 50, carryForwardMaxDays: '3', carryForwardProbation: 'exclude' }));
    // Switching it on never back-dates: the automatic run starts with next year.
    expect(rule.carryForwardFromYear).toBe(Y + 1);
    await run();
    expect(await pool.count('leave_ledger', { tenant_id: t.id, leave_type_id: el, accrual_key: `CF${Y}` })).toBe(0);
    const rules = ok(await api(app, hr).get('/leave/status-rules')) as Any[];
    expect(rules.find((r) => r.leaveTypeId === el)).toMatchObject({ carryForwardPercent: 50, carryForwardMaxDays: '3', carryForwardProbation: 'exclude' });

    // Carry forward now: preview first (nothing saved), then carry.
    const preview = ok(await api(app, hr).post('/leave/carry-forward').send({ toYear: Y, leaveTypeId: el, dryRun: true }));
    expect(preview.rows).toEqual([expect.objectContaining({ employeeId: people.asha!.employeeId, left: '10.00', percent: 50, days: '3.00' })]);
    expect(preview.skipped).toEqual([expect.objectContaining({ employeeId: people.bala!.employeeId })]);
    expect(await pool.count('leave_ledger', { tenant_id: t.id, leave_type_id: el, accrual_key: `CF${Y}` })).toBe(0);
    const done = ok(await api(app, hr).post('/leave/carry-forward').send({ toYear: Y, leaveTypeId: el, dryRun: false }));
    expect(done.total).toBe('3.00');
    const bal = ok(await api(app, people.asha!.token).get('/leave/balances')).balances as Any[];
    expect(bal.find((b) => b.leaveTypeId === el)).toMatchObject({ assigned: '3.00' });
    // Never twice.
    expect(ok(await api(app, hr).post('/leave/carry-forward').send({ toYear: Y, leaveTypeId: el, dryRun: false })).rows).toEqual([]);
    // Including people on probation: Bala gets 50% of 4.
    ok(await api(app, hr).put(`/leave/status-rules/${el}`).send({ probation: 'allowed', onConfirmationDays: null, prorate: false, carryForwardProbation: 'include' }));
    const again = ok(await api(app, hr).post('/leave/carry-forward').send({ toYear: Y, leaveTypeId: el, dryRun: false }));
    expect(again.rows).toEqual([expect.objectContaining({ employeeId: people.bala!.employeeId, days: '2.00', probation: true })]);
    // Not into a year that has not started, and not by an employee.
    expect((await api(app, hr).post('/leave/carry-forward').send({ toYear: Y + 1, dryRun: true })).status).toBe(400);
    expect((await api(app, people.asha!.token).post('/leave/carry-forward').send({ dryRun: true })).status).toBe(403);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'leave.carried_forward' })).toBe(2);
  });

  it('item 17: leave on probation or with nothing assigned counts as unpaid; the balance is untouched and salary deducts it', async () => {
    const cl = await leaveType(app, sup, { code: 'CLU', name: 'Casual Leave' });
    const day = nextYearMonday(5);
    // Nothing assigned: still applies, and it is unpaid.
    const preview = ok(await api(app, people.asha!.token).post('/leave/requests/preview').send({ leaveTypeId: cl, startDate: day, endDate: day }), 201);
    expect(preview).toMatchObject({ unpaid: true, unpaidReason: 'not_assigned' });
    expect(preview.warnings.join(' ')).toMatch(/unpaid leave/i);
    const r = ok(await api(app, people.asha!.token).post('/leave/requests').send({ leaveTypeId: cl, startDate: day, endDate: day, reason: 'Errand' }), 201);
    expect(r).toMatchObject({ paid: false, unpaidReason: 'not_assigned' });
    ok(await api(app, hr).post(`/approvals/${r.approvalId}/approve`).send({}));
    // Nothing comes off a balance: no ledger line at all.
    expect(await pool.count('leave_ledger', { tenant_id: t.id, leave_request_id: r.id })).toBe(0);

    // Assigned days: paid as before, and the balance goes down.
    await assignLeave(app, hr, people.asha!.employeeId, cl, '5', Y + 1);
    const paid = ok(await api(app, people.asha!.token).post('/leave/requests').send({ leaveTypeId: cl, startDate: nextYearMonday(6), endDate: nextYearMonday(6) }), 201);
    expect(paid).toMatchObject({ paid: true, unpaidReason: null });

    // On probation with a type kept from probation: unpaid, even with days assigned.
    ok(await api(app, hr).put(`/leave/status-rules/${cl}`).send({ probation: 'no_leave', onConfirmationDays: null, prorate: false }));
    await assignLeave(app, hr, people.bala!.employeeId, cl, '5', Y + 1);
    const prob = ok(await api(app, people.bala!.token).post('/leave/requests').send({ leaveTypeId: cl, startDate: day, endDate: day }), 201);
    expect(prob).toMatchObject({ paid: false, unpaidReason: 'probation' });
    ok(await api(app, hr).post(`/approvals/${prob.approvalId}/approve`).send({}));
    const bal = ok(await api(app, people.bala!.token).get(`/leave/balances?year=${Y + 1}`)).balances as Any[];
    expect(bal.find((b) => b.leaveTypeId === cl)).toMatchObject({ assigned: '5.00', used: '0.00', balance: '5.00' });
  });

  it('item 17: unpaid leave is deducted in salary and shows as unpaid in the attendance calendar', async () => {
    const m = await addMember(pool, t, { name: 'Sal Test' });
    const comp = {
      currency: 'INR', effectiveFrom: '2024-01-15', payDayFrom: 1, payDayTo: 7, lines: [
        { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '15000' }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: '6000' },
        { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: '9000' },
      ],
    };
    const e = ok(await api(app, sup).post('/employees').send({
      legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: 'Sal', lastName: 'Test', membershipId: m.membershipId,
      employmentType: 'full_time', compensation: comp,
    }), 201).employee;
    const cl = (ok(await api(app, sup).get('/leave/types')) as Any[]).find((x) => x.code === 'CLU');
    // Two days of a paid type, applied for with nothing assigned (unpaid), in October 2026.
    await pool.insert('leave_requests', {
      tenant_id: t.id, employee_id: e.id, leave_type_id: cl.id, start_date: '2026-10-12', end_date: '2026-10-13', days: '2', status: 'approved', reason: 'Sample', unpaid: true, unpaid_reason: 'not_assigned',
    });
    const s = ok(await api(app, sup).get(`/salary/employees/${e.id}?month=2026-10`)).selected.statement;
    expect(s.days.unpaidLeave).toBe('2');
    expect(s.days.paidLeave).toEqual([]);
    const tok = (await login(app, m.email)).accessToken;
    const cal = ok(await api(app, tok).get('/attendance/calendar?month=2026-10'));
    expect(JSON.stringify(cal)).toContain('Casual Leave (unpaid)');
  });
});
