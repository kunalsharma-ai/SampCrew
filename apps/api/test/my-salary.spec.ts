import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SalaryJobsService } from '../src/modules/salary/salary-jobs.service';
import { addMember, adminPool, api, createApp, createTenant, leaveType, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/**
 * My Salary, My Payslips and Salary Management (1 December 2026) with sample employees, end to end through the HTTP API:
 * Kunal's October slip (30,000 with PF 1,800 + 1,800 = net 26,400), leave without pay, a mid-month joiner, the review
 * stages, finalising with payslip numbers and emails, payments, adjustments, HR Workspace switches, privacy between
 * employees, the email template, reports and the job that calculates last month on the 1st.
 */
describe('My Salary and Salary Management', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hr: string;
  const people: Record<string, { email: string; membershipId: string; employeeId: string; token: string }> = {};
  const MONTH = '2026-10';
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const slip = (monthly: [string, string, string]) => ({
    currency: 'INR', effectiveFrom: '2024-01-15', payDayFrom: 1, payDayTo: 7, lines: [
      { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: monthly[0] }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: monthly[1] },
      { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: monthly[2] }, { key: 'internet', label: 'Internet Allowance', kind: 'variable', monthly: '500' },
      { key: 'kra', label: 'KRA', kind: 'variable', monthly: '3000' },
      // PF typed on Add Employee, as on the slip: the policy works the amounts out (12% of Basic up to 15,000).
      { key: 'employee_pf', label: 'PF Employee', kind: 'deduction', monthly: '1800' }, { key: 'employer_pf', label: 'PF Employer', kind: 'deduction', monthly: '1800' },
    ],
  });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const hana = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    hr = (await loginWithMfa(app, pool, hana.email)).accessToken;
    const hire = async (who: string, first: string, last: string, body: Record<string, unknown>) => {
      const m = await addMember(pool, t, { name: `${first} ${last}` });
      const res = ok(await api(app, sup).post('/employees').send({
        legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: last,
        membershipId: m.membershipId, employmentType: 'full_time', ...body,
      }), 201);
      people[who] = { ...m, employeeId: res.employee.id, token: (await login(app, m.email)).accessToken };
    };
    await hire('kunal', 'Kunal', 'Sample', { employeeCode: 'FRFS0080', personalEmail: 'kunal.sample@gmail.test', compensation: slip(['15000', '6000', '9000']) });
    await hire('ravi', 'Ravi', 'Lwp', { employeeCode: 'FRFS0081', personalEmail: 'ravi.lwp@gmail.test', compensation: slip(['15000', '6000', '9000']) });
    await hire('nina', 'Nina', 'Joiner', { employeeCode: 'FRFS0082', dateOfJoining: '2026-10-16', compensation: { ...slip(['15500', '6000', '9500']), effectiveFrom: '2026-10-16' } });
    // Ravi took 5 working days of leave without pay and 1 day of paid casual leave in October.
    const lwp = await leaveType(app, sup, { name: 'Leave Without Pay', code: 'LWP', visibility: 'both', paid: false, category: 'unpaid' });
    const cl = await leaveType(app, sup, { name: 'Casual Leave', code: 'CL', visibility: 'both' });
    const leave = (typeId: string, from: string, to: string, days: string) => pool.insert('leave_requests', {
      tenant_id: t.id, employee_id: people.ravi!.employeeId, leave_type_id: typeId, start_date: from, end_date: to, days, status: 'approved', reason: 'Sample',
    });
    await leave(lwp, '2026-10-12', '2026-10-16', '5');
    await leave(cl, '2026-10-20', '2026-10-20', '1');
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('shows Kunal his own October salary exactly like his slip: 30,000 less PF 1,800 + 1,800, net 26,400', async () => {
    const me = ok(await api(app, people.kunal!.token).get(`/salary/me?month=${MONTH}`));
    expect(me.self).toBe(true);
    expect(me.employee.code).toBe('FRFS0080');
    const s = me.selected.statement;
    expect(me.selected.live).toBe(true);
    expect(s.totals).toMatchObject({ gross: '30000.00', net: '26400.00', pf: '3600.00', esi: '0.00' });
    expect(s.deductions.map((l: Any) => [l.key, l.amount])).toEqual(expect.arrayContaining([['pf_employee', '1800.00'], ['pf_employer', '1800.00']]));
    expect(s.netInWords).toMatch(/Twenty Six Thousand Four Hundred/i);
    // Variable pay (Internet, KRA) is paid only when HR adds the month's amount.
    expect(s.earnings.find((l: Any) => l.key === 'kra')).toMatchObject({ amount: '0.00' });
    expect(me.structure.lines.map((l: Any) => l.key)).toEqual(['basic', 'hra', 'special', 'internet', 'kra', 'employee_pf', 'employer_pf']);
  });

  it('never shows one employee another\'s salary, and keeps Salary Management to the Super and HR Workspaces', async () => {
    const k = api(app, people.kunal!.token);
    expect((await k.get(`/salary/employees/${people.ravi!.employeeId}?month=${MONTH}`)).status).toBe(404);
    expect((await k.get('/salary/employees')).status).toBe(403);
    expect((await k.get('/salary/cycles')).status).toBe(403);
    expect((await k.get('/salary/policy')).status).toBe(403);
    expect((await k.put('/salary/email-template').send({ template: null })).status).toBe(403);
    expect(ok(await k.get('/salary/access')).level).toBe('employee');
    // The payslips list of an employee holds only their own.
    expect(ok(await k.get('/salary/payslips?all=true'))).toMatchObject({ all: false, rows: [] });
  });

  it('deducts leave without pay at the daily rate and leaves paid leave alone', async () => {
    const r = ok(await api(app, sup).get(`/salary/employees/${people.ravi!.employeeId}?month=${MONTH}`)).selected.statement;
    expect(r.days.unpaidLeave).toBe('5');
    expect(r.days.paidLeave).toEqual([{ name: 'Casual Leave', code: 'CL', days: '1' }]);
    // October has 31 days (calendar-day divisor): 30,000 / 31 x 5 = 4,838.71, rounded to the rupee by default.
    expect(r.totals.leaveDeduction).toBe('4839.00');
    const lwpLine = r.deductions.find((l: Any) => l.key === 'lwp');
    expect(lwpLine.how).toMatch(/x 5 day/);
    expect(Number(r.totals.net)).toBeLessThan(26400);
  });

  it('pays a mid-month joiner from the joining date only', async () => {
    const n = ok(await api(app, sup).get(`/salary/employees/${people.nina!.employeeId}?month=${MONTH}`)).selected.statement;
    // Joined on 16 October: 16 of 31 days paid.
    expect(n.days.paid).toBe('16');
    expect(n.days.notEmployed).toBe(15);
    // 31,000 a month / 31 days x 15 days before joining, shown as its own line; PF on the earned Basic (8,000).
    expect(n.deductions.find((l: Any) => l.key === 'not_employed')).toMatchObject({ amount: '15000.00' });
    expect(n.deductions.find((l: Any) => l.key === 'pf_employee')).toMatchObject({ amount: '960.00' });
    expect(n.totals.net).toBe('14080.00');
  });

  it('runs the month through HR review, Accounts review and Approval, then finalises, numbers and emails payslips', async () => {
    ok(await api(app, sup).post(`/salary/cycles/${MONTH}/generate`));
    let c = ok(await api(app, sup).get(`/salary/cycles/${MONTH}`));
    expect(c.cycle.status).toBe('calculated');
    expect(c.statements).toHaveLength(3);
    expect(c.stages.map((s: Any) => s.key)).toEqual(['hr_review', 'accounts_review', 'approval']);
    expect(c.statements.find((s: Any) => s.code === 'FRFS0080')).toMatchObject({ net: '26400.00', payDate: '2026-11-07', paymentStatus: 'pending' });

    // A one-off KRA amount for Kunal: the month recalculates.
    const adj = ok(await api(app, sup).post('/salary/adjustments').send({ employeeId: people.kunal!.employeeId, month: MONTH, kind: 'earning', label: 'KRA', amount: '2500', reason: 'October KRA payout' }), 201);
    c = ok(await api(app, sup).get(`/salary/cycles/${MONTH}`));
    expect(c.statements.find((s: Any) => s.code === 'FRFS0080').net).toBe('28900.00');
    ok(await api(app, sup).delete(`/salary/adjustments/${adj.id}`));
    c = ok(await api(app, sup).get(`/salary/cycles/${MONTH}`));
    expect(c.statements.find((s: Any) => s.code === 'FRFS0080').net).toBe('26400.00');

    for (const to of ['hr_review', 'accounts_review', 'approval']) expect(ok(await api(app, sup).post(`/salary/cycles/${MONTH}/advance`).send({ note: null })).status).toBe(to);
    // Sent back once from approval, with a reason, then through again.
    expect(ok(await api(app, sup).post(`/salary/cycles/${MONTH}/send-back`).send({ reason: 'Check the joiner' })).status).toBe('calculated');
    for (let i = 0; i < 3; i++) ok(await api(app, sup).post(`/salary/cycles/${MONTH}/advance`).send({ note: null }));
    const fin = ok(await api(app, sup).post(`/salary/cycles/${MONTH}/advance`).send({ note: 'Approved' }));
    expect(fin).toMatchObject({ status: 'finalised', payslips: 3 });
    // Nina has no personal email: hers goes to the work email, or fails visibly when there is none.
    expect(fin.emailed).toBeGreaterThanOrEqual(2);

    const mails = await pool.find('email_messages', { tenant_id: t.id, template: 'salary.payslip' });
    const kunalMail = mails.find((m) => m.to_email === 'kunal.sample@gmail.test')!;
    expect(kunalMail.subject).toMatch(/October 2026/);
    expect(kunalMail.html_body).toMatch(/26,400/);
    expect(kunalMail.attachments[0]).toMatchObject({ contentType: 'application/pdf' });

    // Final: the month is locked.
    expect((await api(app, sup).post('/salary/adjustments').send({ employeeId: people.kunal!.employeeId, month: MONTH, kind: 'earning', label: 'Late', amount: '100', reason: 'Too late' })).status).toBe(409);
    expect((await api(app, sup).post(`/salary/cycles/${MONTH}/generate`)).status).toBe(409);
  });

  it('gives Kunal his payslip, the notices and the masked email in My Payslips', async () => {
    const k = api(app, people.kunal!.token);
    const list = ok(await k.get('/salary/payslips'));
    const mine = list.rows as Any[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ month: MONTH, net: '26400.00' });
    const pdf = await k.get(`/salary/payslips/${mine[0].id}/pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // Ravi cannot download Kunal's payslip.
    expect((await api(app, people.ravi!.token).get(`/salary/payslips/${mine[0].id}/pdf`)).status).toBe(403);

    const me = ok(await k.get(`/salary/me?month=${MONTH}`));
    expect(me.selected).toMatchObject({ live: false, final: true, payslipNumber: 'PS-202610-FRFS0080' });
    expect(me.selected.email.to).toMatch(/^k.*@gmail\.test$/);
    expect(me.selected.email.to).not.toBe('kunal.sample@gmail.test');
    const notes = await pool.find('notifications', { tenant_id: t.id, membership_id: people.kunal!.membershipId });
    const titles = notes.map((n) => n.title as string);
    expect(titles).toContain('Your October 2026 payslip has been generated');
    expect(titles).toContain('Your October 2026 payslip has been sent to your registered personal email address');
  });

  it('records payments and resends a payslip with a reason and history', async () => {
    const c = ok(await api(app, sup).get(`/salary/cycles/${MONTH}`));
    const ids = c.statements.map((s: Any) => s.id);
    ok(await api(app, sup).post('/salary/payments').send({ statementIds: ids, status: 'paid', reference: 'NEFT-1107', paidOn: '2026-11-07' }));
    const after = ok(await api(app, sup).get(`/salary/cycles/${MONTH}`));
    expect(after.statements.every((s: Any) => s.paymentStatus === 'paid' && s.paidOn === '2026-11-07')).toBe(true);
    expect(after.cycle.status).toBe('paid');
    const kunal = after.statements.find((s: Any) => s.code === 'FRFS0080');
    ok(await api(app, sup).post(`/salary/statements/${kunal.id}/resend`).send({ reason: 'Employee asked again' }));
    const row = await pool.one('salary_statements', { id: kunal.id });
    expect((row!.email_history as Any[]).map((h) => h.resend)).toEqual([false, true]);
    expect((row!.email_history as Any[])[1].reason).toBe('Employee asked again');
  });

  it('lets an HR Workspace do only what the Super Workspace switched on', async () => {
    expect(ok(await api(app, hr).get('/salary/access')).level).toBe('hr');
    ok(await api(app, hr).get(`/salary/cycles/${MONTH}`));
    // Switch "View salary" off for the HR Workspace (central group).
    ok(await api(app, sup).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'salary.view': false, 'salary.pf': false } }));
    expect((await api(app, hr).get(`/salary/cycles/${MONTH}`)).status).toBe(403);
    expect((await api(app, hr).get(`/salary/employees/${people.ravi!.employeeId}`)).status).toBe(403);
    ok(await api(app, sup).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'salary.view': true, 'salary.pf': false } }));
    ok(await api(app, hr).get(`/salary/cycles/${MONTH}`));
    // PF settings stay with the Super Workspace while "PF settings" is off.
    const pol = ok(await api(app, hr).get('/salary/policy')).policy;
    const changed = { ...pol, effectiveFrom: '2026-12-01', pf: { ...pol.pf, employeePercent: '10' } };
    expect((await api(app, hr).put('/salary/policy').send(changed)).status).toBe(403);
    ok(await api(app, sup).put('/salary/policy').send(changed));
    expect(ok(await api(app, sup).get('/salary/policy?on=2026-12-15')).policy.pf.employeePercent).toBe('10');
    // October keeps the old rate: it was final before the change.
    expect(ok(await api(app, sup).get(`/salary/cycles/${MONTH}`)).statements.find((s: Any) => s.code === 'FRFS0080').net).toBe('26400.00');
  });

  it('edits, previews, tests and restores the payslip email template', async () => {
    const t0 = ok(await api(app, sup).get('/salary/email-template'));
    const template = { ...t0.template, subject: 'Payslip for {{month}} - {{company_name}}', heading: 'Thank you for your work in {{month}}' };
    ok(await api(app, sup).put('/salary/email-template').send({ template }));
    const p = ok(await api(app, sup).post('/salary/email-template/preview').send({ template }));
    expect(p.subject).toMatch(/^Payslip for /);
    expect(p.html).toMatch(/Thank you for your work in/);
    ok(await api(app, sup).post('/salary/email-template/test').send({ to: 'qa@acme.test', template }));
    expect(await pool.count('email_messages', { tenant_id: t.id, to_email: 'qa@acme.test' })).toBe(1);
    ok(await api(app, sup).put('/salary/email-template').send({ template: null }));
    expect(ok(await api(app, sup).get('/salary/email-template')).template.subject).toBe(t0.template.subject);
  });

  it('reports and exports with filters', async () => {
    const r = ok(await api(app, sup).get(`/salary/reports?from=${MONTH}&to=${MONTH}`));
    const rows = r.rows as Any[];
    expect(rows).toHaveLength(3);
    expect(rows.find((x) => x.code === 'FRFS0081').leaveDeduction).toBe('4839.00');
    const one = ok(await api(app, sup).get(`/salary/reports?employeeId=${people.kunal!.employeeId}`));
    expect(one.rows.length).toBe(1);
    const x = await api(app, sup).get(`/salary/reports/export?from=${MONTH}&format=xlsx`);
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    const pdf = await api(app, sup).get(`/salary/reports/export?from=${MONTH}&format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    // An employee's reports are their own history only, with no export.
    const own = ok(await api(app, people.kunal!.token).get('/salary/reports'));
    expect(own.canExport).toBe(false);
    expect(own.rows.map((x: Any) => x.code)).toEqual(['FRFS0080']);
    expect((await api(app, people.kunal!.token).get('/salary/reports/export?format=xlsx')).status).toBe(403);
  });

  it('calculates last month by itself on the 1st and reminds people before the pay date', async () => {
    expect(await app.get(SalaryJobsService).runTenant(t.id, '2026-12-01')).toMatchObject({ generated: true });
    const nov = await pool.one('salary_cycles', { tenant_id: t.id, month: '2026-11' });
    expect(nov).toMatchObject({ status: 'calculated', generated_by_membership_id: null });
    expect(await pool.count('salary_statements', { tenant_id: t.id, cycle_id: nov!.id })).toBe(3);
    // Running again on the same day does nothing new.
    expect(await app.get(SalaryJobsService).runTenant(t.id, '2026-12-01')).toMatchObject({ generated: false });
    expect(await pool.count('salary_cycles', { tenant_id: t.id, month: '2026-11' })).toBe(1);
  });
});
