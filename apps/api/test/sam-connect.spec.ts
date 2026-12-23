import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SamConnectService } from '../src/modules/sam-connect/sam-connect.service';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { OutboxService } from '../src/platform/events/outbox.service';
import { addMember, adminPool, api, clearIntegration, createApp, createTenant, login, loginWithMfa, PASSWORD, setIntegration, type TestDb, type TestTenant } from './helpers';

const PARTNER_KEY = 'pk_sampcrew_test_partner_key_0123456789';

interface Person {
  userId: string;
  email: string;
  name: string;
  title: string | null;
  role: string;
  status: string;
  features?: Record<string, boolean>;
}
interface Org {
  externalOrgId: string;
  tenantId: string;
  slug: string;
  name: string;
  status: string;
  moduleKey: string;
  ownerExt: string;
  people: Map<string, Person>;
  features?: Record<string, boolean>;
}

/**
 * A stand-in for SampConnect's partner and launch API with the same rules as the real one (docs/sampcrew-partner.md in
 * the SampConnect repository): idempotent organizations and people, the module key returned once, an existing email
 * linked instead of duplicated, 100 people per call, one-use launch codes. Lets a test make it fail on purpose.
 */
function fakeConnect() {
  const orgs = new Map<string, Org>();
  const calls: { method: string; url: string; count?: number; mode?: string }[] = [];
  const signOuts: string[] = [];
  const state = { failOrgs: false, failPeople: false, failEmail: '' };
  /** What SampConnect answers for one person's workplace activity (by external user id). */
  const activity = new Map<string, unknown>();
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
      calls.push({
        method: req.method ?? '',
        url,
        ...(Array.isArray(body.people) ? { count: body.people.length } : {}),
        ...(body.mode ? { mode: body.mode } : {}),
      });
      if (url === '/api/v1/integration/launch') {
        const org = [...orgs.values()].find((o) => `Bearer ${o.moduleKey}` === auth);
        if (!org)
          return json(401, {
            error: { code: 'UNAUTHENTICATED', message: 'Invalid module key' },
          });
        const p = org.people.get(body.user?.externalUserId);
        if (!p || p.status !== 'active')
          return json(404, {
            error: {
              code: 'NOT_FOUND',
              message: 'Connect user for this person not found',
            },
          });
        return json(201, {
          code: `code-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          userId: p.userId,
          url: `https://connect.example.com/launch#code=c-${p.userId}&u=${p.userId}${body.view === 'embed' ? '&embed=1' : ''}`,
        });
      }
      if (auth !== `Bearer ${PARTNER_KEY}`)
        return json(401, {
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Invalid or revoked partner key',
          },
        });
      if (url === '/api/v1/partner/me')
        return json(200, {
          partnerId: 'p1',
          product: 'sampcrew',
          name: 'SampCrew',
          origins: ['http://localhost:3000'],
          orgCount: orgs.size,
          webUrl: 'https://connect.example.com',
        });
      const w = /^\/api\/v1\/partner\/orgs\/([^/]+)\/people\/([^/]+)\/workplace-activity(\?preview=1)?$/.exec(url);
      if (w) {
        const a = activity.get(decodeURIComponent(w[2]!)) as { chats?: { last: { preview: string | null } }[] } | undefined;
        if (!a) return json(404, { error: { code: 'NOT_FOUND', message: 'Person not found' } });
        // Like SampConnect: the text only when asked for.
        return json(200, { ...a, chats: (a.chats ?? []).map((c) => ({ ...c, last: { ...c.last, preview: w[3] ? c.last.preview : null } })) });
      }
      const m = /^\/api\/v1\/partner\/orgs\/([^/]+)(\/people(?:\/([^/]+)\/sign-out)?)?$/.exec(url);
      if (!m)
        return json(404, {
          error: { code: 'NOT_FOUND', message: 'Not found' },
        });
      const ext = decodeURIComponent(m[1]!);
      if (!m[2] && req.method === 'PUT') {
        if (state.failOrgs)
          return json(503, {
            error: { code: 'UNAVAILABLE', message: 'Down for maintenance' },
          });
        let org = orgs.get(ext);
        const created = !org;
        if (!org) {
          org = {
            externalOrgId: ext,
            tenantId: randomUUID(),
            slug: `org-${ext.slice(0, 6)}`,
            name: body.name,
            status: body.status,
            moduleKey: '',
            ownerExt: body.owner.externalUserId,
            people: new Map(),
          };
          org.people.set(body.owner.externalUserId, {
            userId: randomUUID(),
            email: body.owner.email,
            name: body.owner.name,
            title: null,
            role: 'owner',
            status: 'active',
          });
          orgs.set(ext, org);
        }
        org.name = body.name;
        org.status = body.status;
        if (body.features) org.features = body.features;
        let moduleKey = null;
        if (created || body.issueModuleKey) {
          org.moduleKey = `sk_sampcrew_${randomUUID()}`;
          moduleKey = { connectApiKey: org.moduleKey, signingSecret: 'secret' };
        }
        return json(200, {
          externalOrgId: ext,
          tenantId: org.tenantId,
          slug: org.slug,
          name: org.name,
          status: org.status,
          created,
          ownerUserId: org.people.get(org.ownerExt)!.userId,
          moduleKey,
        });
      }
      const org = orgs.get(ext);
      if (!org)
        return json(404, {
          error: { code: 'NOT_FOUND', message: 'Organization not found' },
        });
      if (m[3]) {
        signOuts.push(decodeURIComponent(m[3]));
        return json(200, { externalUserId: m[3], ended: 1 });
      }
      if (state.failPeople)
        return json(500, {
          error: { code: 'INTERNAL', message: 'Something went wrong' },
        });
      if (body.people.length > 100)
        return json(400, {
          error: { code: 'VALIDATION_FAILED', message: 'Too many people' },
        });
      const results = body.people.map((p: Person & { externalUserId: string; status: string }) => {
        if (p.email === state.failEmail)
          return {
            externalUserId: p.externalUserId,
            userId: null,
            outcome: 'failed',
            error: 'Seat limit reached',
          };
        const prev = org.people.get(p.externalUserId) ?? [...org.people.values()].find((x) => x.email === p.email);
        const want = p.status === 'active' ? 'active' : 'deactivated';
        if (!prev) {
          if (want !== 'active')
            return {
              externalUserId: p.externalUserId,
              userId: null,
              outcome: 'unchanged',
              error: null,
            };
          const n = {
            userId: randomUUID(),
            email: p.email,
            name: p.name,
            title: p.title ?? null,
            role: p.role,
            status: 'active',
          };
          org.people.set(p.externalUserId, n);
          if (p.features) (n as Person).features = p.features;
          return {
            externalUserId: p.externalUserId,
            userId: n.userId,
            outcome: 'created',
            error: null,
          };
        }
        org.people.set(p.externalUserId, prev);
        if (p.features) prev.features = p.features;
        const changed = prev.name !== p.name || prev.email !== p.email || prev.title !== (p.title ?? null) || (prev.role !== 'owner' && prev.role !== p.role) || prev.status !== want;
        const deactivated = prev.status === 'active' && want !== 'active' && prev.role !== 'owner';
        Object.assign(prev, {
          name: p.name,
          email: p.email,
          title: p.title ?? null,
          ...(prev.role === 'owner' ? {} : { role: p.role, status: want }),
        });
        return {
          externalUserId: p.externalUserId,
          userId: prev.userId,
          outcome: deactivated ? 'deactivated' : changed ? 'updated' : 'unchanged',
          error: null,
        };
      });
      return json(200, { results });
    });
  });
  return {
    server,
    orgs,
    calls,
    signOuts,
    state,
    activity,
    base: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
}

