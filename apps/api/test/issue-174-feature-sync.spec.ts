import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #174 item 1: Announcements was switched off for the Employee Workspace ("Announcement is switched off") but
 * employees still got announcement notices. A notice now goes only to people the page it opens is switched on for, and
 * GET /access/level-reach tells the publisher, before publishing, that a level cannot open it and where to switch it on.
 */
describe('Issue #174: switched-off features send nothing, and say where they are off', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let emp: string;
  let empMember = '';
  let empId = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const publish = async (title: string) => {
    const a = ok(await api(app, sup).post('/announcements').send({ title, body: `${title} body text.` }), 201);
    ok(await api(app, sup).post(`/announcements/${a.id}/publish`).send({}));
    return a.id as string;
  };
  const noticesFor = async (id: string) => {
    const rows = ok(await api(app, emp).get('/notifications?limit=50'));
    const list = (Array.isArray(rows) ? rows : rows.items ?? rows.data ?? []) as { link?: string }[];
    return list.filter((n) => n.link?.includes(id)).length;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const e = await addMember(pool, t, { name: 'Esha Feed' });
    empMember = e.membershipId;
    empId = ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Esha', lastName: 'Feed', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201).employee.id;
    emp = (await login(app, e.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('switched on: the employee is notified and both levels are reached', async () => {
    const reach = ok(await api(app, sup).get('/access/level-reach?part=announcements.read&permission=announcements:read'));
    expect(reach.employee.on).toBe(true);
    expect(reach.hr.on).toBe(true);
    const id = await publish('Canteen reopens');
    expect(await noticesFor(id)).toBe(1);
  });

  it('section switched off for the Employee Workspace: no notice, and level-reach says where to switch it on', async () => {
    const defaults = ok(await api(app, sup).get('/workspace-control/employee-defaults'));
    ok(await api(app, sup).put('/workspace-control/employee-defaults').send({ sections: defaults.sections.filter((k: string) => k !== 'announcements') }));
    try {
      const reach = ok(await api(app, sup).get('/access/level-reach?part=announcements.read&permission=announcements:read'));
      expect(reach.employee.on).toBe(false);
      expect(reach.employee.href).toBe('/workspaces/employee-workspace?tab=sections');
      expect(reach.hr.on).toBe(true);
      const id = await publish('Parking changes');
      expect(await noticesFor(id)).toBe(0);
      expect(await pool.count('live_events', { tenant_id: t.id, membership_ids: empMember, type: 'announcements.changed' })).toBe(1);
    } finally {
      ok(await api(app, sup).put('/workspace-control/employee-defaults').send({ sections: null }));
    }
    const id = await publish('Parking changes again');
    expect(await noticesFor(id)).toBe(1);
  });

  it('rejects an unknown page', async () => {
    expect((await api(app, sup).get('/access/level-reach?part=nope.nothing')).status).toBe(422);
  });

  it('item 3: an office set under Office locations shows in the employee\'s own profile', async () => {
    expect(ok(await api(app, emp).get('/profile/me')).professional.location).toBeNull();
    const office = ok(await api(app, sup).post('/attendance/work-mode/offices').send({ name: 'Riverside Office', legalEntityId: t.legalEntityId, city: 'Pune', latitude: 18.52, longitude: 73.85, radiusM: 200 }), 201);
    ok(await api(app, sup).put('/attendance/work-mode/assignments').send({ employeeIds: [empId], officeIds: [office.id], mode: 'set' }));
    const p = ok(await api(app, emp).get('/profile/me')).professional;
    expect(p.location.name).toBe('Riverside Office');
    expect(p.workOffices.map((o: { name: string }) => o.name)).toEqual(['Riverside Office']);
  });
});
