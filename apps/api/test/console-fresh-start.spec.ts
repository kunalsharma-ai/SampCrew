import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encryptField, hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { FirstRunService } from '../src/modules/platform-admin/first-run.service';
import { adminPool, api, createApp, createTenant, PASSWORD, type TestDb } from './helpers';

const run = promisify(execFile);
const DB_PACKAGE = resolve(__dirname, '../../../packages/db');

async function recovery(args: string[]) {
  try {
    const r = await run(resolve(DB_PACKAGE, 'node_modules/.bin/tsx'), ['scripts/platform-admin.ts', ...args], { cwd: DB_PACKAGE, env: process.env, timeout: 60_000 });
    return { code: 0, out: r.stdout, err: r.stderr };
  } catch (e) {
    const x = e as { code: number; stdout: string; stderr: string };
    return { code: x.code, out: x.stdout, err: x.stderr };
  }
}

/**
 * Kunal, 21 December 2026: a completely fresh Console admin start through the setup page, no authenticator needed at
 * the start, and two-step sign-in as an option each person turns on (and off) in Settings, at every level.
 */
describe('Fresh Console start and optional two-step sign-in', () => {
  let app: INestApplication;
  let pool: TestDb;
  const stamp = Date.now();

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('Console: no code at first; the switch in Settings turns two-step sign-in on and off', async () => {
    const email = `twostep.${stamp}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Two Step', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const first = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    expect(first.body).toMatchObject({ status: 'ok' });
    let token = first.body.accessToken as string;
    expect((await api(app, token).get('/platform/auth/me')).body).toMatchObject({ mfaEnabled: false, twoStepLogin: false });

    // An old enrolment from when the authenticator was mandatory is not asked for.
    await pool.update('platform_admins', { email }, { $set: { mfa_enabled: true } });
    expect((await api(app).post('/platform/auth/login').send({ email, password: PASSWORD })).body.status).toBe('ok');

    const setup = await api(app, token).post('/platform/auth/mfa/setup');
    expect(setup.status).toBe(201);
    const enabled = await api(app, token).post('/platform/auth/mfa/enable').send({ code: currentTotp(setup.body.secret) });
    expect(enabled.body).toMatchObject({ accessToken: expect.any(String) });
    token = enabled.body.accessToken;
    expect((await api(app, token).get('/platform/auth/me')).body.twoStepLogin).toBe(true);

    expect((await api(app).post('/platform/auth/login').send({ email, password: PASSWORD })).body).toEqual({ status: 'mfa_required' });
    expect((await api(app).post('/platform/auth/login').send({ email, password: PASSWORD, code: '000000' })).status).toBe(401);
    const withCode = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD, code: currentTotp(setup.body.secret) });
    expect(withCode.body).toMatchObject({ status: 'ok' });

    expect((await api(app, token).post('/platform/auth/mfa/disable').send({ password: 'not-my-password' })).body.error.code).toBe('wrong_password');
    expect((await api(app, token).post('/platform/auth/mfa/disable').send({ password: PASSWORD })).body).toEqual({ twoStepLogin: false });
    expect((await api(app).post('/platform/auth/login').send({ email, password: PASSWORD })).body.status).toBe('ok');
    expect(await pool.one('audit_events', { action: 'platform.mfa_disabled' })).toBeTruthy();
  });

  it('Super, HR and Employee Workspace: optional two-step sign-in in Settings > Security, on and off', async () => {
    const t = await createTenant(pool);
    const first = await api(app).post('/auth/login').send({ email: t.ownerEmail, password: PASSWORD });
    expect(first.body.status).toBe('ok');
    let token = first.body.accessToken as string;
    expect((await api(app, token).get('/me')).body.user.mfaEnabled).toBe(false);

    const setup = await api(app, token).post('/me/mfa/setup');
    const enabled = await api(app, token).post('/me/mfa/enable').send({ code: currentTotp(setup.body.secret) });
    expect(enabled.body).toMatchObject({ accessToken: expect.any(String) });
    token = enabled.body.accessToken;
    expect((await api(app, token).get('/me')).body.user.mfaEnabled).toBe(true);

    const step = await api(app).post('/auth/login').send({ email: t.ownerEmail, password: PASSWORD, remember: false });
    expect(step.body.status).toBe('mfa_required');
    expect((await api(app).post('/auth/mfa/verify').send({ mfaToken: step.body.mfaToken, code: '000000' })).status).toBe(401);
    const verified = await api(app).post('/auth/mfa/verify').send({ mfaToken: step.body.mfaToken, code: currentTotp(setup.body.secret) });
    expect(verified.body).toMatchObject({ status: 'ok', remember: false });

    expect((await api(app, token).post('/me/mfa/disable').send({ password: PASSWORD })).body).toEqual({ twoStepLogin: false });
    expect((await api(app).post('/auth/login').send({ email: t.ownerEmail, password: PASSWORD })).body.status).toBe('ok');
  });

  it('fresh-start previews, then removes every Console admin; the setup page creates your own Super admin', async () => {
    const db = await pool.database();
    // Keep the other test files' admins: put them back afterwards.
    const saved = await db.collection('platform_admins').find({}).toArray();
    const old = `hr.${stamp}@sampledge.test`;
    await pool.insert('platform_admins', { email: old, full_name: 'Old HR login', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const oldToken = (await api(app).post('/platform/auth/login').send({ email: old, password: PASSWORD })).body.accessToken as string;
    try {
      const preview = await recovery(['fresh-start']);
      expect(preview.code).toBe(0);
      expect(preview.out).toContain(old);
      expect(preview.out).toContain('Nothing was changed');
      expect(preview.out).toMatch(/[1-9]\d* open console session/);
      expect(await pool.count('platform_admins', { email: old })).toBe(1);

      const done = await recovery(['fresh-start', '--yes']);
      expect(done.code).toBe(0);
      expect(await db.collection('platform_admins').countDocuments({})).toBe(0);
      expect(await db.collection('platform_sessions').countDocuments({})).toBe(0);
      expect((await api(app, oldToken).get('/platform/metrics')).status).toBe(401);
      expect((await api(app).post('/platform/auth/login').send({ email: old, password: PASSWORD })).status).toBe(401);
      expect(await pool.one('audit_events', { action: 'platform.admins_fresh_start' })).toBeTruthy();

      // The setup page opens without restarting the API, with a new code (printed in the API log).
      expect((await api(app).get('/platform/setup')).body).toEqual({ needsFirstAdmin: true });
      const code = await app.get(FirstRunService).setupCode();
      expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      const mine = `kunal.${stamp}@sampledge.test`;
      const created = await api(app).post('/platform/setup/first-admin').send({ setupCode: code, fullName: 'Kunal', email: mine, password: 'Fresh-Start-Console-2026' });
      expect(created.status).toBe(201);
      const signIn = await api(app).post('/platform/auth/login').send({ email: mine, password: 'Fresh-Start-Console-2026' });
      expect(signIn.body).toMatchObject({ status: 'ok', passwordChangeRequired: false });
      expect((await api(app).get('/platform/setup')).body).toEqual({ needsFirstAdmin: false });
    } finally {
      await db.collection('platform_admins').deleteMany({});
      if (saved.length) await db.collection('platform_admins').insertMany(saved);
    }
  });
  it('all data deleted by hand: a setup code left from a lost key is replaced, so the setup page still works', async () => {
    const db = await pool.database();
    const saved = await db.collection('platform_admins').find({}).toArray();
    const savedCode = await db.collection('instance_secrets').findOne({ key: 'setup_code' });
    try {
      await db.collection('platform_admins').deleteMany({});
      await db.collection('instance_secrets').deleteMany({ key: 'setup_code' });
      // Encrypted with a key this installation does not have (the old key ring went with the deleted data).
      const otherRing = Buffer.alloc(32, 7).toString('base64');
      await pool.insert('instance_secrets', { key: 'setup_code', value_enc: encryptField('AAAAA-BBBBB-CCCCC', otherRing), origin: 'generated' });
      expect((await api(app).get('/platform/setup')).body).toEqual({ needsFirstAdmin: true });
      const code = await app.get(FirstRunService).setupCode();
      expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      expect(code).not.toBe('AAAAA-BBBBB-CCCCC');
      const created = await api(app).post('/platform/setup/first-admin').send({ setupCode: code, fullName: 'Kunal', email: `wiped.${stamp}@sampledge.test`, password: 'Fresh-Start-Console-2026' });
      expect(created.status).toBe(201);
    } finally {
      await db.collection('platform_admins').deleteMany({});
      if (saved.length) await db.collection('platform_admins').insertMany(saved);
      await db.collection('instance_secrets').deleteMany({ key: 'setup_code' });
      if (savedCode) await db.collection('instance_secrets').insertOne(savedCode);
    }
  });
});
