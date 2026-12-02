import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Permission centre (2 December 2026, Kunal):
 *  - the Super Workspace sees, for one HR Workspace or the Employee Workspaces, what a person there gets: features,
 *    permissions, sections, menu settings, every module given or not given, and the sync of the last change;
 *  - an HR Workspace person's My Day follows the Employee Workspace rules, so changing the HR Workspace (its modules or
 *    its Workspace Permissions switches) never changes their My Day; switching back gives the HR view again.
 */
describe('Permission centre and My Day', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let deskAdmin: { email: string; membershipId: string };
  let deskToken: string;
  let staff: { email: string; membershipId: string };
  let staffToken: string;
  let desk: string;

  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const hire = (body: Record<string, unknown>) =>
    api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-02-01', probationMonths: 0, onboardingTemplateId: null, ...body });
  const me = async (token: string) => ok(await api(app, token).get('/me'));
  const view = (token: string, workView: 'myday' | 'workforce') => api(app, token).put('/me/preferences/experience').send({ workView });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    deskAdmin = await addMember(pool, t, { name: 'Dev Desk' });
    staff = await addMember(pool, t, { name: 'Sam Staff' });
    for (const [first, m] of [['Dev', deskAdmin], ['Sam', staff]] as const) ok(await hire({ firstName: first, lastName: 'Person', membershipId: m.membershipId }), 201);
    desk = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'North Desk', features: ['leave', 'attendance_basic'], adminMembershipIds: [deskAdmin.membershipId] }), 201).id;
    const sam = (await pool.one('employees', { membership_id: staff.membershipId }))!;
    const dev = (await pool.one('employees', { membership_id: deskAdmin.membershipId }))!;
    expect((await api(app, owner).post(`/hr-workspaces/${desk}/members`).send({ employeeIds: [sam.id, dev.id], reason: 'North team' })).status).toBeLessThan(300);
    deskToken = (await loginWithMfa(app, pool, deskAdmin.email)).accessToken;
    staffToken = (await login(app, staff.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('shows what an HR Workspace gets: given and not-given modules, its permissions and its switches', async () => {
    const map = ok(await api(app, owner).get(`/workspace-control/access-map?level=hr&hrWorkspaceId=${desk}`));
    expect(map.name).toBe('North Desk');
    expect(map.features).toContain('leave');
    expect(map.features).not.toContain('payroll');
    const byKey = new Map((map.modules as { key: string; state: string }[]).map((m) => [m.key, m.state]));
    expect(byKey.get('leave')).toBe('given');
    expect(byKey.get('payroll')).toBe('not_given');
    expect(map.permissions['leave:approve']).toBeTruthy();
    expect(map.switches.total).toBeGreaterThan(10);
    expect(typeof map.sync.version).toBe('number');

    // Switching "Approve leave" off for this HR Workspace takes it out of the map at once.
    const perms = ok(await api(app, owner).get(`/workspace-permissions?level=hr&groupId=${desk}`));
    ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: desk, permissions: { 'leave.approve': false }, rev: perms.rev }));
    const after = ok(await api(app, owner).get(`/workspace-control/access-map?level=hr&hrWorkspaceId=${desk}`));
    expect(after.permissions['leave:approve']).toBeUndefined();
    expect(after.switches.on).toBe(map.switches.on - 1);
    expect(after.switches.updatedAt).toBeTruthy();
  });

  it('shows what the Employee Workspaces get: the predefined sections and their own records only', async () => {
    const map = ok(await api(app, owner).get('/workspace-control/access-map?level=employee'));
    expect(map.sections).toContain('dashboard');
    expect(map.permissions['leave:request']).toBe('own');
    expect(map.permissions['employees:read']).toBe('own');
    // Employees of an HR Workspace get only its modules.
    const north = ok(await api(app, owner).get(`/workspace-control/access-map?level=employee&hrWorkspaceId=${desk}`));
    expect(north.features).toContain('leave');
    expect(north.features).not.toContain('payroll');
    // A section taken out of the predefined set leaves the Employee Workspace map.
    const defaults = ok(await api(app, owner).get('/workspace-control/employee-defaults'));
    ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: defaults.sections.filter((k: string) => k !== 'expenses') }));
    const without = ok(await api(app, owner).get('/workspace-control/access-map?level=employee'));
    expect(without.sections).not.toContain('expenses');
    expect(without.features).not.toContain('expenses.claims');
    ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: null }));
  });

  it('only the Super Workspace reads the map', async () => {
    expect((await api(app, deskToken).get(`/workspace-control/access-map?level=hr&hrWorkspaceId=${desk}`)).status).toBe(403);
    expect((await api(app, staffToken).get('/workspace-control/access-map?level=employee')).status).toBe(403);
  });

  it("an HR Workspace person's My Day follows the Employee Workspace rules, not the HR Workspace's settings", async () => {
    // HR Workspace view: what North Desk was given, and the HR level switches apply.
    ok(await view(deskToken, 'workforce'));
    const hrView = await me(deskToken);
    expect(hrView.features).toContain('leave');

    // The Super Workspace switches Leave off for the HR Workspace level (Feature management by level).
    await pool.update('workspace_modules', { tenant_id: t.id, key: 'workspace' }, { $set: { hr_level_off: ['leave'] } });
    expect((await me(deskToken)).features).not.toContain('leave');

    // In My Day the same person works as an employee of North Desk: Leave is back, because Employee Workspace has it.
    ok(await view(deskToken, 'myday'));
    const myDay = await me(deskToken);
    expect(myDay.features).toContain('leave');
    expect(myDay.features).toContain('leave.requests');
    // Their own leave works there.
    expect((await api(app, deskToken).get('/leave/mine')).status).toBeLessThan(400);

    // Sections apply to My Day as to every Employee Workspace: taking Expenses out of the basics takes it out of My Day.
    const defaults = ok(await api(app, owner).get('/workspace-control/employee-defaults'));
    ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: defaults.sections.filter((k: string) => k !== 'leave') }));
    expect((await me(deskToken)).features).not.toContain('leave.requests');
    ok(await api(app, owner).put('/workspace-control/employee-defaults').send({ sections: null }));

    // Back to the HR Workspace view: the HR level switch applies again.
    ok(await view(deskToken, 'workforce'));
    expect((await me(deskToken)).features).not.toContain('leave');
    await pool.update('workspace_modules', { tenant_id: t.id, key: 'workspace' }, { $set: { hr_level_off: [] } });
    expect((await me(deskToken)).features).toContain('leave');
  });

  it('a plain employee is never affected by the My Day preference', async () => {
    ok(await view(staffToken, 'myday'));
    const m = await me(staffToken);
    expect(m.features).toContain('leave');
    ok(await view(staffToken, 'workforce'));
  });
});
