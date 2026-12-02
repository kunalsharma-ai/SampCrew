import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_SYNC_MAX_ATTEMPTS } from '@crew/contracts';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { AccessSyncService } from '../src/modules/access-sync/access-sync.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, PASSWORD, type TestDb, type TestTenant } from './helpers';

const today = () => new Date().toISOString().slice(0, 10);
type Sync = {
  id: string; level: string; levelLabel: string; actorLabel: string | null; areas: string[]; actions: string[]; scope: string; status: string; attempts: number;
  lastError: string | null; version: number | null; affected: { hrWorkspaces: { id: string; name: string }[]; central: boolean; people: number };
};

/**
 * Central access sync: every change to what people may use, at any level, is recorded with the change, delivered to
 * the workspaces below it (and nobody else), audited with the workspaces it reached, retried when delivery fails, and
 * guarded against two admins overwriting each other.
 */
describe('Access sync across Console, Super, HR and Employee Workspace', () => {
  let app: INestApplication;
  let pool: TestDb;
  let sync: AccessSyncService;
  let t: TestTenant;
  let other: TestTenant;
  let owner: string;
  let consoleToken: string;
  let deskAdmin: { email: string; membershipId: string };
  let deskToken: string;
  let deskStaff: { email: string; membershipId: string };
  let deskStaffToken: string;
  let yardStaff: { email: string; membershipId: string };
  let centralStaff: { email: string; membershipId: string };
  let desk: string;
  let yard: string;

  const hire = (body: Record<string, unknown>) =>
    api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: today(), probationMonths: 0, onboardingTemplateId: null, ...body });
  const features = async (token: string) => (await api(app, token).get('/me')).body.features as string[];
  /** The newest sync record of the company, once every delivery has finished. */
  const latest = async (token = owner): Promise<Sync> => {
    await sync.settle();
    const r = await api(app, token).get('/access/sync?limit=1');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.items[0];
  };
  const liveFor = async (tenantId: string, since: Date) =>
    pool.find<{ membership_ids: string[]; data: { syncId?: string; version?: number } }>('live_events', { tenant_id: tenantId, type: 'access.changed', created_at: { $gte: since } });

  beforeAll(async () => {
    app = await createApp();
    sync = app.get(AccessSyncService);
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    other = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    deskAdmin = await addMember(pool, t, { name: 'Dina Desk' });
    deskStaff = await addMember(pool, t, { name: 'Deb Desk' });
    yardStaff = await addMember(pool, t, { name: 'Yan Yard' });
    centralStaff = await addMember(pool, t, { name: 'Cal Central' });
    for (const [first, m] of [['Dina', deskAdmin], ['Deb', deskStaff], ['Yan', yardStaff], ['Cal', centralStaff]] as const) {
      const r = await hire({ firstName: first, lastName: 'Person', membershipId: m.membershipId });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    const ws = await api(app, owner).post('/hr-workspaces').send({ name: 'Field Desk', features: ['leave', 'attendance_basic'], adminMembershipIds: [deskAdmin.membershipId] });
    expect(ws.status, JSON.stringify(ws.body)).toBe(201);
    desk = ws.body.id;
    const ws2 = await api(app, owner).post('/hr-workspaces').send({ name: 'Yard', features: ['leave'] });
    expect(ws2.status, JSON.stringify(ws2.body)).toBe(201);
    yard = ws2.body.id;
    const deb = (await pool.one('employees', { membership_id: deskStaff.membershipId }))!;
    const yan = (await pool.one('employees', { membership_id: yardStaff.membershipId }))!;
    expect((await api(app, owner).post(`/hr-workspaces/${desk}/members`).send({ employeeIds: [deb.id], reason: 'Field team' })).status).toBeLessThan(300);
    expect((await api(app, owner).post(`/hr-workspaces/${yard}/members`).send({ employeeIds: [yan.id], reason: 'Yard team' })).status).toBeLessThan(300);
    deskToken = (await loginWithMfa(app, pool, deskAdmin.email)).accessToken;
    deskStaffToken = (await login(app, deskStaff.email)).accessToken;
    const email = `sync.${Date.now()}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Console Sync', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    consoleToken = (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken;
    await sync.settle();
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('the Console switches a module off for one company: recorded, delivered to that company only, audited, version up', async () => {
    const since = new Date();
    const before = (await api(app, owner).get('/access/version')).body.version as number;
    const access = await api(app, consoleToken).get(`/platform/tenants/${t.id}/access`);
    expect(typeof access.body.rev).toBe('number');
    const off = await api(app, consoleToken).put(`/platform/tenants/${t.id}/access/modules`).send({ changes: [{ key: 'announcements', state: 'off' }], rev: access.body.rev });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    const s = await latest();
    expect(s).toMatchObject({ level: 'console', levelLabel: 'Console Admin', scope: 'company', status: 'delivered', attempts: 1 });
    expect(s.areas).toContain('Plan and Console switches');
    expect(s.actions).toContain('access.modules_switched');
    // Every HR Workspace and the central group are reached, with everyone in the company.
    expect(s.affected.hrWorkspaces.map((w) => w.name).sort()).toEqual(['Field Desk', 'Yard']);
    expect(s.affected.central).toBe(true);
    expect(s.affected.people).toBeGreaterThanOrEqual(5);
    const after = (await api(app, owner).get('/access/version')).body.version as number;
    expect(after).toBeGreaterThan(before);
    expect(s.version).toBe(after);
    // Open screens in this company are told; the other company hears nothing.
    const told = await liveFor(t.id, since);
    expect(told.some((e) => e.data.syncId === s.id && e.membership_ids.includes(deskStaff.membershipId))).toBe(true);
    expect(await liveFor(other.id, since)).toEqual([]);
    expect(await pool.count('access_sync_events', { tenant_id: other.id, created_at: { $gte: since } })).toBe(0);
    // The audit log names the workspaces reached.
    const audit = await pool.one<{ metadata: Record<string, unknown> }>('audit_events', { tenant_id: t.id, action: 'access_sync.delivered', resource_id: s.id });
    expect(audit?.metadata).toMatchObject({ level: 'console', central: true });
    expect((audit?.metadata.hrWorkspaces as string[]).sort()).toEqual(['Field Desk', 'Yard']);
    // Effective access (the one resolver) agrees, for every level below.
    const eff = await api(app, deskStaffToken).get('/access/effective');
    expect(eff.status).toBe(200);
    expect(eff.body.features).not.toContain('announcements');
    expect(eff.body.blocked.announcements).toBe('workspace_off');
    expect(eff.body.version).toBe(after);
    expect(await features(owner)).not.toContain('announcements');
    // A second Console Admin still on the old screen cannot overwrite it.
    const stale = await api(app, consoleToken).put(`/platform/tenants/${t.id}/access/modules`).send({ changes: [{ key: 'announcements', state: 'plan' }], rev: access.body.rev });
    expect(stale.status).toBe(409);
    expect(stale.body.code ?? stale.body.error?.code).toBe('edit_conflict');
    const back = await api(app, consoleToken).put(`/platform/tenants/${t.id}/access/modules`).send({ changes: [{ key: 'announcements', state: 'plan' }], rev: off.body.rev });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await features(owner)).toContain('announcements');
  });

  it('the Super Workspace changes one HR Workspace: it reaches that HR Workspace and the company admins, never the other one', async () => {
    const since = new Date();
    const r = await api(app, owner).patch(`/hr-workspaces/${desk}`).send({ features: ['leave'] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = await latest();
    expect(s).toMatchObject({ level: 'super', levelLabel: 'Super Workspace', scope: 'hr_workspaces', status: 'delivered' });
    expect(s.affected.hrWorkspaces.map((w) => w.name)).toEqual(['Field Desk']);
    const told = (await liveFor(t.id, since)).filter((e) => e.data.syncId === s.id).flatMap((e) => e.membership_ids);
    expect(told).toEqual(expect.arrayContaining([deskAdmin.membershipId, deskStaff.membershipId]));
    expect(told).not.toContain(yardStaff.membershipId);
    expect(told).not.toContain(centralStaff.membershipId);
    // Attendance went for Field Desk at once, in the same signed-in sessions.
    expect(await features(deskStaffToken)).not.toContain('attendance_basic');
    // The HR Workspace sees the change that reached it, and nothing about Yard.
    const seen = await api(app, deskToken).get('/access/sync?limit=50');
    expect(seen.status).toBe(200);
    expect((seen.body.items as Sync[]).some((x) => x.id === s.id)).toBe(true);
    expect((seen.body.items as Sync[]).every((x) => x.scope === 'company' || x.affected.hrWorkspaces.every((w) => w.name !== 'Yard'))).toBe(true);
  });

  it('the Super Workspace switches a feature off for the Employee Workspace level: recorded for the whole company', async () => {
    const m = await api(app, owner).get('/hr-admin/features');
    expect(typeof m.body.rev).toBe('number');
    const r = await api(app, owner).put('/hr-admin/features').send({ changes: [{ key: 'leave', target: 'employee', enabled: false }], rev: m.body.rev });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = await latest();
    expect(s).toMatchObject({ level: 'super', scope: 'company', status: 'delivered' });
    expect(s.areas).toContain('Features by level');
    expect(await features(deskStaffToken)).not.toContain('leave');
    // Someone else's later save on the old page is refused, not silently overwriting.
    const stale = await api(app, owner).put('/hr-admin/features').send({ changes: [{ key: 'leave', target: 'employee', enabled: true }], rev: m.body.rev });
    expect(stale.status).toBe(409);
    expect((await api(app, owner).put('/hr-admin/features').send({ changes: [{ key: 'leave', target: 'employee', enabled: true }], rev: r.body.rev })).status).toBe(200);
    expect(await features(deskStaffToken)).toContain('leave');
  });

  it('an HR Workspace switches Employee Workspace features within what it was given, at its own level', async () => {
    const g = await api(app, deskToken).get(`/hr-workspaces/employee-features?scope=${desk}`);
    expect(g.status).toBe(200);
    const r = await api(app, deskToken).put('/hr-workspaces/employee-features').send({ scope: desk, changes: [{ key: 'leave', enabled: false }], rev: g.body.rev });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = await latest(deskToken);
    expect(s).toMatchObject({ level: 'hr', levelLabel: 'HR Workspace', scope: 'hr_workspaces', status: 'delivered' });
    expect(s.affected.hrWorkspaces.map((w) => w.name)).toEqual(['Field Desk']);
    expect(await features(deskStaffToken)).not.toContain('leave');
    // HR never gets beyond what the Super Workspace gave it.
    expect((await api(app, deskToken).put('/hr-workspaces/employee-features').send({ scope: desk, changes: [{ key: 'payroll', enabled: true }] })).status).toBe(403);
    expect((await api(app, deskToken).put('/hr-workspaces/employee-features').send({ scope: desk, changes: [{ key: 'leave', enabled: true }], rev: g.body.rev })).status).toBe(409);
    expect((await api(app, deskToken).put('/hr-workspaces/employee-features').send({ scope: desk, changes: [{ key: 'leave', enabled: true }], rev: r.body.rev })).status).toBe(200);
  });

  it('Workspace Permissions: edit guard, and the page uses the same resolver (modules the Console keeps at company level)', async () => {
    const v = await api(app, owner).get(`/workspace-permissions?level=hr&groupId=${yard}`);
    expect(v.status).toBe(200);
    const item = (v.body.categories as { items: { key: string; on: boolean; locked: boolean }[] }[]).flatMap((c) => c.items).find((i) => !i.locked)!;
    const save = await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: yard, permissions: { [item.key]: !item.on }, rev: v.body.rev });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    const s = await latest();
    expect(s).toMatchObject({ scope: 'hr_workspaces', status: 'delivered' });
    expect(s.affected.hrWorkspaces.map((w) => w.name)).toEqual(['Yard']);
    expect((await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: yard, permissions: { [item.key]: item.on }, rev: v.body.rev })).status).toBe(409);
    // The Console keeps Leave at company level: Yard's Leave permissions show as off, as the API treats them.
    const d = await api(app, consoleToken).put(`/platform/tenants/${t.id}/access/delegation`).send({ nonDelegableFeatures: ['leave'] });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    const after = await api(app, owner).get(`/workspace-permissions?level=hr&groupId=${yard}`);
    const leaveCat = (after.body.categories as { feature: string | null; moduleOff: boolean }[]).find((c) => c.feature === 'leave');
    expect(leaveCat?.moduleOff).toBe(true);
    // The API agrees: Yard's employee no longer has Leave.
    expect(await features((await login(app, yardStaff.email)).accessToken)).not.toContain('leave');
    await api(app, consoleToken).put(`/platform/tenants/${t.id}/access/delegation`).send({ nonDelegableFeatures: [] });
  });

  it('a delivery that fails is retried with back-off, shows its status, and is never dropped', async () => {
    sync.failNextDeliveries = { tenantId: t.id, count: 1 };
    const r = await api(app, owner).put('/hr-admin/features').send({ changes: [{ key: 'announcements', target: 'hr', enabled: false }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = await latest();
    expect(s).toMatchObject({ status: 'retrying', attempts: 1 });
    expect(s.lastError).toMatch(/simulated/);
    const list = await api(app, owner).get('/access/sync?status=retrying');
    expect(list.body.counts.retrying).toBeGreaterThanOrEqual(1);
    // The Super Workspace sends it again now (the worker would after the back-off).
    const again = await api(app, owner).post(`/access/sync/${s.id}/retry`);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ status: 'delivered', attempts: 2 });
    // An HR Workspace person cannot.
    expect((await api(app, deskToken).post(`/access/sync/${s.id}/retry`)).status).toBe(403);
    // After the last attempt it shows as failed, with the Console seeing it too.
    sync.failNextDeliveries = { tenantId: t.id, count: ACCESS_SYNC_MAX_ATTEMPTS };
    expect((await api(app, owner).put('/hr-admin/features').send({ changes: [{ key: 'announcements', target: 'hr', enabled: true }] })).status).toBe(200);
    const f = await latest();
    for (let i = 1; i < ACCESS_SYNC_MAX_ATTEMPTS; i++) {
      // The back-off has passed (the worker would pick it up now).
      await pool.update('access_sync_events', { id: f.id }, { $set: { next_attempt_at: new Date(0) } });
      await sync.deliver(f.id).catch(() => undefined);
    }
    const failed = (await api(app, owner).get('/access/sync?status=failed')).body.items as Sync[];
    expect(failed.find((x) => x.id === f.id)).toMatchObject({ status: 'failed', attempts: ACCESS_SYNC_MAX_ATTEMPTS });
    const consoleList = await api(app, consoleToken).get(`/platform/access-sync?tenantId=${t.id}&status=failed`);
    expect(consoleList.status).toBe(200);
    expect(consoleList.body.items[0]).toMatchObject({ id: f.id, tenantName: expect.any(String) });
    const fixed = await api(app, consoleToken).post(`/platform/access-sync/${f.id}/retry`);
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(201);
    expect(fixed.body.status).toBe('delivered');
    // Another company's Super Workspace never sees or retries this company's records.
    const otherOwner = (await loginWithMfa(app, pool, other.ownerEmail)).accessToken;
    expect(((await api(app, otherOwner).get('/access/sync?limit=200')).body.items as Sync[]).some((x) => x.id === f.id)).toBe(false);
    expect((await api(app, otherOwner).post(`/access/sync/${f.id}/retry`)).status).toBe(404);
  });

  it('a platform-wide Console switch fans out to every company, each delivered on its own', async () => {
    const since = new Date();
    const r = await api(app, consoleToken).put('/platform/features').send({ changes: [{ key: 'staffing_bids.templates', state: 'off' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await sync.settle();
    const parent = await pool.one<{ id: string; status: string; affected: { companies: number } }>('access_sync_events', { tenant_id: null, created_at: { $gte: since } });
    expect(parent?.status).toBe('delivered');
    expect(parent!.affected.companies).toBeGreaterThanOrEqual(2);
    for (const id of [t.id, other.id]) {
      const child = await pool.one<{ status: string; level: string }>('access_sync_events', { tenant_id: id, parent_id: parent!.id });
      expect(child).toMatchObject({ status: 'delivered', level: 'console' });
    }
    await api(app, consoleToken).put('/platform/features').send({ changes: [{ key: 'staffing_bids.templates', state: 'active' }] });
    await sync.settle();
  });

  it('billing bookkeeping on the subscription is not an access change; a plan status change is', async () => {
    const since = new Date();
    await pool.tenant(t.id, (tx) => tx.collection('subscriptions').update({}, { $set: { cancel_at_period_end: true } }));
    await sync.settle();
    expect(await pool.count('access_sync_events', { tenant_id: t.id, created_at: { $gte: since } })).toBe(0);
    await pool.tenant(t.id, (tx) => tx.collection('subscriptions').update({}, { $set: { status: 'past_due' } }));
    await sync.settle();
    expect(await pool.count('access_sync_events', { tenant_id: t.id, created_at: { $gte: since } })).toBe(1);
    await pool.tenant(t.id, (tx) => tx.collection('subscriptions').update({}, { $set: { status: 'active' } }));
    await sync.settle();
  });
});
