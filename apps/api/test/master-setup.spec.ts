import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { SMTPServer } from 'smtp-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signRequest } from '../src/modules/master/signing';
import { hashPassword, sha256 } from '../src/platform/auth/crypto';
import { adminPool, api, clearIntegration, createApp, login, PASSWORD, type TestDb } from './helpers';

const BASE = '/api/v1/master/v1';
const SECRET = 'a-mail-password-nobody-sees';

/** Email, opening the Console signed in, and free trials: the parts of the Master Console contract beside lists and changes. */
describe('Email, opening and free trials from the Master Samp Console', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const tag = randomUUID().slice(0, 6);
  const mail = new SMTPServer({
    authMethods: ['PLAIN', 'LOGIN'], allowInsecureAuth: true,
    onAuth: (a, _s, cb) => (a.password === SECRET ? cb(null, { user: a.username }) : cb(Object.assign(new Error('5.7.8 Username and Password not accepted'), { responseCode: 535 }))),
    onData: (stream, _s, cb) => { stream.resume(); stream.on('end', () => cb()); },
  });
  let port: number;
  let app: INestApplication;
  let pool: TestDb;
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
  const email = () => call('GET', '/email', 'email.read');
  const settings = (more: object = {}) => ({ host: '127.0.0.1', port, security: 'starttls', username: 'hello@sampcrew.test', fromName: 'SampCrew', fromEmail: 'hello@sampcrew.test', replyTo: 'help@sampcrew.test', automatic: {}, ...more });
  const saveEmail = async (more: object = {}) => call('POST', '/email', 'email.write', { baseVersion: (await email()).version, settings: settings(more) });
  const trial = () => call('GET', '/trial', 'trial.read');
  const ask = (more: object = {}) => ({ id: `try_${randomUUID()}`, company: `Bright Foods ${tag}`, name: 'Asha Rao', email: `${randomUUID().slice(0, 8)}@trial.test`, phone: '+91 98765 43210', country: 'IN', source: 'sampledge.com', ...more });
  const start = (body: object) => call('POST', '/trial/start', 'trial.start', body);
  const newClient = async () => {
    const n = randomUUID().slice(0, 8);
    const r = await call('POST', '/commands', 'clients.manage', { id: randomUUID(), mode: 'execute', type: 'organisation.create', targetId: null, baseVersion: null, params: { name: `Mail ${n}`, slug: `mail-${n}`, ownerName: 'New Owner', ownerEmail: `${n}@mail.test`, planKey: 'starter', seats: 5, countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', trialDays: 14 } });
    expect(r.outcome, JSON.stringify(r)).toBe('applied');
    return pool.find('email_messages', { to_email: `${n}@mail.test` });
  };

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
    process.env.CREW_DISABLE_DISPATCHER = 'true';
    // The mail server of this test signs its own certificate.
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    await new Promise<void>((r) => mail.listen(0, '127.0.0.1', () => r()));
    port = (mail.server.address() as AddressInfo).port;
    app = await createApp();
    pool = adminPool();
    await clearIntegration(app, 'email');
  });
  afterAll(async () => {
    await clearIntegration(app, 'email');
    await pool.delete('platform_settings', { key: { $in: ['clientInvitation', 'masterTrial'] } });
    delete process.env.MASTER_CONSOLE_KEYS;
    delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    await app?.close();
    await pool?.end();
    await new Promise<void>((r) => mail.close(() => r()));
  });

  it('starts no trial while nobody could be invited', async () => {
    expect((await email())).toMatchObject({ configured: false, hasPassword: false });
    expect((await trial()).blocked).toMatch(/Email is not set up/);
    const v = ask();
    expect(await start(v)).toMatchObject({ outcome: 'refused' });
    expect(await pool.count('users', { email: v.email })).toBe(0);
  });

  it('saves and tests the mail account, and never gives the password back', async () => {
    const empty = await saveEmail({ host: '' , password: SECRET });
    expect(empty.outcome).toBe('refused');
    expect((await saveEmail()).fields.password).toBeTruthy();
    const wrong = await saveEmail({ password: 'wrong' });
    expect(wrong, JSON.stringify(wrong)).toMatchObject({ outcome: 'applied', status: { configured: true, hasPassword: true, host: '127.0.0.1', fromEmail: 'hello@sampcrew.test', replyTo: 'help@sampcrew.test' } });
    expect((await call('POST', '/email/test', 'email.write', { to: 'me@sampcrew.test' })).ok).toBe(false);
    expect((await saveEmail({ password: SECRET })).outcome).toBe('applied');
    expect(await call('POST', '/email/test', 'email.write', { to: 'me@sampcrew.test' })).toMatchObject({ ok: true, status: { lastTest: { ok: true } } });
    // Another server would get the password, so it is asked for again. The name alone may change without it.
    expect(await saveEmail({ host: 'localhost' })).toMatchObject({ outcome: 'refused', fields: { password: expect.any(String) } });
    const old = (await email()).version;
    expect((await saveEmail({ fromName: 'SampCrew Team' })).outcome).toBe('applied');
    expect(await call('POST', '/email', 'email.write', { baseVersion: old, settings: settings() })).toMatchObject({ outcome: 'conflict', status: { fromName: 'SampCrew Team' } });
    expect(answers.join('')).not.toContain(SECRET);
    expect(JSON.stringify(await pool.find('audit_events', {}, { sort: { id: -1 }, limit: 60 }))).not.toContain(SECRET);
  });

  it('invites each new client exactly once, and not at all when switched off', async () => {
    const [one, ...more] = await newClient();
    expect(more).toEqual([]);
    expect(one).toMatchObject({ client_invitation: true });
    expect(['queued', 'sent']).toContain(one!.status);
    expect((await saveEmail({ automatic: { 'client.invitation': false } })).status.automatic[0].enabled).toBe(false);
    expect((await newClient()).map((m) => m.status)).toEqual(['skipped']);
    expect((await trial()).blocked).toMatch(/switched off/);
    expect((await saveEmail({ automatic: { 'client.invitation': true } })).status.automatic[0].enabled).toBe(true);
    expect((await trial()).blocked).toBeNull();
  });

  it('opens the Console as the linked admin: once, for a minute, with that admin’s own rights', async () => {
    const address = `viewer-${tag}@sampledge.test`;
    const admin = (await pool.insert('platform_admins', { email: address, full_name: 'Viewer', password_hash: await hashPassword(PASSWORD), role: 'analyst', must_change_password: true }))!;
    const own = { role: (await pool.one('platform_admins', { email: address }))!.role };
    const open = () => call('POST', '/launch', 'console.open', { admin: admin.id });
    const code = async () => { const r = await open(); expect(r.outcome).toBe('ready'); return (r.url as string).split('/from-master#')[1]!; };
    const trade = (c: string) => api(app).post('/platform/auth/from-master').send({ code: c });
    const c = await code();
    expect(JSON.stringify(await pool.find('master_launch_codes', { admin_id: admin.id }))).not.toContain(c);
    const twice = await Promise.all([trade(c), trade(c)]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 401]);
    const session = twice.find((r) => r.status === 200)!.body;
    const me = await api(app, session.accessToken).get('/platform/auth/me');
    expect(me.status, JSON.stringify(me.body)).toBe(200);
    expect(JSON.stringify(me.body)).toContain(own.role);
    expect((await api(app, session.accessToken).get('/platform/admins')).status).toBe(403);
    const late = await code();
    await pool.update('master_launch_codes', { code_hash: sha256(late) }, { $set: { expires_at: new Date(Date.now() - 1) } });
    expect((await trade(late)).status).toBe(401);
    const pending = await code();
    await pool.update('platform_admins', { id: admin.id }, { $set: { status: 'disabled' } });
    expect((await trade(pending)).status).toBe(401);
    expect((await open()).outcome).toBe('refused');
    expect((await call('POST', '/launch', 'console.open', { admin: 'nobody' })).outcome).toBe('refused');
    expect(await pool.count('audit_events', { action: 'platform.login', resource_id: admin.id })).toBe(1);
  });

  it('starts a trial once per request, with what the Master Console decided', async () => {
    const before = await trial();
    const off = before.features.find((f: { included: boolean; fixed: boolean }) => f.included && !f.fixed).key as string;
    const on = before.features.find((f: { included: boolean; fixed: boolean }) => !f.included && !f.fixed)?.key as string | undefined;
    const body = { baseVersion: before.version, settings: { days: 21, plan: before.plan, features: { [off]: false, ...(on ? { [on]: true } : {}) }, limits: { max_employees: 3 } } };
    for (const bad of [{ days: 365 }, { plan: 'nothing' }, { features: { nonsense: true } }, { limits: { max_employees: 0 } }]) {
      const r = await call('POST', '/trial', 'trial.write', { ...body, settings: { ...body.settings, ...bad } });
      expect([r.outcome, Object.keys(r.fields).length]).toEqual(['refused', 1]);
    }
    const saved = await call('POST', '/trial', 'trial.write', body);
    expect(saved).toMatchObject({ outcome: 'applied', status: { days: 21 } });
    expect((await call('POST', '/trial', 'trial.write', body)).outcome).toBe('conflict');

    const v = ask();
    const [a, b] = await Promise.all([start(v), start(v)]);
    expect(a, JSON.stringify(a)).toMatchObject({ outcome: 'started' });
    expect(b).toEqual(a);
    expect(await start(v)).toEqual(a);
    const user = (await pool.one('users', { email: v.email }))!;
    expect(user.password_hash).toBeNull();
    const seat = (await pool.one('memberships', { user_id: user.id }))!;
    expect(await pool.count('tenants', { company_id: a.client.id })).toBe(1);
    expect((await pool.find('email_messages', { to_email: v.email })).map((m) => m.client_invitation)).toEqual([true]);
    const sub = (await pool.one('subscriptions', { tenant_id: seat.tenant_id }))!;
    expect(sub).toMatchObject({ status: 'trialing' });
    expect(a.endsAt.slice(0, 10)).toBe(new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10));
    expect(JSON.stringify(await pool.find('audit_events', { tenant_id: seat.tenant_id, action: 'tenant.created' }))).toContain('sampledge.com');

    // The trial really has those modules and limits, and stays so when the offer changes.
    await pool.update('users', { id: user.id }, { $set: { password_hash: await hashPassword(PASSWORD) } });
    await pool.update('memberships', { id: seat.id }, { $set: { status: 'active' } });
    const session = (await login(app, v.email)).accessToken;
    const rights = async () => { const r = await api(app, session).get('/me'); expect(r.status).toBe(200); return r.body.entitlements ?? r.body; };
    const e = await rights();
    expect(e.features).not.toContain(off);
    if (on) expect(e.features).toContain(on);
    expect(e.limits.max_employees).toBe(3);
    await call('POST', '/trial', 'trial.write', { ...body, baseVersion: (await trial()).version, settings: { ...body.settings, limits: { max_employees: 9 } } });
    expect((await rights()).limits.max_employees).toBe(3);
    // Once it is paid for, the plan alone counts.
    await pool.update('subscriptions', { id: sub.id }, { $set: { status: 'active' } });
    expect((await rights()).features).toContain(off);

    // The same name gets another address; someone with an account gets nothing new.
    expect((await start(ask())).outcome).toBe('started');
    expect((await start(ask({ company: '株式会社', country: null, phone: null }))).outcome).toBe('started');
    const users = await pool.count('tenants');
    const t = await pool.one('users', { email: v.email });
    expect((await start(ask({ email: v.email }))).outcome).toBe('exists');
    const same = ask();
    expect((await Promise.all([start(same), start({ ...same, id: `try_${randomUUID()}` })])).map((r) => r.outcome).sort()).toEqual(['exists', 'started']);
    expect(await pool.count('tenants')).toBe(users + 1);
    expect(await pool.one('users', { email: v.email })).toEqual(t);
  });

  it('leaves the own sign-up as it was', async () => {
    const n = `own-${tag}`;
    const r = await api(app).post('/auth/signup').send({ companyName: 'Own sign-up', slug: n, fullName: 'Own Person', email: `${n}@signup.test`, password: PASSWORD, countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', acceptTerms: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const tenant = (await pool.one('tenants', { slug: n }))!;
    expect((await pool.one('subscriptions', { tenant_id: tenant.id }))!.trial_contents ?? null).toBeNull();
    expect(await pool.count('email_messages', { to_email: `${n}@signup.test`, client_invitation: true })).toBe(0);
  });
});
