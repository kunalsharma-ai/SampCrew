import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword, sha256 } from '../src/platform/auth/crypto';
import { adminPool, api, createApp, createTenant, PASSWORD, type TestDb, type TestTenant } from './helpers';

const PROFILE = { legalName: 'ABC', addressLine1: 'Pitampura Rohini', city: 'Delhi', stateCode: '07', postalCode: '110085', countryCode: 'IN', email: 'accounts@abc.test' };
const DAY = 24 * 3_600_000;

/**
 * Sign-in (Kunal, 30 November 2026): the authenticator is retired at every level, a Web Portal or Console sign-in
 * lasts one day and is never ended earlier on its own, and "Remember me" decides whether closing the browser signs out.
 */
describe('one-day sign-in with Remember me, no authenticator', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const adminEmail = `day.${Date.now()}@sampledge.test`;

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    await pool.insert('platform_admins', { email: adminEmail, full_name: 'Day Admin', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  const signIn = (body: Record<string, unknown>) => api(app).post('/auth/login').send({ email: t.ownerEmail, password: PASSWORD, tenantSlug: t.slug, ...body });

  it('never asks for a code, even for someone who once turned the authenticator on, and nothing is held back for want of one', async () => {
    const user = (await pool.one('users', { email: t.ownerEmail }))!;
    await pool.update('users', { id: user.id }, { $set: { mfa_enabled: true } });
    const s = await signIn({});
    expect(s.body.status).toBe('ok');
    expect((await api(app, s.body.accessToken).get('/me')).body.session.mfa).toBe(true);
    // Billing details and statutory settings used to need a code first.
    expect((await api(app, s.body.accessToken).put('/billing/profile').send(PROFILE)).status).toBe(200);
    expect((await api(app, s.body.accessToken).get('/payroll/statutory')).status).toBe(200);
  });

  it('lasts one day from sign-in; refreshing keeps the end and the Remember me choice', async () => {
    const before = Date.now();
    const s = (await signIn({ remember: false })).body;
    expect(s.remember).toBe(false);
    const end = Date.parse(s.sessionExpiresAt);
    expect(end - before).toBeGreaterThanOrEqual(DAY - 5_000);
    expect(end - before).toBeLessThanOrEqual(DAY + 5_000);
    const r = await api(app).post('/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(r.status).toBe(200);
    expect(r.body.sessionExpiresAt).toBe(s.sessionExpiresAt);
    expect(r.body.remember).toBe(false);
    // Remember me is on unless the box is unticked.
    expect((await signIn({})).body.remember).toBe(true);
  });

  it('two tabs refreshing with the same token a moment apart both stay signed in', async () => {
    const s = (await signIn({})).body;
    const a = await api(app).post('/auth/refresh').send({ refreshToken: s.refreshToken });
    const b = await api(app).post('/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await api(app, b.body.accessToken).get('/me')).status).toBe(200);
    expect((await api(app).post('/auth/refresh').send({ refreshToken: a.body.refreshToken })).status).toBe(200);
  });

  it('a remembered sign-in is not ended for being idle within its day; an unremembered one follows the idle rule', async () => {
    await pool.update('tenants', { id: t.id }, { $set: { session_idle_minutes: 15 } });
    const stale = new Date(Date.now() - 3_600_000);
    const kept = (await signIn({ remember: true })).body;
    await pool.update('sessions', { refresh_token_hash: sha256(kept.refreshToken) }, { $set: { last_active_at: stale } });
    expect((await api(app).post('/auth/refresh').send({ refreshToken: kept.refreshToken })).status).toBe(200);
    const idle = (await signIn({ remember: false })).body;
    await pool.update('sessions', { refresh_token_hash: sha256(idle.refreshToken) }, { $set: { last_active_at: stale } });
    const out = await api(app).post('/auth/refresh').send({ refreshToken: idle.refreshToken });
    expect(out.status).toBe(401);
    expect(out.body.error.code).toBe('session_idle');
    await pool.update('tenants', { id: t.id }, { $set: { session_idle_minutes: null } });
  });

  it('the Console signs in with email and password only, for one day', async () => {
    const res = await api(app).post('/platform/auth/login').send({ email: adminEmail, password: PASSWORD, remember: true });
    expect(res.body).toMatchObject({ status: 'ok', mfaEnrolmentRequired: false, remember: true });
    expect(Date.parse(res.body.sessionExpiresAt) - Date.now()).toBeGreaterThan(DAY - 60_000);
    expect((await api(app, res.body.accessToken).get('/platform/metrics')).status).toBe(200);
    const r = await api(app).post('/platform/auth/refresh').send({ refreshToken: res.body.refreshToken });
    expect(r.body.sessionExpiresAt).toBe(res.body.sessionExpiresAt);
  });
});
