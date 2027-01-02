import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LISTS } from '../src/modules/master/lists';
import { SCOPES } from '../src/modules/master/manifest';
import { masterKeys } from '../src/modules/master/master.guard';
import { signRequest } from '../src/modules/master/signing';
import { hashPassword } from '../src/platform/auth/crypto';
import { adminPool, api, createApp, createTenant, login, PASSWORD, type TestDb, type TestTenant } from './helpers';

const BASE = '/api/v1/master/v1';
const pair = () => generateKeyPairSync('ed25519');
const line = (k: KeyObject) => k.export({ type: 'spki', format: 'der' }).toString('base64');

describe('The connection to the Master Samp Console', () => {
  const { privateKey, publicKey } = pair();
  let app: INestApplication;
  let off: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let consoleToken: string;

  const token = (path: string, scope: string, o: Partial<Parameters<typeof signRequest>[0]> = {}) =>
    signRequest({ privateKey, keyId: 'k_test', app: 'sampcrew', actor: { id: 'm1', name: 'Olive Owner' }, scope, method: 'GET', path: BASE + path, body: '', ...o });
  const send = (path: string, bearer?: string, target = app) => {
    const r = request(target.getHttpServer()).get(BASE + path);
    return bearer ? r.set('authorization', `Bearer ${bearer}`) : r;
  };
  const read = async (path: string, scope: string) => {
    const r = await send(path, token(path, scope));
    expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    delete process.env.MASTER_CONSOLE_KEYS;
    off = await createApp();
    process.env.MASTER_CONSOLE_KEYS = `k_old=${line(pair().publicKey)}, k_test=${line(publicKey)}`;
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    const email = `${t.slug}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Console Person', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    consoleToken = (await api(app).post('/platform/auth/login').send({ email, password: PASSWORD })).body.accessToken;
    const owner = (await login(app, t.ownerEmail)).accessToken;
    const raised = await api(app, owner).post('/help/queries').send({ categoryKey: 'other', subject: `Question from ${t.slug}`, description: 'Kept out of the list: only the subject is shown.' });
    expect(raised.status, JSON.stringify(raised.body)).toBe(201);
    for (let i = 0; i < 30; i++) await pool.insert('website_enquiries', { name: `Visitor ${i}`, email: `v${i}@${t.slug}.test`, company: t.slug, topic: 'demo' });
  });
  afterAll(async () => {
    delete process.env.MASTER_CONSOLE_KEYS;
    await off?.close();
    await app?.close();
    await pool?.end();
  });

  it('does not exist until a key is set', async () => {
    expect((await send('/manifest', undefined, off)).status).toBe(404);
    expect((await send('/manifest', token('/manifest', 'connection'), off)).status).toBe(404);
  });

  it('refuses everything that is not signed for it, once, now', async () => {
    const path = '/manifest';
    const refused = async (bearer?: string) => expect((await send(path, bearer)).status).toBe(401);
    await refused();
    await refused(consoleToken);
    await refused(token(path, 'connection', { privateKey: pair().privateKey }));
    await refused(token(path, 'connection', { keyId: 'k_other' }));
    await refused(token(path, 'connection', { app: 'sampforce' }));
    await refused(token('/health', 'connection'));
    await refused(token(path, 'connection', { now: Date.now() - 120_000 }));
    const once = token(path, 'connection');
    expect((await send(path, once)).status).toBe(200);
    await refused(once);
    const twins = token(path, 'connection');
    expect((await Promise.all([send(path, twins), send(path, twins)])).map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('a signed request opens nothing outside this API, and only the list its scope covers', async () => {
    const signed = signRequest({ privateKey, keyId: 'k_test', app: 'sampcrew', actor: { id: 'm1', name: 'O' }, scope: 'clients.read', method: 'GET', path: '/api/v1/platform/clients', body: '' });
    expect((await api(app, signed).get('/platform/clients')).status).toBe(401);
    for (const l of LISTS) expect((await send(`/${l.resource}`, token(`/${l.resource}`, l.scope === 'stats.read' ? 'connection' : 'stats.read'))).status, l.resource).toBe(403);
    expect((await send('/stats', token('/stats', 'clients.read'))).status).toBe(403);
    expect((await send('/payslips', token('/payslips', 'clients.read'))).status).toBe(404);
  });

  it('offers changes only as commands, each with a write scope of its own', async () => {
    const m = await read('/manifest', 'connection');
    expect(m.application).toMatchObject({ key: 'sampcrew', name: 'SampCrew', environment: 'test' });
    const scopes = new Map<string, { access: string }>(m.scopes.map((s: { key: string }) => [s.key, s]));
    for (const l of LISTS) expect(scopes.get(l.scope)?.access, l.resource).toBe('read');
    for (const c of m.commands) expect(scopes.get(c.scope)?.access, c.type).toBe('write');
    for (const s of SCOPES) expect(s.permissions, s.key).not.toContain('support:view');
    const post = (body: object, scope: string) => { const raw = JSON.stringify(body); return request(app.getHttpServer()).post(`${BASE}/commands`).set('authorization', `Bearer ${token('/commands', scope, { method: 'POST', body: raw })}`).set('content-type', 'application/json').send(raw); };
    const command = { id: 'cmd_scope_check', mode: 'execute', type: 'organisation.create', targetId: null, params: {}, baseVersion: null };
    expect((await post(command, 'clients.read')).status).toBe(403);
    expect((await post(command, 'plans.manage')).status).toBe(403);
    expect((await post({ ...command, type: 'organisation.delete' }, 'clients.manage')).status).toBe(404);
    for (const method of ['put', 'patch', 'delete'] as const) {
      expect((await request(app.getHttpServer())[method](`${BASE}/commands`).set('authorization', `Bearer ${token('/commands', 'clients.manage', { method: method.toUpperCase() as 'POST' })}`).send({})).status).toBe(404);
    }
    const h = await read('/health', 'connection');
    expect(h.checks.slice(0, 2)).toEqual([{ name: 'Database', ok: true }, { name: 'Database updates', ok: true }]);
  });

  it('shows the same records and counts as the Console, and writes nothing', async () => {
    const before = await pool.count('audit_events');
    const board = (await api(app, consoleToken).get('/platform/command-center')).body;
    const s = await read('/stats', 'stats.read');
    expect(s).toMatchObject({
      clientsTotal: board.workspaces.companies, clientsActive: board.workspaces.active, clientsInactive: board.workspaces.inactive, clientsSuspended: board.workspaces.suspended,
      usersTotal: board.workspaces.employeeWorkspaces, subscriptionsActive: board.revenue.activeSubscriptions, subscriptionsExpiringSoon: board.revenue.expiringSoon,
      enquiriesNew: await pool.count('website_enquiries', { status: 'new' }),
    });
    // Not known is left out, never sent as zero.
    expect(s).not.toHaveProperty('clientsPendingApproval');
    expect(s).not.toHaveProperty('subscriptionsExpired');

    const mine = (await api(app, consoleToken).get(`/platform/clients?q=${t.slug}`)).body;
    const clients = await read(`/organisations?q=${t.slug}`, 'clients.read');
    expect(clients.total).toBe(1);
    expect(clients.items[0]).toMatchObject({ id: mine.items[0].id, label: mine.items[0].name, fields: { plan: mine.items[0].planName, users: 1, workspaces: 1, demo: false } });

    const users = await read(`/users?q=${t.slug}`, 'users.read');
    expect(users.items[0]).toMatchObject({ id: expect.stringContaining(t.ownerMembershipId), fields: { email: t.ownerEmail, status: 'Active' } });
    const tickets = await read(`/tickets?q=${t.slug}`, 'tickets.read');
    expect(tickets.items[0].fields).toMatchObject({ subject: `Question from ${t.slug}`, status: 'Submitted', client: `Tenant ${t.slug}`, assignee: null });
    expect(s.ticketsOpen).toBe(await pool.count('help_queries', { route: 'console', status: { $nin: ['resolved', 'closed'] } }));
    for (const l of LISTS.filter((x) => !x.parent)) {
      const page = await read(`/${l.resource}?limit=5`, l.scope);
      expect(page.items.length).toBeLessThanOrEqual(5);
      for (const r of page.items) {
        expect(Object.keys(r.fields)).toEqual(expect.arrayContaining(l.columns.map((c) => c.key)));
        expect(JSON.stringify(r)).not.toMatch(/password_hash|token_hash|secrets_enc/i);
      }
    }
    expect(await pool.count('audit_events')).toBe(before);
  });

  it('pages through a list without a gap or a repeat', async () => {
    for (const limit of [7, 40]) {
      const ids: string[] = [];
      let after: string | null = null;
      do {
        const p: { items: { id: string }[]; next: string | null; total: number } = await read(`/enquiries?q=${t.slug}&limit=${limit}${after ? `&after=${after}` : ''}`, 'enquiries.read');
        ids.push(...p.items.map((i) => i.id));
        after = p.next;
        expect(p.total).toBe(30);
      } while (after);
      expect(ids.length).toBe(30);
      expect(new Set(ids).size).toBe(30);
    }
    expect((await send('/plans?after=x', token('/plans?after=x', 'plans.read'))).status).toBe(400);
    for (let i = 0; i < 2; i++) await api(app, consoleToken).get('/platform/clients/export?format=csv');
    const first = await read('/audit?limit=1', 'audit.read');
    expect(first.next).toBeTruthy();
    const second = await read(`/audit?limit=1&after=${encodeURIComponent(first.next)}`, 'audit.read');
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });

  it('reads the key setting, and a mistake in it keeps only the connection off', async () => {
    expect(masterKeys(undefined)).toEqual({});
    expect(Object.keys(masterKeys(`k_a=${line(publicKey)}`))).toEqual(['k_a']);
    expect(() => masterKeys('nonsense')).toThrow();
    expect(() => masterKeys(`k_a=${generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`)).toThrow();
    const good = process.env.MASTER_CONSOLE_KEYS;
    process.env.MASTER_CONSOLE_KEYS = 'nonsense';
    const broken = await createApp();
    process.env.MASTER_CONSOLE_KEYS = good;
    expect((await send('/manifest', token('/manifest', 'connection'), broken)).status).toBe(404);
    expect((await api(broken).get('/health/ready')).status).toBe(200);
    await broken.close();
  });
});
