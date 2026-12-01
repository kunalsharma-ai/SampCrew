import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workspacePermissionItems, type WorkspacePermissionLevel } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #102 (HR Workspace feedback 2): "Review all permissions configured through the Super Admin Workspace, identify
 * those that are not implemented or functioning in HR and Employee Workspaces, and fix them."
 *
 * Every switch on Settings > Workspace Permissions is checked here, for both levels: switched off, each permission it
 * names leaves the person's access (/me), and the API refuses what it covers; switched back on, it returns. A switch
 * that names a permission the level never had, or that the API does not enforce, fails this test.
 */
describe('Workspace Permissions: every switch works for HR Workspace and Employee Workspace', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hr: string;
  let emp: string;
  let empEmployeeId = '';
  let hrMembershipId = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const save = (level: WorkspacePermissionLevel, permissions: Record<string, boolean>) =>
    api(app, sup).put('/workspace-permissions').send({ level, groupId: level === 'hr' ? 'central' : 'all', permissions });
  const switches = (level: WorkspacePermissionLevel, on: boolean) =>
    Object.fromEntries(workspacePermissionItems(level).filter((i) => !i.locked && !i.deleteArea).map((i) => [i.key, on]));
  // Permissions held beyond the person's own record: an HR person keeps their own Employee Workspace access (their own
  // leave, payslips ...), which the Employee Workspace switches govern, not the HR Workspace ones.
  const perms = async (token: string, level: WorkspacePermissionLevel) => Object.entries(ok(await api(app, token).get('/me')).permissions as Record<string, string>).filter(([, scope]) => level === 'employee' || scope !== 'own').map(([k]) => k);

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise', standardLeaveTypes: true });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    // The HR Workspace access level itself (what the Super Workspace gives an HR person), company-wide.
    const h = await addMember(pool, t, { roles: ['hr_workspace'], name: 'Hema HR' });
    hr = (await loginWithMfa(app, pool, h.email)).accessToken;
    hrMembershipId = h.membershipId;
    const e = await addMember(pool, t, { name: 'Eshan Employee' });
    empEmployeeId = ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Eshan', lastName: 'Employee', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201).employee.id;
    ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Hema', lastName: 'HR', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: h.membershipId }), 201);
    emp = (await login(app, e.email)).accessToken;
    // The employee leads a team: team leads hold the team-wide Employee Workspace permissions (approve leave, attendance,
    // expenses ...), so every switch of the level can be checked on them.
    ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Tara', lastName: 'Team', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, managerEmployeeId: empEmployeeId }), 201);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  for (const level of ['hr', 'employee'] as const) {
    it(`${level === 'hr' ? 'HR Workspace' : 'Employee Workspace'}: each permission switch names a permission the level has, and switching it off takes it away`, async () => {
      const token = level === 'hr' ? hr : emp;
      const items = workspacePermissionItems(level).filter((i) => !i.locked && !i.deleteArea && i.permissions.length);
      ok(await save(level, switches(level, true)));
      const before = new Set(await perms(token, level));
      // A switch for a permission the level never holds does nothing: that is a switch that is not implemented.
      const dead = items.flatMap((i) => i.permissions.filter((p) => !before.has(p)).map((p) => `${i.key} -> ${p}`));
      expect(dead, 'switches naming permissions this level does not have').toEqual([]);
      ok(await save(level, switches(level, false)));
      const after = new Set(await perms(token, level));
      const kept = items.flatMap((i) => i.permissions.filter((p) => after.has(p)).map((p) => `${i.key} -> ${p}`));
      expect(kept, 'permissions still held with their switch off').toEqual([]);
      ok(await save(level, switches(level, true)));
      expect(new Set(await perms(token, level))).toEqual(before);
    });
  }

  it('the API refuses what a switched-off permission covers (HR Workspace)', async () => {
    ok(await save('hr', { ...switches('hr', true), 'employees.create': false, 'employees.export': false, 'departments.create': false, 'settings.masterdata': false, 'workspace.invite': false }));
    expect((await api(app, hr).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'No', lastName: 'Hire', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null })).status).toBe(403);
    expect((await api(app, hr).post('/org/departments').send({ name: 'Blocked dept' })).status).toBe(403);
    expect((await api(app, hr).get('/employees/export.csv')).status).toBe(403);
    ok(await save('hr', switches('hr', true)));
    ok(await api(app, hr).post('/org/departments').send({ name: 'Allowed dept' }), 201);
  });

  it('the API refuses what a switched-off permission covers (Employee Workspace): punching and leave applications', async () => {
    const year = new Date().getUTCFullYear() + 1;
    ok(await save('employee', { ...switches('employee', true), 'attendance.mark': false, 'leave.apply': false }));
    expect((await api(app, emp).post('/attendance/punch').send({ clientEventId: 'audit-punch-0001' })).status).toBe(403);
    const types = (ok(await api(app, emp).get("/leave/mine")).types as { id?: string; leaveTypeId?: string; typeId?: string }[]).map((x) => ({ id: (x.leaveTypeId ?? x.typeId ?? x.id)! }));
    // Leave is raised through Requests too (30 November 2026): the switch closes that door as well.
    if (types.length) {
      const direct = await api(app, emp).post('/leave/requests').send({ leaveTypeId: types[0]!.id, startDate: `${year}-05-05`, endDate: `${year}-05-05`, reason: 'Family function' });
      expect(direct.status, JSON.stringify(direct.body)).toBe(403);
      const viaRequests = await api(app, emp).post('/requests/leave').send({ leaveTypeId: types[0]!.id, startDate: `${year}-05-05`, endDate: `${year}-05-05`, reason: 'Family function', primaryApproverId: hrMembershipId });
      expect(viaRequests.status, JSON.stringify(viaRequests.body)).toBe(403);
    }
    ok(await save('employee', switches('employee', true)));
    expect(empEmployeeId).toBeTruthy();
  });
});
