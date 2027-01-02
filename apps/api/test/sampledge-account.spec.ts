import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signRequest } from '../src/modules/master/signing';
import { currentTotp, generateMfaSecret } from '../src/platform/auth/mfa';
import { decryptField, encryptField, randomToken, sha256 } from '../src/platform/auth/crypto';
import { rotateFieldKeys } from '../src/platform/auth/field-key-rotation';
import { MongoService as DatabaseService } from '../src/platform/database/mongo.service';
import { loadConfig } from '../src/platform/config/config';
import { addMember, adminPool, api, createApp, createTenant, login, PASSWORD, setIntegration, clearIntegration, type TestDb, type TestTenant } from './helpers';
import { createOidcServer } from './oidc-server';

const BASE = '/api/v1/master/v1';
const SECRET = 'a-client-secret-nobody-sees';

/** One Sampledge account for every application: docs/ops/sampledge-account.md. */
describe('Signing in with a Sampledge account', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  let app: INestApplication;
  let pool: TestDb;
  let server: Awaited<ReturnType<typeof createOidcServer>>;
  let redirect: string;
  const answers: string[] = [];

  const call = async (method: 'GET' | 'POST', path: string, scope: string, json?: unknown, status = 200) => {
    const body = json === undefined ? '' : JSON.stringify(json);
    const bearer = signRequest({ privateKey, keyId: 'k_test', app: 'sampcrew', actor: { id: 'm1', name: 'Olive Owner' }, scope, method, path: BASE + path, body });
    const r = request(app.getHttpServer())[method === 'GET' ? 'get' : 'post'](BASE + path).set('authorization', `Bearer ${bearer}`);
    const a = await (body ? r.set('content-type', 'application/json').send(body) : r);
    answers.push(JSON.stringify(a.body));
    expect(a.status, JSON.stringify(a.body).slice(0, 600)).toBe(status);
    return a.body;
  };
  const status = () => call('GET', '/oidc', 'oidc.read');
  const save = async (more: object = {}, baseVersion?: string) => call('POST', '/oidc', 'oidc.write', { baseVersion: baseVersion ?? (await status()).version, settings: { enabled: true, issuer: server.issuer, clientId: 'sampcrew', buttons: [], newAccounts: 'off', ...more } });
  const state = (sub: string, active: boolean, at = new Date()) => call('POST', '/identity/state', 'identity.write', { issuer: server.issuer, sub, active, at: at.toISOString() });
  const find = (sub: string, email: string | null = null) => call('POST', '/identity/find', 'identity.read', { issuer: server.issuer, sub, email });

  const as = (email: string, more: object = {}) => { const sub = `p-${randomUUID()}`; server.state.person = { sub, email, email_verified: true, name: 'Pat Person', sid: `s-${randomUUID()}`, ...more }; return server.state.person; };
  const begin = async (body: object = {}, token?: string, path = '/auth/sampledge/start') => {
    const r = await api(app, token).post(path).send(body);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { authorizationUrl: string; binding: string };
  };
  const visit = async (s: { authorizationUrl: string; binding: string }) => {
    const back = new URL((await fetch(s.authorizationUrl, { redirect: 'manual' })).headers.get('location')!);
    expect(back.origin + back.pathname).toBe(redirect);
    return { code: back.searchParams.get('code')!, state: back.searchParams.get('state')!, binding: s.binding };
  };
  const finish = (body: object) => api(app).post('/auth/sampledge/callback').send(body);
  const signIn = async (body: object = {}) => finish(await visit(await begin(body)));
  const ok = async (body: object = {}) => { const r = await signIn(body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
  const member = async (t: TestTenant, more: object = {}) => {
    const { email, userId: id } = await addMember(pool, t, { roles: ['employee'] });
    await pool.update('users', { id }, { $set: { email_verified_at: new Date(), ...more } });
    return { email, id };
  };
  const works = async (token: string) => (await api(app, token).get('/me')).status === 200;
  const logout = (token: string) => request(app.getHttpServer()).post('/api/v1/auth/sampledge/backchannel-logout').type('form').send({ logout_token: token });

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
    process.env.CREW_DISABLE_DISPATCHER = 'true';
    process.env.INTEGRATIONS_ALLOW_PRIVATE_URLS = 'true';
    app = await createApp();
    pool = adminPool();
    redirect = `${loadConfig().WEB_PUBLIC_URL}/sso/sampledge/callback`;
    server = await createOidcServer({ clientId: 'sampcrew', clientSecret: SECRET, redirectUris: [redirect] });
    await pool.delete('platform_settings', { key: 'sampledgeAccount' });
  });
  afterAll(async () => {
    await pool.delete('platform_settings', { key: 'sampledgeAccount' });
    await clearIntegration(app, 'email');
    delete process.env.MASTER_CONSOLE_KEYS;
    await app?.close();
    await pool?.end();
    await server?.close();
  });

  it('is off until it is set up, and never gives the secret back', async () => {
    expect((await api(app).get('/auth/sampledge')).body).toEqual({ live: false, buttons: [], registerUrl: null });
    expect((await api(app).post('/auth/sampledge/start').send({})).status).toBe(404);
    expect(await status()).toMatchObject({ live: false, source: 'none', hasSecret: false, redirectUris: [redirect] });
    expect((await save()).fields.clientSecret).toBeTruthy();
    expect((await save({ clientSecret: 'wrong' })).outcome).toBe('applied');
    expect(await call('POST', '/oidc/test', 'oidc.write', {})).toMatchObject({ ok: false, status: { lastTest: { ok: false } } });
    const old = (await status()).version;
    expect(await save({ clientSecret: SECRET, buttons: [{ id: 'google', name: 'Google' }] })).toMatchObject({ outcome: 'applied', status: { live: true, hasSecret: true, lastTest: null } });
    expect(await call('POST', '/oidc/test', 'oidc.write', {})).toMatchObject({ ok: true, status: { lastTest: { ok: true } } });
    expect((await save({}, old)).outcome).toBe('conflict');
    expect(await save({ issuer: 'http://127.0.0.1:9' })).toMatchObject({ outcome: 'refused', fields: { clientSecret: expect.any(String) } });
    expect((await save({ clientSecret: SECRET, newAccounts: 'create' })).fields.newAccounts).toBeTruthy();
    expect((await api(app).get('/auth/sampledge')).body).toMatchObject({ live: true, registerUrl: 'https://www.sampledge.com/register?product=sampcrew' });
    const manifest = await call('GET', '/manifest', 'connection');
    expect(manifest.identity).toMatchObject({ startUrl: redirect.replace('/callback', ''), backchannelUrl: expect.stringMatching(/\/auth\/sampledge\/backchannel-logout$/) });
  });

  it('refuses a token that is not right, a second use and another browser', async () => {
    const t = await createTenant(pool);
    const p = await member(t);
    as(p.email);
    for (const fault of ['nonce', 'audience', 'issuer', 'expired', 'key'] as const) {
      server.state.fault = fault;
      const r = await signIn();
      expect([fault, r.status]).toEqual([fault, 403]);
    }
    server.state.fault = null;
    const s = await visit(await begin());
    expect((await finish({ ...s, binding: randomToken(32) })).status).toBe(401);
    expect((await finish(s)).status).toBe(200);
    expect((await finish(s)).status).toBe(401);
    as(p.email, { email_verified: false });
    expect((await signIn()).status).toBe(403);
    expect(await pool.count('sampledge_links', { user_id: p.id })).toBe(1);
    await begin({ button: 'google', loginHint: p.email }).then((b) => { const q = new URL(b.authorizationUrl).searchParams; expect([q.get('kc_idp_hint'), q.get('login_hint'), q.get('code_challenge_method')]).toEqual(['google', p.email, 'S256']); });
  });

  it('connects an account with the same confirmed email, once, and keeps its password', async () => {
    const t = await createTenant(pool);
    const p = await member(t);
    const before = await pool.one('users', { id: p.id });
    const who = as(p.email.toUpperCase());
    const two = await Promise.all([visit(await begin()), visit(await begin())]);
    const both = await Promise.all(two.map(finish));
    expect(both.map((r) => r.body.status)).toEqual(['ok', 'ok']);
    expect(await works(both[0]!.body.accessToken)).toBe(true);
    expect(await pool.find('sampledge_links', { user_id: p.id })).toMatchObject([{ sub: who.sub, issuer: server.issuer }]);
    expect(await pool.count('email_messages', { to_email: p.email, template: 'sampledge_linked' })).toBe(1);
    expect(await pool.count('audit_events', { action: 'auth.sampledge_linked', resource_id: p.id })).toBe(1);
    // Another email there later changes nothing here; the person stays the same one.
    server.state.person = { ...who, email: 'renamed@people.test', name: 'Renamed' };
    expect((await ok()).status).toBe('ok');
    const after = (await pool.one('users', { id: p.id }))!;
    expect([after.email, after.full_name, after.password_hash]).toEqual([before!.email, before!.full_name, before!.password_hash]);
    expect((await login(app, p.email)).accessToken).toBeTruthy();
    // Somebody else with the same email at the server does not get in.
    as(p.email);
    expect((await signIn()).status).toBe(403);
  });

  it('asks once for the password when the email was never confirmed here', async () => {
    const t = await createTenant(pool);
    const p = await member(t, { email_verified_at: null });
    as(p.email);
    const s = await visit(await begin({ returnTo: '/leave' }));
    const r = (await finish(s)).body;
    expect(r).toMatchObject({ status: 'password_needed', email: p.email, returnTo: '/leave' });
    expect(await pool.count('sampledge_links', { user_id: p.id })).toBe(0);
    const give = (password: string, binding = s.binding) => api(app).post('/auth/sampledge/password').send({ linkToken: r.linkToken, password, binding });
    expect((await give('wrong')).status).toBe(400);
    expect((await give(PASSWORD, randomToken(32))).status).toBe(401);
    const done = await give(PASSWORD);
    expect(done.body, JSON.stringify(done.body)).toMatchObject({ status: 'ok', returnTo: '/leave' });
    expect((await give(PASSWORD)).status).toBe(401);
    expect((await ok()).status).toBe('ok');
  });

  it('creates nothing for a stranger, and knows nothing of Console admins', async () => {
    const email = `admin-${randomUUID().slice(0, 6)}@sampledge.test`;
    const admin = (await pool.insert('platform_admins', { email, full_name: 'Console Admin', password_hash: 'x', role: 'super_admin' }))!;
    const who = as(email);
    const users = await pool.count('users');
    expect(await ok()).toMatchObject({ status: 'no_access', registerUrl: expect.stringContaining('product=sampcrew') });
    expect(await find(who.sub, email)).toEqual({ accounts: [] });
    expect(await pool.count('users')).toBe(users);
    expect(await pool.count('sampledge_links', { sub: who.sub })).toBe(0);
    expect((await pool.one('platform_admins', { id: admin.id }))!.status).toBe('active');
  });

  it('asks for the two-step code and the workspace, and only offers the person’s own', async () => {
    const [a, b, c] = [await createTenant(pool), await createTenant(pool), await createTenant(pool)];
    const p = await member(a);
    await pool.insert('memberships', { tenant_id: b!.id, user_id: p.id, status: 'active' });
    const secret = generateMfaSecret();
    await pool.update('users', { id: p.id }, { $set: { two_step_login: true, mfa_enabled: true, mfa_secret_enc: encryptField(secret, loadConfig().fieldKeys) } });
    const who = as(p.email);
    const first = await ok({ returnTo: 'https://evil.example/x' });
    expect(first).toMatchObject({ status: 'mfa_required', returnTo: '/' });
    expect((await api(app).post('/auth/mfa/verify').send({ mfaToken: first.mfaToken, code: '000000' })).status).toBe(401);
    const second = (await api(app).post('/auth/mfa/verify').send({ mfaToken: first.mfaToken, code: currentTotp(secret) })).body;
    expect(second.status).toBe('select_tenant');
    const list = (await api(app).post('/auth/select-tenant/options').send({ selectToken: second.selectToken })).body.tenants.map((x: { id: string }) => x.id).sort();
    expect(list).toEqual([a!.id, b!.id].sort());
    expect((await api(app).post('/auth/select-tenant').send({ selectToken: second.selectToken, tenantId: c!.id })).status).toBe(403);
    const session = (await api(app).post('/auth/select-tenant').send({ selectToken: second.selectToken, tenantId: a!.id })).body;
    expect((await api(app, session.accessToken).get('/auth/sampledge/logout-url')).body.url).toContain(`${server.issuer}/logout?id_token_hint=`);
    // Switching the workspace and refreshing stay part of the same sign-in.
    const other = (await api(app, session.accessToken).post('/auth/switch-tenant').send({ tenantId: b!.id })).body;
    const fresh = (await api(app).post('/auth/refresh').send({ refreshToken: other.refreshToken })).body;
    expect([await works(session.accessToken), await works(fresh.accessToken)]).toEqual([true, true]);
    expect((await find(who.sub)).accounts.map((x: { linked: boolean; status: string }) => [x.linked, x.status])).toEqual([[true, 'active'], [true, 'active']]);
    expect((await logout(await server.logoutToken({ sid: who.sid, sub: who.sub }))).status).toBe(200);
    expect([await works(session.accessToken), await works(fresh.accessToken)]).toEqual([false, false]);
  });

  it('keeps out who is suspended, and leaves a company’s own login provider first', async () => {
    const t = await createTenant(pool);
    for (const table of ['users', 'memberships'] as const) {
      const p = await member(t);
      await pool.update(table, table === 'users' ? { id: p.id } : { user_id: p.id }, { $set: { status: table === 'users' ? 'disabled' : 'suspended' } });
      as(p.email);
      const r = await signIn();
      expect(r.status, JSON.stringify(r.body)).toBe(403);
      expect(await pool.count('sampledge_links', { user_id: p.id })).toBe(0);
    }
    const p = await member(t);
    await pool.insert('sso_connections', { tenant_id: t.id, protocol: 'oidc', issuer: 'https://idp.test', client_id: 'x', client_secret_enc: encryptField('x', loadConfig().fieldKeys), domains: ['people.test'], status: 'active', enforced: true, verified_at: new Date(), created_by_membership_id: t.ownerMembershipId });
    as(p.email);
    const r = await signIn();
    expect([r.status, r.body.error.message]).toEqual([403, expect.stringContaining('single sign-on')]);
    expect(await pool.count('sampledge_links', { user_id: p.id })).toBe(0);
  });

  it('ends sessions only for a right logout token, once', async () => {
    const t = await createTenant(pool);
    const p = await member(t);
    const who = as(p.email);
    const one = (await ok()).accessToken;
    server.state.person = { ...who, sid: 'another-session' };
    const two = (await ok()).accessToken;
    const old = (await login(app, p.email)).accessToken;
    const now = Math.floor(Date.now() / 1000);
    const person = { sid: who.sid, sub: who.sub };
    for (const bad of [await server.logoutToken({ ...person, iat: now - 300, exp: now + 300 }), await server.logoutToken({ ...person, aud: 'another' }), await server.logoutToken({ ...person, iss: 'https://elsewhere.test' }), await server.logoutToken(person, true), await server.logoutToken({ ...person, nonce: 'n' }), await server.logoutToken({ ...person, events: {} }), await server.logoutToken({ ...person, jti: undefined }), await server.logoutToken({})]) expect((await logout(bad)).status).toBe(400);
    expect(await works(one)).toBe(true);
    const token = await server.logoutToken(person);
    expect((await logout(token)).status).toBe(200);
    expect((await logout(token)).status).toBe(400);
    expect([await works(one), await works(two), await works(old)]).toEqual([false, true, true]);
    expect((await logout(await server.logoutToken({ sub: who.sub }))).status).toBe(200);
    expect([await works(two), await works(old)]).toEqual([false, true]);
    expect((await api(app, old).get('/auth/sampledge/logout-url')).body).toEqual({ url: null });
  });

  it('suspends a person everywhere and back, in the right order', async () => {
    const t = await createTenant(pool);
    const p = await member(t);
    const who = as(p.email);
    expect((await find(who.sub, p.email)).accounts).toMatchObject([{ linked: false, status: 'active', client: { name: expect.any(String) } }]);
    const session = (await ok()).accessToken;
    const old = (await login(app, p.email));
    const [t1, t2, t3] = [1, 2, 3].map((n) => new Date(Date.now() + n * 1000)) as [Date, Date, Date];
    expect(await state(who.sub, false, t2)).toEqual({ ok: true, accounts: 1 });
    expect([await works(session), await works(old.accessToken)]).toEqual([false, false]);
    expect((await api(app).post('/auth/login').send({ email: p.email, password: PASSWORD })).status).toBe(403);
    expect((await api(app).post('/auth/refresh').send({ refreshToken: old.refreshToken })).status).toBe(401);
    expect((await signIn()).status).toBe(403);
    expect((await find(who.sub)).accounts).toMatchObject([{ status: 'suspended' }]);
    await state(who.sub, true, t1);
    expect((await signIn()).status).toBe(403);
    await state(who.sub, true, t3);
    expect((await ok()).status).toBe('ok');
    expect((await login(app, p.email)).accessToken).toBeTruthy();
    // Also before there is anything to connect.
    const q = await member(t);
    const later = as(q.email);
    expect(await state(later.sub, false)).toEqual({ ok: true, accounts: 0 });
    expect((await signIn()).status).toBe(403);
    expect(await pool.count('sampledge_links', { user_id: q.id })).toBe(0);
    await call('POST', '/identity/find', 'identity.read', { issuer: 'https://elsewhere.test', sub: 'x', email: null }, 400);
  });

  it('connects and disconnects another email in the profile, with the password', async () => {
    const t = await createTenant(pool);
    const [p, q] = [await member(t), await member(t)];
    const mine = (await login(app, p.email)).accessToken;
    const me = async () => (await api(app, mine).get('/me/sampledge')).body;
    expect(await me()).toEqual({ available: true, hasPassword: true, account: null });
    as('private@home.test');
    expect((await api(app, mine).post('/me/sampledge/connect').send({ password: 'wrong' })).status).toBe(400);
    const done = await finish(await visit(await begin({ password: PASSWORD }, mine, '/me/sampledge/connect')));
    expect(done.body).toEqual({ status: 'linked', returnTo: '/settings/security?sampledge=linked' });
    expect((await me()).account.email).toBe('private@home.test');
    expect((await ok()).status).toBe('ok');
    // The same Sampledge account cannot open a second person.
    const theirs = (await login(app, q.email)).accessToken;
    expect((await finish(await visit(await begin({ password: PASSWORD }, theirs, '/me/sampledge/connect')))).status).toBe(403);
    expect((await api(app, mine).post('/me/sampledge/disconnect').send({ password: PASSWORD })).status).toBe(204);
    expect((await ok()).status).toBe('no_access');
    await pool.update('users', { id: q.id }, { $set: { password_hash: null } });
    expect((await api(app, theirs).post('/me/sampledge/disconnect').send({ password: PASSWORD })).status).toBe(400);
  });

  it('accepts an invitation without choosing a password', async () => {
    const t = await createTenant(pool);
    const invite = async () => {
      const email = `${randomUUID().slice(0, 8)}@invited.test`;
      const user = (await pool.insert('users', { email, full_name: 'Ina Invited', status: 'active' }))!;
      const m = (await pool.insert('memberships', { tenant_id: t.id, user_id: user.id, status: 'invited' }))!;
      const invitation = randomToken(32);
      await pool.insert('invitations', { tenant_id: t.id, membership_id: m.id, email, token_hash: sha256(invitation), expires_at: new Date(Date.now() + 86_400_000) });
      return { email, user, m, invitation };
    };
    const a = await invite();
    as('someone@else.test');
    expect((await signIn({ invitation: a.invitation })).status).toBe(403);
    as(a.email);
    expect((await signIn()).status).toBe(403);
    expect(await ok({ invitation: a.invitation })).toMatchObject({ status: 'ok', returnTo: '/?welcome=1' });
    expect((await pool.one('memberships', { id: a.m.id }))!.status).toBe('active');
    expect((await api(app).post('/auth/sampledge/start').send({ invitation: a.invitation })).status).toBe(404);
    // The old way, with a password, is unchanged.
    const b = await invite();
    const r = await api(app).post('/auth/invitations/accept').send({ token: b.invitation, fullName: 'Ina Invited', password: PASSWORD });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  });

  it('opens a website trial with the Sampledge account, and a trial without one as before', async () => {
    await setIntegration(app, 'email', { enabled: true, host: '127.0.0.1', port: 2525, security: 'none', from: 'SampCrew <hello@sampcrew.test>' });
    const ask = (more: object = {}) => ({ id: `try_${randomUUID()}`, company: `Trial ${randomUUID().slice(0, 6)}`, name: 'Asha Rao', email: `${randomUUID().slice(0, 8)}@trial.test`, phone: null, country: 'IN', source: 'sampledge.com', ...more });
    const start = (b: object) => call('POST', '/trial/start', 'trial.start', b);
    const v = ask({ answers: { website: 'https://bright.test', industry: 'technology', companySize: '1001+', designation: 'Head of HR', city: 'Pune', usage: 'Leave', terms: true } });
    const who = as(v.email);
    const r = await start({ ...v, identity: { issuer: server.issuer, sub: who.sub } });
    expect(r, JSON.stringify(r)).toMatchObject({ outcome: 'started' });
    expect(await pool.one('companies', { id: r.client.id })).toMatchObject({ website: 'https://bright.test', industry: 'it_services', company_size: '1000+', address: { city: 'Pune', country: 'IN' }, primary_contact: { title: 'Head of HR' } });
    const [mail, ...more] = await pool.find('email_messages', { to_email: v.email });
    expect(more).toEqual([]);
    expect(mail!.text_body).toContain('/sso/sampledge');
    expect(mail!.text_body).not.toContain('accept-invite');
    expect((await ok()).status).toBe('ok');
    expect((await start({ ...ask(), identity: { issuer: server.issuer, sub: who.sub } })).outcome).toBe('exists');
    const plain = ask();
    expect((await start(plain)).outcome).toBe('started');
    expect((await pool.find('email_messages', { to_email: plain.email }))[0]!.text_body).toContain('/accept-invite?token=');
  });

  it('keeps working when the encryption key is changed', async () => {
    const old = loadConfig().fieldKeys;
    const ring = `${randomBytes(32).toString('base64')},${old}`;
    const db = new DatabaseService(loadConfig());
    try {
      const run = await rotateFieldKeys(db, ring);
      expect(run.find((r) => r.table === 'platform_settings')!.rewritten).toBe(1);
      const row = (await pool.one('platform_settings', { key: 'sampledgeAccount' }))!;
      expect(decryptField(row.secret_enc as string, ring.split(',')[0]!)).toBe(SECRET);
      expect(JSON.stringify(row.value)).not.toContain('secretEnc');
    } finally {
      // Back to the key of the other tests.
      await rotateFieldKeys(db, `${old},${ring.split(',')[0]}`);
      await db.onModuleDestroy();
    }
    expect(await call('POST', '/oidc/test', 'oidc.write', {})).toMatchObject({ ok: true });
  });

  it('stops at once when it is switched off, and no secret was shown anywhere', async () => {
    const t = await createTenant(pool);
    const p = await member(t);
    as(p.email);
    const s = await visit(await begin());
    await save({ enabled: false });
    expect((await finish(s)).status).toBe(403);
    expect((await login(app, p.email)).accessToken).toBeTruthy();
    const all = [answers.join(''), JSON.stringify(await pool.find('audit_events', {}, { sort: { id: -1 }, limit: 400 })), JSON.stringify(await pool.find('platform_settings', {}))].join('');
    expect(all).not.toContain(SECRET);
    expect((await status()).recent.length).toBeGreaterThan(5);
  });
});
