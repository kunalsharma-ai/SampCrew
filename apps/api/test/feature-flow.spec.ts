import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { PASSWORD, addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Feature flow (17 December 2026, Kunal's Word file and "master implementation prompt"): Announcements was on in the
 * plan and in Workspace Permissions but the Employee Workspace said "Announcements is switched off", because another of
 * the eight switches between the Console and the employee was still off. One trace now names every gate, one switch
 * turns a feature on through every gate below the Console, the Console locks and renames, and the Super Workspace
 * renames its own menu only.
 */
describe('Feature flow: Console > Super Workspace > HR Workspace > Employee Workspace', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let other: TestTenant;
  let sup: string;
  let otherSup: string;
  let hrToken: string;
  let emp: string;
  let empMember = '';
  let consoleToken = '';
  let desk = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const fails = (res: { status: number; body: any }, status: number, code?: string) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    if (code) expect(res.body.error.code).toBe(code);
  };
  const features = async (token: string) => ok(await api(app, token).get('/me')).features as string[];
  const flowSwitch = (token: string, body: Record<string, unknown>) => api(app, token).post('/access/flow/switch').send(body);
  const trace = async (key: string, level: string, hrWorkspaceId?: string) =>
    ok(await api(app, sup).get(`/access/flow/trace?key=${key}&level=${level}${hrWorkspaceId ? `&hrWorkspaceId=${hrWorkspaceId}` : ''}`));

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    other = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    otherSup = (await loginWithMfa(app, pool, other.ownerEmail)).accessToken;
    const e = await addMember(pool, t, { name: 'Esha Flow' });
    empMember = e.membershipId;
    ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Esha', lastName: 'Flow', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201);
    emp = (await login(app, e.email)).accessToken;
    const h = await addMember(pool, t, { name: 'Hari Flow' });
    ok(await api(app, sup).put(`/members/${h.membershipId}/access`).send({ level: 'hr' }));
    hrToken = (await loginWithMfa(app, pool, h.email)).accessToken;
    desk = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Flow Desk', features: ['leave'] }), 201).id;
    const email = `flow.${Date.now()}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Console Flow', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    consoleToken = (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken;
  });
  afterAll(async () => {
    await api(app, consoleToken).put('/platform/configuration/labels').send({ key: 'engagement.survey_results', name: null, description: null, archived: false });
    await app?.close();
    await pool?.end();
  });

  it('the Word file case: Announcements on in Workspace Permissions but off in the sections, fixed by one switch', async () => {
    const defaults = ok(await api(app, sup).get('/workspace-control/employee-defaults'));
    ok(await api(app, sup).put('/workspace-control/employee-defaults').send({ sections: defaults.sections.filter((k: string) => k !== 'announcements') }));
    expect(await features(emp)).not.toContain('announcements.read');
    fails(await api(app, emp).get('/announcements'), 403);
    const before = await trace('announcements.read', 'employee');
    expect(before.on).toBe(false);
    expect(before.fixable).toBe(true);
    expect(before.gates.find((g: any) => !g.on).key).toBe('super_sections');
    expect(before.gates.find((g: any) => g.key === 'super_permission').on).toBe(true);
    const done = ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: true }), 201);
    expect(done.trace.on).toBe(true);
    expect(done.changed.join(' ')).toContain('Employee Workspace sections');
    expect(await features(emp)).toContain('announcements.read');
    ok(await api(app, emp).get('/announcements'));
    // The warning before publishing says both levels are reached.
    const reach = ok(await api(app, sup).get('/access/level-reach?part=announcements.read'));
    expect(reach.employee.on).toBe(true);
  });

  it('switching on in Feature management turns on every setting below it (sections, HR switch, Workspace Permissions)', async () => {
    ok(await api(app, sup).put('/hr-admin/features').send({ changes: [{ key: 'announcements', target: 'employee', enabled: false }] }));
    const defaults = ok(await api(app, sup).get('/workspace-control/employee-defaults'));
    ok(await api(app, sup).put('/workspace-control/employee-defaults').send({ sections: defaults.sections.filter((k: string) => k !== 'announcements') }));
    await pool.update('workspace_modules', { tenant_id: t.id, key: 'workspace' }, { $set: { employee_level_off_by_hr: ['announcements.read'] } });
    expect(await features(emp)).not.toContain('announcements.read');
    ok(await api(app, sup).put('/hr-admin/features').send({ changes: [{ key: 'announcements', target: 'employee', enabled: true }] }));
    expect(await features(emp)).toContain('announcements.read');
    const row = await pool.one('workspace_modules', { tenant_id: t.id, key: 'workspace' });
    expect(row!.employee_level_off_by_hr).toEqual([]);
    expect(row!.employee_default_sections).toContain('announcements');
  });

  it('switching off happens in one place and the API refuses the page, records kept', async () => {
    const a = ok(await api(app, sup).post('/announcements').send({ title: 'Kept', body: 'Kept body text.' }), 201);
    ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: false }), 201);
    expect(await features(emp)).not.toContain('announcements.read');
    fails(await api(app, emp).get('/announcements'), 403);
    expect((await trace('announcements.read', 'employee')).gates.find((g: any) => !g.on).key).toBe('super_level');
    ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: true }), 201);
    expect(await pool.count('announcements', { tenant_id: t.id, id: a.id })).toBe(1);
  });

  it('HR Workspace level for one HR Workspace: the module is given to it', async () => {
    expect((await trace('expenses', 'hr', desk)).gates.find((g: any) => !g.on)?.key).toBe('hr_modules');
    ok(await flowSwitch(sup, { key: 'expenses', level: 'hr', on: true, hrWorkspaceId: desk }), 201);
    expect((await pool.one('hr_workspaces', { id: desk }))!.features).toContain('expenses');
    expect((await trace('expenses', 'hr', desk)).on).toBe(true);
  });

  it('only the Super Workspace uses the flow switch', async () => {
    fails(await flowSwitch(hrToken, { key: 'announcements.read', level: 'employee', on: false }), 403);
    fails(await flowSwitch(emp, { key: 'announcements.read', level: 'employee', on: false }), 403);
    fails(await flowSwitch(sup, { key: 'nope.nothing', level: 'employee', on: true }), 422);
  });

  it('Console switches a module off for the company: every level loses it and the Super Workspace cannot switch it on', async () => {
    ok(await api(app, consoleToken).put(`/platform/configuration/${t.id}/company`).send({ key: 'announcements', on: false }));
    expect(await features(emp)).not.toContain('announcements.read');
    expect(await features(sup)).not.toContain('announcements');
    const tr = await trace('announcements.read', 'employee');
    expect(tr.gates.find((g: any) => !g.on).key).toBe('console_company');
    expect(tr.fixable).toBe(false);
    fails(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: true }), 403, 'feature_restricted');
    ok(await api(app, consoleToken).put(`/platform/configuration/${t.id}/company`).send({ key: 'announcements', on: null }));
    expect(await features(emp)).toContain('announcements.read');
  });

  it('Console lock: the Super Workspace cannot change it anywhere, the Console still can', async () => {
    ok(await api(app, consoleToken).put(`/platform/configuration/${t.id}/lock`).send({ key: 'announcements', locked: true }));
    fails(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: false }), 403, 'feature_locked');
    fails(await api(app, sup).put('/hr-admin/features').send({ changes: [{ key: 'announcements', target: 'hr', enabled: false }] }), 403, 'feature_locked');
    const view = ok(await api(app, consoleToken).get(`/platform/configuration/${t.id}`));
    expect(view.rows.find((r: any) => r.key === 'announcements.read').locked).toBe(true);
    ok(await api(app, consoleToken).post(`/platform/configuration/${t.id}/switch`).send({ key: 'announcements.read', level: 'employee', on: false }), 201);
    expect(await features(emp)).not.toContain('announcements.read');
    ok(await api(app, consoleToken).post(`/platform/configuration/${t.id}/switch`).send({ key: 'announcements.read', level: 'employee', on: true }), 201);
    expect(await features(emp)).toContain('announcements.read');
    ok(await api(app, consoleToken).put(`/platform/configuration/${t.id}/lock`).send({ key: 'announcements', locked: false }));
    ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: true }), 201);
    // Not for a workspace person.
    fails(await api(app, sup).put(`/platform/configuration/${t.id}/lock`).send({ key: 'announcements', locked: true }), 401);
  });

  it('Console renames for every company; a Super Workspace renames its own menu only', async () => {
    ok(await api(app, consoleToken).put('/platform/configuration/labels').send({ key: 'engagement.survey_results', name: 'Pulse results', description: 'What people answered' }));
    for (const token of [sup, otherSup]) {
      const me = ok(await api(app, token).get('/me'));
      expect(me.labels.byKey['engagement.survey_results']).toBe('Pulse results');
      expect(me.labels.byHref['/surveys/manage']).toBe('Pulse results');
    }
    ok(await api(app, sup).put('/access/flow/menu-labels').send({ labels: { '/employees': 'Our people', '/surveys/manage': 'Team pulse' } }));
    const mine = ok(await api(app, emp).get('/me'));
    expect(mine.labels.byHref['/employees']).toBe('Our people');
    expect(mine.labels.byHref['/surveys/manage']).toBe('Team pulse');
    const theirs = ok(await api(app, otherSup).get('/me'));
    expect(theirs.labels.byHref['/employees']).toBeUndefined();
    expect(theirs.labels.byHref['/surveys/manage']).toBe('Pulse results');
    fails(await api(app, hrToken).put('/access/flow/menu-labels').send({ labels: { '/employees': 'Mine' } }), 403);
    ok(await api(app, sup).put('/access/flow/menu-labels').send({ labels: { '/employees': '' } }));
    expect(ok(await api(app, emp).get('/me')).labels.byHref['/employees']).toBeUndefined();
  });

  it('Console archive takes a page away everywhere and out of the lists; restore brings it back', async () => {
    ok(await api(app, consoleToken).put('/platform/configuration/labels').send({ key: 'engagement.survey_results', archived: true }));
    expect(await features(sup)).not.toContain('engagement.survey_results');
    expect(ok(await api(app, sup).get('/access/flow')).rows.some((r: any) => r.key === 'engagement.survey_results')).toBe(false);
    const consoleView = ok(await api(app, consoleToken).get(`/platform/configuration/${t.id}`));
    expect(consoleView.console.find((r: any) => r.key === 'engagement.survey_results').archived).toBe(true);
    ok(await api(app, consoleToken).put('/platform/configuration/labels').send({ key: 'engagement.survey_results', archived: false }));
    expect(await features(sup)).toContain('engagement.survey_results');
  });

  it('the flow view shows every module at every level, and another company is untouched', async () => {
    const view = ok(await api(app, sup).get('/access/flow'));
    const row = view.rows.find((r: any) => r.key === 'announcements.read');
    expect(row.levels.employee.on).toBe(true);
    expect(view.hrWorkspaces.some((w: any) => w.id === desk)).toBe(true);
    ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: false }), 201);
    const theirs = ok(await api(app, otherSup).get('/access/flow'));
    expect(theirs.rows.find((r: any) => r.key === 'announcements.read').levels.employee.on).toBe(true);
    ok(await flowSwitch(sup, { key: 'announcements.read', level: 'employee', on: true }), 201);
    expect(empMember).toBeTruthy();
  });
});
