import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMPLOYEE_SECTION_KEYS } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Workspaces (30 November 2026, Kunal's spec): the Super Workspace sees and changes what every HR Workspace and
 * Employee Workspace gets. Employees get the predefined set; only the Super Workspace adds or removes a section for
 * one person; HR Workspaces cannot give anything beyond the set; field rules hide, require or lock Add Employee fields.
 */
describe('Workspaces: Super Workspace permission management', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let emp: string;
  let empId: string;
  let empMember: { email: string; membershipId: string };

  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const hire = (token: string, extra: Record<string, unknown> = {}) => api(app, token).post('/employees').send({
    legalEntityId: t.legalEntityId, firstName: 'Nia', lastName: `New ${Date.now()}${Math.round(Math.random() * 1000)}`, dateOfJoining: '2024-03-01', probationMonths: 0, onboardingTemplateId: null, ...extra,
  });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const hrMember = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hari HR' });
    hr = (await loginWithMfa(app, pool, hrMember.email)).accessToken;
    empMember = await addMember(pool, t, { name: 'Esha Employee' });
    empId = ok(await api(app, owner).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Esha', lastName: 'Employee', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: empMember.membershipId,
    }), 201).employee.id;
    emp = (await login(app, empMember.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('an employee starts with every section of the predefined set, and the overview counts them', async () => {
    const me = ok(await api(app, emp).get('/me'));
    expect(me.sections).toEqual([...EMPLOYEE_SECTION_KEYS]);
    expect(me.features).toContain('payroll.payslips');
    const o = ok(await api(app, owner).get('/workspace-control/overview'));
    expect(o.employeeWorkspaces.total).toBeGreaterThanOrEqual(1);
    expect(o.defaults.customised).toBe(false);
    const list = ok(await api(app, owner).get('/workspace-control/employees?q=Esha'));
    expect(list.items.map((r: any) => r.employeeId)).toContain(empId);
  });

  it('the Super Workspace takes a section from one person and gives it back; the API follows at once, with who and when', async () => {
    const before = ok(await api(app, owner).get(`/workspace-control/employees/${empId}`));
    expect(before.sections.find((s: any) => s.key === 'payslips').source).toBe('default');
    const after = ok(await api(app, owner).put(`/workspace-control/employees/${empId}/sections`).send({ add: [], remove: ['payslips'], version: before.version }));
    const payslips = after.sections.find((s: any) => s.key === 'payslips');
    expect(payslips.source).toBe('removed');
    expect(payslips.changed.at).toBeTruthy();
    expect(after.removed).toBe(1);
    const me = ok(await api(app, emp).get('/me'));
    expect(me.sections).not.toContain('payslips');
    expect(me.features).not.toContain('payroll.payslips');
    // A stale version is refused, so two admins never overwrite each other.
    expect((await api(app, owner).put(`/workspace-control/employees/${empId}/sections`).send({ add: ['payslips'], remove: [], version: before.version })).status).toBe(409);
    ok(await api(app, owner).put(`/workspace-control/employees/${empId}/sections`).send({ add: ['payslips'], remove: [], version: after.version }));
    expect(ok(await api(app, emp).get('/me')).features).toContain('payroll.payslips');
    // Basics cannot be removed.
    expect((await api(app, owner).put(`/workspace-control/employees/${empId}/sections`).send({ add: [], remove: ['dashboard'], version: after.version + 1 })).status).toBe(422);
  });

  it('changing the predefined set reaches every Employee Workspace; reset brings back SampCrew basics', async () => {
    const view = ok(await api(app, owner).get('/workspace-control/employee-defaults'));
    const without = view.sections.filter((k: string) => k !== 'expenses');
    const saved = ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: without }));
    expect(saved.customised).toBe(true);
    expect(ok(await api(app, emp).get('/me')).features).not.toContain('expenses.claims');
    // Given to one person on top of the set: an added section.
    const d = ok(await api(app, owner).get(`/workspace-control/employees/${empId}`));
    const added = ok(await api(app, owner).put(`/workspace-control/employees/${empId}/sections`).send({ add: ['expenses'], remove: [], version: d.version }));
    expect(added.sections.find((s: any) => s.key === 'expenses').source).toBe('added');
    expect(ok(await api(app, emp).get('/me')).features).toContain('expenses.claims');
    ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: null }));
    expect(ok(await api(app, owner).get('/workspace-control/employee-defaults')).customised).toBe(false);
  });

  it('HR Workspaces cannot use Workspaces or choose pages for a new employee; their new employees get the full set', async () => {
    expect((await api(app, hr).get('/workspace-control/overview')).status).toBe(403);
    expect((await api(app, hr).put(`/workspace-control/employees/${empId}/sections`).send({ add: ['payslips'], remove: [], version: 0 })).status).toBe(403);
    expect((await api(app, emp).get('/workspace-control/employees')).status).toBe(403);
    const refused = await hire(hr, { workEmail: `refused.${Date.now()}@example.com`, loginMode: 'password', pageAccess: ['leave'] });
    expect(refused.status).toBe(403);
    const hired = ok(await hire(hr, { workEmail: `nia.${Date.now()}@example.com`, loginMode: 'password' }), 201);
    const e = await pool.one<Record<string, any>>('employees', { id: hired.employee.id });
    const row = await pool.one<Record<string, any>>('member_module_assignments', { membership_id: e!.membership_id });
    expect(row?.removed_sections ?? []).toEqual([]);
    const detail = ok(await api(app, owner).get(`/workspace-control/employees/${hired.employee.id}`));
    expect(detail.sections.filter((s: any) => s.on).length).toBe(EMPLOYEE_SECTION_KEYS.length);
    expect(detail.loginInfo.email).toBeTruthy();
    expect(JSON.stringify(detail)).not.toMatch(/password_hash|argon/);
  });

  it('field rules: a field locked for every HR Workspace is filled by the Super Workspace only; one HR Workspace can require a field', async () => {
    ok(await api(app, owner).put('/workspace-control/field-rules?scope=all').send({ fields: { grade: 'locked' } }));
    const rules = ok(await api(app, owner).get('/workspace-control/field-rules?scope=all'));
    expect(rules.rows.find((r: any) => r.key === 'grade').effective).toBe('locked');
    expect((await hire(hr, { grade: 'G7' })).status).toBe(422);
    ok(await hire(hr), 201);
    ok(await hire(owner, { grade: 'G7' }), 201);
    ok(await api(app, owner).put('/workspace-control/field-rules?scope=all').send({ fields: { grade: 'optional' } }));
    // One HR Workspace with its own rule: gender required there only (the personal phone is required on the Add
    // Employee form by default since 1 December 2026).
    const admin = await addMember(pool, t, { name: 'Bela Branch' });
    const ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Nagpur Branch', code: 'NAG30', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [admin.membershipId] }), 201);
    ok(await api(app, owner).put(`/workspace-control/field-rules?scope=${ws.id}`).send({ fields: { gender: 'required' } }));
    const own = ok(await api(app, owner).get(`/workspace-control/field-rules?scope=${ws.id}`));
    expect(own.rows.find((r: any) => r.key === 'gender')).toMatchObject({ own: 'required', effective: 'required', company: 'optional' });
    // The rule follows the person filling in the form: that HR Workspace's admin, not where the new person "belongs"
    // (HR Workspaces are access, not groups, since 2 December 2026).
    const bela = (await loginWithMfa(app, pool, admin.email)).accessToken;
    expect((await hire(bela)).status).toBe(422);
    ok(await hire(bela, { gender: 'female' }), 201);
    ok(await hire(owner), 201);
    expect((await api(app, hr).put(`/workspace-control/field-rules?scope=${ws.id}`).send({ fields: { gender: null } })).status).toBe(403);
  });

  it('an HR Workspace shows its features as default or added badges with who and when, and its admins with login details', async () => {
    const admin = await addMember(pool, t, { name: 'Gita Goa' });
    const ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Goa Branch', code: 'GOA30', kind: 'branch', features: ['leave'], adminMembershipIds: [admin.membershipId] }), 201);
    const before = ok(await api(app, owner).get(`/workspace-control/hr-workspaces/${ws.id}`));
    expect(before.features.find((f: any) => f.key === 'leave').state).toBe('default');
    expect(before.features.find((f: any) => f.key === 'attendance_basic').state).toBe('off');
    expect(before.admins[0].login.email).toBeTruthy();
    const after = ok(await api(app, owner).put(`/workspace-control/hr-workspaces/${ws.id}/features`).send({ features: ['leave', 'attendance_basic'], version: before.version }));
    const att = after.features.find((f: any) => f.key === 'attendance_basic');
    expect(att.state).toBe('added');
    expect(att.changed.at).toBeTruthy();
    expect(after.featureCount).toBe(2);
    const cards = ok(await api(app, owner).get('/workspace-control/hr-workspaces'));
    expect(cards.items.find((c: any) => c.id === ws.id).features).toBe(2);
  });

  it('the Super Workspace sends a password reset link; it never sees the password', async () => {
    const r = ok(await api(app, owner).post(`/workspace-control/logins/${empMember.membershipId}/password-reset`), 201);
    expect(r.sent).toBe(true);
    expect((await api(app, hr).post(`/workspace-control/logins/${empMember.membershipId}/password-reset`)).status).toBe(403);
  });
});
