import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256 } from '../src/platform/auth/crypto';
import { addMember, adminPool, type TestDb, api, createApp, createTenant, login, loginWithMfa, PASSWORD, type TestTenant } from './helpers';

describe('authentication', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('self sign-up creates a workspace, owner, trial subscription and audit record', async () => {
    const slug = `signup-${Date.now()}`;
    const res = await api(app).post('/auth/signup').send({
      companyName: 'Acme Logistics', slug, fullName: 'Asha Rao', email: `asha@${slug}.test`, password: 'Str0ng-Passphrase',
      countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', acceptTerms: true,
    });
    expect(res.status).toBe(201);
    const me = await api(app, res.body.accessToken).get('/me');
    expect(me.body.tenant.slug).toBe(slug);
    expect(me.body.membership.roles.map((r: { key: string }) => r.key)).toContain('super_workspace');
    expect(me.body.subscription).toMatchObject({ plan: 'professional', status: 'trialing' });
    expect(me.body.features).toContain('recruitment');
    const audit = await pool.find('audit_events', { tenant_id: res.body.tenantId }, { sort: { chain_seq: 1 } });
    expect(audit.map((r) => r.action)).toEqual(['tenant.created', 'auth.login']);
  });

  it('rejects a duplicate slug and an existing email', async () => {
    const body = { companyName: 'X', slug: t.slug, fullName: 'Y', email: 'new@x.test', password: 'Str0ng-Passphrase', countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', acceptTerms: true };
    expect((await api(app).post('/auth/signup').send(body)).body.error.code).toBe('slug_taken');
    expect((await api(app).post('/auth/signup').send({ ...body, slug: `fresh-${Date.now()}`, email: t.ownerEmail })).body.error.code).toBe('account_exists');
  });

  it('validates input with field-level errors', async () => {
    const res = await api(app).post('/auth/signup').send({ email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(['email', 'password', 'slug']));
  });

  it('locks the account after repeated wrong passwords', async () => {
    const m = await addMember(pool, t);
    for (let i = 0; i < 5; i++) expect((await api(app).post('/auth/login').send({ email: m.email, password: 'wrong-password' })).status).toBe(401);
    const locked = await api(app).post('/auth/login').send({ email: m.email, password: PASSWORD });
    expect(locked.status).toBe(429);
  });

  it('rotates refresh tokens and revokes the whole family on reuse', async () => {
    const first = await login(app, t.ownerEmail);
    const second = await api(app).post('/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(second.status).toBe(200);
    // Replaying the old refresh token after the one-minute grace for tabs refreshing together signals theft.
    await pool.update('sessions', { refresh_token_hash: sha256(first.refreshToken) }, { $set: { rotated_at: new Date(Date.now() - 5 * 60_000) } });
    expect((await api(app).post('/auth/refresh').send({ refreshToken: first.refreshToken })).status).toBe(401);
    // The legitimately rotated token is now revoked too.
    expect((await api(app).post('/auth/refresh').send({ refreshToken: second.body.refreshToken })).status).toBe(401);
    expect((await api(app, second.body.accessToken).get('/me')).status).toBe(401);
  });

  it('phone app: a refresh whose reply never reached the phone does not sign the person out (4 December 2026)', async () => {
    const res = await api(app).post('/auth/login').set('x-crew-client', 'mobile').send({ email: t.ownerEmail, password: PASSWORD, remember: true });
    expect(res.body.status).toBe('ok');
    const first = res.body as { refreshToken: string };
    // The server rotates the token, but the phone never gets the answer (closed mid-request): it still holds `first`.
    const lostReply = await api(app).post('/auth/refresh').set('x-crew-client', 'mobile').send({ refreshToken: first.refreshToken });
    expect(lostReply.status).toBe(200);
    await pool.update('sessions', { refresh_token_hash: sha256(first.refreshToken) }, { $set: { rotated_at: new Date(Date.now() - 5 * 60_000) } });
    await pool.update('sessions', { refresh_token_hash: sha256(lostReply.body.refreshToken) }, { $set: { created_at: new Date(Date.now() - 5 * 60_000) } });
    const again = await api(app).post('/auth/refresh').set('x-crew-client', 'mobile').send({ refreshToken: first.refreshToken });
    expect(again.status).toBe(200);
    expect((await api(app, again.body.accessToken).get('/me')).status).toBe(200);
    // The successor the phone never received is gone; the new one carries on.
    expect((await api(app).post('/auth/refresh').send({ refreshToken: lostReply.body.refreshToken })).status).toBe(401);
  });

  it('logout invalidates the access token immediately', async () => {
    const s = await login(app, t.ownerEmail);
    expect((await api(app, s.accessToken).post('/auth/logout')).status).toBe(204);
    expect((await api(app, s.accessToken).get('/me')).status).toBe(401);
  });

  it('signs in without an authenticator code, even after one was turned on (retired 30 November 2026)', async () => {
    const m = await addMember(pool, t, { roles: ['org_admin'] });
    const s = await login(app, m.email);
    // Nothing waits for a code: the request itself is answered (custom roles gave way to the access levels).
    const allowed = await api(app, s.accessToken).post('/roles').send({ key: 'custom_x', name: 'X', grants: [{ permission: 'org:read', scope: 'tenant' }] });
    expect(allowed.body.error.code).toBe('access_levels_only');
    await pool.update('users', { email: m.email }, { $set: { mfa_enabled: true } });
    const again = await api(app).post('/auth/login').send({ email: m.email, password: PASSWORD });
    expect(again.body.status).toBe('ok');
    expect((await api(app, again.body.accessToken).get('/me')).body.session.mfa).toBe(true);
  });

  it('offers a workspace picker to people in several tenants', async () => {
    const other = await createTenant(pool);
    const userId = (await pool.one('users', { email: t.ownerEmail }))!.id;
    await pool.insert('memberships', { tenant_id: other.id, user_id: userId, status: 'active', legal_entity_id: other.legalEntityId });
    const res = await api(app).post('/auth/login').send({ email: t.ownerEmail, password: PASSWORD });
    expect(res.body.status).toBe('select_tenant');
    expect(res.body.tenants.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([t.id, other.id]));
    const picked = await api(app).post('/auth/select-tenant').send({ selectToken: res.body.selectToken, tenantId: other.id });
    expect(picked.body.status).toBe('ok');
    const me = await api(app, picked.body.accessToken).get('/me');
    expect(me.body.tenant.id).toBe(other.id);
    expect(me.body.tenants).toHaveLength(2);
    // Switching back issues a token for the original workspace.
    const back = await api(app, picked.body.accessToken).post('/auth/switch-tenant').send({ tenantId: t.id });
    expect((await api(app, back.body.accessToken).get('/me')).body.tenant.id).toBe(t.id);
  });

  it('invites a member who accepts and signs in with the roles they were given', async () => {
    const plain = await login(app, t.ownerEmail, PASSWORD, t.slug);
    const noCode = await api(app, plain.accessToken).post('/members/invite').send({ email: `x.${Date.now()}@example.test`, fullName: 'X', roleKeys: ['recruiter'] });
    expect(noCode.status).toBe(201);
    const owner = await loginWithMfa(app, pool, t.ownerEmail, t.slug);
    const inv = await api(app, owner.accessToken).post('/members/invite').send({ email: `new.hire.${Date.now()}@example.test`, fullName: 'New Hire', roleKeys: ['recruiter'] });
    expect(inv.status).toBe(201);
    expect(inv.body.member.status).toBe('invited');
    const token = new URL(inv.body.inviteUrl).searchParams.get('token')!;
    expect((await api(app).get(`/auth/invitations/${token}`)).body.tenantName).toContain('Tenant');
    const accepted = await api(app).post('/auth/invitations/accept').send({ token, fullName: 'New Hire', password: 'Another-Str0ng-Pass' });
    expect(accepted.status).toBe(200);
    const me = await api(app, accepted.body.accessToken).get('/me');
    expect(me.body.membership.roles.map((r: { key: string }) => r.key).sort()).toEqual(['employee_workspace', 'hr_workspace']);
    // Single use.
    expect((await api(app).post('/auth/invitations/accept').send({ token, fullName: 'X', password: 'Another-Str0ng-Pass' })).status).toBe(404);
  });
});
