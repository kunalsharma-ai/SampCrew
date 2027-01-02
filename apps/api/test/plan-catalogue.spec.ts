import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { plansStatusSchema, publicPlansSchema, type Plan, type PlansStatus } from '@crew/contracts';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signRequest } from '../src/modules/master/signing';
import { adminPool, api, createApp, createTenant, login, type TestDb } from './helpers';

const BASE = '/api/v1/master/v1';

/** Plans, features and prices changed from the Master Samp Console, and what SampCrew's own website shows of them. */
describe('The plan catalogue', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const tag = randomUUID().slice(0, 6);
  let app: INestApplication;
  let pool: TestDb;
  let id: string;
  let original: string[];

  const call = async (method: 'GET' | 'POST', scope: string, json?: unknown, status = 200) => {
    const body = json === undefined ? '' : JSON.stringify(json);
    const bearer = signRequest({ privateKey, keyId: 'k_test', app: 'sampcrew', actor: { id: 'm1', name: 'Olive Owner' }, scope, method, path: `${BASE}/plan-catalogue`, body });
    const r = request(app.getHttpServer())[method === 'GET' ? 'get' : 'post'](`${BASE}/plan-catalogue`).set('authorization', `Bearer ${bearer}`);
    const a = await (body ? r.set('content-type', 'application/json').send(body) : r);
    expect(a.status, JSON.stringify(a.body).slice(0, 600)).toBe(status);
    return a.body;
  };
  const read = async (): Promise<PlansStatus> => call('GET', 'plans.read');
  const save = async (change: object, baseVersion?: string) => call('POST', 'plans.manage', { baseVersion: baseVersion ?? (await read()).version, change });
  const edit = async (plan: object) => save({ kind: 'change', id, plan });
  const applied = async (plan: object): Promise<Plan> => { const r = await edit(plan); expect(r.outcome, JSON.stringify([r.message, r.fields])).toBe('applied'); return r.status.plans.find((p: Plan) => p.id === id); };
  const website = async () => { const r = await api(app).get('/public/plans'); expect(r.status).toBe(200); publicPlansSchema.parse(r.body); return r.body; };
  const shown = async () => (await website()).plans.find((p: { key: string }) => p.key === id);
  const prices = (month: number, year: number) => [{ currency: 'INR', every: 'month', amount: month }, { currency: 'INR', every: 'year', amount: year }];

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
    process.env.CREW_DISABLE_DISPATCHER = 'true';
    app = await createApp();
    pool = adminPool();
    original = (await read()).plans.map((p) => p.id);
  });
  afterAll(async () => {
    // Out of the way of the other tests, which read the same plans.
    await pool.update('plans', { key: id }, { $set: { is_public: false, archived_at: new Date() } });
    await save({ kind: 'order', ids: [...original, ...(await read()).plans.map((p) => p.id).filter((k) => !original.includes(k))] });
    delete process.env.MASTER_CONSOLE_KEYS;
    await app?.close();
    await pool?.end();
  });

  it('gives the plans in the shape of the contract, and needs the right scope', async () => {
    const s = await read();
    plansStatusSchema.parse(s);
    const plan = s.plans.find((p) => p.id === 'starter')!;
    expect(plan.active).toBe(true);
    expect(plan.features).not.toContain('payroll');
    await call('GET', 'clients.read', undefined, 403);
    await call('POST', 'plans.read', { baseVersion: s.version, change: { kind: 'order', ids: s.plans.map((p) => p.id) } }, 403);
  });

  it('adds a plan, and only shows it on the website once it is public', async () => {
    const before = (await read()).plans.length;
    const r = await save({ kind: 'add', plan: { name: `Team ${tag}`, text: 'For one team', prices: prices(100, 1080), features: ['leave', 'payroll'], limits: { max_employees: 25 }, points: ['Help by email'], public: false } });
    expect(r.outcome, JSON.stringify([r.message, r.fields])).toBe('applied');
    plansStatusSchema.parse(r.status);
    const plan = r.status.plans.find((p: Plan) => p.name === `Team ${tag}`) as Plan;
    id = plan.id;
    expect(r.status.plans).toHaveLength(before + 1);
    expect(plan).toMatchObject({ text: 'For one team', prices: prices(100, 1080), points: ['Help by email'], public: false, active: true, subscribers: 0, limits: { max_employees: 25, max_legal_entities: 1, ai_credits_monthly: 0 } });
    expect(plan.features).toEqual(expect.arrayContaining(['leave', 'payroll']));
    expect(await shown()).toBeUndefined();
    await applied({ public: true, highlighted: true });
    const pub = await shown();
    expect(pub).toMatchObject({ name: `Team ${tag}`, highlighted: true, prices: prices(100, 1080) });
    expect(pub.features.find((f: { name: string }) => f.name === 'Payroll').included).toBe(true);
    expect(JSON.stringify(await website())).not.toMatch(/subscribers|"locked"|"version"/);
  });

  it('charges a new client the new price, and leaves the price of an existing one', async () => {
    const old = await createTenant(pool, { plan: id });
    await applied({ prices: prices(250, 2400) });
    expect((await shown()).prices).toEqual(prices(250, 2400));
    const fresh = await createTenant(pool, { plan: id });
    const price = async (t: { id: string }) => Number((await pool.find('subscriptions', { tenant_id: t.id }))[0]!.unit_price);
    expect([await price(old), await price(fresh)]).toEqual([100, 250]);
    const billing = (await api(app, (await login(app, fresh.ownerEmail)).accessToken).get('/billing/plans')).body;
    expect(JSON.stringify(billing)).toContain('250');
    expect((await read()).plans.find((p) => p.id === id)!.subscribers).toBe(2);
  });

  it('really refuses a feature that is switched off in the plan', async () => {
    const t = await createTenant(pool, { plan: id });
    const token = (await login(app, t.ownerEmail)).accessToken;
    const features = async () => JSON.stringify((await api(app, token).get('/me')).body.features ?? (await api(app, token).get('/me')).body);
    const payroll = async () => (await api(app, token).get('/payroll/components'));
    expect(await features()).toContain('"payroll"');
    const was = await payroll();
    expect(was.status, JSON.stringify(was.body)).toBe(200);
    await applied({ features: ['leave'] });
    const now = await payroll();
    expect([now.status, JSON.stringify(now.body)]).toEqual([402, expect.stringMatching(/plan/i)]);
    expect((await shown()).features.find((f: { name: string }) => f.name === 'Payroll').included).toBe(false);
  });

  it('shows a text in place of prices, and keeps the prices', async () => {
    expect(await applied({ priceText: 'Let us talk' })).toMatchObject({ priceText: 'Let us talk', prices: prices(250, 2400) });
    expect((await pool.find('plans', { key: id }))[0]!.quote_only).toBe(true);
    expect((await shown()).priceText).toBe('Let us talk');
    expect(await applied({ priceText: '' })).toMatchObject({ priceText: '', prices: prices(250, 2400) });
    expect((await pool.find('plans', { key: id }))[0]!.quote_only).toBe(false);
  });

  it('refuses what SampCrew cannot charge or does not have, and changes nothing', async () => {
    const before = await read();
    for (const [plan, field] of [
      [{ prices: [{ currency: 'INR', every: 'month', amount: 10 }] }, 'prices'], [{ prices: prices(10, 100.01) }, 'prices'], [{ name: before.plans.find((p) => p.id !== id)!.name }, 'name'],
      [{ name: 'Changed', features: ['teleport'] }, 'features.teleport'], [{ limits: { max_employees: 0 } }, 'limits.max_employees'],
    ] as const) {
      const r = await edit(plan);
      expect([field, r.outcome]).toEqual([field, 'refused']);
      expect(Object.keys(r.fields)).toContain(field);
    }
    expect((await save({ kind: 'subscriptions', on: false })).outcome).toBe('refused');
    expect((await read()).version).toBe(before.version);
  });

  it('refuses an edit of plans that changed in the meantime, and only takes one of two at once', async () => {
    const old = (await read()).version;
    await applied({ text: 'Newer text' });
    const r = await save({ kind: 'change', id, plan: { text: 'From an old page' } }, old);
    expect(r).toMatchObject({ outcome: 'conflict' });
    expect(r.status.plans.find((p: Plan) => p.id === id).text).toBe('Newer text');
    const now = (await read()).version;
    const two = await Promise.all(['A', 'B'].map((text) => save({ kind: 'change', id, plan: { text } }, now)));
    expect(two.map((x) => x.outcome).sort()).toEqual(['applied', 'conflict']);
  });

  it('orders the plans, and the website follows', async () => {
    const ids = (await read()).plans.map((p) => p.id);
    const wanted = [id, ...ids.filter((x) => x !== id)];
    expect((await save({ kind: 'order', ids: wanted })).status.plans.map((p: Plan) => p.id)).toEqual(wanted);
    expect((await website()).plans[0].key).toBe(id);
    expect((await save({ kind: 'order', ids: wanted.slice(1) })).outcome).toBe('refused');
  });

  it('lets nobody choose a plan that is switched off, while its clients keep working', async () => {
    const t = await createTenant(pool, { plan: id });
    const token = (await login(app, t.ownerEmail)).accessToken;
    expect(await applied({ active: false })).toMatchObject({ active: false });
    expect(await shown()).toBeUndefined();
    const other = await createTenant(pool, { plan: 'starter' });
    expect(JSON.stringify((await api(app, (await login(app, other.ownerEmail)).accessToken).get('/billing/plans')).body)).not.toContain(`Team ${tag}`);
    expect((await api(app, token).get('/billing/plans')).body.find((p: { key: string }) => p.key === id).offered).toBe(false);
    expect((await api(app, token).get('/me')).status).toBe(200);
    expect(await applied({ active: true })).toMatchObject({ active: true });
    const defaults = await save({ kind: 'change', id: 'professional', plan: { active: false } });
    expect(defaults).toMatchObject({ outcome: 'refused', fields: { active: expect.any(String) } });
  });

  it('leaves a trace of who changed what, and a later update of SampCrew keeps the change', async () => {
    const rows = await pool.find('audit_events', { resource_type: 'plan', resource_id: id });
    expect(rows.length).toBeGreaterThan(5);
    expect(JSON.stringify(rows)).toContain('Olive Owner');
    expect((await pool.find('plans', { key: id }))[0]!.customised_at).toBeTruthy();
  });
});
