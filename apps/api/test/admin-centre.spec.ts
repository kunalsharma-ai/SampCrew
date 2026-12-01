import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const weekday = (ahead: number) => {
  let d = Date.now() + ahead * 86_400_000;
  while ([0, 6].includes(new Date(d).getUTCDay())) d += 86_400_000;
  return new Date(d).toISOString().slice(0, 10);
};

/**
 * Admin Control Centre (Kunal, 1 December 2026): the Super Workspace is the client's super admin. It does not raise
 * requests or leave; it manages request types (deleting built-in ones too), dashboard cards and email templates for
 * everyone, within the services the Console gave the company, and hands any area to an HR Workspace, which can then
 * change it too. Nobody else can.
 */
describe('Admin Control Centre', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let central: string;
  let hrWsId: string;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string; token?: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr', 'documents'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const c = await addMember(pool, t, { name: 'Chitra Central', roles: ['hr_admin'] });
    central = (await login(app, c.email)).accessToken;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}) => {
      people[who] = await addMember(pool, t, { name: `${first} Test` });
      const e = ok(await api(app, owner).post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201).employee;
      people[who]!.employeeId = e.id;
      people[who]!.token = (await login(app, people[who]!.email)).accessToken;
    };
    await hire('mgr', 'Manisha');
    await hire('emp', 'Kabir', { managerEmployeeId: people.mgr!.employeeId });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('the Super Workspace manages requests and raises none', async () => {
    const opts = ok(await api(app, owner).get('/requests/options'));
    expect(opts.categories).toEqual([]);
    expect(opts.superManages).toBe(true);
    const wfh = { kind: 'wfh', startDate: weekday(10), endDate: weekday(10), reason: 'Working from home', details: { workLocation: 'Home' }, primaryApproverId: people.mgr!.membershipId };
    const refused = await api(app, owner).post('/requests').send(wfh);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect(JSON.stringify(refused.body)).toMatch(/Super Workspace manages requests/);
    // Every other level still raises: the Employee Workspace sees Work from home.
    const emp = ok(await api(app, people.emp!.token!).get('/requests/options'));
    expect(emp.superManages).toBe(false);
    expect(emp.categories.map((c: Any) => c.key)).toContain('wfh');
    // No category lists the Super Workspace among the levels that raise it.
    const s = ok(await api(app, owner).get('/requests/settings'));
    for (const c of s.settings.categories) expect(c.levels).not.toContain('super');
  });

  it('deletes a built-in request type (Work from home) and brings it back', async () => {
    const s = ok(await api(app, owner).get('/requests/settings'));
    const body = (patch: (c: Any) => Any) => ({
      ...s.settings,
      categories: s.settings.categories.map((c: Any) => patch({ key: c.key, label: c.label, description: c.description, enabled: c.enabled, workflow: c.workflow, attachments: c.attachments, levels: [...c.levels, 'super'], custom: c.custom, deleted: c.deleted })),
    });
    const saved = ok(await api(app, owner).put('/requests/settings').send(body((c) => (c.key === 'wfh' ? { ...c, deleted: true } : c))));
    expect(saved.settings.categories.find((c: Any) => c.key === 'wfh')).toMatchObject({ deleted: true });
    // 'super' sent by an older screen is dropped.
    expect(saved.settings.categories.every((c: Any) => !c.levels.includes('super'))).toBe(true);
    expect(ok(await api(app, people.emp!.token!).get('/requests/options')).categories.map((c: Any) => c.key)).not.toContain('wfh');
    const gone = await api(app, people.emp!.token!).post('/requests').send({ kind: 'wfh', startDate: weekday(12), endDate: weekday(12), reason: 'Plumber visiting', details: { workLocation: 'Home' }, primaryApproverId: people.mgr!.membershipId });
    expect(gone.status, JSON.stringify(gone.body)).toBe(400);
    expect(gone.body.error.code).toBe('category_deleted');
    const centre = ok(await api(app, owner).get('/admin-centre'));
    expect(centre.areas.find((a: Any) => a.key === 'requests').summary).toMatch(/request types on/);

    ok(await api(app, owner).put('/requests/settings').send(body((c) => (c.key === 'wfh' ? { ...c, deleted: false } : c))));
    expect(ok(await api(app, people.emp!.token!).get('/requests/options')).categories.map((c: Any) => c.key)).toContain('wfh');
    // Deleting everything is refused.
    const none = await api(app, owner).put('/requests/settings').send(body((c) => ({ ...c, deleted: true })));
    expect(none.status).toBe(400);
  });

  it('hands request types to one HR Workspace, and only the Super Workspace can hand over', async () => {
    const s = ok(await api(app, owner).get('/requests/settings'));
    const body = { ...s.settings, categories: s.settings.categories.map((c: Any) => ({ key: c.key, label: c.key === 'comp_off' ? 'Compensatory off' : c.label, description: c.description, enabled: c.enabled, workflow: c.workflow, attachments: c.attachments, levels: c.levels, custom: c.custom, deleted: c.deleted })) };
    // Not handed over: the HR Workspace sees, cannot change.
    expect(ok(await api(app, hr).get('/requests/settings')).canManage).toBe(false);
    expect((await api(app, hr).put('/requests/settings').send(body)).status).toBe(403);
    expect((await api(app, people.emp!.token!).get('/admin-centre')).status).toBe(403);
    // Only the Super Workspace hands over.
    expect((await api(app, hr).put('/admin-centre/hand-over').send({ area: 'requests', groupId: hrWsId, on: true })).status).toBe(403);
    const centre = ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'requests', groupId: hrWsId, on: true }));
    expect(centre.viewer).toBe('super');
    expect(centre.areas.find((a: Any) => a.key === 'requests').handOver.find((h: Any) => h.groupId === hrWsId)).toMatchObject({ on: true });
    // The same switch shows on Workspace Permissions.
    const perms = ok(await api(app, owner).get(`/workspace-permissions?level=hr&groupId=${hrWsId}`));
    expect(perms.categories.flatMap((c: Any) => c.items).find((i: Any) => i.key === 'admin.requests')).toMatchObject({ on: true, default: false });
    // Now the HR Workspace changes request types, and sees the area in its Control Centre.
    expect(ok(await api(app, hr).get('/requests/settings')).canManage).toBe(true);
    expect(ok(await api(app, hr).put('/requests/settings').send(body)).settings.categories.find((c: Any) => c.key === 'comp_off').label).toBe('Compensatory off');
    const mine = ok(await api(app, hr).get('/admin-centre'));
    expect(mine.viewer).toBe('hr');
    expect(mine.areas.map((a: Any) => a.key)).toContain('requests');
    expect(mine.areas.find((a: Any) => a.key === 'requests').handOver.map((h: Any) => h.groupId)).toEqual([hrWsId]);
    // Taken back.
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'requests', groupId: hrWsId, on: false }));
    expect((await api(app, hr).put('/requests/settings').send(body)).status).toBe(403);
    // Permissions never leave the Super Workspace.
    const never = await api(app, owner).put('/admin-centre/hand-over').send({ area: 'permissions', groupId: hrWsId, on: true });
    expect(never.status).toBe(400);
    expect(never.body.error.code).toBe('super_only');
  });

  it('lists only the services the Console gave the company', async () => {
    const centre = ok(await api(app, owner).get('/admin-centre'));
    const has = new Set(centre.services.filter((s: Any) => s.on).map((s: Any) => s.key));
    for (const a of centre.areas as Any[]) {
      if (a.key === 'salary') expect(a.available).toBe(has.has('payroll'));
      if (a.key === 'learning') expect(a.available).toBe(has.has('learning'));
      if (a.key === 'requests') expect(a.available).toBe(true);
    }
    // Take payroll away from the company: the salary area is listed as not in the plan and cannot be handed over.
    await pool.platform(async (tx) => {
      const sub = await tx.collection('subscriptions').findOne({ tenant_id: t.id });
      await tx.collection('subscriptions').updateOne({ id: sub!.id }, { $set: { feature_overrides: { ...((sub!.feature_overrides as Record<string, unknown>) ?? {}), payroll: false } } });
    });
    const after = ok(await api(app, owner).get('/admin-centre'));
    expect(after.areas.find((a: Any) => a.key === 'salary').available).toBe(false);
    expect((await api(app, owner).put('/admin-centre/hand-over').send({ area: 'salary', groupId: hrWsId, on: true })).status).toBe(400);
  });

  it('designs the dashboard cards for everyone; HR only once handed over', async () => {
    const design = { level: 'hr', cards: { present: { label: 'In today', color: '#ff0000' }, absent: { hidden: true } } };
    expect((await api(app, central).put('/admin-centre/dashboard-design').send(design)).status).toBe(403);
    expect((await api(app, people.emp!.token!).put('/admin-centre/dashboard-design').send(design)).status).toBe(403);
    const saved = ok(await api(app, owner).put('/admin-centre/dashboard-design').send(design));
    expect(saved.design.hr).toEqual({ present: { label: 'In today', color: '#ff0000' }, absent: { hidden: true } });
    // Every member reads the design (their dashboards draw it).
    expect(ok(await api(app, people.emp!.token!).get('/admin-centre/dashboard-design')).design.hr.absent).toEqual({ hidden: true });
    // A card that is not on that dashboard, or none left at all, is refused.
    expect((await api(app, owner).put('/admin-centre/dashboard-design').send({ level: 'employee', cards: { present: { hidden: true } } })).status).toBe(422);
    const all = Object.fromEntries(saved.cards.employee.map((c: Any) => [c.key, { hidden: true }]));
    expect((await api(app, owner).put('/admin-centre/dashboard-design').send({ level: 'employee', cards: all })).status).toBe(422);
    // Handed to the central HR team: it designs too.
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'dashboards', groupId: 'central', on: true }));
    const mine = ok(await api(app, central).put('/admin-centre/dashboard-design').send({ level: 'employee', cards: { activity: { hidden: true }, leave: { label: 'My leave' } } }));
    expect(mine.design.employee).toEqual({ activity: { hidden: true }, leave: { label: 'My leave' } });
    expect(mine.design.hr.present.label).toBe('In today');
  });

  it('email templates: the Super Workspace designs them; company HR only once handed over', async () => {
    const tpl = { html: '<div>{{content}}</div>', active: true };
    expect(ok(await api(app, central).get('/settings/email-templates')).canChange).toBe(false);
    expect((await api(app, central).put('/settings/email-templates/layout').send(tpl)).status).toBe(403);
    ok(await api(app, owner).put('/settings/email-templates/layout').send(tpl));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'email_templates', groupId: 'central', on: true }));
    expect(ok(await api(app, central).get('/settings/email-templates')).canChange).toBe(true);
    ok(await api(app, central).put('/settings/email-templates/communication').send(tpl));
  });
});