describe('SampConnect in place of SampCrew Chat: provisioning, launch, read-only chat, Console monitoring', () => {
  let app: INestApplication;
  let pool: TestDb;
  let sam: SamConnectService;
  let outbox: OutboxService;
  let fake: ReturnType<typeof fakeConnect>;
  let t: TestTenant;
  let other: TestTenant;
  const tok: Record<string, string> = {};
  type Who = { email: string; membershipId: string; userId: string };
  const who = {} as Record<'hr' | 'staff' | 'otherStaff', Who>;
  const stamp = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (res: { status: number; body: any }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as any;
  };
  /** Runs the worker until nothing is due (as the API's timer would within seconds). */
  const drain = async () => {
    // A pass the API started itself (after a Console action) finishes first.
    while ((sam as unknown as { running: boolean }).running) await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 20; i++) if (!(await sam.tick())) break;
  };
  const dueNow = () => pool.platform((tx) => tx.collection('sam_connect_orgs').update({}, { $set: { next_attempt_at: new Date(0) } }));

  async function platformToken(role: string) {
    const email = `${role}.sc.${stamp}@sampledge.test`;
    await pool.insert('platform_admins', {
      email,
      full_name: role,
      password_hash: await hashPassword(PASSWORD),
      role,
    });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    return (
      await api(app, res.body.accessToken)
        .post('/platform/auth/mfa/enable')
        .send({ code: currentTotp(setup.body.secret) })
    ).body.accessToken as string;
  }

  beforeAll(async () => {
    fake = fakeConnect();
    await new Promise<void>((r) => fake.server.listen(0, '127.0.0.1', r));
    app = await createApp();
    pool = adminPool();
    sam = app.get(SamConnectService);
    outbox = app.get(OutboxService);
    t = await createTenant(pool, { plan: 'business' });
    other = await createTenant(pool, { plan: 'business' });
    who.hr = await addMember(pool, t, { name: 'Hema HR', roles: ['hr_admin'] });
    who.staff = await addMember(pool, t, { name: 'Esha Employee' });
    who.otherStaff = await addMember(pool, other, { name: 'Omar Other' });
    tok.owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    tok.hr = (await loginWithMfa(app, pool, who.hr.email)).accessToken;
    tok.staff = (await login(app, who.staff.email)).accessToken;
    tok.otherStaff = (await login(app, who.otherStaff.email)).accessToken;
    tok.console = await platformToken('super_admin');
    // Only these two companies: the periodic comparison with every company in the test database is not run here.
    (sam as unknown as { lastReconcile: number }).lastReconcile = Date.now();
  });
  afterAll(async () => {
    await clearIntegration(app, 'sam_connect');
    await app.close();
    await pool.end();
    fake.server.close();
  });

  describe('Console Admin sets it up', () => {
    it('is off until the key is saved: nothing is provisioned and SampCrew Chat stays as it was', async () => {
      expect(ok(await api(app, tok.staff).get('/sam-connect/status'))).toMatchObject({ on: false, ready: false, chatReadOnly: false });
      expect(await sam.tick()).toBe(0);
      expect(fake.calls).toHaveLength(0);
      expect(ok(await api(app).get('/public/sam-connect/origin'))).toEqual({
        origin: null,
      });
    });

    it('refuses a key that is not a SampCrew key, tests the real one and stores it encrypted', async () => {
      const bad = await api(app, tok.console).put('/platform/integrations/sam_connect').send({
        enabled: true,
        url: fake.base(),
        partnerKey: 'pk_sampforce_nope',
      });
      expect(bad.status).toBe(422);
      const test = ok(
        await api(app, tok.console)
          .post('/platform/integrations/sam_connect/test')
          .send({
            values: {
              enabled: true,
              url: fake.base(),
              partnerKey: PARTNER_KEY,
            },
          }),
      );
      expect(test.ok, test.detail).toBe(true);
      expect(test.detail).toContain('SampConnect accepted the SampCrew key');
      await setIntegration(app, 'sam_connect', {
        enabled: true,
        url: fake.base(),
        partnerKey: PARTNER_KEY,
      });
      const row = await pool.platform((tx) => tx.collection('platform_integrations').findOne({ key: 'sam_connect' }));
      expect(JSON.stringify(row)).not.toContain(PARTNER_KEY);
      expect(ok(await api(app).get('/public/sam-connect/origin'))).toEqual({
        origin: fake.base(),
      });
    });
  });

  describe('automatic accounts at every level', () => {
    it("makes each company's organization with its Super Workspace as owner, and an account for every login", async () => {
      // A new company (tenant.created) and new logins (membership.*) mark it, as the outbox does in the running API.
      await sam.markDirty(t.id);
      await sam.markDirty(other.id);
      await drain();
      const org = fake.orgs.get(t.id)!;
      expect(org).toBeTruthy();
      expect(fake.orgs.get(other.id)).toBeTruthy();
      expect(org.people.get(org.ownerExt)!.email).toBe(t.ownerEmail);
      const people = [...org.people.values()];
      expect(people.find((p) => p.email === who.hr.email)).toMatchObject({
        role: 'member',
        title: 'HR Workspace',
        status: 'active',
      });
      expect(people.find((p) => p.email === who.staff.email)).toMatchObject({
        role: 'member',
        title: 'Employee Workspace',
        status: 'active',
      });
      // Another company's people are never in this organization.
      expect(people.find((p) => p.email === who.otherStaff.email)).toBeUndefined();
      // The launch key is kept encrypted.
      const row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: t.id }));
      expect(row).toMatchObject({
        status: 'synced',
        connect_slug: org.slug,
        dirty_at: null,
      });
      expect(String(row!.module_key_enc)).not.toContain(org.moduleKey);
      // Nothing changed: the next comparison sends nothing.
      const before = fake.calls.filter((c) => c.url.endsWith('/people')).length;
      await sam.markDirty(t.id, { now: true });
      await drain();
      expect(fake.calls.filter((c) => c.url.endsWith('/people')).length).toBe(before);
    });

    it('bulk: 105 new logins get their accounts in calls of at most 100, each exactly once', async () => {
      await drain(); // nothing left over from the tests above, so the calls below are only for the new logins
      const added: Who[] = [];
      for (let i = 0; i < 105; i++) added.push(await addMember(pool, t, { name: `Bulk Person ${i}` }));
      await pool.platform((tx) =>
        outbox.publish(tx, t.id, 'membership.created', {
          membershipId: added[0]!.membershipId,
        }),
      );
      await outbox.dispatchOnce(500);
      const start = fake.calls.length;
      await drain();
      const peopleCalls = fake.calls.slice(start).filter((c) => c.url.endsWith(`/orgs/${t.id}/people`));
      expect(peopleCalls.map((c) => c.count)).toEqual([100, 5]);
      const org = fake.orgs.get(t.id)!;
      for (const a of added) expect(new Set([...org.people.values()].filter((p) => p.email === a.email)).size).toBe(1);
      const company = ok(await api(app, tok.owner).get('/sam-connect/company'));
      expect(company.people).toMatchObject({
        total: 108,
        synced: 108,
        failed: 0,
        hr: 1,
        super: 1,
        employee: 106,
      });
    });

    it('an existing account with the same email in the organization is linked, never duplicated', async () => {
      const org = fake.orgs.get(t.id)!;
      const pre = {
        userId: randomUUID(),
        email: `already.${stamp}@${t.slug}.test`,
        name: 'Already There',
        title: null,
        role: 'member',
        status: 'active',
      };
      org.people.set(`connect-made-${stamp}`, pre);
      const m = await addMember(pool, t, { name: 'Already There' });
      await pool.platform((tx) => tx.collection('users').updateOne({ id: m.userId }, { $set: { email: pre.email } }));
      await sam.markDirty(t.id, { now: true });
      await drain();
      // The fake keeps one record under both ids, as SampConnect keeps one user with a partner link.
      expect(new Set([...org.people.values()].filter((p) => p.email === pre.email))).toHaveProperty('size', 1);
      const row = await pool.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: t.id, membership_id: m.membershipId }));
      expect(row).toMatchObject({
        status: 'synced',
        connect_user_id: pre.userId,
      });
    });
  });

  describe('opening SampConnect (single sign-on)', () => {
    it('every level gets a one-use address for its own account, in the address fragment', async () => {
      for (const k of ['owner', 'hr', 'staff']) {
        expect(ok(await api(app, tok[k]).get('/sam-connect/status'))).toMatchObject({
          on: true,
          ready: true,
          origin: fake.base(),
          chatReadOnly: true,
        });
        const l = ok(await api(app, tok[k]).post('/sam-connect/launch').send({ view: 'embed' }));
        expect(l.url).toMatch(/^https:\/\/connect\.example\.com\/launch#code=.+&embed=1$/);
      }
      const staffConnectId = [...fake.orgs.get(t.id)!.people.values()].find((p) => p.email === who.staff.email)!.userId;
      expect(ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'tab' })).url).toContain(`u=${staffConnectId}`);
      // Console admins have no SampConnect account through SampCrew, and cannot open anyone's.
      expect((await api(app, tok.console).post('/sam-connect/launch').send({})).status).toBe(401);
    });

    it('someone added a moment ago gets their account the first time they open it', async () => {
      const fresh = await addMember(pool, other, { name: 'Just Added' });
      const token = (await login(app, fresh.email)).accessToken;
      const l = ok(await api(app, token).post('/sam-connect/launch').send({ view: 'embed' }));
      expect(l.url).toContain('launch#code=');
      expect([...fake.orgs.get(other.id)!.people.values()].some((p) => p.email === fresh.email)).toBe(true);
    });

    it('signing out of SampCrew signs out the SampConnect sessions it opened', async () => {
      const s = await login(app, who.staff.email);
      ok(await api(app, s.accessToken).post('/auth/logout').send({ refreshToken: s.refreshToken }), 204);
      await outbox.dispatchOnce(100);
      expect(fake.signOuts).toContain(who.staff.userId);
    });
  });

  describe('SampCrew Chat is gone', () => {
    it('chat routes no longer exist, whatever the SampConnect state, and old chat records are left untouched', async () => {
      await pool.insert('chat_conversations', { tenant_id: t.id, kind: 'group', title: 'Old group', created_by_membership_id: who.staff.membershipId });
      expect((await api(app, tok.staff).post('/communication/conversations').send({ kind: 'direct', membershipId: who.hr.membershipId })).status).toBe(404);
      expect((await api(app, tok.hr).get('/communication/conversations')).status).toBe(404);
      expect(await pool.count('chat_conversations', { tenant_id: t.id })).toBe(1);
    });
  });

  describe('keeping accounts in step', () => {
    it('a suspended login is deactivated in SampConnect (never deleted) and can no longer open it', async () => {
      await pool.platform((tx) => tx.collection('memberships').updateOne({ id: who.staff.membershipId }, { $set: { status: 'suspended' } }));
      await sam.markDirty(t.id, { now: true });
      await drain();
      const p = [...fake.orgs.get(t.id)!.people.values()].find((x) => x.email === who.staff.email)!;
      expect(p.status).toBe('deactivated');
      const row = await pool.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: t.id, membership_id: who.staff.membershipId }));
      expect(row).toMatchObject({ status: 'deactivated' });
      await pool.platform((tx) => tx.collection('memberships').updateOne({ id: who.staff.membershipId }, { $set: { status: 'active' } }));
      await sam.markDirty(t.id, { now: true });
      await drain();
      expect(p.status).toBe('active');
    });

    it('a renamed login and a new level are sent; the HR login becomes Super Workspace and administers the organization', async () => {
      await pool.platform((tx) => tx.collection('users').updateOne({ id: who.hr.userId }, { $set: { full_name: 'Hema Renamed' } }));
      const superRole = await pool.platform((tx) => tx.collection('roles').findOne({ tenant_id: t.id, key: 'super_workspace' }));
      await pool.platform((tx) =>
        tx.collection('role_assignments').insert({
          tenant_id: t.id,
          membership_id: who.hr.membershipId,
          role_id: superRole!.id,
          constraints: {},
        }),
      );
      await pool.platform((tx) =>
        outbox.publish(tx, t.id, 'membership.roles_changed', {
          membershipId: who.hr.membershipId,
        }),
      );
      await outbox.dispatchOnce(100);
      await drain();
      expect([...fake.orgs.get(t.id)!.people.values()].find((x) => x.email === who.hr.email)).toMatchObject({
        name: 'Hema Renamed',
        role: 'admin',
        title: 'Super Workspace',
      });
    });

    it('a failure is kept, retried with back-off, and a failed person does not stop the others', async () => {
      fake.state.failOrgs = true;
      await sam.markDirty(other.id, { now: true });
      expect(await sam.syncNow(other.id)).toBe('failed');
      let row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(row!.attempts).toBe(1);
      expect(row!.last_error).toContain('Down for maintenance');
      expect(new Date(row!.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 10_000);
      fake.state.failOrgs = false;
      const blocked = await addMember(pool, other, { name: 'Blocked Person' });
      const fine = await addMember(pool, other, { name: 'Fine Person' });
      const email = (await pool.platform((tx) => tx.collection('users').findOne({ id: blocked.userId })))!.email as string;
      fake.state.failEmail = email;
      expect(await sam.syncNow(other.id)).toBe('attention');
      expect([...fake.orgs.get(other.id)!.people.values()].some((p) => p.email === fine.email)).toBe(true);
      const people = ok(await api(app, tok.console).get(`/platform/sam-connect/companies/${other.id}/people`));
      expect(people.find((p: { membershipId: string }) => p.membershipId === blocked.membershipId)).toMatchObject({ status: 'failed', error: 'Seat limit reached' });
      fake.state.failEmail = '';
      expect(ok(await api(app, tok.console).post(`/platform/sam-connect/companies/${other.id}/sync`)).syncStatus).toBe('synced');
      row = await pool.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: other.id }));
      expect(row).toMatchObject({
        status: 'synced',
        attempts: 0,
        last_error: null,
      });
    });
  });

  describe('Console Admin monitoring', () => {
    it('shows health, totals per level, companies and history, never any message', async () => {
      const o = ok(await api(app, tok.console).get('/platform/sam-connect'));
      expect(o).toMatchObject({
        configured: true,
        enabled: true,
        health: { ok: true },
      });
      expect(o.totals.connected).toBeGreaterThanOrEqual(2);
      expect(o.totals.hr + o.totals.super + o.totals.employee).toBeGreaterThan(100);
      expect(o.companies.find((c: { tenantId: string }) => c.tenantId === t.id)).toMatchObject({ syncStatus: 'synced' });
      expect(o.events.some((e: { kind: string; ok: boolean }) => e.kind === 'sync' && !e.ok)).toBe(true);
      expect(JSON.stringify(o)).not.toContain('Before the move');
      const failed = ok(await api(app, tok.console).get('/platform/sam-connect/events?failedOnly=true'));
      expect(failed.every((e: { ok: boolean }) => !e.ok)).toBe(true);
    });

    it('only Console admins see it; companies see only their own accounts', async () => {
      expect((await api(app, tok.owner).get('/platform/sam-connect')).status).toBe(401);
      const staff = (await login(app, who.staff.email)).accessToken;
      expect((await api(app, staff).get('/sam-connect/company')).status).toBe(403);
      const mine = ok(await api(app, tok.owner).get('/sam-connect/company/people'));
      expect(mine.some((p: { email: string }) => p.email === who.otherStaff.email)).toBe(false);
    });

    it('switching a company off deactivates its accounts (kept), and on again restores them', async () => {
      ok(await api(app, tok.console).put(`/platform/sam-connect/companies/${other.id}`).send({ disabled: true }));
      await drain();
      const org = fake.orgs.get(other.id)!;
      expect(org.status).toBe('suspended');
      expect(org.people.get(who.otherStaff.userId)!.status).toBe('deactivated');
      expect(ok(await api(app, tok.otherStaff).get('/sam-connect/status'))).toMatchObject({ on: false, chatReadOnly: false });
      ok(await api(app, tok.console).put(`/platform/sam-connect/companies/${other.id}`).send({ disabled: false }));
      await drain();
      expect(org.status).toBe('active');
      expect(org.people.get(who.otherStaff.userId)!.status).toBe('active');
    });
  });
  describe('workplace mode: one account, two views, only colleagues reach SampCrew', () => {
    const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const chat = (id: string, kind: 'direct' | 'group' | 'channel', ext: string, name: string, unread: number, extra: Record<string, unknown> = {}) => ({
      conversationId: id,
      kind,
      name: kind === 'direct' ? null : `Chat ${id}`,
      unread,
      muted: false,
      mentioned: false,
      last: { messageId: `m-${id}`, sender: { externalUserId: ext, name }, at: at(unread), preview: `Text from ${name}` },
      ...extra,
    });
    beforeAll(async () => {
      // Hema (HR Workspace) is Esha's reporting manager in SampCrew.
      await pool.platform(async (tx) => {
        const boss = await tx.collection('employees').insert({ tenant_id: t.id, employee_code: `SC-B-${stamp}`, first_name: 'Hema', date_of_joining: new Date(), membership_id: who.hr.membershipId });
        await tx.collection('employees').insert({
          tenant_id: t.id,
          employee_code: `SC-E-${stamp}`,
          first_name: 'Esha',
          date_of_joining: new Date(),
          membership_id: who.staff.membershipId,
          current_manager_employee_id: boss.id,
        });
      });
      const ownerUserId = (await pool.platform((tx) => tx.collection('memberships').findOne({ id: t.ownerMembershipId }))) as { user_id: string } | undefined;
      fake.activity.set(who.staff.userId, {
        generatedAt: new Date().toISOString(),
        unread: 99,
        chats: [
          chat('c-manager', 'direct', who.hr.userId, 'Hema HR', 2),
          chat('c-super', 'group', ownerUserId?.user_id ?? 'owner', 'Owner', 1),
          // Someone SampCrew does not know as an active login of this company: dropped, whatever SampConnect says.
          chat('c-other', 'direct', who.otherStaff.userId, 'Omar Other', 5),
          chat('c-ghost', 'direct', randomUUID(), 'Ghost', 7),
          chat('c-muted', 'direct', who.hr.userId, 'Hema HR', 3, { muted: true }),
        ],
        calls: [{ callId: 'call-1', conversationId: 'c-manager', media: 'video', caller: { externalUserId: who.hr.userId, name: 'Hema HR' }, startedAt: at(0), group: false }],
        meetings: [
          {
            meetingId: 'mt-1',
            title: 'Quarterly review',
            startsAt: at(-60),
            endsAt: at(-90),
            organizer: { externalUserId: who.hr.userId, name: 'Hema HR' },
            response: 'pending',
            status: 'scheduled',
            changedAt: at(1),
          },
        ],
      });
    });

    it('the SampConnect button opens the workplace view; "Open full SampConnect" opens the whole app', async () => {
      const before = fake.calls.length;
      ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed' }));
      ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'tab' }));
      expect(fake.calls.slice(before).map((c) => c.mode)).toEqual(['workplace', 'full']);
      expect(ok(await api(app, tok.staff).get('/sam-connect/status'))).toMatchObject({ fullApp: true });
    });

    it('shows only colleagues, checked against SampCrew: manager, Super Workspace; never another company or an unknown sender', async () => {
      const a = ok(await api(app, tok.staff).get('/sam-connect/activity'));
      expect(a.on).toBe(true);
      expect(a.chats.map((c: { conversationId: string; sender: { relation: string } }) => [c.conversationId, c.sender.relation])).toEqual([
        ['c-manager', 'manager'],
        ['c-super', 'super'],
      ]);
      expect(a.unread).toBe(3);
      expect(a.chats[0].preview).toBe('Text from Hema HR');
      expect(a.calls).toEqual([expect.objectContaining({ callId: 'call-1', media: 'video', caller: { name: 'Hema HR', relation: 'manager' } })]);
      expect(a.meetings).toHaveLength(1);
      expect(JSON.stringify(a)).not.toContain('Omar');
      expect(JSON.stringify(a)).not.toContain('Ghost');
      // Console Admin has no way in.
      expect((await api(app, tok.console).get('/sam-connect/activity')).status).toBe(401);
    });

    it('my choices narrow it: no group notices and no previews, but my manager still gets through', async () => {
      const v = ok(await api(app, tok.staff).put('/sam-connect/my-notices').send({ prefs: { group: false, direct: false, super: false, preview: false } }));
      expect(v.effective).toMatchObject({ group: false, direct: false, manager: true, preview: false });
      const a = ok(await api(app, tok.staff).get('/sam-connect/activity'));
      expect(a.chats.map((c: { conversationId: string }) => c.conversationId)).toEqual(['c-manager']);
      expect(a.chats[0].preview).toBeNull();
      expect(fake.calls.at(-1)!.url).not.toContain('preview=1');
      ok(await api(app, tok.staff).put('/sam-connect/my-notices').send({ prefs: { group: true, direct: true, super: true, preview: true } }));
    });

    it('the Super Workspace sets rules and what each level may use; SampConnect gets the switches', async () => {
      const s = ok(await api(app, tok.owner).get('/sam-connect/company/settings'));
      expect(s.allowed).toEqual({ chat: true, voiceCalls: true, videoCalls: true, meetings: true, fullApp: true });
      expect((await api(app, tok.staff).get('/sam-connect/company/settings')).status).toBe(403);
      ok(
        await api(app, tok.owner)
          .put('/sam-connect/company/settings')
          .send({
            company: { chat: true, voiceCalls: true, videoCalls: false, meetings: true, fullApp: true },
            levels: { hr: s.company, employee: { ...s.company, fullApp: false } },
            notify: { ...s.notify, preview: 'off', meetings: 'always' },
          }),
      );
      await drain();
      const org = fake.orgs.get(t.id)!;
      expect(org.features).toMatchObject({ videoCalls: false, fullApp: true });
      const esha = [...org.people.values()].find((p) => p.email === who.staff.email)!;
      expect(esha.features).toMatchObject({ videoCalls: false, fullApp: false });
      const hema = [...org.people.values()].find((p) => p.email === who.hr.email)!;
      expect(hema.features).toMatchObject({ videoCalls: false, fullApp: true });
      expect(ok(await api(app, tok.staff).get('/sam-connect/status'))).toMatchObject({ fullApp: false });
      expect((await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'tab' })).status).toBe(403);
      ok(await api(app, tok.staff).post('/sam-connect/launch').send({ view: 'embed' }));
      const a = ok(await api(app, tok.staff).get('/sam-connect/activity'));
      expect(a.calls).toEqual([]);
      expect(a.chats[0].preview).toBeNull();
      // A rule set to "always" cannot be turned off by the person.
      const mine = ok(await api(app, tok.staff).put('/sam-connect/my-notices').send({ prefs: { meetings: false } }));
      expect(mine.effective.meetings).toBe(true);
    });

    it('Console decides what a company may use; the Super Workspace cannot go beyond it', async () => {
      const c = ok(await api(app, tok.console).put(`/platform/sam-connect/companies/${t.id}`).send({ allowed: { chat: true, voiceCalls: true, videoCalls: true, meetings: false, fullApp: true } }));
      expect(c.allowed.meetings).toBe(false);
      await drain();
      expect(fake.orgs.get(t.id)!.features).toMatchObject({ meetings: false });
      expect(ok(await api(app, tok.staff).get('/sam-connect/activity')).meetings).toEqual([]);
      expect(ok(await api(app, tok.owner).get('/sam-connect/company/settings')).allowed.meetings).toBe(false);
    });
  });
});
