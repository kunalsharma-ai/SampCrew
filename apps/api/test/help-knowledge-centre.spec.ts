import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HelpConnectService, SUPPORT_AGENT_ID } from '../src/modules/help/help-connect.service';
import { HelpContentService } from '../src/modules/help/help-content.service';
import { SamConnectService } from '../src/modules/sam-connect/sam-connect.service';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { addMember, adminPool, api, clearIntegration, createApp, createTenant, login, loginWithMfa, PASSWORD, setIntegration, type TestDb, type TestTenant } from './helpers';

const PARTNER_KEY = 'pk_sampcrew_help_partner_key_0123456789';

interface Conv {
  conversationId: string;
  owner: string;
  members: Set<string>;
  messages: { clientMessageId: string; externalUserId: string | null; text: string }[];
}

/**
 * A stand-in for SampConnect with the parts Help & Support uses: organizations and people (guest accounts too), the
 * support-conversation endpoints (one conversation per reference, members only added, messages idempotent by
 * clientMessageId, non-members refused) and launch into a conversation. `down` makes every call fail with 503.
 */
function fakeConnect() {
  const orgs = new Map<string, { moduleKey: string; people: Map<string, { userId: string; email: string; role: string; status: string }>; convs: Map<string, Conv> }>();
  const state = { down: false };
  const launches: { externalUserId: string; conversationId?: string }[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(body));
      };
      if (state.down) return json(503, { error: { code: 'UNAVAILABLE', message: 'SampConnect is down' } });
      const url = req.url ?? '';
      const body = raw ? JSON.parse(raw) : {};
      const auth = req.headers.authorization ?? '';
      if (url === '/api/v1/integration/launch') {
        const org = [...orgs.values()].find((o) => `Bearer ${o.moduleKey}` === auth);
        if (!org) return json(401, { error: { message: 'Invalid module key' } });
        const p = org.people.get(body.user?.externalUserId);
        if (!p) return json(404, { error: { message: 'Connect user not found' } });
        if (body.conversationId && ![...org.convs.values()].some((c) => c.conversationId === body.conversationId && (c.owner === body.user.externalUserId || c.members.has(body.user.externalUserId))))
          return json(403, { error: { message: 'Not a member of that conversation' } });
        launches.push({ externalUserId: body.user.externalUserId, conversationId: body.conversationId });
        return json(201, { code: 'c', expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: p.userId, url: `https://connect.example.com/launch#u=${p.userId}${body.conversationId ? `&c=${body.conversationId}` : ''}` });
      }
      if (auth !== `Bearer ${PARTNER_KEY}`) return json(401, { error: { message: 'Invalid partner key' } });
      if (url === '/api/v1/partner/me') return json(200, { partnerId: 'p1', product: 'sampcrew', name: 'SampCrew', origins: [], orgCount: orgs.size, webUrl: 'https://connect.example.com' });
      const m = /^\/api\/v1\/partner\/orgs\/([^/]+)(?:\/(people|support-conversations\/([^/]+)(\/messages)?))?$/.exec(url);
      if (!m) return json(404, { error: { message: 'Not found' } });
      const ext = decodeURIComponent(m[1]!);
      if (!m[2]) {
        let org = orgs.get(ext);
        const created = !org;
        if (!org) {
          org = { moduleKey: `sk_sampcrew_${randomUUID()}`, people: new Map(), convs: new Map() };
          org.people.set(body.owner.externalUserId, { userId: randomUUID(), email: body.owner.email, role: 'owner', status: 'active' });
          orgs.set(ext, org);
        }
        if (body.issueModuleKey) org.moduleKey = `sk_sampcrew_${randomUUID()}`;
        return json(200, {
          externalOrgId: ext, tenantId: randomUUID(), slug: ext.slice(0, 8), name: body.name, status: body.status, created,
          ownerUserId: org.people.get(body.owner.externalUserId)!.userId, moduleKey: created || body.issueModuleKey ? { connectApiKey: org.moduleKey, signingSecret: 's' } : null,
        });
      }
      const org = orgs.get(ext);
      if (!org) return json(404, { error: { message: 'Organization not found' } });
      if (m[2] === 'people') {
        const results = body.people.map((p: { externalUserId: string; email: string; role: string; status: string }) => {
          const prev = org.people.get(p.externalUserId);
          if (prev) {
            if (prev.role !== 'owner') Object.assign(prev, { role: p.role, status: p.status === 'active' ? 'active' : 'deactivated', email: p.email });
            return { externalUserId: p.externalUserId, userId: prev.userId, outcome: 'unchanged', error: null };
          }
          const n = { userId: randomUUID(), email: p.email, role: p.role, status: 'active' };
          org.people.set(p.externalUserId, n);
          return { externalUserId: p.externalUserId, userId: n.userId, outcome: 'created', error: null };
        });
        return json(200, { results });
      }
      const ref = decodeURIComponent(m[3]!);
      if (!m[4]) {
        const known = (id: string) => org.people.has(id);
        if (!known(body.ownerExternalUserId)) return json(404, { error: { message: 'Owner has no account' } });
        let conv = org.convs.get(ref);
        const created = !conv;
        if (!conv) {
          conv = { conversationId: randomUUID(), owner: body.ownerExternalUserId, members: new Set(), messages: [] };
          org.convs.set(ref, conv);
        }
        const added: string[] = [];
        const missing: string[] = [];
        for (const id of body.memberExternalUserIds as string[]) {
          if (!known(id)) missing.push(id);
          else if (!conv.members.has(id) && id !== conv.owner) {
            conv.members.add(id);
            added.push(id);
          }
        }
        return json(200, { conversationId: conv.conversationId, created, added, missing });
      }
      const conv = org.convs.get(ref);
      if (!conv) return json(404, { error: { message: 'Conversation not found' } });
      if (body.externalUserId && body.externalUserId !== conv.owner && !conv.members.has(body.externalUserId)) return json(403, { error: { message: 'Not a member' } });
      const dup = conv.messages.find((x) => x.clientMessageId === body.clientMessageId);
      if (dup) return json(200, { messageId: dup.clientMessageId, duplicate: true });
      conv.messages.push({ clientMessageId: body.clientMessageId, externalUserId: body.externalUserId, text: body.text });
      return json(200, { messageId: body.clientMessageId, duplicate: false });
    });
  });
  return { server, orgs, state, launches, base: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/**
 * Help & Support knowledge centre end to end through the API (Kunal's QA list of 23 December 2026): Console article
 * lifecycle (draft, preview, publish, schedule, versions, restore, duplicate, archive, internal, targeted companies),
 * reading and searching at every level with nothing restricted leaking (search, suggestions, direct URLs), company
 * content under the Console's permission with approval, Known Issues & Maintenance notices, walkthroughs, article
 * feedback, analytics from the records, and questions carried into SampConnect conversations (queued while it is
 * down, never duplicated, internal notes never sent, other employees and companies kept out).
 */
describe('Help & Support knowledge centre', () => {
  let app: INestApplication;
  let pool: TestDb;
  let fake: ReturnType<typeof fakeConnect>;
  let sam: SamConnectService;
  let queue: HelpConnectService;
  let t: TestTenant;
  let other: TestTenant;
  let space: string;
  const tok: Record<string, string> = {};
  const m: Record<string, { email: string; membershipId: string; userId: string }> = {};
  const as = (who: string) => api(app, tok[who]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (res: { status: number; body: any }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  const stamp = Date.now();
  const slug = (s: string) => `${s}-${stamp}`;
  let categoryId: string;

  async function consoleToken(role: string, name: string) {
    const email = `${role}.kb.${stamp}.${name.split(' ')[0]!.toLowerCase()}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: name, password_hash: await hashPassword(PASSWORD), role });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    return (await api(app, res.body.accessToken).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) })).body.accessToken as string;
  }

  const article = (o: Record<string, unknown> = {}) => ({
    slug: slug(String(o.slugBase ?? 'kb-article')), categoryId, kind: 'article', title: 'Knowledge base article', summary: 'A short description.',
    body: 'The detailed explanation.\n\n| Step | What |\n| --- | --- |\n| 1 | Open |', steps: [], audiences: ['employee'], keywords: ['zebra'], related: [], sort: 10, status: 'draft', ...o, slugBase: undefined,
  });
  const drainQueue = async () => {
    for (let i = 0; i < 10; i++) {
      await pool.platform((tx) => tx.collection('help_queries').update({ connect_state: { $in: ['pending', 'failed'] } }, { $set: { connect_next_at: new Date(0) } }));
      if (!(await queue.tick())) break;
    }
  };

  beforeAll(async () => {
    fake = fakeConnect();
    await new Promise<void>((r) => fake.server.listen(0, '127.0.0.1', r));
    app = await createApp();
    pool = adminPool();
    sam = app.get(SamConnectService);
    queue = app.get(HelpConnectService);
    (sam as unknown as { lastReconcile: number }).lastReconcile = Date.now();
    t = await createTenant(pool, { plan: 'business' });
    other = await createTenant(pool, { plan: 'business' });
    await pool.update('tenants', { id: t.id }, { $set: { name: 'Acme Works' } });
    tok.owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const ownerRow = await pool.platform((tx) => tx.collection('memberships').findOne({ id: t.ownerMembershipId }));
    m.owner = { email: t.ownerEmail, membershipId: t.ownerMembershipId, userId: ownerRow!.user_id as string };
    m.hari = await addMember(pool, t, { name: 'Hari Branch' });
    m.esha = await addMember(pool, t, { name: 'Esha Employee' });
    m.emil = await addMember(pool, t, { name: 'Emil Neighbour' });
    m.otto = await addMember(pool, other, { name: 'Otto Other' });
    space = ok(await as('owner').post('/hr-workspaces').send({ name: 'Pune Branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [m.hari.membershipId] }), 201).id;
    for (const [who, code] of [['esha', 'ESHA'], ['emil', 'EMIL']] as const) {
      await pool.insert('employees', {
        tenant_id: t.id, employee_code: code, first_name: who === 'esha' ? 'Esha' : 'Emil', last_name: 'Person', date_of_joining: '2024-01-08', status: 'active',
        current_legal_entity_id: t.legalEntityId, membership_id: m[who]!.membershipId, hr_workspace_id: space, phone: '+91 98200 33344',
      });
    }
    tok.hari = (await loginWithMfa(app, pool, m.hari.email)).accessToken;
    for (const who of ['esha', 'emil']) tok[who] = (await login(app, m[who]!.email)).accessToken;
    tok.otto = (await login(app, m.otto.email)).accessToken;
    tok.rahul = await consoleToken('super_admin', 'Rahul Console');
    tok.sana = await consoleToken('support', 'Sana Support');
    const cats = ok(await as('rahul').get('/platform/help/manage')).categories as { id: string; key: string }[];
    categoryId = cats.find((c) => c.key === 'faqs')!.id;
  });

  afterAll(async () => {
    await clearIntegration(app, 'sam_connect');
    await app?.close();
    await pool?.end();
    fake?.server.close();
  });

  describe('Console article lifecycle and who sees what', () => {
    let id: string;

    it('the library has the 30 categories, What\'s New and the Troubleshooting Centre', async () => {
      const cats = ok(await as('rahul').get('/platform/help/manage')).categories as { key: string }[];
      for (const key of ['getting-started', 'account', 'hr-workspaces', 'home-approvals', 'employees', 'hr-management', 'attendance', 'work-mode', 'leave', 'shifts-schedules', 'onboarding', 'offboarding', 'recruitment', 'learning', 'training', 'performance', 'evaluation', 'payroll', 'documents', 'analytics', 'notifications', 'communication', 'roles-permissions', 'workspace-settings', 'compliance', 'billing', 'troubleshooting', 'faqs', 'whats-new'])
        expect(cats.map((c) => c.key), key).toContain(key);
      const home = ok(await as('esha').get('/help'));
      expect(home.welcome).toBe('Explore guides, find answers, resolve common issues, and learn how to make the most of SampCrew.');
      expect(home.extra.whatsNew).toBeGreaterThan(0);
      expect(home.extra.troubleshooting).toBeGreaterThan(0);
      // The communication help says SampConnect, not the removed chat.
      const comm = ok(await as('esha').get('/help/articles/what-is-communication'));
      expect(comm.body).toContain('SampConnect');
      expect(comm.href).toBeNull();
    });

    it('creates a draft (hidden from readers), previews it, then publishes it for everyone with a notification', async () => {
      id = ok(await as('rahul').post('/platform/help/manage/articles').send(article({ notes: 'Keep your browser up to date.', faqs: [{ question: 'Is it free?', answer: 'Yes.' }], featured: true })), 201).id;
      expect((await as('esha').get(`/help/articles/${slug('kb-article')}`)).status).toBe(404);
      expect((ok(await as('esha').get('/help/search?q=zebra')).items as unknown[]).length).toBe(0);
      const preview = ok(await as('rahul').get(`/platform/help/manage/articles/${id}/preview`));
      expect(preview).toMatchObject({ title: 'Knowledge base article', notes: 'Keep your browser up to date.', version: 1, author: 'SampCrew Support' });
      ok(await as('rahul').put(`/platform/help/manage/articles/${id}/status`).send({ status: 'published', notify: true }));
      const read = ok(await as('esha').get(`/help/articles/${slug('kb-article')}`));
      expect(read).toMatchObject({ featured: true, notes: 'Keep your browser up to date.', faqs: [{ question: 'Is it free?', answer: 'Yes.' }] });
      expect(ok(await as('otto').get(`/help/articles/${slug('kb-article')}`)).title).toBe('Knowledge base article');
      // HR and Super Workspace see employee content too.
      expect((await as('hari').get(`/help/articles/${slug('kb-article')}`)).status).toBe(200);
      expect((await as('owner').get(`/help/articles/${slug('kb-article')}`)).status).toBe(200);
      const n = await pool.platform((tx) => tx.collection('notifications').findOne({ membership_id: m.esha.membershipId, kind: 'help.article_published' }));
      expect(n?.title).toContain('Knowledge base article');
      expect(ok(await as('esha').get('/help')).featured.map((a: { id: string }) => a.id)).toContain(id);
    });

    it('keeps versions: an edit is version 2, history lists both, restoring brings the old text back as a draft', async () => {
      ok(await as('rahul').put(`/platform/help/manage/articles/${id}`).send(article({ title: 'Knowledge base article (new)', status: 'published', changeNote: 'Clarified' })));
      const revs = ok(await as('rahul').get(`/platform/help/manage/articles/${id}/revisions`)) as unknown as { id: string; version: number; title: string; action: string }[];
      expect(revs.map((r) => r.version)).toEqual(expect.arrayContaining([1, 2]));
      const v1 = revs.find((r) => r.version === 1 && r.title === 'Knowledge base article')!;
      ok(await as('rahul').post(`/platform/help/manage/articles/${id}/revisions/${v1.id}/restore`));
      const restored = ok(await as('rahul').get(`/platform/help/manage/articles/${id}`));
      expect(restored).toMatchObject({ title: 'Knowledge base article', version: 3 });
      ok(await as('rahul').put(`/platform/help/manage/articles/${id}/status`).send({ status: 'published' }));
      const copy = ok(await as('rahul').post(`/platform/help/manage/articles/${id}/duplicate`), 201);
      expect(ok(await as('rahul').get(`/platform/help/manage/articles/${copy.id}`))).toMatchObject({ status: 'draft', version: 1 });
    });

    it('a targeted article is only for the chosen company: never in another company\'s search, suggestions or direct URL', async () => {
      ok(await as('rahul').post('/platform/help/manage/articles').send(article({ slugBase: 'acme-only', title: 'Acme only quokka guide', keywords: ['quokka'], status: 'published', targetTenantIds: [t.id] })), 201);
      expect(ok(await as('esha').get(`/help/articles/${slug('acme-only')}`)).title).toBe('Acme only quokka guide');
      expect((await as('otto').get(`/help/articles/${slug('acme-only')}`)).status).toBe(404);
      expect((ok(await as('otto').get('/help/search?q=quokka')).items as unknown[]).length).toBe(0);
      expect((ok(await as('otto').get('/help/suggest?q=acme only')).articles as unknown[]).length).toBe(0);
      expect((ok(await as('esha').get('/help/suggest?q=acme only')).articles as unknown[]).length).toBe(1);
      // Targeting a company cannot also go on the public page.
      expect((await as('rahul').post('/platform/help/manage/articles').send(article({ slugBase: 'pub-target', audiences: ['public'], targetTenantIds: [t.id] }))).status).toBe(400);
    });

    it('an internal article is for the Console Admin team only, whatever its levels', async () => {
      const cats = ok(await as('rahul').get('/platform/help/manage')).categories as { id: string; key: string }[];
      ok(await as('rahul').post('/platform/help/manage/articles').send(article({ categoryId: cats.find((c) => c.key === 'help-support')!.id, slugBase: 'internal', title: 'Internal escalation runbook', keywords: ['runbook'], audiences: ['employee', 'console'], internal: true, status: 'published' })), 201);
      expect((await as('esha').get(`/help/articles/${slug('internal')}`)).status).toBe(404);
      expect((ok(await as('esha').get('/help/search?q=runbook')).items as unknown[]).length).toBe(0);
      expect(ok(await as('sana').get(`/platform/help/articles/${slug('internal')}`)).title).toBe('Internal escalation runbook');
    });

    it('schedules publication: hidden before its time, published by the scheduler after it, with history', async () => {
      const at = new Date(Date.now() + 3600_000).toISOString();
      const sid = ok(await as('rahul').post('/platform/help/manage/articles').send(article({ slugBase: 'scheduled', title: 'Scheduled news', status: 'scheduled', publishAt: at })), 201).id;
      expect((await as('esha').get(`/help/articles/${slug('scheduled')}`)).status).toBe(404);
      expect((await as('rahul').post('/platform/help/manage/articles').send(article({ slugBase: 'past', status: 'scheduled', publishAt: new Date(Date.now() - 1000).toISOString() }))).status).toBe(400);
      await pool.platform((tx) => tx.collection('help_articles').updateOne({ id: sid }, { $set: { publish_at: new Date(Date.now() - 1000) } }));
      expect(await app.get(HelpContentService).publishDue()).toBeGreaterThanOrEqual(1);
      expect(ok(await as('rahul').get(`/platform/help/manage/articles/${sid}`)).status).toBe('published');
      expect((await as('esha').get(`/help/articles/${slug('scheduled')}`)).status).toBe(200);
    });

    it('archiving takes it away from readers; the Super Workspace cannot change SampCrew articles', async () => {
      ok(await as('rahul').put(`/platform/help/manage/articles/${id}/status`).send({ status: 'archived' }));
      expect((await as('esha').get(`/help/articles/${slug('kb-article')}`)).status).toBe(404);
      expect((await as('owner').put(`/help/manage/articles/${id}`).send({})).status).toBeGreaterThanOrEqual(400);
      expect((await as('owner').get(`/platform/help/manage/articles/${id}`)).status).toBe(401);
      ok(await as('rahul').put(`/platform/help/manage/articles/${id}/status`).send({ status: 'published' }));
    });
  });

  describe('company help content (Super Workspace, under the Console\'s permission)', () => {
    let orgId: string;
    const body = () => ({ categoryId, kind: 'faq', title: 'Where is the Pune cafeteria?', body: 'Ground floor, next to reception.', audiences: ['employee'], keywords: ['cafeteria'], action: 'submit' });

    it('is refused until the Console Admin team switches it on; HR Workspace can never manage it', async () => {
      expect(ok(await as('owner').get('/help')).manage).toEqual({ content: false, publish: null });
      expect((await as('owner').post('/help/manage/articles').send(body())).status).toBe(403);
      expect((await as('hari').get('/help/manage')).status).toBe(403);
      ok(await as('rahul').put(`/platform/help/manage/organizations/${t.id}`).send({ publish: 'approval', levels: ['hr', 'employee'] }));
      expect(ok(await as('owner').get('/help')).manage).toEqual({ content: true, publish: 'approval' });
      expect((await as('owner').post('/help/manage/articles').send({ ...body(), audiences: ['super'] })).status).toBe(403);
    });

    it('a submitted article waits for approval, then only that company sees it, credited to its Super Workspace', async () => {
      const r = ok(await as('owner').post('/help/manage/articles').send(body()), 201);
      orgId = r.id;
      expect(r.status).toBe('pending_review');
      expect((ok(await as('esha').get('/help/search?q=cafeteria')).items as unknown[]).length).toBe(0);
      const queue = ok(await as('rahul').get('/platform/help/manage/reviews')) as unknown as { id: string; company: { name: string } }[];
      expect(queue.find((x) => x.id === orgId)?.company.name).toBe('Acme Works');
      expect((await as('rahul').post(`/platform/help/manage/reviews/${orgId}`).send({ approve: false })).status).toBe(400);
      ok(await as('rahul').post(`/platform/help/manage/reviews/${orgId}`).send({ approve: true, note: 'Looks good' }));
      const results = ok(await as('esha').get('/help/search?q=cafeteria')).items as { id: string; org: boolean }[];
      expect(results.find((x) => x.id === orgId)?.org).toBe(true);
      const art = results.find((x) => x.id === orgId)!;
      expect(art).toBeTruthy();
      expect((ok(await as('otto').get('/help/search?q=cafeteria')).items as unknown[]).length).toBe(0);
      const n = await pool.platform((tx) => tx.collection('notifications').findOne({ membership_id: m.owner.membershipId, kind: 'help.article_approved' }));
      expect(n).toBeTruthy();
    });

    it('with direct publishing it goes live at once; the Super Workspace can unpublish and delete only its own', async () => {
      ok(await as('rahul').put(`/platform/help/manage/organizations/${t.id}`).send({ publish: 'direct', levels: ['hr', 'employee'] }));
      const r = ok(await as('owner').post('/help/manage/articles').send({ ...body(), title: 'Parking passes', body: 'Ask reception.', keywords: ['parking'] }), 201);
      expect(r.status).toBe('published');
      expect((ok(await as('esha').get('/help/search?q=parking')).items as unknown[]).length).toBe(1);
      ok(await as('owner').put(`/help/manage/articles/${r.id}/status`).send({ status: 'draft' }));
      expect((ok(await as('esha').get('/help/search?q=parking')).items as unknown[]).length).toBe(0);
      const list = ok(await as('owner').get('/help/manage')).articles as { id: string }[];
      expect(list.map((a) => a.id)).toEqual(expect.arrayContaining([orgId, r.id]));
      expect((await as('owner').get(`/help/manage/articles/${orgId}`)).status).toBe(200);
    });
  });

  describe('Known Issues & Maintenance, walkthroughs and feedback', () => {
    it('a notice for one company shows there (and as a banner) until resolved, never elsewhere', async () => {
      const n = ok(await as('rahul').post('/platform/help/manage/notices').send({ kind: 'issue', title: 'Payslip downloads are slow', body: 'We are on it.', state: 'investigating', severity: 'major', modules: ['payroll'], audiences: ['employee'], targetTenantIds: [t.id], notify: true }), 201);
      const mine = ok(await as('esha').get('/help/notices')) as unknown as { id: string; active: boolean; banner: boolean }[];
      expect(mine.find((x) => x.id === n.id)).toMatchObject({ active: true, banner: true });
      expect((ok(await as('esha').get('/help')).notices as { id: string }[]).map((x) => x.id)).toContain(n.id);
      expect((ok(await as('otto').get('/help/notices')) as unknown as { id: string }[]).map((x) => x.id)).not.toContain(n.id);
      expect((ok(await api(app).get('/public/help/notices')) as unknown as { id: string }[]).map((x) => x.id)).not.toContain(n.id);
      ok(await as('rahul').post(`/platform/help/manage/notices/${n.id}/updates`).send({ state: 'resolved', text: 'Fixed in today\'s release.' }));
      const after = (ok(await as('esha').get('/help/notices')) as unknown as { id: string; active: boolean; updates: { stateLabel: string }[] }[]).find((x) => x.id === n.id)!;
      expect(after.active).toBe(false);
      expect(after.updates[0]!.stateLabel).toBe('Resolved');
      expect(await pool.platform((tx) => tx.collection('notifications').count({ membership_id: m.esha.membershipId, kind: 'help.notice' }))).toBeGreaterThanOrEqual(1);
    });

    it('shows a module walkthrough once per person, and again after its steps change', async () => {
      const first = ok(await as('esha').get('/help/walkthroughs/page?path=/help/articles/x'));
      expect(first.walkthrough.key).toBe('help-centre');
      expect(first.seen).toBe(false);
      ok(await as('esha').put('/help/walkthroughs/done').send({ key: 'help-centre', version: first.walkthrough.version, outcome: 'completed' }));
      expect(ok(await as('esha').get('/help/walkthroughs/page?path=/help')).seen).toBe(true);
      expect(ok(await as('emil').get('/help/walkthroughs/page?path=/help')).seen).toBe(false);
      const all = ok(await as('rahul').get('/platform/help/manage/walkthroughs')) as unknown as { id: string; key: string; route: string; title: string; audiences: string[]; steps: unknown[]; feature: string | null }[];
      const w = all.find((x) => x.key === 'help-centre')!;
      ok(await as('rahul').put(`/platform/help/manage/walkthroughs/${w.id}`).send({ key: w.key, title: w.title, route: w.route, feature: w.feature, audiences: w.audiences, steps: [...w.steps, { target: '', title: 'New step', body: 'Something new here.' }], active: true }));
      expect(ok(await as('esha').get('/help/walkthroughs/page?path=/help')).seen).toBe(false);
      // Only for the levels it is written for.
      expect(ok(await as('esha').get('/help/walkthroughs/page?path=/employees')).walkthrough).toBeNull();
    });

    it('"Was this helpful? No" keeps what was missing for the Console to review', async () => {
      ok(await as('esha').put(`/help/articles/${slug('kb-article')}/feedback`).send({ helpful: false, comment: 'It does not say where the button is.' }));
      const list = ok(await as('rahul').get('/platform/help/manage/feedback?reviewed=false')) as unknown as { id: string; comment: string; company: string; level: string }[];
      const row = list.find((x) => x.comment === 'It does not say where the button is.')!;
      expect(row).toMatchObject({ company: 'Acme Works', level: 'employee' });
      ok(await as('rahul').put(`/platform/help/manage/feedback/${row.id}`).send({ reviewed: true }));
      expect((ok(await as('rahul').get('/platform/help/manage/feedback?reviewed=false')) as unknown as { id: string }[]).map((x) => x.id)).not.toContain(row.id);
    });
  });

  describe('questions in SampConnect', () => {
    let q1: string;
    let q2: string;

    it('stores a question safely while SampConnect is not set up; replies are kept in SampCrew', async () => {
      q1 = ok(await as('esha').post('/help/queries').send({ categoryKey: 'leave', type: 'problem', subject: 'Leave balance looks wrong', description: 'My name is Esha and my email is esha@example.com, phone +91 98200 33344. Acme Works shows 2 days.', feature: 'leave' }), 201).id;
      await drainQueue();
      const row = await pool.platform((tx) => tx.collection('help_queries').findOne({ id: q1 }));
      expect(row).toMatchObject({ connect_state: 'pending', type: 'problem' });
      expect(String(row!.connect_error)).toContain('not set up');
      ok(await as('esha').post(`/help/queries/${q1}/replies`).send({ body: 'It started after the new year.' }), 201);
      ok(await as('hari').post(`/help/inbox/${q1}/replies`).send({ body: 'Private: check the accrual policy.', internal: true }), 201);
      const view = ok(await as('esha').get(`/help/queries/${q1}`));
      expect(view.connect.state).toBe('pending');
      expect(view.typeLabel).toBeTruthy();
      expect((await as('esha').post(`/help/queries/${q1}/connect`).send({})).status).toBe(409);
    });

    it('once SampConnect is up, one private conversation carries the question and replies in order, notes never', async () => {
      await setIntegration(app, 'sam_connect', { enabled: true, url: fake.base(), partnerKey: PARTNER_KEY });
      await sam.markDirty(t.id);
      for (let i = 0; i < 10; i++) if (!(await sam.tick())) break;
      (sam as unknown as { readyCache: Map<string, unknown> }).readyCache.clear();
      // SampConnect goes down just as the queue runs: nothing is lost, it waits.
      fake.state.down = true;
      await pool.platform((tx) => tx.collection('help_queries').update({ id: q1 }, { $set: { connect_next_at: new Date(0) } }));
      await queue.tick();
      const waiting = await pool.platform((tx) => tx.collection('help_queries').findOne({ id: q1 }));
      expect(waiting!.connect_state).toBe('pending');
      expect(waiting!.connect_attempts).toBeGreaterThanOrEqual(1);
      fake.state.down = false;
      await drainQueue();
      await drainQueue(); // a second pass sends nothing twice
      const org = fake.orgs.get(t.id)!;
      const conv = org.convs.get(q1)!;
      expect(conv.owner).toBe(m.esha.userId);
      expect([...conv.members]).toContain(m.hari.userId);
      expect([...conv.members]).not.toContain(m.emil.userId);
      const texts = conv.messages.map((x) => x.text);
      expect(texts[0]).toContain('Leave balance looks wrong');
      expect(texts.some((x) => x.includes('It started after the new year.'))).toBe(true);
      expect(texts.some((x) => x.includes('Private'))).toBe(false);
      expect(new Set(conv.messages.map((x) => x.clientMessageId)).size).toBe(conv.messages.length);
      const row = await pool.platform((tx) => tx.collection('help_queries').findOne({ id: q1 }));
      expect(row).toMatchObject({ connect_state: 'synced', connect_conversation_id: conv.conversationId });
      // A status change is a notice in the conversation.
      ok(await as('hari').put(`/help/inbox/${q1}/status`).send({ status: 'awaiting_user', note: 'Which month?' }));
      await drainQueue();
      expect(conv.messages.some((x) => x.externalUserId === null)).toBe(true);
    });

    it('opens the conversation for the asker and the HR Workspace; another employee or company cannot', async () => {
      const launch = ok(await as('esha').post(`/help/queries/${q1}/connect`).send({ view: 'tab' }));
      expect(launch.url).toContain(`c=${fake.orgs.get(t.id)!.convs.get(q1)!.conversationId}`);
      ok(await as('hari').post(`/help/inbox/${q1}/connect`).send({}));
      expect((await as('emil').post(`/help/queries/${q1}/connect`).send({})).status).toBe(404);
      expect((await as('otto').post(`/help/queries/${q1}/connect`).send({})).status).toBe(404);
      expect((await as('emil').get(`/help/queries/${q1}`)).status).toBe(404);
      // Replies now happen in SampConnect, not in a second chat inside SampCrew.
      const r = await as('esha').post(`/help/queries/${q1}/replies`).send({ body: 'Another message' });
      expect(r.status).toBe(409);
      expect(r.body.error?.code ?? r.body.code).toBe('reply_in_samconnect');
      // Internal notes still work.
      ok(await as('hari').post(`/help/inbox/${q1}/replies`).send({ body: 'Second private note', internal: true }), 201);
    });

    it('a Super Workspace question goes to the Console Admin team as the "SampCrew Support" account (a guest, not billed)', async () => {
      q2 = ok(await as('owner').post('/help/queries').send({ categoryKey: 'other', type: 'suggestion', subject: 'Please add PIPs', description: 'We need Performance Improvement Plans.' }), 201).id;
      await drainQueue();
      const org = fake.orgs.get(t.id)!;
      expect(org.people.get(SUPPORT_AGENT_ID)).toMatchObject({ role: 'guest' });
      const conv = org.convs.get(q2)!;
      expect(conv.owner).toBe(m.owner.userId);
      expect([...conv.members]).toEqual([SUPPORT_AGENT_ID]);
      const launch = ok(await as('sana').post(`/platform/help/queries/${q2}/connect`).send({}));
      expect(launch.url).toContain(`c=${conv.conversationId}`);
      expect(fake.launches.at(-1)).toMatchObject({ externalUserId: SUPPORT_AGENT_ID });
      // The Console sees other companies' questions read-only (help:manage), and cannot open their conversations.
      expect((await as('sana').post(`/platform/help/queries/${q1}/connect`).send({})).status).toBe(404);
      const all = ok(await as('rahul').get('/platform/help/queries?scope=all'));
      expect((all.items as { id: string }[]).map((x) => x.id)).toEqual(expect.arrayContaining([q1, q2]));
      expect((await as('sana').get('/platform/help/queries?scope=all')).status).toBe(403);
      const view = ok(await as('rahul').get(`/platform/help/queries/${q1}/view`));
      expect(view.readOnly).toBe(true);
    });

    it('turns a question into a draft FAQ with personal and company details taken out', async () => {
      const r = ok(await as('rahul').post(`/platform/help/queries/${q1}/convert`).send({ kind: 'faq', categoryId }), 201);
      expect(r.redacted.length).toBeGreaterThan(0);
      const draft = ok(await as('rahul').get(`/platform/help/manage/articles/${r.articleId}`));
      expect(draft.status).toBe('draft');
      const text = `${draft.title} ${draft.summary} ${draft.body}`;
      expect(text).not.toContain('esha@example.com');
      expect(text).not.toContain('98200');
      expect(text).not.toContain('Acme Works');
      expect(text).not.toMatch(/\bEsha\b/);
      expect(text).toContain('[email]');
      expect((await as('esha').get(`/help/articles/${draft.slug}`)).status).toBe(404);
    });
  });

  describe('analytics from the records', () => {
    it('counts questions, searches with no results, views and helpfulness, and exports CSV', async () => {
      ok(await as('esha').get('/help/search?q=qqxzvw'));
      const a = ok(await as('rahul').get(`/platform/help/manage/analytics?tenantId=${t.id}`));
      const direct = await pool.platform((tx) => tx.collection('help_queries').count({ tenant_id: t.id }));
      expect(a.queries.total).toBe(direct);
      expect(a.noResultSearches.map((s: { term: string }) => s.term)).toContain('qqxzvw');
      expect(a.helpfulness.no).toBeGreaterThanOrEqual(1);
      expect(a.byType.map((x: { type: string }) => x.type)).toEqual(expect.arrayContaining(['problem', 'suggestion']));
      expect(a.mostViewed.length).toBeGreaterThan(0);
      const otherCo = ok(await as('rahul').get(`/platform/help/manage/analytics?tenantId=${other.id}`));
      expect(otherCo.queries.total).toBe(0);
      const csv = await as('rahul').get(`/platform/help/manage/analytics?format=csv&tenantId=${t.id}`);
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('Questions by status');
      expect((await as('sana').get('/platform/help/manage/analytics')).status).toBe(403);
    });
  });
});
