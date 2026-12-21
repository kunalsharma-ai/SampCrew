import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #190: Announcements missing from an Employee Workspace although the plan has it and announcements:read is on
 * for the Employee Workspace level. Cause: the person was in an HR Workspace that was not given the Announcements
 * module, and an HR Workspace's employees got only its modules (applyHierarchy), while Workspace Permissions and Feature
 * flow (level view) both said on. Company news now reaches every Employee Workspace person; the other modules keep
 * following the HR Workspace, Workspace Permissions says which HR Workspaces miss a module, and Feature flow checks one
 * person with the same rules that build their menu.
 */
describe('Announcements reach Employee Workspace people in any HR Workspace (issue #190)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let emp: string;
  let employeeId = '';
  let desk = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const me = async () => ok(await api(app, emp).get('/me'));

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const e = await addMember(pool, t, { name: 'Simran Reach' });
    employeeId = ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Simran', lastName: 'Reach', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201).employee.id;
    emp = (await login(app, e.email)).accessToken;
    // An HR Workspace given leave and attendance only: no Announcements, no Helpdesk.
    desk = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Field Ops', features: ['leave', 'attendance_basic'] }), 201).id;
    ok(await api(app, sup).post('/hr-workspaces/transfers').send({ employeeId, toHrWorkspaceId: desk, reason: 'Field team' }), 201);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('keeps Announcements (module and page) for an employee of an HR Workspace without the module', async () => {
    const m = await me();
    expect(m.levels.ownHrWorkspace?.name).toBe('Field Ops');
    expect(m.features).toEqual(expect.arrayContaining(['announcements', 'announcements.read']));
    expect(m.permissions['announcements:read']).toBeTruthy();
    expect(m.sections).toContain('announcements');
    // Publishing stays with the HR Workspace's modules (the employee has no right to it anyway).
    expect(m.features).not.toContain('announcements.manage');
    ok(await api(app, emp).get('/announcements'));
    ok(await api(app, emp).get('/announcements/unread'));
  });

  it('still limits the other modules to what the HR Workspace holds (Helpdesk chat here)', async () => {
    const m = await me();
    expect(m.features).not.toContain('helpdesk.communication');
    expect(m.featureBlocks.helpdesk).toBe('hr_workspace_off');
  });

  it('hides Announcements when the Employee Workspace switch is off, and shows it again when on', async () => {
    const view = ok(await api(app, sup).get('/workspace-permissions?level=employee'));
    const switches = Object.fromEntries(view.categories.flatMap((c: any) => c.items.map((i: any) => [i.key, i.on])));
    ok(await api(app, sup).put('/workspace-permissions').send({ level: 'employee', groupId: 'all', permissions: { ...switches, 'perm.announcements:read': false }, rev: view.rev }));
    expect((await me()).permissions['announcements:read']).toBeFalsy();
    expect((await api(app, emp).get('/announcements')).status).toBe(403);
    const again = ok(await api(app, sup).get('/workspace-permissions?level=employee'));
    ok(await api(app, sup).put('/workspace-permissions').send({ level: 'employee', groupId: 'all', permissions: { ...switches, 'perm.announcements:read': true }, rev: again.rev }));
    expect((await me()).permissions['announcements:read']).toBeTruthy();
  });

  it('Workspace Permissions names the HR Workspaces whose employees miss a module (not Announcements)', async () => {
    const view = ok(await api(app, sup).get('/workspace-permissions?level=employee'));
    const byKey = new Map(view.categories.map((c: any) => [c.key, c]));
    expect((byKey.get('module_helpdesk') as any).notGivenTo.map((w: any) => w.name)).toContain('Field Ops');
    expect((byKey.get('module_announcements') as any).notGivenTo).toBeUndefined();
  });

  it('Feature flow checks one person: their HR Workspace, their own settings and their access', async () => {
    const a = ok(await api(app, sup).get(`/access/flow/person?employeeId=${employeeId}&key=announcements.read`));
    expect(a.on).toBe(true);
    expect(a.person).toMatchObject({ name: 'Simran Reach', level: 'employee', hrWorkspace: { name: 'Field Ops' } });
    expect(a.gates.map((g: any) => g.key)).toEqual(expect.arrayContaining(['hr_modules', 'person_sections', 'person_permission']));
    const chat = ok(await api(app, sup).get(`/access/flow/person?employeeId=${employeeId}&key=helpdesk.communication`));
    expect(chat.on).toBe(false);
    expect(chat.gates.find((g: any) => !g.on)).toMatchObject({ key: 'hr_modules', why: 'Field Ops was not given this module.' });
    // Removing the section from this one person shows as their own setting.
    const detail = ok(await api(app, sup).get(`/workspace-control/employees/${employeeId}`));
    ok(await api(app, sup).put(`/workspace-control/employees/${employeeId}/sections`).send({ add: [], remove: ['announcements'], version: detail.version }));
    const off = ok(await api(app, sup).get(`/access/flow/person?employeeId=${employeeId}&key=announcements.read`));
    expect(off.on).toBe(false);
    expect(off.gates.find((g: any) => !g.on)?.key).toBe('person_sections');
    expect((await me()).features).not.toContain('announcements.read');
    // Only the Super Workspace checks people.
    expect((await api(app, emp).get(`/access/flow/person?employeeId=${employeeId}&key=announcements.read`)).status).toBe(403);
  });
});
