import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * The Add Employee redesign (1 December 2026), through the HTTP API: the new personal fields, departments and managers
 * typed by name, the salary breakup, working days, the welcome email with a temporary password (work, personal or
 * both), resending it, invitations after an import, the import's new columns and check summary, the salary
 * components setting and who may change the Add Employee form.
 */
describe('Add Employee redesign', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let priyaId: string;
  let docs: string[];

  const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n'));
  const fieldErrors = (body: { error?: { details?: { path: string; message: string }[] } }) => Object.fromEntries((body.error?.details ?? []).map((d) => [d.path, d.message]));
  const base = () => ({ legalEntityId: t.legalEntityId, dateOfJoining: today(), probationMonths: 6, onboardingTemplateId: null, form: 'add_employee' });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const member = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hina HR' });
    hr = (await loginWithMfa(app, pool, member.email)).accessToken;
    const priya = await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Priya', lastName: 'Nair', preferredName: 'PN', dateOfJoining: '2022-01-10', probationMonths: 0, onboardingTemplateId: null, workEmail: 'priya@acme.test', employeeCode: 'MGR-001' });
    expect(priya.status, JSON.stringify(priya.body)).toBe(201);
    priyaId = priya.body.employee.id;
    expect((await api(app, owner).get('/onboarding-documents/library')).status).toBe(200);
    docs = (await pool.find('onboarding_doc_items', { tenant_id: t.id }, { sort: { position: 1 } })).slice(0, 3).map((d) => d.id as string);
    expect(docs.length).toBe(3);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('asks for the personal phone and both emails on the Add Employee form by default, not the last name (issue #208)', async () => {
    const r = await api(app, hr).post('/employees').send({ ...base(), firstName: 'Only' });
    expect(r.status).toBe(422);
    expect(Object.keys(fieldErrors(r.body))).toEqual(expect.arrayContaining(['phone', 'workEmail', 'personalEmail']));
    expect(Object.keys(fieldErrors(r.body))).not.toContain('lastName');
    // The same person through the API (not the form) is still accepted, as before.
    expect((await api(app, hr).post('/employees').send({ ...base(), form: 'api', firstName: 'Only', lastName: 'Api' })).status).toBe(201);
    // The office phone must differ from the personal phone.
    const same = await api(app, hr).post('/employees').send({ ...base(), firstName: 'Same', lastName: 'Phone', phone: '+91 98201 23456', officePhone: '+91 98201 23456', workEmail: 'same@acme.test', personalEmail: 'same@gmail.test' });
    expect(fieldErrors(same.body).officePhone).toMatch(/same as the personal/);
  });

  it('adds a person with every section and sends the welcome email with a temporary password to both emails', async () => {
    const r = await api(app, hr).post('/employees').send({
      ...base(), firstName: 'Asha', lastName: 'Rao', preferredName: 'Ash', gender: 'female', dateOfBirth: '1996-03-04',
      phone: '+91 98201 23456', officePhone: '+91 124 456 7890', workEmail: 'asha.rao@acme.test', personalEmail: 'asha.rao@gmail.test',
      address: { country: 'India', state: 'Haryana', city: 'Gurugram', line1: '12 MG Road' },
      employmentType: 'full_time', designationName: 'Research Analyst', departmentName: 'Market Research',
      managerName: 'priya nair', hrManagerName: 'Meera Iyer',
      compensation: { currency: 'INR', effectiveFrom: today(), payDayFrom: 1, payDayTo: 7, lines: [
        { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '25000' }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: '10000' },
        { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: '14000' }, { key: 'internet', label: 'Internet', kind: 'earning', monthly: '1000' },
        { key: 'kra', label: 'KRA', kind: 'variable', monthly: '5000' },
      ] },
      schedule: { arrangement: 'hybrid', workingDays: [1, 2, 3, 4, 5], homeDays: [3, 5] },
      onboardingDocuments: { templateId: null, itemIds: docs },
      invitation: { deliverTo: 'both' },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.employee.id as string;
    expect(r.body.login.email).toBe('asha.rao@acme.test');
    expect(r.body.login.temporaryPassword).toMatch(/.{10,}/);
    expect(r.body.invitation.emails.map((x: { kind: string }) => x.kind)).toEqual(['work', 'personal']);

    const e = await pool.one('employees', { id });
    expect(e).toMatchObject({ office_phone: '+91 124 456 7890', current_manager_employee_id: priyaId, hr_manager_employee_id: null, hr_manager_name: 'Meera Iyer', work_arrangement: 'hybrid' });
    expect(e!.invited_at).toBeTruthy();
    // The typed department was added.
    expect((await pool.one('departments', { tenant_id: t.id, name: 'Market Research' }))!.id).toBe(e!.current_department_id);
    // Address on the profile, salary breakup, working days.
    const comp = await api(app, hr).get(`/employees/${id}/compensation`);
    expect(comp.status, JSON.stringify(comp.body)).toBe(200);
    expect(comp.body.current.totals).toMatchObject({ grossMonthly: '50000.00', ctcMonthly: '55000.00', ctcAnnual: '660000.00' });
    const rules = await pool.find('work_schedule_rules', { tenant_id: t.id, employee_ids: id });
    expect(rules.map((x) => x.day_type).sort()).toEqual(['wfh', 'weekly_off'].sort());
    // Two separate welcome emails with the sign-in name and the temporary password; the login must change it.
    const mails = await pool.find('email_messages', { tenant_id: t.id, template: 'employee.welcome' });
    expect(mails.map((m) => m.to_email).sort()).toEqual(['asha.rao@acme.test', 'asha.rao@gmail.test']);
    for (const m of mails) {
      expect(m.text_body).toContain('asha.rao@acme.test');
      expect(m.text_body).toContain(r.body.login.temporaryPassword);
      // Questions go to the HR manager; Meera is not in SampCrew, so to the HR person who sent it.
      expect(m.reply_to).toMatch(/@/);
    }
    const user = await pool.one('users', { email: 'asha.rao@acme.test' });
    expect(user!.must_change_password).toBe(true);
    // The documents chosen are asked of them.
    expect(await pool.count('document_requests', { tenant_id: t.id, employee_id: id, status: { $ne: 'cancelled' } })).toBe(3);
    // The invitation history shows both sends.
    const hist = await api(app, hr).get(`/employees/${id}/invitations`);
    expect(hist.status).toBe(200);
    expect(hist.body.items[0].emails).toHaveLength(2);
    expect(await pool.count('audit_events', { tenant_id: t.id, resource_id: id, action: { $in: ['employee.invitation_sent', 'employee.compensation_set'] } })).toBe(2);

    // Resending gives a new temporary password while they have not signed in.
    const again = await api(app, hr).post(`/employees/${id}/invitation`).send({ deliverTo: 'personal' });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.temporaryPassword).not.toBe(r.body.login.temporaryPassword);
    expect((await api(app, hr).get(`/employees/${id}/invitations`)).body.items).toHaveLength(2);

    // A revision keeps the earlier breakup.
    const rev = await api(app, hr).post(`/employees/${id}/compensation`).send({ currency: 'INR', effectiveFrom: today(), payDayFrom: 1, payDayTo: 5, lines: [{ key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '30000' }] });
    expect(rev.status, JSON.stringify(rev.body)).toBe(201);
    expect(rev.body.history).toHaveLength(2);
  });

  it('refuses a manager name two people share, and links the HR manager by name', async () => {
    await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Rahul', lastName: 'Verma', dateOfJoining: '2022-01-10', probationMonths: 0, onboardingTemplateId: null, employeeCode: 'RV-1' });
    await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Rahul', lastName: 'Verma', dateOfJoining: '2022-01-10', probationMonths: 0, onboardingTemplateId: null, employeeCode: 'RV-2' });
    const two = await api(app, hr).post('/employees').send({ ...base(), form: 'api', firstName: 'Kiran', lastName: 'Das', managerName: 'Rahul Verma' });
    expect(two.status).toBe(422);
    expect(fieldErrors(two.body).managerName).toMatch(/More than one person/);
    const ok = await api(app, hr).post('/employees').send({ ...base(), form: 'api', firstName: 'Kiran', lastName: 'Das', managerName: 'Rahul Verma (RV-2)', hrManagerName: 'Priya Nair' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const e = await pool.one('employees', { id: ok.body.employee.id });
    expect(e).toMatchObject({ hr_manager_employee_id: priyaId, hr_manager_name: null });
    expect((await pool.one('employees', { id: e!.current_manager_employee_id }))!.employee_code).toBe('RV-2');
  });

  it('imports the new columns, counts what the check found, and invites the imported people', async () => {
    const up = await api(app, owner).post('/imports?type=employees').attach('file', csv([
      ['Employee ID', 'First name', 'Last name', 'Work email', 'Personal email', 'Mobile', 'Office phone', 'Date of joining', 'Department', 'Reporting manager', 'HR manager', 'Basic', 'HRA', 'Favourite colour'],
      ['IMP-1', 'Neha', 'Gupta', 'neha@acme.test', 'neha@gmail.test', '+91 98100 11111', '+91 124 400 1111', '2023-02-01', 'Field Ops', 'Priya Nair', 'Hina Sharma', '30000', '12000', 'Blue'],
      ['IMP-2', 'Arjun', '', 'arjun@acme.test', '', '', '', '2023-03-01', 'Field Ops', 'Neha Gupta', '', '', '', 'Red'],
      ['IMP-3', 'Bad', 'Mail', 'bad-mail', 'x@gmail.test', '12', '', '2023-03-01', '', '', '', '', '', ''],
    ]), { filename: 'people.csv', contentType: 'text/csv' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const s = (h: string) => up.body.suggestions.find((x: { header: string }) => x.header === h)?.field;
    expect(s('Reporting manager')).toBe('managerName');
    expect(s('HR manager')).toBe('hrManagerName');
    expect(s('Office phone')).toBe('officePhone');
    expect(s('Basic')).toBe('pay:basic');
    const mapping = up.body.suggestions.map((x: { column: number; field: string | null; header: string }) => ({ column: x.column, field: x.header === 'Favourite colour' ? null : x.field }));
    const m = await api(app, owner).put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { duplicates: 'skip', matchBy: ['employeeCode', 'workEmail'], addMissingValues: true } });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    // Since 2 December 2026 a bad email or phone is left out with a warning and the row goes in; imports follow only the
    // fields the Super Workspace made required, not the Add Employee form's own defaults.
    expect(m.body.summary.checks).toMatchObject({ missingMandatory: 0, invalidEmail: 1, invalidPhone: 1, unrecognizedColumns: 1 });
    expect(m.body.summary).toMatchObject({ errors: 0, new: 3 });
    await api(app, owner).post(`/imports/${up.body.id}/run`);
    for (let i = 0; i < 100; i++) { if ((await api(app, owner).get(`/imports/${up.body.id}`)).body.status !== 'importing') break; await new Promise((r) => setTimeout(r, 150)); }
    const neha = await pool.one('employees', { tenant_id: t.id, employee_code: 'IMP-1' });
    const arjun = await pool.one('employees', { tenant_id: t.id, employee_code: 'IMP-2' });
    expect(neha).toMatchObject({ office_phone: '+91 124 400 1111', current_manager_employee_id: priyaId, hr_manager_name: 'Hina Sharma' });
    // A manager in the same file, imported first, is linked by name.
    expect(arjun!.current_manager_employee_id).toBe(neha!.id);
    expect((await pool.one('employee_compensations', { tenant_id: t.id, employee_id: neha!.id }))!.gross_monthly_minor).toBe(4200000);
    expect(await pool.count('departments', { tenant_id: t.id, name: 'Field Ops' })).toBe(1);
    expect(await pool.one('employees', { tenant_id: t.id, employee_code: 'IMP-3' })).toMatchObject({ work_email: null, phone: null });

    const inv = await api(app, owner).post('/employees/invitations').send({ employeeIds: [neha!.id, arjun!.id], deliverTo: 'personal', documentItemIds: docs.slice(0, 2) });
    expect(inv.status, JSON.stringify(inv.body)).toBe(200);
    expect(inv.body).toMatchObject({ sent: 1, failed: 1 });
    expect(inv.body.results.find((x: { employeeId: string }) => x.employeeId === arjun!.id).message).toMatch(/personal email/);
    expect(await pool.count('document_requests', { tenant_id: t.id, employee_id: neha!.id, status: { $ne: 'cancelled' } })).toBe(2);
    // Issue #132: clicking Send again (or a second tab) does not email the same person twice within 10 minutes.
    const emailsBefore = await pool.count('employee_invitations', { tenant_id: t.id, employee_id: neha!.id });
    const again = await api(app, owner).post('/employees/invitations').send({ employeeIds: [neha!.id, neha!.id], deliverTo: 'personal', documentItemIds: [] });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ sent: 0, failed: 0, skipped: 1 });
    expect(again.body.results[0].message).toMatch(/Already invited/);
    expect(await pool.count('employee_invitations', { tenant_id: t.id, employee_id: neha!.id })).toBe(emailsBefore);
    // Two batches at the same moment: one runs, the other is refused, and nobody gets two emails.
    const both = await Promise.all([
      api(app, owner).post('/employees/invitations').send({ employeeIds: [arjun!.id], deliverTo: 'work', documentItemIds: [] }),
      api(app, owner).post('/employees/invitations').send({ employeeIds: [arjun!.id], deliverTo: 'work', documentItemIds: [] }),
    ]);
    for (const r of both) expect([200, 409]).toContain(r.status);
    expect(both.reduce((n, r) => n + (r.status === 200 ? r.body.sent : 0), 0)).toBe(1);
    expect(await pool.count('employee_invitations', { tenant_id: t.id, employee_id: arjun!.id })).toBe(1);
  });

  it('keeps the salary components and their rules, changed by the Super Workspace and the HR Workspace unless switched off', async () => {
    const s = await api(app, hr).get('/compensation/settings');
    expect(s.status).toBe(200);
    expect(s.body.components.map((c: { key: string }) => c.key)).toEqual(expect.arrayContaining(['basic', 'hra', 'transport', 'special', 'internet', 'kra']));
    expect(s.body.components.find((c: { key: string }) => c.key === 'hra')).toMatchObject({ calc: 'percent', percent: 40, percentOf: 'basic' });
    // HR Workspaces set up the form and the salary components by default.
    expect(s.body.canChange).toBe(true);
    const comps = s.body.components.map((c: { key: string; percent: number | null }) => (c.key === 'basic' ? { ...c, percent: 45 } : c));
    const next = { currency: 'INR', payDayFrom: 1, payDayTo: 5, components: [...comps, { key: 'meal', label: 'Meal card', kind: 'benefit', calc: 'percent', percent: 5, percentOf: 'basic', enabled: true }] };
    const byHr = await api(app, hr).put('/compensation/settings').send(next);
    expect(byHr.status, JSON.stringify(byHr.body)).toBe(200);
    expect(byHr.body.components.find((c: { key: string }) => c.key === 'basic').percent).toBe(45);
    expect(byHr.body.components.map((c: { key: string }) => c.key)).toContain('meal');
    // Rules that cannot be worked out are refused.
    const loop = next.components.map((c: { key: string }) => (c.key === 'basic' ? { ...c, calc: 'percent', percent: 50, percentOf: 'hra' } : c));
    expect((await api(app, owner).put('/compensation/settings').send({ ...next, components: loop })).status).toBe(422);
    // Settings > Workspace Permissions: the Super Workspace can switch it off for the HR Workspace.
    const off = await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'employees.form': false } });
    expect(off.status, JSON.stringify(off.body)).toBeLessThan(300);
    expect((await api(app, hr).get('/compensation/settings')).body.canChange).toBe(false);
    expect((await api(app, hr).put('/compensation/settings').send(next)).status).toBe(403);
    expect((await api(app, owner).put('/compensation/settings').send(next)).status).toBe(200);
    await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'employees.form': true } });
    expect((await api(app, hr).get('/compensation/settings')).body.canChange).toBe(true);
  });

  it('keeps a flexible shift timing', async () => {
    const r = await api(app, owner).post('/shifts/templates').send({ code: 'FLEX', name: 'Flexible', startTime: '08:00', endTime: '17:00', flexMinutes: 120 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.flexMinutes).toBe(120);
  });
});
