import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SamConnectService } from '../src/modules/sam-connect/sam-connect.service';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { OutboxService } from '../src/platform/events/outbox.service';
import { addMember, adminPool, api, clearIntegration, createApp, createTenant, department, login, loginWithMfa, PASSWORD, setIntegration, type TestDb, type TestTenant } from './helpers';

const PARTNER_KEY = 'pk_sampcrew_test_partner_key_0123456789';
const WEB = 'https://connect.example.com';
const code = (u: string, k: string) => `scc1_${Buffer.from(JSON.stringify({ u, k })).toString('base64url')}`;

interface Person {
  userId: string;
  email: string;
  name: string;
  title: string | null;
  role: string;
  status: string;
  emailProved?: boolean;
  dmWith?: string[];
  phone?: string;
}
interface Org {
  externalOrgId: string;
  tenantId: string;
  slug: string;
  name: string;
  status: string;
  moduleKey: string;
  ownerExt: string;
  ownerProved: boolean;
  people: Map<string, Person>;
  plan?: { planName: string; endsAt: string | null };
}

/**
 * A stand-in for SampConnect (master prompt v2 section 11): the partner API (me, me/origins, orgs, people, plan,
 * sign-out) and the module launch API, with SampConnect's rules: idempotent organizations and people, the module key
 * returned once, an existing account with a proved email linked (never a second one), an unproved one refused with
 * "email is not verified yet", 100 people per call, one-use launch codes in the fragment with app=sampcrew.
 */
