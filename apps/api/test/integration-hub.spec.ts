import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampledgeSignature } from '../src/modules/integration-hub/sampconnect.service';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { OutboxService } from '../src/platform/events/outbox.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, PASSWORD, type TestDb, type TestTenant } from './helpers';

type Got = { method: string; url: string; headers: IncomingHttpHeaders; body: string };

/**
 * One local server that plays every outside system: a REST API that wants a Bearer token, an automation webhook, and
 * SampConnect (GET /api/v1/integration/me with its key, POST /api/v1/integration/events signed).
 */
function outside() {
  const got: Got[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      got.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: raw });
      const auth = req.headers.authorization ?? '';
      const json = (status: number, body: unknown) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
      const url = req.url ?? '';
      if (url.startsWith('/rest/')) {
        if (auth !== 'Bearer good-token-123') return json(401, { error: 'bad token' });
        return json(200, { path: url, method: req.method, echo: 'token was good-token-123' });
      }
      if (url.startsWith('/hook')) return raw.includes('please-fail') ? json(500, { error: 'downstream broke' }) : json(200, { accepted: true });
      if (url === '/api/v1/integration/me') return auth === 'Bearer sk_live_connect' ? json(200, { tenant: { name: 'Acme Chat' }, module: 'sampcrew' }) : json(401, { error: 'invalid key' });
      if (url === '/api/v1/integration/events') return json(202, { accepted: true });
      json(404, { error: 'not here' });
    });
  });
  return { server, got, base: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe('API & Integrations hub (Super Workspace connects, Console decides what is offered)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let other: TestTenant;
  let pro: TestTenant;
  let ext: ReturnType<typeof outside>;
  let outbox: OutboxService;
  const tok: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const stamp = Date.now();
  const as = (who: string) => api(app, tok[who]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (res: { status: number; body: any }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fails = (res: { status: number; body: any }, status: number, code?: string) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    if (code) expect(res.body.error.code).toBe(code);
    return res.body;
  };

  async function platformToken(role: string) {
    const email = `${role}.hub.${stamp}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: role, password_hash: await hashPassword(PASSWORD), role });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    return (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken as string;
  }

  const restValues = () => ({ baseUrl: `${ext.base()}/rest`, authType: 'bearer', secret: 'good-token-123', testPath: '/me' });

  beforeAll(async () => {
    ext = outside();
    await new Promise<void>((r) => ext.server.listen(0, '127.0.0.1', r));
    app = await createApp();
    pool = adminPool();
    outbox = app.get(OutboxService);
    t = await createTenant(pool, { plan: 'business' });
    other = await createTenant(pool, { plan: 'business' });
    pro = await createTenant(pool, { plan: 'professional' });
    tok.owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    tok.otherOwner = (await loginWithMfa(app, pool, other.ownerEmail)).accessToken;
    tok.pro = (await loginWithMfa(app, pool, pro.ownerEmail)).accessToken;
    const hrA = await addMember(pool, t, { name: 'Hema HR' });
    const hrB = await addMember(pool, t, { name: 'Bala HR' });
    const staff = await addMember(pool, t, { name: 'Esha Employee' });
    const wa = ok(await as('owner').post('/hr-workspaces').send({ name: 'Mumbai HR', features: ['leave'], adminMembershipIds: [hrA.membershipId] }), 201);
    const wb = ok(await as('owner').post('/hr-workspaces').send({ name: 'Delhi HR', features: ['leave'], adminMembershipIds: [hrB.membershipId] }), 201);
    ids.spaceA = wa.id;
    ids.spaceB = wb.id;
    tok.hrA = (await loginWithMfa(app, pool, hrA.email)).accessToken;
    tok.hrB = (await loginWithMfa(app, pool, hrB.email)).accessToken;
    tok.staff = (await login(app, staff.email)).accessToken;
    tok.console = await platformToken('super_admin');
    tok.viewer = await platformToken('viewer');
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
    ext.server.close();
  });

  describe('catalogue and plan entitlements', () => {
    it('lists every category with providers, how far each is built and whether the plan includes it', async () => {
      const c = ok(await as('owner').get('/integration-hub/catalogue'));
      expect(c.items.length).toBeGreaterThan(150);
      const keys = (c.categories as { key: string }[]).map((x) => x.key);
      for (const k of ['communication', 'crm', 'hr', 'finance', 'storage', 'productivity', 'identity', 'analytics', 'developer', 'payments', 'ai', 'automation', 'survey', 'custom', 'sampledge']) expect(keys).toContain(k);
      const by = (k: string) => c.items.find((i: { key: string }) => i.key === k);
      expect(by('sampconnect')).toMatchObject({ build: 'native', access: 'included', connected: 0 });
      expect(by('careers_website')).toMatchObject({ build: 'page', manageHref: '/settings/career-integration' });
      expect(by('custom_api').fields.length).toBeGreaterThan(3);
      expect(c.limits).toMatchObject({ connections: 0, callsThisMonth: 0 });
    });

    it('a plan without advanced integrations sees them as not in plan and cannot connect them', async () => {
      const c = ok(await api(app, tok.pro).get('/integration-hub/catalogue'));
      expect(c.items.find((i: { key: string }) => i.key === 'custom_api')).toMatchObject({ access: 'not_in_plan' });
      expect(c.items.find((i: { key: string }) => i.key === 'zapier')).toMatchObject({ access: 'included' });
      fails(await api(app, tok.pro).post('/integration-hub/connections').send({ provider: 'custom_api', name: 'Our API', values: restValues() }), 403, 'integration_not_available');
    });

    it('only the Super Workspace manages integrations; HR, Employee and Console admins cannot', async () => {
      fails(await as('hrA').get('/integration-hub/connections'), 403);
      fails(await as('staff').get('/integration-hub/catalogue'), 403);
      fails(await as('console').get('/integration-hub/connections'), 401);
      fails(await as('console').post('/integration-hub/connections').send({ provider: 'zapier', name: 'Console try', values: { webhookUrl: `${ext.base()}/hook/a` } }), 401);
    });
  });

  describe('connect, test, edit and disconnect', () => {
    it('tests the details without saving, and refuses wrong ones', async () => {
      const bad = ok(await as('owner').post('/integration-hub/test').send({ provider: 'custom_api', values: { ...restValues(), secret: 'wrong-token' } }));
      expect(bad).toMatchObject({ ok: false, status: 401 });
      expect(bad.message).not.toContain('wrong-token');
      const good = ok(await as('owner').post('/integration-hub/test').send({ provider: 'custom_api', values: restValues() }));
      expect(good).toMatchObject({ ok: true, status: 200 });
      expect(await pool.count('integration_connections', { tenant_id: t.id })).toBe(0);
    });

    it('saves nothing when the test fails, and refuses unknown fields', async () => {
      fails(await as('owner').post('/integration-hub/connections').send({ provider: 'custom_api', name: 'Our API', values: { ...restValues(), secret: 'nope-nope' } }), 400, 'connection_test_failed');
      fails(await as('owner').post('/integration-hub/connections').send({ provider: 'custom_api', name: 'Our API', values: { ...restValues(), password: 'x' } }), 422);
      fails(await as('owner').post('/integration-hub/connections').send({ provider: 'api_keys', name: 'Keys page', values: {} }), 400, 'set_up_on_page');
      expect(await pool.count('integration_connections', { tenant_id: t.id })).toBe(0);
    });

    it('connects with secrets encrypted and only their last characters shown', async () => {
      const made = ok(await as('owner').post('/integration-hub/connections').send({ provider: 'custom_api', name: 'Our REST API', values: restValues() }), 201);
      ids.rest = made.id;
      expect(made.test.ok).toBe(true);
      const row = (await pool.one('integration_connections', { id: made.id }))!;
      expect(row.credentials_enc).not.toContain('good-token-123');
      expect(row.settings).toMatchObject({ baseUrl: `${ext.base()}/rest`, authType: 'bearer' });
      const view = ok(await as('owner').get(`/integration-hub/connections/${made.id}`));
      expect(JSON.stringify(view)).not.toContain('good-token-123');
      expect(view).toMatchObject({ status: 'active', provider: 'custom_api', secrets: { secret: '••••-123' }, share: { hr: 'off', employee: 'off' } });
      const list = ok(await as('owner').get('/integration-hub/connections'));
      expect(JSON.stringify(list)).not.toContain('good-token-123');
      const audit = await pool.one('audit_events', { tenant_id: t.id, action: 'integration.connected', resource_id: made.id });
      expect(audit).toBeTruthy();
    });

    it('keeps companies apart', async () => {
      fails(await as('otherOwner').get(`/integration-hub/connections/${ids.rest}`), 404);
      fails(await as('otherOwner').post(`/integration-hub/connections/${ids.rest}/test`), 404);
      fails(await as('otherOwner').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '/x' }), 404);
      expect(ok(await as('otherOwner').get('/integration-hub/connections'))).toEqual([]);
    });

    it('edits: a secret left empty keeps the saved one, a wrong one is tested and refused', async () => {
      const renamed = ok(await as('owner').put(`/integration-hub/connections/${ids.rest}`).send({ name: 'Company REST API', values: { secret: '', testPath: '/status' } }));
      expect(renamed).toMatchObject({ name: 'Company REST API', settings: { testPath: '/status' } });
      fails(await as('owner').put(`/integration-hub/connections/${ids.rest}`).send({ values: { secret: 'changed-bad' } }), 400, 'connection_test_failed');
      expect(ok(await as('owner').post(`/integration-hub/connections/${ids.rest}/test`)).ok).toBe(true);
      // A saved connection can be tested with an edit on screen: its saved secret fills the empty one.
      expect(ok(await as('owner').post('/integration-hub/test').send({ provider: 'custom_api', connectionId: ids.rest, values: { testPath: '/other' } })).ok).toBe(true);
    });

    it('calls through the relay with the key added on the server and masked in the answer', async () => {
      const r = ok(await as('owner').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '/rest/people?limit=1' }));
      expect(r).toMatchObject({ ok: true, status: 200 });
      expect(r.body.echo).toBe('token was ••••');
      fails(await as('owner').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '//evil.test/x' }), 422);
      const usage = ok(await as('owner').get('/integration-hub/usage'));
      expect(usage.callsThisMonth).toBe(1);
      expect(usage.byConnection[0]).toMatchObject({ connectionId: ids.rest, calls: 1 });
    });
  });

  describe('sharing with HR Workspace and Employee Workspace', () => {
    it('shares to chosen HR Workspaces for use (read-only calls) and to Employee Workspace for messages', async () => {
      ids.hook = ok(await as('owner').post('/integration-hub/connections').send({ provider: 'zapier', name: 'Zapier onboarding', values: { webhookUrl: `${ext.base()}/hook/zap` } }), 201).id;
      expect(ext.got.some((g) => g.url === '/hook/zap' && g.body.includes('connection test'))).toBe(true);
      expect(ok(await as('hrA').get('/integration-hub/use')).items).toEqual([]);
      fails(await as('hrA').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'hi' }), 404);

      ok(await as('owner').put(`/integration-hub/connections/${ids.hook}/share`).send({ hr: 'use', hrWorkspaceIds: [ids.spaceA], employee: 'use' }));
      ok(await as('owner').put(`/integration-hub/connections/${ids.rest}/share`).send({ hr: 'use', hrWorkspaceIds: [ids.spaceA], employee: 'off' }));
      fails(await as('owner').put(`/integration-hub/connections/${ids.rest}/share`).send({ hr: 'use', hrWorkspaceIds: ['00000000-0000-4000-8000-000000000000'], employee: 'off' }), 400, 'unknown_hr_workspace');

      const mine = ok(await as('hrA').get('/integration-hub/use'));
      expect(mine.level).toBe('hr');
      expect(mine.items.map((i: { id: string }) => i.id).sort()).toEqual([ids.hook, ids.rest].sort());
      expect(JSON.stringify(mine)).not.toContain(ext.base());
      ok(await as('hrA').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'New joiner starts Monday' }));
      expect(ext.got.some((g) => g.url === '/hook/zap' && g.body.includes('New joiner starts Monday'))).toBe(true);
      expect(ok(await as('hrA').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '/rest/x' })).status).toBe(200);
      fails(await as('hrA').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'POST', path: '/rest/x', body: { a: 1 } }), 403, 'read_only_share');

      // Another HR Workspace sees nothing; Employee Workspace sees only the message connection.
      expect(ok(await as('hrB').get('/integration-hub/use')).items).toEqual([]);
      fails(await as('hrB').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'x' }), 404);
      const staff = ok(await as('staff').get('/integration-hub/use'));
      expect(staff).toMatchObject({ level: 'employee' });
      expect(staff.items.map((i: { id: string }) => i.id)).toEqual([ids.hook]);
      ok(await as('staff').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'From an employee' }));
      fails(await as('staff').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '/rest/x' }), 404);
    });

    it('full sharing allows writes, and the activity log shows who used it at which level', async () => {
      ok(await as('owner').put(`/integration-hub/connections/${ids.rest}/share`).send({ hr: 'full', hrWorkspaceIds: null, employee: 'off' }));
      expect(ok(await as('hrB').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'POST', path: '/rest/y', body: { a: 1 } })).status).toBe(200);
      const log = ok(await as('owner').get(`/integration-hub/activity?connectionId=${ids.hook}`)) as unknown as { action: string; level: string; by: string | null }[];
      expect(log.filter((l) => l.action === 'message').map((l) => l.level).sort()).toEqual(['employee', 'hr']);
      expect(log.find((l) => l.level === 'hr')!.by).toBe('Hema HR');
    });

    it('reports a failing message and keeps it in the failed log', async () => {
      ids.broken = ok(await as('owner').post('/integration-hub/connections').send({ provider: 'custom_webhook', name: 'Our hook', values: { webhookUrl: `${ext.base()}/hook/ours` } }), 201).id;
      fails(await as('owner').post(`/integration-hub/use/${ids.broken}/message`).send({ text: 'please-fail' }), 400, 'message_failed');
      const failed = ok(await as('owner').get('/integration-hub/activity?failedOnly=true')) as unknown as { connectionId: string; statusCode: number }[];
      expect(failed.find((l) => l.connectionId === ids.broken)).toMatchObject({ statusCode: 500 });
    });
  });

  describe('incoming webhook', () => {
    it('makes a private address and key shown once, checks the key, and logs each call', async () => {
      const made = ok(await as('owner').post('/integration-hub/connections').send({ provider: 'incoming_webhook', name: 'Payroll bureau feed' }), 201);
      expect(made.inboundKey).toMatch(/^crewin_/);
      expect(made.inboundUrl).toContain(`/api/v1/hub-in/${made.id}`);
      ids.incoming = made.id;
      expect(JSON.stringify(ok(await as('owner').get(`/integration-hub/connections/${made.id}`)))).not.toContain(made.inboundKey);
      fails(await api(app).post(`/hub-in/${made.id}`).send({ a: 1 }), 401);
      fails(await api(app).post(`/hub-in/${made.id}`).set('authorization', 'Bearer crewin_wrong').send({ a: 1 }), 401);
      expect(ok(await api(app).post(`/hub-in/${made.id}`).set('authorization', `Bearer ${made.inboundKey}`).send({ employee: 'E1', amount: 10 }))).toEqual({ received: true });
      const log = ok(await as('owner').get(`/integration-hub/activity?connectionId=${made.id}`)) as unknown as { action: string; detail: string }[];
      expect(log[0]).toMatchObject({ action: 'inbound' });
      expect(log[0]!.detail).toContain('employee, amount');

      const rotated = ok(await as('owner').post(`/integration-hub/connections/${made.id}/rotate-key`));
      fails(await api(app).post(`/hub-in/${made.id}`).set('authorization', `Bearer ${made.inboundKey}`).send({}), 401);
      ok(await api(app).post(`/hub-in/${made.id}`).set('authorization', `Bearer ${rotated.inboundKey}`).send({}));
      ids.incomingKey = rotated.inboundKey;
    });

    it('disconnecting wipes the stored details and stops the key; reconnecting tests again', async () => {
      ok(await as('owner').post(`/integration-hub/connections/${ids.incoming}/disconnect`));
      const row = (await pool.one('integration_connections', { id: ids.incoming }))!;
      expect(row).toMatchObject({ status: 'disconnected', credentials_enc: '', inbound_key_hash: null });
      fails(await api(app).post(`/hub-in/${ids.incoming}`).set('authorization', `Bearer ${ids.incomingKey}`).send({}), 401);

      ok(await as('owner').post(`/integration-hub/connections/${ids.rest}/disconnect`));
      fails(await as('hrB').post(`/integration-hub/use/${ids.rest}/call`).send({ method: 'GET', path: '/rest/x' }), 404);
      const back = ok(await as('owner').put(`/integration-hub/connections/${ids.rest}`).send({ values: restValues() }));
      expect(back).toMatchObject({ status: 'active' });
      expect(back.test.ok).toBe(true);
    });
  });

  describe('SampConnect', () => {
    const scValues = () => ({ connectUrl: `${ext.base()}/api`, apiKey: 'sk_live_connect', signingSecret: 'whsec_sampconnect_signing' });

    it('connects after SampConnect accepts the key, and gives SampConnect an address and key for SampCrew', async () => {
      fails(await as('owner').post('/integration-hub/connections').send({ provider: 'sampconnect', name: 'SampConnect', values: { ...scValues(), apiKey: 'sk_wrong' } }), 400, 'connection_test_failed');
      const made = ok(await as('owner').post('/integration-hub/connections').send({ provider: 'sampconnect', name: 'SampConnect chat', values: scValues() }), 201);
      ids.sc = made.id;
      ids.scKey = made.inboundKey;
      expect(made.inboundUrl).toContain(`/api/v1/hub-in/sampconnect/${made.id}`);
      const view = ok(await as('owner').get(`/integration-hub/connections/${made.id}`));
      expect(view.settings.connectUrl).toBe(ext.base());
      expect(view.extra.sampcrewAddress).toBe(made.inboundUrl);
    });

    it('answers SampConnect health checks and verifies signed actions', async () => {
      fails(await api(app).get(`/hub-in/sampconnect/${ids.sc}/connect/health`).set('authorization', 'Bearer nope'), 401);
      const h = ok(await api(app).get(`/hub-in/sampconnect/${ids.sc}/connect/health`).set('authorization', `Bearer ${ids.scKey}`));
      expect(h).toMatchObject({ ok: true, module: 'sampcrew', company: `Tenant ${t.slug}` });

      const body = JSON.stringify({ type: 'approval.decided', data: { record: { type: 'leave_request', id: 'lr_1' }, decision: 'approved' } });
      fails(await api(app).post(`/hub-in/sampconnect/${ids.sc}/connect/actions`).set('authorization', `Bearer ${ids.scKey}`).set('content-type', 'application/json').set('sampledge-signature', sampledgeSignature('wrong', body)).send(body), 401);
      const res = ok(await api(app).post(`/hub-in/sampconnect/${ids.sc}/connect/actions`).set('authorization', `Bearer ${ids.scKey}`).set('content-type', 'application/json').set('sampledge-signature', sampledgeSignature('whsec_sampconnect_signing', body)).send(body));
      expect(res).toEqual({ ok: true, received: 'approval.decided' });
      const log = ok(await as('owner').get(`/integration-hub/activity?connectionId=${ids.sc}`)) as unknown as { action: string; ok: boolean; detail: string }[];
      expect(log.find((l) => l.action === 'action approval.decided')!.detail).toContain('leave_request lr_1: approved');
      expect(log.some((l) => !l.ok && l.detail.includes('signature mismatch'))).toBe(true);
    });

    it('posts new joiners to SampConnect, signed with the signing secret', async () => {
      const before = ext.got.length;
      const hired = ok(await as('owner').post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Sana', lastName: 'Connect', dateOfJoining: '2024-01-01', probationMonths: 0, onboardingTemplateId: null }), 201);
      await outbox.dispatchOnce();
      const sent = ext.got.slice(before).find((g) => g.url === '/api/v1/integration/events');
      expect(sent, 'an event reached SampConnect').toBeTruthy();
      expect(sent!.headers.authorization).toBe('Bearer sk_live_connect');
      const ev = JSON.parse(sent!.body);
      expect(ev).toMatchObject({ type: 'employee.synced', record: { type: 'employee', id: hired.employee.id, title: 'Sana Connect' } });
      expect(ev.eventId).toMatch(/^sampcrew:/);
      const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(sent!.headers['sampledge-signature']))!;
      expect(createHmac('sha256', 'whsec_sampconnect_signing').update(`${m[1]}.${sent!.body}`).digest('hex')).toBe(m[2]);
      // The other company's SampConnect gets nothing.
      expect(ext.got.slice(before).filter((g) => g.url === '/api/v1/integration/events')).toHaveLength(1);
    });
  });

  describe('Console: catalogue, plans and company access (never a company\'s connection)', () => {
    it('Console admins see the catalogue with usage counts but cannot read a company\'s details', async () => {
      const c = ok(await as('viewer').get('/platform/integration-catalogue'));
      expect(c.providers.find((p: { key: string }) => p.key === 'sampconnect').companies).toBeGreaterThanOrEqual(1);
      expect(c.plans.find((p: { key: string }) => p.key === 'business').rule.mode).toBe('all');
      const co = ok(await as('viewer').get(`/platform/integration-catalogue/companies/${t.id}`));
      expect(co.providers.find((p: { key: string }) => p.key === 'custom_api')).toMatchObject({ access: 'included', connected: 1 });
      expect(JSON.stringify(co)).not.toContain(ext.base());
      fails(await as('viewer').put(`/platform/integration-catalogue/companies/${t.id}`).send({ granted: [], blocked: ['zapier'], blockedCategories: [], restricted: {}, maxConnections: null, monthlyCalls: null }), 403);
      fails(await as('owner').get('/platform/integration-catalogue'), 401);
    });

    it('blocks a provider, switches an action off and sets limits for one company', async () => {
      ok(await as('console').put(`/platform/integration-catalogue/companies/${t.id}`).send({ granted: [], blocked: ['zapier'], blockedCategories: [], restricted: { custom_webhook: ['message'] }, maxConnections: null, monthlyCalls: null, note: 'Test' }));
      fails(await as('hrA').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'x' }), 403, 'integration_not_available');
      fails(await as('owner').post(`/integration-hub/use/${ids.broken}/message`).send({ text: 'x' }), 403, 'integration_action_off');
      expect(ok(await as('owner').get('/integration-hub/catalogue')).items.find((i: { key: string }) => i.key === 'zapier').access).toBe('blocked');
      // Another company is untouched.
      expect(ok(await as('otherOwner').get('/integration-hub/catalogue')).items.find((i: { key: string }) => i.key === 'zapier').access).toBe('included');
      expect(await pool.one('audit_events', { tenant_id: t.id, action: 'integrations.access_changed' })).toBeTruthy();

      const used = ok(await as('owner').get('/integration-hub/usage')).callsThisMonth as number;
      const active = (await pool.count('integration_connections', { tenant_id: t.id, status: { $ne: 'disconnected' } }));
      ok(await as('console').put(`/platform/integration-catalogue/companies/${t.id}`).send({ granted: [], blocked: [], blockedCategories: [], restricted: {}, maxConnections: active, monthlyCalls: used }));
      fails(await as('owner').post('/integration-hub/connections').send({ provider: 'custom_webhook', name: 'One more', values: { webhookUrl: `${ext.base()}/hook/more` } }), 409, 'connection_limit');
      fails(await as('owner').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'x' }), 429, 'api_limit_reached');
      ok(await as('console').put(`/platform/integration-catalogue/companies/${t.id}`).send({ granted: [], blocked: [], blockedCategories: [], restricted: {}, maxConnections: null, monthlyCalls: null }));
      ok(await as('owner').post(`/integration-hub/use/${ids.hook}/message`).send({ text: 'back again' }));
    });

    it('grants an add-on to one company on a smaller plan', async () => {
      ok(await as('console').put(`/platform/integration-catalogue/companies/${pro.id}`).send({ granted: ['custom_api'], blocked: [], blockedCategories: [], restricted: {}, maxConnections: null, monthlyCalls: null }));
      expect(ok(await api(app, tok.pro).get('/integration-hub/catalogue')).items.find((i: { key: string }) => i.key === 'custom_api').access).toBe('granted');
      ok(await api(app, tok.pro).post('/integration-hub/connections').send({ provider: 'custom_api', name: 'Pro API', values: restValues() }), 201);
    });

    it('creates a new connection type, offers it and grants it to a company, which then connects it itself', async () => {
      fails(await as('viewer').post('/platform/integration-catalogue/providers').send({ name: 'Acme ERP', category: 'finance', description: 'Acme ERP ledgers', baseUrl: '', auth: 'bearer', testPath: '/rest/me' }), 403);
      const made = ok(await as('console').post('/platform/integration-catalogue/providers').send({ name: 'Acme ERP', category: 'finance', description: 'Acme ERP ledgers and cost centres', baseUrl: '', auth: 'bearer', testPath: '/rest/me', instructions: 'Open Acme ERP > Settings > API\nCreate a token' }), 201);
      expect(made.key).toBe('x_acme_erp');
      // It starts hidden, so no company sees it, even on a plan that includes everything.
      expect(ok(await as('otherOwner').get('/integration-hub/catalogue')).items.some((i: { key: string }) => i.key === made.key)).toBe(false);
      ok(await as('console').put(`/platform/integration-catalogue/providers/${made.key}/state`).send({ state: 'offered' }));
      const seen = ok(await as('otherOwner').get('/integration-hub/catalogue')).items.find((i: { key: string }) => i.key === made.key);
      expect(seen).toMatchObject({ access: 'not_in_plan', custom: true });
      ok(await as('console').put(`/platform/integration-catalogue/companies/${other.id}`).send({ granted: [made.key], blocked: [], blockedCategories: [], restricted: {}, maxConnections: null, monthlyCalls: null }));
      const values = { baseUrl: ext.base(), token: 'good-token-123' };
      const conn = ok(await as('otherOwner').post('/integration-hub/connections').send({ provider: made.key, name: 'Our Acme ERP', values }), 201);
      expect(conn.test.ok).toBe(true);
      expect(ok(await as('otherOwner').post(`/integration-hub/use/${conn.id}/call`).send({ method: 'GET', path: '/rest/ledgers' })).status).toBe(200);
      // Hiding it again stops its use at once.
      ok(await as('console').put(`/platform/integration-catalogue/providers/${made.key}/state`).send({ state: 'hidden' }));
      fails(await as('otherOwner').post(`/integration-hub/use/${conn.id}/call`).send({ method: 'GET', path: '/rest/ledgers' }), 403, 'integration_not_available');
      fails(await as('console').put('/platform/integration-catalogue/providers/x_nope/state').send({ state: 'offered' }), 404);
    });

    it('a plan rule decides what a plan includes and its limits', async () => {
      const key = `hubplan${String(stamp).slice(-6)}`;
      ok(await as('console').post('/platform/plans').send({ key, name: 'Hub pilot', copyFrom: 'professional', isPublic: false }), 201);
      const tp = await createTenant(pool, { plan: key });
      const token = (await loginWithMfa(app, pool, tp.ownerEmail)).accessToken;
      ok(await as('console').put(`/platform/integration-catalogue/plans/${key}`).send({ mode: 'selected', categories: ['communication'], providers: ['custom_webhook'], addonProviders: ['custom_api'], maxConnections: 1, monthlyCalls: 100 }));
      const c = ok(await api(app, token).get('/integration-hub/catalogue'));
      const by = (k: string) => c.items.find((i: { key: string }) => i.key === k);
      expect(by('slack').access).toBe('included');
      expect(by('custom_webhook').access).toBe('included');
      expect(by('custom_api').access).toBe('addon');
      expect(by('hubspot').access).toBe('not_in_plan');
      expect(c.limits).toMatchObject({ maxConnections: 1, monthlyCalls: 100 });
      fails(await as('console').put('/platform/integration-catalogue/plans/nope-plan').send({ mode: 'all', categories: [], providers: [], addonProviders: [], maxConnections: -1, monthlyCalls: -1 }), 404);
      fails(await as('console').put(`/platform/integration-catalogue/plans/${key}`).send({ mode: 'all', categories: [], providers: ['made_up'], addonProviders: [], maxConnections: -1, monthlyCalls: -1 }), 422);
    });
  });
});
