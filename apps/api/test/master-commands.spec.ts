import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS } from '../src/modules/master/commands';
import { CONSOLE_ROUTES } from '../src/modules/master/console-routes';
import type { Command, Field, Scalar } from '../src/modules/master/definition';
import { LISTS } from '../src/modules/master/lists';
import { SCOPES, sourceField } from '../src/modules/master/manifest';
import { signRequest } from '../src/modules/master/signing';
import { hashPassword } from '../src/platform/auth/crypto';
import { addMember, adminPool, api, clearIntegration, createApp, createTenant, login, PASSWORD, setIntegration, type TestDb, type TestTenant } from './helpers';

const BASE = '/api/v1/master/v1';
type Row = { id: string; version: string; label: string; fields: Record<string, Scalar>; commands: string[] };
/** Written by SampCrew itself a moment after any change, so they say nothing about the request just made. */
const BACKGROUND = /^(master_request_ids|access_sync_events|access_versions|access_edit_revisions|audit_events|audit_heads|outbox_events|live_events)$/;
type Params = Record<string, Scalar>;

describe('Changes from the Master Samp Console', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let settings: Awaited<ReturnType<TestDb['find']>> = [];

  const tag = randomUUID().slice(0, 6);

  const send = async (method: 'GET' | 'POST', path: string, scope: string, json?: unknown) => {
    const body = json === undefined ? '' : JSON.stringify(json);
    const bearer = signRequest({ privateKey, keyId: 'k_test', app: 'sampcrew', actor: { id: 'm1', name: 'Olive Owner' }, scope, method, path: BASE + path, body });
    const r = request(app.getHttpServer())[method === 'GET' ? 'get' : 'post'](BASE + path).set('authorization', `Bearer ${bearer}`);
    return body ? r.set('content-type', 'application/json').send(body) : r;
  };
  const read = async (path: string, scope: string) => {
    const r = await send('GET', path, scope);
    expect(r.status, `${path}: ${JSON.stringify(r.body).slice(0, 500)}`).toBe(200);
    return r.body;
  };
  const command = (type: string) => COMMANDS.find((c) => c.type === type)!;
  const listOf = (resource: string) => LISTS.find((l) => l.resource === resource)!;
  const ask = async (type: string, mode: 'preview' | 'execute', row: Row | null, params: Params, baseVersion: string | null = null, id: string = randomUUID()) => {
    const r = await send('POST', '/commands', command(type).scope, { id, mode, type, targetId: row?.id ?? null, params, baseVersion });
    expect(r.status, `${type} ${mode}: ${JSON.stringify(r.body).slice(0, 800)}`).toBe(200);
    return r.body;
  };
  const rowsOf = async (resource: string): Promise<Row[]> => {
    const l = listOf(resource);
    if (!l.parent) {
      const out: Row[] = [];
      let after: string | null = null;
      do { const p: { items: Row[]; next: string | null } = await read(`/${resource}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`, l.scope); out.push(...p.items); after = p.next; } while (after && out.length < 600);
      return out;
    }
    const parents = (await rowsOf(l.parent)).sort((a, b) => Number(b.label.includes(t.slug) || b.label.includes(tag)) - Number(a.label.includes(t.slug) || a.label.includes(tag)));
    for (const p of parents.slice(0, 6)) {
      const items: Row[] = (await read(`/${resource}?parent=${encodeURIComponent(p.id)}&limit=100`, l.scope)).items;
      if (items.length) return items;
    }
    return [];
  };
  const full = async (resource: string, row: Row): Promise<Row> => (listOf(resource).details ? (await read(`/${resource}/${encodeURIComponent(row.id)}`, listOf(resource).scope)).row : row);

  const ours = async () => (await pool.find('audit_events', { actor_label: 'Master Console: Olive Owner' }, { sort: { id: -1 }, limit: 400 })).filter((x) => !/^(access_sync|hierarchy)\./.test(x.action)).map((x) => `${x.action} ${x.id}`);
  /** Everything in the database except what a request itself leaves behind. */
  const snapshot = async () => {
    const { collections } = await (await pool.database()).command({ dbHash: 1 });
    return new Map(Object.entries(collections as Record<string, string>).filter(([n]) => !BACKGROUND.test(n))
      .concat((await ours()).map((x) => [`audit ${x}`, '1'])));
  };
  const changed = (a: Map<string, string>, b: Map<string, string>) => [...b].filter(([k, v]) => a.get(k) !== v).map(([k]) => k);

  const sources = new Map<string, string>();
  const firstOf = async (source: string) => {
    if (!sources.has(source)) sources.set(source, (await rowsOf(source)).find((r) => r.label.includes(tag) || r.label.includes(t.slug))?.id ?? (await rowsOf(source))[0]!.id);
    return sources.get(source)!;
  };
  const filled = async (f: Field): Promise<Scalar> => {
    if (f.source) return firstOf(f.source);
    if (f.options) return f.options[0]!.value;
    return f.kind === 'number' ? Math.max(f.min ?? 1, 1) : f.kind === 'boolean' ? true : f.kind === 'date' ? '2027-12-31' : `Test ${tag}`;
  };
  /** The values a person would send: the record's own for an edit form, with one of them changed, and something in every required field. */
  const input = async (c: Command, row: Row | null, own: Params = {}): Promise<Params> => {
    const out: Params = {};
    let edited = !c.edit || Object.keys(own).length > 0;
    for (const f of c.fields ?? []) {
      const k = sourceField(c, f);
      const now = k ? row?.fields[k] ?? null : null;
      if (f.key in own) out[f.key] = own[f.key]!;
      else if (now !== null && now !== '') out[f.key] = now;
      else if (f.required) out[f.key] = await filled(f);
      if (edited || f.source) continue;
      const v = out[f.key];
      if (f.kind === 'boolean') out[f.key] = !v;
      else if (f.options && f.kind === 'select') out[f.key] = f.options.find((o) => o.value !== v)!.value;
      else if (f.kind === 'multiselect') { const s = new Set(String(v ?? '').split(',').filter(Boolean)); const x = f.options![0]!.value; if (s.has(x)) s.delete(x); else s.add(x); out[f.key] = [...s].join(','); }
      else if (f.kind === 'number') out[f.key] = Number(v ?? 1) + 1;
      else if (f.kind === 'date') out[f.key] = '2027-11-30';
      else out[f.key] = `${v ?? ''} changed`.trim();
      edited = true;
    }
    return out;
  };

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
    process.env.CREW_DISABLE_DISPATCHER = 'true';
    app = await createApp();
    pool = adminPool();
    settings = await pool.find('platform_settings', {});
    t = await createTenant(pool);
    const email = `${t.slug}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: `Console ${tag}`, password_hash: await hashPassword(PASSWORD), role: 'super_admin' });

    await api(app).post('/platform/auth/login').send({ email, password: PASSWORD }); // a session to end
    await setIntegration(app, 'email', { enabled: true, host: 'localhost', port: 2599, security: 'none', from: 'SampCrew <no-reply@sampcrew.test>' });
  });
  afterAll(async () => {
    await clearIntegration(app, 'email');
    // The other tests read the same Console settings, such as the length of a trial.
    await pool.delete('platform_settings', {});
    for (const row of settings) await pool.insert('platform_settings', row);
    delete process.env.MASTER_CONSOLE_KEYS;
    await app?.close();
    await pool?.end();
  });

  it('describes itself within the contract, and every change fits its scope', () => {
    const scope = new Map(SCOPES.map((s) => [s.key, s]));
    expect(new Set(COMMANDS.map((c) => c.type)).size).toBe(COMMANDS.length);
    for (const c of COMMANDS) {
      const s = scope.get(c.scope)!;
      expect(s.access, c.type).toBe('write');
      if (!c.route) { expect(c.link, c.type).toBeTruthy(); continue; }
      const route = CONSOLE_ROUTES.get(c.route);
      expect(route, `${c.type}: ${c.route}`).toBeTruthy();
      expect(c.route.startsWith('DELETE ')).toBe(false);
      expect(s.permissions, c.type).toContain(route!.capability);
    }
  });

  const made: string[] = [];
  const problems: string[] = [];
  /** Previews, checks that nothing was written, makes the change, repeats it, and checks that it happened once. */
  const change = async (type: string, own: Params = {}, pickRow: (r: Row) => boolean = () => true) => {
    const c = command(type);
    let row: Row | null = null;
    if (c.on) {
      const rows = (await rowsOf(c.on)).filter(pickRow);
      for (const r of rows.slice(0, 40)) { const d = await full(c.on, r); if (d.commands.includes(type) && pickRow(d)) { row = d; break; } }
      if (!row) { problems.push(`${type}: no record offers it (${rows.length} rows)`); return null; }
    }
    const params = await input(c, row, own);
    const before = await snapshot();
    const p = await ask(type, 'preview', row, params);
    const touched = changed(before, await snapshot());
    if (touched.length) problems.push(`${type}: the preview changed ${touched.join(', ')}`);
    if (p.outcome !== 'preview') { problems.push(`${type}: preview ${p.outcome} ${p.message} ${JSON.stringify(params)}`); return null; }
    const id = randomUUID();
    const r = await ask(type, 'execute', row, params, p.version, id);
    if (r.outcome !== 'applied') { problems.push(`${type}: execute ${r.outcome} ${r.message}`); return null; }
    // SampCrew tells SampConnect in the background right after such a change. That is no second change.
    if (type.startsWith('sampconnect.') || type === 'settings.samconnect') await new Promise((done) => { setTimeout(done, 1500); });
    const after = await snapshot();
    const again = await ask(type, 'execute', row, params, p.version, id);
    if (JSON.stringify(again) !== JSON.stringify(r)) problems.push(`${type}: a repeat answered something else`);
    const repeated = changed(after, await snapshot());
    if (repeated.length) problems.push(`${type}: a repeat changed ${repeated.join(', ')}`);
    made.push(type);
    return { row, result: r };
  };
  const mine = (r: Row) => JSON.stringify(r).includes(t.slug);
  const tagged = (r: Row) => JSON.stringify(r).includes(tag);

  it('creates and changes clients and workspaces', async () => {
    const owner = { ownerName: 'New Owner', ownerEmail: `new-${tag}@client.test`, slug: `new-${tag}`, planKey: 'business', seats: 20, countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', trialDays: 14 };
    const r = await change('organisation.create', { name: `New ${tag}`, ...owner, accountManagerId: '' });
    expect(r?.result.client?.name).toBe(`New ${tag}`);
    await change('organisation.update', { name: `New ${tag} Ltd` }, tagged);
    await change('organisation.add-workspace', { companyName: `Second ${tag}`, ...owner, slug: `second-${tag}`, ownerEmail: `second-${tag}@client.test` }, tagged);
    await change('organisation.invite', {}, tagged);
    for (const type of ['workspace.suspend', 'workspace.activate', 'subscription.extend-trial', 'subscription.reactivate', 'subscription.limit', 'subscription.deal', 'subscription.invoice', 'workspace.apps', 'workspace.delete-rights', 'workspace.delegation', 'workspace.unpaid-leave', 'subscription.cancel']) {
      await change(type, ({ 'subscription.invoice': { amount: '100.00' }, 'subscription.deal': { discountPercent: '10' }, 'subscription.extend-trial': { trialEndsOn: '2027-06-30' } } as Record<string, Params>)[type], (x) => x.fields.slug === `new-${tag}` || (!x.fields.slug && x.label === `New ${tag}`));
    }
    await change('subscription.change', { seats: 60 }, mine);
    await change('workspace.move', { clientId: (await rowsOf('organisations')).find((x) => x.label.includes(t.slug))!.id }, (x) => x.label === `Second ${tag}`);
    await pool.update('tenants', { slug: { $in: [`new-${tag}`] } }, { $set: { status: 'suspended' } });
    await change('organisation.archive', {}, tagged);
    await change('organisation.restore', {}, tagged);
    expect(problems.splice(0)).toEqual([]);
  });

  it('switches modules, pages and permissions', async () => {
    for (const type of COMMANDS.filter((c) => ['workspace-modules', 'workspace-pages', 'workspace-permissions', 'workspace-clocks'].includes(c.on ?? '')).map((c) => c.type)) await change(type);
    await change('feature.off', {}, (r) => r.fields.status === 'On');
    await change('feature.on', {});
    await change('feature.label', { name: `Learning ${tag}` }, (r) => r.id === 'learning');
    expect(problems.splice(0)).toEqual([]);
  });

  it('works on people', async () => {
    const auth = await login(app, t.ownerEmail);
    expect(auth.accessToken).toBeTruthy();
    await change('user.sign-out', {}, mine);
    for (const type of ['user.force-password-change', 'user.lock-account', 'user.unlock-account', 'user.block-modules']) await change(type, {}, mine);
    await change('user.resend-invite', {}, (r) => JSON.stringify(r).includes(`second-${tag}`));
    await addMember(pool, t, { name: `Helper ${tag}` });
    await change('user.suspend', {}, (r) => r.label === `Helper ${tag}`);
    await change('user.reactivate', {}, (r) => r.label === `Helper ${tag}`);
    expect(problems.splice(0)).toEqual([]);
  });

  it('changes plans, add-ons, coupons and invoices', async () => {
    await change('plan.create', { key: `plan_${tag}`, name: `Plan ${tag}`, copyFrom: 'business', isPublic: true });
    for (const type of ['plan.update', 'plan.modules', 'plan.trial', 'plan.price', 'plan.limit', 'plan.overage', 'plan.retire', 'plan.unretire', 'plan.restore', 'plan.archive']) {
      await change(type, ({ 'plan.price': { monthly: '7.50', annualPerMonth: '6.50' }, 'plan.update': { tagline: 'Changed' }, 'plan.overage': { policy: 'overage', priceINR: '10', priceUSD: '1' } } as Record<string, Params>)[type], (r) => r.id.startsWith(`plan_${tag}`));
    }
    await change('plan.duplicate', { newKey: `copy_${tag}`, name: `Copy ${tag}` }, (r) => r.id.startsWith(`plan_${tag}`));
    await change('addon.create', { key: `addon_${tag}`, name: `Add-on ${tag}`, featureKey: 'max_employees', unitQuantity: 10, monthlyINR: '100', annualINR: '90' });
    for (const type of ['addon.update', 'addon.archive', 'addon.restore']) await change(type, {}, tagged);
    await change('coupon.create', { code: `T${tag.toUpperCase()}`, name: `Coupon ${tag}`, value: '10' });
    await change('coupon.off', {}, tagged);
    await change('coupon.on', {}, tagged);
    await change('invoice.paid', { reference: 'NEFT 1' }, tagged);
    await change('invoice.refund', { amount: '10.00', method: 'bank_transfer', reference: 'NEFT 2' }, tagged);
    await change('credit-note.void', {}, tagged);
    await change('subscription.invoice', { amount: '50.00' }, mine);
    await change('invoice.void', {}, (r) => r.fields.status === 'Open' || r.fields.status === 'Overdue');
    expect(problems.splice(0)).toEqual([]);
  });

  it('answers help queries and writes help content', async () => {
    const o = await createTenant(pool);
    const person = (await login(app, o.ownerEmail)).accessToken;
    for (const n of [1, 2]) expect((await api(app, person).post('/help/queries').send({ categoryKey: 'other', subject: `Question ${n} ${tag}`, description: 'How do I add a holiday?' })).status).toBe(201);
    await change('ticket.reply', { body: 'Under Leave, Holidays.', status: 'in_progress' }, tagged);
    await change('ticket.note', { body: 'Asked twice' }, tagged);
    await change('ticket.assign', { assigneeId: (await pool.one('platform_admins', { email: `${t.slug}@sampledge.test` }))!.id }, tagged);
    await change('ticket.status', { status: 'under_review' }, tagged);
    await change('help-category.create', { key: `cat-${tag}`, name: `Category ${tag}`, icon: 'book', parentId: '', feature: '' });
    await change('help-category.update', { description: 'Changed' }, tagged);
    await change('ticket.convert', {}, tagged);
    await change('article.create', { title: `Article ${tag}`, slug: `article-${tag}`, body: 'Text', status: 'draft', audiences: 'hr' });
    await change('article.update', { body: 'Other text' }, (r) => r.label === `Article ${tag}`);
    for (const type of ['article.publish', 'article.unpublish', 'article.archive', 'article.duplicate']) await change(type, {}, (r) => r.label === `Article ${tag}`);
    await change('article.restore-version', {}, (r) => r.fields.version === 1);
    await change('query-category.create', { key: `qc-${tag}`, label: `Query ${tag}` });
    await change('query-category.update', { description: 'Changed' }, tagged);
    await change('notice.create', { title: `Notice ${tag}`, startsAt: '2027-02-01 09:30', endsAt: '', kind: 'maintenance', state: 'scheduled', audiences: 'hr', published: true });
    await change('notice.update', { body: 'Changed' }, tagged);
    await change('notice.add-update', { text: 'We are on it', state: 'in_progress' }, tagged);
    await change('walkthrough.create', { key: `walk-${tag}`, title: `Walk ${tag}`, route: '/leave', audiences: 'hr', steps: ' | Welcome | This is leave\n#add | Add | Press here', active: true });
    await change('walkthrough.update', { title: `Walk ${tag} 2` }, tagged);
    await change('help-company.update', { publish: 'approval', levels: 'super' });
    await pool.insert('website_enquiries', { name: `Visitor ${tag}`, email: 'v@x.test', company: 'X', topic: 'demo' });
    await change('enquiry.update', { status: 'contacted', note: 'Called' }, tagged);
    expect(problems.splice(0)).toEqual([]);
  });

  it('changes integrations, email templates, admins, roles and settings', async () => {
    await change('provider.hide', {});
    await change('provider.offer', {});
    await change('provider.create', { name: `Own ${tag}`, description: 'One of our own', baseUrl: 'https://api.example.com', auth: 'none', authName: '' });
    await change('provider.update', { description: 'Changed text' }, tagged);
    await change('integration-plan.update', { maxConnections: 12 });
    await change('integration-client.update', { blocked: 'slack' }, mine);
    await change('email-client.update', { access: 'off' }, mine);
    await change('template.update', { subject: `Subject ${tag}` });
    await change('template.text', {});
    await change('admin.create', { fullName: `Second ${tag}`, email: `second-${tag}@sampledge.test`, role: 'super_admin' });
    await change('admin.update', { fullName: `Second ${tag} B` }, (r) => r.label.startsWith('Second'));
    await change('admin.send-reset', {}, (r) => r.label.startsWith('Second'));
    await change('admin.disable', {}, (r) => r.label.startsWith('Second'));
    await change('admin.enable', {}, (r) => r.label.startsWith('Second'));
    await change('session.end', {}, (r) => String(r.fields.email).startsWith(t.slug));
    await change('role.create', { name: `Role ${tag}`, permissions: 'tenants:read' });
    await change('role.update', { description: 'Changed' }, tagged);
    await change('country.update', { summary: `Summary ${tag}` });
    await change('country.value', { value: '11' }, (r) => r.id.endsWith('pf.employeeRatePercent'));
    await change('country.reset', {});
    await change('website-page.update', { title: `Title ${tag}` });
    await change('website-redirect.create', { from: `/old-${tag}`, to: '/features', permanent: true });
    await change('website-redirect.remove', {}, tagged);
    const own: Record<string, Params> = {
      'settings.branding': { branding__consoleName: `Console ${tag}` }, 'settings.billing': { billing__paymentTermsDays: 9 }, 'settings.seller': { seller__city: `City ${tag}` }, 'settings.websiteanalytics': { websiteAnalytics__ga4Id: 'G-ABCD1234' },
      'settings.websitecontact': { websiteContact__phone: '+91 1' }, 'settings.emailstudio': { emailStudio__dailyLimit: 900 },
    };
    for (const c of COMMANDS.filter((x) => x.on === 'settings' && x.type !== 'settings.samconnect')) await change(c.type, own[c.type]);
    expect(problems.splice(0)).toEqual([]);
  });

  it('handles requests from clients, machines and other systems', async () => {
    const o = await createTenant(pool, { plan: 'starter' });
    const person = (await login(app, o.ownerEmail)).accessToken;
    const asked = async () => { const r = await api(app, person).post('/billing/plan-requests').send({ planKey: 'enterprise', seats: 260, billingCycle: 'annual', message: `Please ${tag}` }); expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); };
    const hers = (r: Row) => JSON.stringify(r).includes(o.slug);
    await asked();
    await change('plan-request.decline', { note: 'Not yet' }, hers);
    await asked();
    await change('plan-request.approve', {}, hers);
    const place = await pool.insert('locations', { tenant_id: o.id, legal_entity_id: (await pool.one('legal_entities', { tenant_id: o.id }))!.id, name: `Place ${tag}`, country_code: 'IN', timezone: 'Asia/Kolkata' });
    await pool.insert('attendance_devices', { tenant_id: o.id, location_id: place.id, time_zone: 'Asia/Kolkata', name: `Door ${tag}`, vendor: 'zkteco', serial_number: `SN${tag}` });
    await change('device.pause', {}, tagged);
    await change('device.resume', {}, tagged);
    await pool.update('subscriptions', { tenant_id: o.id }, { $set: { locked_at: new Date() } });
    await change('subscription.unlock', {}, hers);
    await pool.update('users', { email: t.ownerEmail }, { $set: { mfa_enabled: true, two_step_login: true } });
    await change('user.reset-mfa', {}, mine);
    const a = (await pool.one('platform_admins', { email: `${t.slug}@sampledge.test` }))!;
    await pool.update('platform_admins', { id: a.id }, { $set: { locked_until: new Date(Date.now() + 3_600_000), two_step_login: true } });
    for (const type of ['admin.unlock', 'admin.reset-two-step', 'admin.sign-out']) await change(type, {}, (r) => r.id === a.id);
    expect(problems.splice(0)).toEqual([]);
  });

  /** A change that asks another system: no try-out, and a system that does not answer gives a sentence, not a fault. */
  const outside = async (type: string, pickRow: (r: Row) => boolean = () => true) => {
    const c = command(type);
    const found = c.on ? (await rowsOf(c.on)).find((r) => pickRow(r) && r.commands.includes(type)) : null;
    if (c.on && !found) { problems.push(`${type}: no record offers it`); return; }
    const row = found ? await full(c.on!, found) : null;
    const before = await snapshot();
    const p = await ask(type, 'preview', row, {});
    if (p.outcome !== 'preview' || !p.warnings.length) problems.push(`${type}: preview ${JSON.stringify(p)}`);
    const touched = changed(before, await snapshot());
    if (touched.length) problems.push(`${type}: the preview changed ${touched.join(', ')}`);
    const r = await ask(type, 'execute', row, {}, p.version);
    if (r.outcome !== 'applied' && !(r.outcome === 'refused' && r.message)) problems.push(`${type}: ${JSON.stringify(r)}`);
    made.push(type);
  };

  it('works with other systems and the content of clients', async () => {
    await pool.insert('access_sync_events', { tenant_id: t.id, level: 'console', scope: 'company', status: 'failed', attempts: 5, last_error: `Lost ${tag}`, actor_label: 'Test' });
    await change('sync.retry', {}, (r) => r.fields.status === 'Failed');
    for (const title of [`First ${tag}`, `Second ${tag}`]) {
      await pool.insert('help_articles', { tenant_id: t.id, slug: title.toLowerCase().replace(' ', '-'), title, kind: 'faq', summary: 'How we do it', body: 'Step one', category_id: (await pool.one('help_categories', {}))!.id, audiences: ['employee'], status: 'pending_review', submitted_at: new Date() });
    }
    await change('help-review.approve', { note: 'Good' }, tagged);
    await change('help-review.reject', { note: 'Say more' }, tagged);
    // An earlier change here asks every admin of this client for a new password.
    await pool.update('users', { email: t.ownerEmail }, { $set: { must_change_password: false } });
    const owner = (await login(app, t.ownerEmail)).accessToken;
    const said = await api(app, owner).put('/help/articles/enable-two-step/feedback').send({ helpful: false, comment: `Missing ${tag}` });
    expect(said.status, JSON.stringify(said.body)).toBe(200);
    await change('feedback.reviewed', {}, tagged);
    await change('feedback.open', {}, tagged);
    const site = (await pool.insert('career_integrations', { tenant_id: t.id, website_name: `Site ${tag}`, website_url: 'https://jobs.test' }))!;
    await pool.insert('career_sync_jobs', { tenant_id: t.id, integration_id: site.id, direction: 'inbound', status: 'failed' });
    await change('career.retry', {}, tagged);
    await outside('billing.run');
    await setIntegration(app, 'sam_connect', { enabled: true, url: 'http://127.0.0.1:9', partnerKey: 'pk_sampcrew_test_partner_key_0123456789' });
    await pool.insert('sam_connect_orgs', { tenant_id: t.id });
    // SampCrew tells SampConnect right after a change, so let that end before the next one is looked at.
    const settled = () => new Promise((r) => { setTimeout(r, 1500); });
    for (const type of ['sampconnect.allow', 'sampconnect.off', 'sampconnect.on']) { await settled(); await change(type, {}, mine); }
    await change('settings.samconnect', { samConnect__enabled: false });
    await change('settings.samconnect', { samConnect__enabled: true });
    await settled();
    await outside('sampconnect.sync', mine);
    await settled();
    await outside('sampconnect.sync-all');
    await outside('sampconnect.test');
    await clearIntegration(app, 'sam_connect');
    expect(problems.splice(0)).toEqual([]);
  });

  it('reads every list and every record, without a secret', async () => {
    for (const l of LISTS) {
      const rows = await rowsOf(l.resource);
      for (const r of rows.slice(0, 3)) {
        for (const col of l.columns) if (!(col.key in r.fields)) problems.push(`${l.resource}: no ${col.key}`);
        const d = l.details ? await read(`/${l.resource}/${encodeURIComponent(r.id)}`, l.scope) : r;
        for (const c of (d.row ?? r).commands) expect(command(c).on).toBe(l.resource);
        if (/password_hash|secrets_enc|token_hash|"(access|refresh)Token"/.test(JSON.stringify(d))) problems.push(`${l.resource}: shows a secret`);
      }
    }
    // Every change SampCrew offers was made by the tests above.
    expect(COMMANDS.filter((c) => !made.includes(c.type)).map((c) => c.type)).toEqual([]);
    expect([...new Set(problems)]).toEqual([]);
  });
});