function fakeConnect() {
  const orgs = new Map<string, Org>();
  const calls: { method: string; url: string; count?: number; mode?: string; body?: Record<string, unknown> }[] = [];
  const signOuts: string[] = [];
  const origins: string[][] = [];
  /** Accounts that already exist in SampConnect (by email), outside SampCrew: reused only for a proved email. */
  const existing = new Map<string, string>();
  const state = { failOrgs: false, failPeople: false, failEmail: '', noOriginsRoute: false, noPlanRoute: false, rejectMode: false, closeOrg: '' };
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(body));
      };
      const url = req.url ?? '';
      const body = raw ? JSON.parse(raw) : {};
      const auth = req.headers.authorization ?? '';
      calls.push({ method: req.method ?? '', url, ...(Array.isArray(body.people) ? { count: body.people.length } : {}), ...(body.mode ? { mode: body.mode } : {}), body });
      if (url === '/api/v1/integration/launch') {
        const org = [...orgs.values()].find((o) => `Bearer ${o.moduleKey}` === auth);
        if (!org) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Invalid module key' } });
        if (state.rejectMode && body.mode) return json(400, { error: { code: 'VALIDATION_FAILED', message: 'mode: unknown field' } });
        const p = org.people.get(body.user?.externalUserId);
        if (!p || p.status !== 'active') return json(404, { error: { code: 'NOT_FOUND', message: 'Connect user for this person not found' } });
        let c = body.conversationId as string | undefined;
        if (body.withUser) {
          const other = org.people.get(body.withUser.externalUserId);
          if (!other) return json(404, { error: { code: 'NOT_FOUND', message: 'Connect user for that person not found' } });
          c = `dm-${[p.userId, other.userId].sort().join('-')}`;
        }
        const hash = new URLSearchParams({ code: `c-${randomUUID()}`, u: p.userId, ...(c ? { c } : {}), ...(body.view === 'embed' ? { embed: '1' } : {}), ...(body.mode ? { mode: body.mode } : {}), app: 'sampcrew' });
        return json(201, { code: 'x', expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: p.userId, url: `${WEB}/launch#${hash.toString()}` });
      }
      if (auth !== `Bearer ${PARTNER_KEY}`) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Invalid or revoked partner key' } });
      if (url === '/api/v1/partner/me') return json(200, { partnerId: 'p1', product: 'sampcrew', name: 'SampCrew', origins: origins.at(-1) ?? [], orgCount: orgs.size, webUrl: WEB });
      if (url === '/api/v1/partner/me/origins') {
        // An older SampConnect: Express's own 404, not SampConnect's NOT_FOUND error.
        if (state.noOriginsRoute) {
          res.statusCode = 404;
          return res.end('Cannot PUT /v1/partner/me/origins');
        }
        origins.push(body.origins);
        return json(200, { origins: body.origins });
      }
      const m = /^\/api\/v1\/partner\/orgs\/([^/]+)(\/plan|\/people(?:\/([^/]+)\/sign-out)?)?$/.exec(url);
      if (!m) return json(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
      const ext = decodeURIComponent(m[1]!);
      if (!m[2] && req.method === 'PUT') {
        if (state.failOrgs) return json(503, { error: { code: 'UNAVAILABLE', message: 'Down for maintenance' } });
        if (state.closeOrg === ext) return json(409, { error: { code: 'CONFLICT', message: 'This organization was closed in SampConnect', details: { reason: 'closed_by_sampconnect' } } });
        let org = orgs.get(ext);
        const created = !org;
        if (!org) {
          org = { externalOrgId: ext, tenantId: randomUUID(), slug: `org-${ext.slice(0, 6)}`, name: body.name, status: body.status, moduleKey: '', ownerExt: body.owner.externalUserId, ownerProved: body.owner.emailProved, people: new Map() };
          org.people.set(body.owner.externalUserId, { userId: randomUUID(), email: body.owner.email, name: body.owner.name, title: null, role: 'owner', status: 'active', emailProved: body.owner.emailProved });
          orgs.set(ext, org);
        }
        org.name = body.name;
        org.status = body.status;
        org.ownerProved = body.owner.emailProved;
        let moduleKey = null;
        if (created || body.issueModuleKey) {
          org.moduleKey = `sk_sampcrew_${randomUUID()}`;
          moduleKey = { connectApiKey: org.moduleKey, signingSecret: 'secret' };
        }
        return json(200, { externalOrgId: ext, tenantId: org.tenantId, slug: org.slug, name: org.name, status: org.status, created, ownerUserId: org.people.get(org.ownerExt)!.userId, moduleKey });
      }
      const org = orgs.get(ext);
      if (!org) return json(404, { error: { code: 'NOT_FOUND', message: 'Organization not found' } });
      if (m[2] === '/plan') {
        if (state.noPlanRoute) {
          res.statusCode = 404;
          return res.end('Cannot PUT');
        }
        org.plan = body;
        return json(200, { ok: true });
      }
      if (m[3]) {
        signOuts.push(decodeURIComponent(m[3]));
        return json(200, { externalUserId: m[3], ended: 1 });
      }
      if (state.failPeople) return json(500, { error: { code: 'INTERNAL', message: 'Something went wrong' } });
      if (body.people.length > 100) return json(400, { error: { code: 'VALIDATION_FAILED', message: 'Too many people' } });
      const results = body.people.map((p: Person & { externalUserId: string }) => {
        if (p.email === state.failEmail) return { externalUserId: p.externalUserId, userId: null, outcome: 'failed', error: 'Seat limit reached' };
        const prev = org.people.get(p.externalUserId) ?? [...org.people.values()].find((x) => x.email === p.email);
        const want = p.status === 'active' ? 'active' : 'deactivated';
        if (!prev) {
          if (want !== 'active') return { externalUserId: p.externalUserId, userId: null, outcome: 'unchanged', error: null };
          const known = existing.get(p.email);
          if (known && !p.emailProved) return { externalUserId: p.externalUserId, userId: null, outcome: 'failed', error: 'email is not verified yet' };
          const n: Person = { userId: known ?? randomUUID(), email: p.email, name: p.name, title: p.title ?? null, role: p.role, status: 'active', emailProved: p.emailProved, dmWith: p.dmWith, phone: p.phone };
          org.people.set(p.externalUserId, n);
          return { externalUserId: p.externalUserId, userId: n.userId, outcome: known ? 'linked' : 'created', error: null };
        }
        org.people.set(p.externalUserId, prev);
        const changed = prev.name !== p.name || prev.email !== p.email || prev.title !== (p.title ?? null) || (prev.role !== 'owner' && prev.role !== p.role) || prev.status !== want;
        const deactivated = prev.status === 'active' && want !== 'active' && prev.role !== 'owner';
        Object.assign(prev, { name: p.name, email: p.email, title: p.title ?? null, emailProved: p.emailProved, dmWith: p.dmWith, phone: p.phone, ...(prev.role === 'owner' ? {} : { role: p.role, status: want }) });
        return { externalUserId: p.externalUserId, userId: prev.userId, outcome: deactivated ? 'deactivated' : changed ? 'updated' : 'unchanged', error: null };
      });
      return json(200, { results });
    });
  });
  return { server, orgs, calls, signOuts, origins, existing, state, base: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe('SampConnect v2: one connection code, proved emails, guests, plan, launch, Super Workspace switches', () => {
  let app: INestApplication;
  let pool: TestDb;
  let sam: SamConnectService;
  let outbox: OutboxService;
  let fake: ReturnType<typeof fakeConnect>;
  let t: TestTenant;
  let other: TestTenant;
  const tok: Record<string, string> = {};
  type Who = { email: string; membershipId: string; userId: string };
  const who = {} as Record<'hr' | 'staff' | 'colleague' | 'otherStaff', Who>;
  let team: string;
  let ownerUserId: string;
  const stamp = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (res: { status: number; body: any }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as any;
  };
  /** Runs the worker until nothing is due (as the API's timer would within seconds). */
  const drain = async () => {
    while ((sam as unknown as { running: boolean }).running) await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 20; i++) if (!(await sam.tick())) break;
  };
  const sync = async (tenantId: string) => {
    await sam.markDirty(tenantId, { now: true });
    await drain();
  };
  const personIn = (tenantId: string, email: string) => [...fake.orgs.get(tenantId)!.people.values()].find((p) => p.email === email);

  async function platformAdmin(role: string, name = role) {
    const email = `${role}.sc.${stamp}.${randomUUID().slice(0, 4)}@sampledge.test`;
    const row = await pool.insert('platform_admins', { email, full_name: name, password_hash: await hashPassword(PASSWORD), role });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    const token = (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken as string;
    return { token, id: (row as { id: string }).id, email };
  }

  beforeAll(async () => {
    fake = fakeConnect();
    await new Promise<void>((r) => fake.server.listen(0, '127.0.0.1', r));
    app = await createApp();
    pool = adminPool();
    sam = app.get(SamConnectService);
    outbox = app.get(OutboxService);
    // Console admins from earlier test files would all become guests here: only this file's admin is active.
    await pool.platform((tx) => tx.collection('platform_admins').update({}, { $set: { status: 'disabled' } }));
    t = await createTenant(pool, { plan: 'business' });
    other = await createTenant(pool, { plan: 'business' });
    team = await department(pool, t, `Sales ${stamp}`);
    who.hr = await addMember(pool, t, { name: 'Hema HR', roles: ['hr_admin'] });
    who.staff = await addMember(pool, t, { name: 'Esha Employee', departmentId: team });
    who.colleague = await addMember(pool, t, { name: 'Chetan Colleague', departmentId: team });
    who.otherStaff = await addMember(pool, other, { name: 'Omar Other' });
    // Proved: the owner (invitation accepted) and HR (single sign-on). Not proved: the two employees.
    await pool.platform((tx) => tx.collection('users').update({ email: { $in: [t.ownerEmail, other.ownerEmail, who.hr.email] } }, { $set: { email_verified_at: new Date() } }));
    ownerUserId = (await pool.platform((tx) => tx.collection('users').findOne({ email: t.ownerEmail })))!.id as string;
    tok.owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    tok.hr = (await loginWithMfa(app, pool, who.hr.email)).accessToken;
    tok.staff = (await login(app, who.staff.email)).accessToken;
    tok.colleague = (await login(app, who.colleague.email)).accessToken;
    tok.otherStaff = (await login(app, who.otherStaff.email)).accessToken;
    const c = await platformAdmin('super_admin', 'Ravi Console');
    tok.console = c.token;
    tok.consoleId = c.id;
    tok.consoleEmail = c.email;
    // Only these two companies: the periodic comparison with every company in the test database is not run here.
    (sam as unknown as { lastReconcile: number }).lastReconcile = Date.now() + 60 * 60_000;
  });
  afterAll(async () => {
    await clearIntegration(app, 'sam_connect');
    await app.close();
    await pool.end();
    fake.server.close();
  });

  describe('the Console Admin connects with one code', () => {
    it('is OFF until connected: nothing provisioned, no frame origin, launch answers 503 SAMPCONNECT_OFF', async () => {
      expect(ok(await api(app, tok.staff).get('/sam-connect/status'))).toMatchObject({ state: 'OFF', on: false, ready: false });
      expect(await sam.tick()).toBe(0);
      expect(fake.calls).toHaveLength(0);
      expect(ok(await api(app).get('/public/sampconnect-frame'))).toEqual({ origin: null });
      const l = await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed' });
      expect(l.status).toBe(503);
      expect(l.body.error.code).toBe('SAMPCONNECT_OFF');
    });

    it('nobody but the Console connects: a Super Workspace gets 403 SAMPCONNECT_CONSOLE_ONLY', async () => {
      for (const m of ['post', 'put'] as const) {
        const r = await api(app, tok.owner)[m]('/sam-connect/connection').send({ connectionCode: code(`${fake.base()}/api`, PARTNER_KEY) });
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('SAMPCONNECT_CONSOLE_ONLY');
      }
      expect((await api(app, tok.owner).put('/platform/sam-connect/connection').send({ connectionCode: 'x' })).status).toBe(401);
    });

    it('an incomplete code is refused with the plain message', async () => {
      for (const bad of ['scc1_nope', code('ftp://x', PARTNER_KEY), code(`${fake.base()}/api`, 'sk_wrong_kind_of_key')]) {
        const r = await api(app, tok.console).put('/platform/sam-connect/connection').send({ connectionCode: bad });
        expect(r.status, JSON.stringify(r.body)).toBe(422);
        expect(JSON.stringify(r.body)).toContain('This connection code is incomplete. Copy it again from SampConnect Console > Connected apps.');
      }
    });

    it('a code that SampConnect refuses says to paste a new one', async () => {
      const r = ok(await api(app, tok.console).put('/platform/sam-connect/connection').send({ connectionCode: code(`${fake.base()}/api`, 'pk_sampcrew_revoked_key_000000') }));
      expect(r).toMatchObject({ ok: false });
      expect(r.detail).toContain('SampConnect refused this connection code. Paste a new one from SampConnect Console > Connected apps.');
    });

    it('a valid code fills the address and the key at once, sealed, tests, and sends SampCrew\'s own web address', async () => {
      const r = ok(await api(app, tok.console).put('/platform/sam-connect/connection').send({ connectionCode: code(`${fake.base()}/api`, PARTNER_KEY) }));
      expect(r).toMatchObject({ ok: true, originsSent: true, origins: ['http://localhost:3000'] });
      expect(r.detail).toBe('Connected (SampCrew). SampConnect now opens inside http://localhost:3000.');
      expect(fake.origins.at(-1)).toEqual(['http://localhost:3000']);
      const row = await pool.platform((tx) => tx.collection('platform_integrations').findOne({ key: 'sam_connect' }));
      expect(row).toMatchObject({ enabled: true, settings: { url: fake.base() } });
      expect(JSON.stringify(row)).not.toContain(PARTNER_KEY);
      expect(ok(await api(app).get('/public/sampconnect-frame'))).toEqual({ origin: WEB });
      expect(ok(await api(app).get('/public/sam-connect/origin'))).toEqual({ origin: WEB });
      const o = ok(await api(app, tok.console).get('/platform/sam-connect'));
      expect(JSON.stringify(o)).not.toContain(PARTNER_KEY);
    });

    it('an older SampConnect without the origins route still connects and names the address to add by hand', async () => {
      fake.state.noOriginsRoute = true;
      const r = ok(await api(app, tok.console).post('/platform/sam-connect/test'));
      fake.state.noOriginsRoute = false;
      expect(r.ok).toBe(true);
      // The address was already sent once, so SampConnect has it; a fresh SampConnect would not.
      expect(r.detail).toMatch(/now opens inside http:\/\/localhost:3000|Add http:\/\/localhost:3000 in SampConnect Console > Connected apps > SampCrew > More/);
      fake.origins.length = 0;
      fake.state.noOriginsRoute = true;
      const r2 = ok(await api(app, tok.console).post('/platform/sam-connect/test'));
      fake.state.noOriginsRoute = false;
      expect(r2.detail).toBe('Connected (SampCrew). Add http://localhost:3000 in SampConnect Console > Connected apps > SampCrew > More.');
    });

    it('the older address + key (Advanced) still works', async () => {
      await setIntegration(app, 'sam_connect', { enabled: true, url: fake.base(), partnerKey: PARTNER_KEY });
      expect(ok(await api(app, tok.console).post('/platform/sam-connect/test')).ok).toBe(true);
    });
  });

  describe('organizations and people, with proved emails', () => {
    it("makes each company's organization, owner = Super Workspace with emailProved, module key sealed, accounts for every login", async () => {
      await sam.markDirty(t.id);
      await sam.markDirty(other.id);
      await drain();
      const org = fake.orgs.get(t.id)!;
      expect(org.people.get(org.ownerExt)!.email).toBe(t.ownerEmail);
      expect(org.ownerProved).toBe(true);
      expect(personIn(t.id, who.hr.email)).toMatchObject({ role: 'member', title: 'HR Workspace', status: 'active', emailProved: true });
      expect(personIn(t.id, who.staff.email)).toMatchObject({ role: 'member', title: 'Employee Workspace', status: 'active', emailProved: false });
      expect(personIn(t.id, who.otherStaff.email)).toBeUndefined();
      const row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: t.id }));
      expect(row).toMatchObject({ status: 'synced', connect_slug: org.slug, dirty_at: null, org_version: 2 });
      expect(String(row!.module_key_enc)).not.toContain(org.moduleKey);
      // Unchanged: the next comparison sends neither the organization nor any login again. (Console guests follow every
      // Console admin, and the plan's name follows the shared plan list, both of which other test files change while
      // this one runs, so a guest-only or plan call may come; the plan's own test is below.)
      await drain();
      const kept = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: t.id }));
      const before = fake.calls.length;
      await sync(t.id);
      const again = fake.calls.slice(before).filter((c) => c.url.includes(`/orgs/${t.id}`));
      const after = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: t.id }));
      const orgAgain = again.filter((c) => !c.url.endsWith('/people') && !c.url.endsWith('/plan'));
      expect(orgAgain, JSON.stringify({ sent: orgAgain.map((c) => c.body), before: { hash: kept?.org_hash, version: kept?.org_version, key: Boolean(kept?.module_key_enc), connect: kept?.connect_tenant_id }, after: { hash: after?.org_hash, key: Boolean(after?.module_key_enc) } })).toHaveLength(0);
      const sentPeople = again.flatMap((c) => (c.body?.people as { externalUserId: string }[] | undefined) ?? []);
      expect(sentPeople.filter((p) => !p.externalUserId.startsWith('operator:'))).toEqual([]);
    });

    it('every organization is sent once more after this release (older version), then not again', async () => {
      await pool.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ tenant_id: t.id }, { $set: { org_version: 0 } }));
      let start = fake.calls.length;
      await sync(t.id);
      expect(fake.calls.slice(start).filter((c) => c.method === 'PUT' && c.url === `/api/v1/partner/orgs/${t.id}`)).toHaveLength(1);
      start = fake.calls.length;
      await sync(t.id);
      expect(fake.calls.slice(start).filter((c) => c.method === 'PUT' && c.url === `/api/v1/partner/orgs/${t.id}`)).toHaveLength(0);
    });

    it('bulk: 105 new logins in calls of at most 100, each exactly once', async () => {
      await drain();
      const added: Who[] = [];
      for (let i = 0; i < 105; i++) added.push(await addMember(pool, t, { name: `Bulk Person ${i}` }));
      await pool.platform((tx) => outbox.publish(tx, t.id, 'membership.created', { membershipId: added[0]!.membershipId }));
      await outbox.dispatchOnce(500);
      const start = fake.calls.length;
      await drain();
      const peopleCalls = fake.calls.slice(start).filter((c) => c.url.endsWith(`/orgs/${t.id}/people`) && (c.body?.people as { role: string }[]).every((p) => p.role !== 'guest'));
      expect(peopleCalls.map((c) => c.count)).toEqual([100, 5]);
      for (const a of added) expect([...fake.orgs.get(t.id)!.people.values()].filter((p) => p.email === a.email)).toHaveLength(1);
    });

    it('an existing SampConnect account is linked for a proved email; an unproved one waits with "email is not verified yet"', async () => {
      const proved = await addMember(pool, t, { name: 'Kunal Existing' });
      const unproved = await addMember(pool, t, { name: 'Manish Existing' });
      fake.existing.set(proved.email, 'connect-kunal');
      fake.existing.set(unproved.email, 'connect-manish');
      await pool.platform((tx) => tx.collection('users').updateOne({ id: proved.userId }, { $set: { email_verified_at: new Date() } }));
      await sync(t.id);
      expect(await pool.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: t.id, membership_id: proved.membershipId }))).toMatchObject({ status: 'synced', outcome: 'linked', connect_user_id: 'connect-kunal' });
      expect(await pool.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: t.id, membership_id: unproved.membershipId }))).toMatchObject({ status: 'failed', last_error: 'email is not verified yet' });
      const people = ok(await api(app, tok.console).get(`/platform/sam-connect/companies/${t.id}/people`));
      expect(people.find((p: { membershipId: string }) => p.membershipId === unproved.membershipId)).toMatchObject({ status: 'failed', error: 'email is not verified yet' });
      // Once they prove it (here: a reset link), the next sync links them, never a second account.
      await pool.platform((tx) => tx.collection('users').updateOne({ id: unproved.userId }, { $set: { email_verified_at: new Date() } }));
      await sync(t.id);
      expect(await pool.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: t.id, membership_id: unproved.membershipId }))).toMatchObject({ status: 'synced', outcome: 'linked', connect_user_id: 'connect-manish' });
    });

    it('Console admins are guests with a direct chat with the Super Workspace, not counted; a disabled admin is deactivated', async () => {
      const guest = personIn(t.id, tok.consoleEmail!)!;
      expect(guest).toMatchObject({ role: 'guest', title: 'SampCrew Console', name: 'Ravi Console (SampCrew Console)', status: 'active' });
      expect(guest.dmWith).toEqual([ownerUserId]);
      expect(fake.orgs.get(t.id)!.people.get(`operator:${tok.consoleId}`)).toBe(guest);
      const company = ok(await api(app, tok.console).get('/platform/sam-connect')).companies.find((c: { tenantId: string }) => c.tenantId === t.id);
      expect(company.guests).toBe(1);
      // Guests are not people of the company: no Console email among its accounts.
      const accounts = ok(await api(app, tok.console).get(`/platform/sam-connect/companies/${t.id}/people`));
      expect(accounts.some((p: { email: string }) => p.email === tok.consoleEmail)).toBe(false);
      const off = await platformAdmin('viewer', 'Off Admin');
      await sync(t.id);
      expect(personIn(t.id, off.email)).toMatchObject({ role: 'guest', status: 'active' });
      await pool.platform((tx) => tx.collection('platform_admins').updateOne({ id: off.id }, { $set: { status: 'disabled' } }));
      await sync(t.id);
      expect(personIn(t.id, off.email)).toMatchObject({ status: 'deactivated' });
    });

    it('the plan name and end date are sent on create and when they change; an older SampConnect (404) is tolerated', async () => {
      const plan = fake.orgs.get(t.id)!.plan!;
      expect(plan.planName).toBeTruthy();
      const start = fake.calls.length;
      await sync(t.id);
      expect(fake.calls.slice(start).filter((c) => c.url.endsWith('/plan'))).toHaveLength(0);
      const end = new Date(Date.now() + 40 * 86_400_000);
      await pool.platform((tx) => tx.collection('subscriptions').update({ tenant_id: t.id }, { $set: { current_period_end: end, status: 'active' } }));
      await sync(t.id);
      expect(fake.orgs.get(t.id)!.plan!.endsAt!.slice(0, 10)).toBe(end.toISOString().slice(0, 10));
      fake.state.noPlanRoute = true;
      await pool.platform((tx) => tx.collection('subscriptions').update({ tenant_id: t.id }, { $set: { current_period_end: new Date(end.getTime() + 86_400_000) } }));
      await sync(t.id);
      fake.state.noPlanRoute = false;
      expect((await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: t.id })))!.status).toBe('synced');
    });
  });

  describe('opening SampConnect', () => {
    it('READY at every level; the panel is a communication launch and the address is passed on unchanged with its origin', async () => {
      for (const k of ['owner', 'hr', 'staff']) {
        expect(ok(await api(app, tok[k]).get('/sam-connect/status'))).toMatchObject({ state: 'READY', on: true, ready: true, origin: WEB, message: null });
        const start = fake.calls.length;
        const l = ok(await api(app, tok[k]).post('/sam-connect/launch').send({ view: 'embed' }));
        expect(l.origin).toBe(WEB);
        expect(l.url).toMatch(/^https:\/\/connect\.example\.com\/launch#code=.+&embed=1&mode=communication&app=sampcrew$/);
        expect(Object.keys(l).sort()).toEqual(['origin', 'url']);
        expect(fake.calls.slice(start).find((c) => c.url === '/api/v1/integration/launch')?.mode).toBe('communication');
      }
      // "Open full SampConnect": a tab launch without mode, on the same chat.
      const tab = ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'tab', conversationId: 'conv-1' }));
      expect(tab.url).toContain('c=conv-1');
      expect(tab.url).not.toContain('embed=1');
      // A Console admin has no tenant session.
      expect((await api(app, tok.console).post('/sam-connect/launch').send({})).status).toBe(401);
    });

    it('a launch key SampConnect no longer accepts is renewed at once and the launch still works', async () => {
      const org = fake.orgs.get(t.id)!;
      org.moduleKey = 'sk_sampcrew_renewed_elsewhere';
      const start = fake.calls.length;
      const l = ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed' }));
      expect(l.url).toContain('mode=communication');
      const after = fake.calls.slice(start);
      expect(after.filter((c) => c.url === '/api/v1/integration/launch')).toHaveLength(2);
      expect(after.find((c) => c.url === `/api/v1/partner/orgs/${t.id}` && c.method === 'PUT')?.body?.issueModuleKey).toBe(true);
      expect(org.moduleKey).not.toBe('sk_sampcrew_renewed_elsewhere');
    });

    it('an older SampConnect that answers 400 to mode is asked once more without it', async () => {
      fake.state.rejectMode = true;
      const l = ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed' }));
      fake.state.rejectMode = false;
      expect(l.url).not.toContain('mode=');
    });

    it('a Chat button on a colleague opens our direct chat; only an active colleague of the same company, never myself', async () => {
      const l = ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed', withUserId: who.colleague.userId }));
      expect(l.url).toMatch(/c=dm-/);
      for (const target of [who.otherStaff.userId, who.staff.userId, randomUUID()]) {
        const r = await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed', withUserId: target });
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('SAMPCONNECT_PERSON_UNAVAILABLE');
      }
      expect((await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed', withUserId: who.colleague.userId, conversationId: 'x' })).status).toBe(422);
    });

    it('someone added a moment ago gets their account on the first click, before the worker ran', async () => {
      const fresh = await addMember(pool, other, { name: 'Just Added' });
      const token = (await login(app, fresh.email)).accessToken;
      expect(ok(await api(app, token).get('/sam-connect/status')).state).toBe('PENDING');
      const l = ok(await api(app, token).post('/sam-connect/launch').send({ view: 'embed' }));
      expect(l.url).toContain('launch#code=');
      expect(personIn(other.id, fresh.email)).toBeTruthy();
    });

    it('a failed account says why (503 SAMPCONNECT_ACCOUNT_FAILED, status FAILED)', async () => {
      const blocked = await addMember(pool, other, { name: 'Blocked Person' });
      const email = (await pool.platform((tx) => tx.collection('users').findOne({ id: blocked.userId })))!.email as string;
      fake.state.failEmail = email;
      const token = (await login(app, email)).accessToken;
      const r = await api(app, token).post('/sam-connect/launch').send({ view: 'embed' });
      expect(r.status).toBe(503);
      expect(r.body.error).toMatchObject({ code: 'SAMPCONNECT_ACCOUNT_FAILED' });
      expect(r.body.error.message).toContain('Seat limit reached');
      expect(ok(await api(app, token).get('/sam-connect/status'))).toMatchObject({ state: 'FAILED' });
      fake.state.failEmail = '';
    });

    it('signing out of SampCrew ends the SampConnect sessions it opened', async () => {
      const s = await login(app, who.staff.email);
      ok(await api(app, s.accessToken).post('/auth/logout').send({ refreshToken: s.refreshToken }), 204);
      await outbox.dispatchOnce(100);
      expect(fake.signOuts).toContain(who.staff.userId);
    });
  });

  describe('Super Workspace: off or on per person or team, nothing else', () => {
    it('lists people and teams; HR and Employee Workspace cannot', async () => {
      const a = ok(await api(app, tok.owner).get('/sam-connect/access'));
      expect(a.teams.find((x: { id: string }) => x.id === team)).toMatchObject({ people: 2, off: 0 });
      expect(JSON.stringify(a)).not.toMatch(/pk_|sk_|partnerKey|connectionCode/);
      expect((await api(app, tok.staff).get('/sam-connect/access')).status).toBe(403);
    });

    it('a person switched off is deactivated and gets OFF / 403 SAMPCONNECT_OFF_FOR_YOU; a colleague cannot open a chat with them', async () => {
      ok(await api(app, tok.owner).put('/sam-connect/access').send({ membershipIds: [who.colleague.membershipId], off: true }));
      await drain();
      expect(personIn(t.id, who.colleague.email)!.status).toBe('deactivated');
      expect(ok(await api(app, tok.colleague).get('/sam-connect/status'))).toMatchObject({ state: 'OFF', message: 'Your Super Workspace has turned SampConnect off for you.' });
      const r = await api(app, tok.colleague).post('/sam-connect/launch').send({ view: 'embed' });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('SAMPCONNECT_OFF_FOR_YOU');
      expect((await api(app, tok.staff).post('/sam-connect/launch').send({ withUserId: who.colleague.userId })).body.error.code).toBe('SAMPCONNECT_PERSON_UNAVAILABLE');
    });

    it('a whole team on again', async () => {
      const a = ok(await api(app, tok.owner).put('/sam-connect/access').send({ departmentIds: [team], off: false }));
      expect(a.teams.find((x: { id: string }) => x.id === team)).toMatchObject({ off: 0 });
      await drain();
      expect(personIn(t.id, who.colleague.email)!.status).toBe('active');
    });
  });

  describe('keeping accounts in step', () => {
    it('a suspended login is deactivated (never deleted), and active again when back', async () => {
      await pool.platform((tx) => tx.collection('memberships').updateOne({ id: who.staff.membershipId }, { $set: { status: 'suspended' } }));
      await sync(t.id);
      expect(personIn(t.id, who.staff.email)!.status).toBe('deactivated');
      await pool.platform((tx) => tx.collection('memberships').updateOne({ id: who.staff.membershipId }, { $set: { status: 'active' } }));
      await sync(t.id);
      expect(personIn(t.id, who.staff.email)!.status).toBe('active');
    });

    it('a failure backs off 1, 2, 4 ... minutes; a new connection retries at once; a closed organization stops retrying', async () => {
      fake.state.failOrgs = true;
      await pool.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ tenant_id: other.id }, { $set: { org_version: 0, attempts: 0 } }));
      expect(await sam.syncNow(other.id)).toBe('failed');
      let row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(row!.attempts).toBe(1);
      const wait1 = new Date(row!.next_attempt_at).getTime() - Date.now();
      expect(wait1).toBeGreaterThan(50_000);
      expect(wait1).toBeLessThanOrEqual(60_000);
      expect(await sam.syncNow(other.id)).toBe('failed');
      row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(new Date(row!.next_attempt_at).getTime() - Date.now()).toBeGreaterThan(110_000);
      // A new connection code: the failed company tries again at once.
      await sam.markAll({ retryFailed: true });
      row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(new Date(row!.next_attempt_at).getTime()).toBeLessThanOrEqual(Date.now());
      expect(row!.attempts).toBe(0);
      fake.state.failOrgs = false;
      fake.state.closeOrg = other.id;
      expect(await sam.syncNow(other.id)).toBe('failed');
      row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(row!.last_error).toContain('Closed in SampConnect');
      expect(new Date(row!.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 30 * 86_400_000);
      await sam.markAll({ retryFailed: true });
      row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(new Date(row!.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 30 * 86_400_000);
      fake.state.closeOrg = '';
      expect(ok(await api(app, tok.console).post(`/platform/sam-connect/companies/${other.id}/sync`)).syncStatus).toBe('synced');
    });

    it('a company not given SampConnect: accounts deactivated, launch 403 SAMPCONNECT_NOT_GIVEN; given again restores them', async () => {
      ok(await api(app, tok.console).put(`/platform/sam-connect/companies/${other.id}`).send({ disabled: true }));
      await drain();
      expect(fake.orgs.get(other.id)!.status).toBe('suspended');
      expect(ok(await api(app, tok.otherStaff).get('/sam-connect/status')).state).toBe('OFF');
      expect((await api(app, tok.otherStaff).post('/sam-connect/launch').send({})).body.error.code).toBe('SAMPCONNECT_NOT_GIVEN');
      ok(await api(app, tok.console).put(`/platform/sam-connect/companies/${other.id}`).send({ disabled: false }));
      await drain();
      expect(fake.orgs.get(other.id)!.status).toBe('active');
      expect(fake.orgs.get(other.id)!.people.get(who.otherStaff.userId)!.status).toBe('active');
    });
  });

  describe('the Console sees counts and errors, never messages', () => {
    it('overview: health, totals, companies, history; only Console admins', async () => {
      const o = ok(await api(app, tok.console).get('/platform/sam-connect'));
      expect(o).toMatchObject({ configured: true, enabled: true, health: { ok: true } });
      expect(o.companies.find((c: { tenantId: string }) => c.tenantId === t.id)).toMatchObject({ syncStatus: 'synced' });
      expect(o.events.some((e: { kind: string }) => e.kind === 'plan')).toBe(true);
      expect((await api(app, tok.owner).get('/platform/sam-connect')).status).toBe(401);
    });

    it('Chat opens SampConnect as the Console admin (a guest) on the direct chat with the Super Workspace, audited', async () => {
      const l = ok(await api(app, tok.console).post(`/platform/sam-connect/companies/${t.id}/chat`));
      expect(l.origin).toBe(WEB);
      expect(l.url).toMatch(/c=dm-/);
      const audit = await pool.platform((tx) => tx.collection('audit_events').findOne({ action: 'platform.sam_connect_chat_opened', resource_id: t.id }));
      expect(audit).toBeTruthy();
    });

    it('the global switch turns SampConnect off for everyone (connection kept) and on again', async () => {
      ok(await api(app, tok.console).put('/platform/sam-connect/switch').send({ enabled: false }));
      expect(ok(await api(app, tok.staff).get('/sam-connect/status')).state).toBe('OFF');
      ok(await api(app, tok.console).put('/platform/sam-connect/switch').send({ enabled: true }));
      expect(ok(await api(app, tok.staff).get('/sam-connect/status')).state).toBe('READY');
    });
  });

  describe('SampCrew has no chat of its own', () => {
    it('old chat and SampCrew Support routes are gone; their stored records are left untouched', async () => {
      await pool.insert('chat_conversations', { tenant_id: t.id, kind: 'group', title: 'Old group', created_by_membership_id: who.staff.membershipId });
      expect((await api(app, tok.staff).get('/communication/conversations')).status).toBe(404);
      expect((await api(app, tok.owner).get('/support/conversations')).status).toBe(404);
      expect((await api(app, tok.owner).post('/support/conversations').send({ subject: 'Hi', body: 'Hello' })).status).toBe(404);
      expect((await api(app, tok.console).get('/platform/support/conversations')).status).toBe(404);
      expect(await pool.count('chat_conversations', { tenant_id: t.id })).toBe(1);
    });
  });
});
