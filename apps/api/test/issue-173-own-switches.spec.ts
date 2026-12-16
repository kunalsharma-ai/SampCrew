import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workspacePermissionItems } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #173 item 2: the Personal Dashboard and Profile switches of the Employee Workspace changed nothing, because a
 * person's own profile and documents skipped the permission check. Switched off, they are now refused by the API (and
 * the menus drop them); switched back on, they work again.
 */
describe('Issue #173: own-record switches are enforced', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let emp: string;
  let empId = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const all = () => Object.fromEntries(workspacePermissionItems('employee').filter((i) => !i.locked && !i.deleteArea).map((i) => [i.key, i.default]));
  const save = (permissions: Record<string, boolean>) => api(app, sup).put('/workspace-permissions').send({ level: 'employee', groupId: 'all', permissions: { ...all(), ...permissions } });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const e = await addMember(pool, t, { name: 'Ojas Own' });
    empId = ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Ojas', lastName: 'Own', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201).employee.id;
    emp = (await login(app, e.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('View own profile off: the profile is refused and the permission leaves /me', async () => {
    ok(await save({ 'profile.view': true }));
    expect(ok(await api(app, emp).get('/profile/me')).self).toBe(true);
    ok(await save({ 'profile.view': false }));
    const r = await api(app, emp).get('/profile/me');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('own_profile_off');
    expect(ok(await api(app, emp).get('/me')).permissions['employees:read']).toBeUndefined();
    ok(await save({ 'profile.view': true }));
    expect((await api(app, emp).get('/profile/me')).status).toBe(200);
  });

  it('Edit own profile off: no Update buttons and the API refuses profile changes', async () => {
    ok(await save({ 'profile.edit': false }));
    expect(ok(await api(app, emp).get('/profile/me')).can.submit).toBe(false);
    const r = await api(app, emp).put('/profile/me/draft/sections/skills').send({ data: { skills: ['Excel'] } });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('own_profile_edit_off');
    expect((await api(app, emp).post('/profile/me/draft/submit').send({})).status).toBe(403);
    ok(await save({ 'profile.edit': true }));
    expect(ok(await api(app, emp).get('/profile/me')).can.submit).toBe(true);
  });

  it('View own bank, tax and ID details off: the sections are hidden', async () => {
    ok(await save({ 'profile.sensitive': false }));
    expect(ok(await api(app, emp).get('/profile/me')).can.seeSensitive).toBe(false);
    ok(await save({ 'profile.sensitive': true }));
    expect(ok(await api(app, emp).get('/profile/me')).can.seeSensitive).toBe(true);
  });

  it('View own documents off: the own documents list is refused', async () => {
    ok(await save({ 'profile.documents': true }));
    expect((await api(app, emp).get(`/employees/${empId}/documents`)).status).toBe(200);
    ok(await save({ 'profile.documents': false }));
    const r = await api(app, emp).get(`/employees/${empId}/documents`);
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('own_documents_off');
    ok(await save({ 'profile.documents': true }));
  });

  it('item 4: switches of a module outside the plan are locked off and cannot be switched on', async () => {
    const pro = await createTenant(pool, { plan: 'professional' });
    const owner = (await loginWithMfa(app, pool, pro.ownerEmail)).accessToken;
    const view = ok(await api(app, owner).get('/workspace-permissions?level=hr&groupId=central'));
    const salary = view.categories.find((c: { key: string }) => c.key === 'salary_management');
    expect(salary).toMatchObject({ notInPlan: true, moduleOff: false });
    for (const i of salary.items) expect(i).toMatchObject({ notInPlan: true, on: false });
    // A module the plan has is not locked, and every switch says where it shows.
    const leave = view.categories.find((c: { key: string }) => c.key === 'leave_management');
    expect(leave.notInPlan).toBeUndefined();
    expect(leave.items.find((i: { key: string }) => i.key === 'leave.approve').path).toBe('My Approvals › Leave › Approve');
    // Changing one is ignored: it keeps its saved value (its default here), which comes back once the plan has it.
    ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'salary.view': false, 'leave.approve': false } }));
    const row = await pool.one('level_permissions', { tenant_id: pro.id, subject_type: 'hr_workspace', subject_id: 'central' });
    expect(row?.permissions).toMatchObject({ 'salary.view': true, 'leave.approve': false });
  });

  it('item 5: an address cleared in the Delete centre is gone from the employee\'s own profile and their open screens reload', async () => {
    const m = await addMember(pool, t, { name: 'Asha Address' });
    const id = ok(await api(app, sup).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Asha', lastName: 'Address', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: m.membershipId,
      address: { line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'IN' },
    }), 201).employee.id;
    const asha = (await login(app, m.email)).accessToken;
    expect(ok(await api(app, asha).get('/profile/me')).sections.address.current.line1).toBe('12 MG Road');
    const r = ok(await api(app, sup).post('/delete-centre/employee-fields/clear').send({ fields: ['address'], employeeIds: [id] }));
    expect(r.failed, JSON.stringify(r.failed)).toEqual([]);
    const after = ok(await api(app, asha).get('/profile/me'));
    expect(after.sections.address).toBeNull();
    expect(await pool.count('live_events', { tenant_id: t.id, type: 'sync.changed', membership_ids: m.membershipId })).toBeGreaterThan(0);
  });
});
