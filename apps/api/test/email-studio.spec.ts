import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StudioEngineService } from '../src/modules/email-studio/studio-engine.service';
import { forgetRules } from '../src/modules/email-studio/studio-core';
import { hashPassword } from '../src/platform/auth/crypto';
import { currentTotp } from '../src/platform/auth/mfa';
import { resetConfigForTests } from '../src/platform/config/config';
import { MailerService } from '../src/platform/notify/mailer.service';
import { PASSWORD, addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Email Studio (23 December 2026, Kunal): templates for every SampCrew email, distributed by the Super Workspace to the
 * HR and Employee Workspaces under the Console's control, branding, automation rules and real delivery. Emails go
 * through a local SMTP server, so what is checked is what a mail server really received.
 */
const domain = `studio-${Date.now()}.example`;
const COMPANY = `hr@${domain}`;
const OPS = `ops@${domain}`;
const PASS = 'smtp-pass';
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function smtpServer() {
  const received: { from: string; to: string[]; body: string }[] = [];
  const server = new SMTPServer({
    authMethods: ['PLAIN', 'LOGIN'],
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _s, cb) {
      return auth.password === PASS ? cb(null, { user: auth.username }) : cb(Object.assign(new Error('5.7.8 bad login'), { responseCode: 535 }));
    },
    onRcptTo(addr, _s, cb) {
      // A mailbox that does not exist: the server refuses it (a bounce).
      if (addr.address.startsWith('nobody@')) return cb(Object.assign(new Error('550 5.1.1 No such user'), { responseCode: 550 }));
      cb();
    },
    onData(stream, session, cb) {
      let body = '';
      stream.on('data', (c: Buffer) => (body += c.toString()));
      stream.on('end', () => {
        received.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((r) => r.address), body });
        cb();
      });
    },
  });
  return { server, received };
}
const decoded = (body: string) => body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));

describe('Email Studio', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const smtp = smtpServer();
  let port = 0;
  let consoleToken = '';
  const tokens: Record<string, string> = {};
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const as = (who: string) => api(app, tokens[who]);
  const con = () => api(app, consoleToken);
  const ok = (res: { status: number; body: unknown }, status?: number) => {
    if (status) expect(res.status, JSON.stringify(res.body)).toBe(status);
    else expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Record<string, any>;
  };
  const deliver = async () => {
    const before = smtp.received.length;
    await app.get(MailerService).sendBatch(500);
    return smtp.received.slice(before);
  };
  const engine = () => app.get(StudioEngineService);
  const run = () => engine().runDue(new Date(Date.now() + 60_000));
  const punch = (who: string, direction: 'in' | 'out') =>
    as(who)
      .post('/attendance/punch')
      .send({ direction, source: 'web', clientEventId: `test-${randomUUID()}` });
  const messages = (filter: Record<string, unknown>) => pool.platform((tx) => tx.collection('email_messages').find({ tenant_id: t.id, ...filter }, { sort: { created_at: 1 } }));

  beforeAll(async () => {
    await new Promise<void>((resolve) => smtp.server.listen(0, '127.0.0.1', resolve));
    port = (smtp.server.server.address() as { port: number }).port;
    resetConfigForTests();
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    const dept = await department(pool, t, 'Operations');
    tokens.super = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    people.hr = await addMember(pool, t, { roles: ['hr_workspace'], name: 'Hema HR' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    for (const [who, first] of [
      ['asha', 'Asha'],
      ['ravi', 'Ravi'],
    ] as const) {
      people[who] = await addMember(pool, t, { name: `${first} Rao` });
      const e = ok(
        await as('super')
          .post('/employees')
          .send({
            legalEntityId: t.legalEntityId,
            firstName: first,
            lastName: 'Rao',
            dateOfJoining: '2024-01-01',
            probationMonths: 0,
            membershipId: people[who].membershipId,
            onboardingTemplateId: null,
            departmentId: dept,
          }),
      );
      people[who].employeeId = e.employee.id;
      tokens[who] = (await login(app, people[who].email)).accessToken;
    }
    ok(await as('super').put('/attendance/policies').send({ locationId: null, geofenceMode: 'off', earlyWindowMinutes: 30 }));
    const conn = ok(
      await as('super')
        .post('/communication-settings/smtp')
        .send({ name: 'Company mail', email: COMPANY, displayName: 'Company mail', provider: 'custom', host: '127.0.0.1', port, security: 'none', username: COMPANY, password: PASS }),
      201,
    ).id as string;
    ok(await as('super').post(`/communication-settings/smtp/${conn}/default`).send({}));
    const email = `console-${randomUUID().slice(0, 6)}@sampledge.test`;
    await pool.insert('platform_admins', { email, full_name: 'Console Studio', password_hash: await hashPassword(PASSWORD), role: 'super_admin' });
    const res = await api(app).post('/platform/auth/login').send({ email, password: PASSWORD });
    const setup = await api(app, res.body.accessToken).post('/platform/auth/mfa/setup');
    consoleToken = (
      await api(app, res.body.accessToken)
        .post('/platform/auth/mfa/enable')
        .send({ code: currentTotp(setup.body.secret) })
    ).body.accessToken;
    // Start the engine's cursors now (nothing from before Email Studio was seen is sent).
    await engine().runDue();
    await deliver();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await new Promise<void>((resolve) => smtp.server.close(() => resolve()));
    resetConfigForTests();
  });

  it('works out each level: Super everything, HR Workspace and Employee Workspace only what was handed over', async () => {
    const sup = ok(await as('super').get('/email-studio/access'));
    expect(sup).toMatchObject({ available: true, level: 'super', canDistribute: true });
    expect(sup.capabilities).toEqual(expect.arrayContaining(['create', 'edit', 'branding', 'automation', 'toggles', 'html']));
    const hr = ok(await as('hr').get('/email-studio/access'));
    expect(hr.level).toBe('hr');
    expect(hr.capabilities.sort()).toEqual(['logs', 'view']);
    const emp = ok(await as('asha').get('/email-studio/access'));
    expect(emp).toMatchObject({ level: 'employee', capabilities: ['logs'] });
    expect((await as('asha').get('/email-studio/library')).status).toBe(403);
    expect((await as('hr').put('/email-studio/distribution').send({})).status).toBeGreaterThanOrEqual(400);
    expect((await as('hr').post('/email-studio/templates').send({ name: 'x', subject: 'x', design: 'corporate', blocks: [], category: 'hr' })).status).toBe(403);
  });

  it('lists every SampCrew email A–L with its template, and security emails cannot be switched off', async () => {
    const lib = ok(await as('super').get('/email-studio/library'));
    expect(lib.events.length).toBeGreaterThanOrEqual(215);
    const cats = new Set(lib.events.map((e: any) => e.category));
    expect(cats.size).toBe(12);
    const reset = lib.events.find((e: any) => e.key === 'account.password_reset');
    expect(reset).toMatchObject({ security: true, sending: true, template: { isSystem: true, scope: 'system' } });
    const off = ok(
      await as('super')
        .put('/email-studio/toggles')
        .send({ changes: [{ eventKey: 'account.password_reset', state: 'off' }] }),
    );
    expect(off.refused).toContain('cannot be switched off');
    const again = ok(await as('super').get('/email-studio/library'));
    expect(again.events.find((e: any) => e.key === 'account.password_reset').sending).toBe(true);
    // Email Studio's own check-in email is off until switched on.
    expect(again.events.find((e: any) => e.key === 'employee.attendance_marked')).toMatchObject({ studioSends: true, sending: false });
  });

  let templateId = '';
  it('customises a library email: draft, live, versions, preview and refusal of unknown variables', async () => {
    const base = ok(await as('super').get('/email-studio/templates/system:employee.attendance_marked'));
    expect(base).toMatchObject({ isSystem: true, canEdit: false });
    const created = ok(
      await as('super')
        .post('/email-studio/templates')
        .send({ name: base.name, subject: base.subject, preheader: '', design: 'royal_blue', blocks: base.blocks, category: 'employee', eventKey: 'employee.attendance_marked', sourceId: base.id }),
      201,
    );
    templateId = created.id;
    expect(created).toMatchObject({ scope: 'company', status: 'draft', canEdit: true });
    const dup = await as('super').post('/email-studio/templates').send({ name: 'x', subject: 'x', design: 'corporate', blocks: [], category: 'employee', eventKey: 'employee.attendance_marked' });
    expect(dup.status).toBe(409);
    const bad = await as('super').put(`/email-studio/templates/${templateId}`).send({ name: base.name, subject: 'Hi {{no_such_thing}}', design: 'royal_blue', blocks: base.blocks, mode: 'draft' });
    expect(bad.status).toBe(400);
    const blocks = [...base.blocks, { type: 'callout', text: 'Studio test {{employee_name}} checked in', tone: 'info' }];
    const live = ok(
      await as('super')
        .put(`/email-studio/templates/${templateId}`)
        .send({ name: base.name, subject: 'Checked in: {{employee_name}} at {{check_in_time}}', preheader: 'Your attendance', design: 'royal_blue', blocks, mode: 'activate', version: 1 }),
    );
    expect(live).toMatchObject({ status: 'active', version: 2 });
    const stale = await as('super').put(`/email-studio/templates/${templateId}`).send({ name: base.name, subject: 'x', design: 'royal_blue', blocks, mode: 'draft', version: 1 });
    expect(stale.status).toBe(409);
    const prev = ok(
      await as('super')
        .post('/email-studio/preview')
        .send({ name: 'p', subject: live.subject, design: 'dark_premium', blocks, eventKey: 'employee.attendance_marked', membershipId: people.asha.membershipId }),
    );
    expect(prev.subject).toContain('Asha');
    expect(prev.html).toContain('role="presentation"');
    expect(prev.html).toContain('Studio test Asha');
    // HR Workspace cannot preview as someone else.
    expect((await as('hr').post('/email-studio/preview').send({ name: 'p', subject: 's', design: 'corporate', blocks: [], membershipId: people.asha.membershipId })).status).toBe(403);
  });

  it('sends its own email for a real check-in, in the chosen design, through the company SMTP', async () => {
    ok(
      await as('super')
        .put('/email-studio/toggles')
        .send({ changes: [{ eventKey: 'employee.attendance_marked', state: 'on' }] }),
    );
    ok(await punch('asha', 'in'), 201);
    const r = await run();
    expect(r.events).toBeGreaterThan(0);
    const got = await deliver();
    const mail = got.find((m) => m.to.includes(people.asha.email));
    expect(mail, JSON.stringify(got.map((g) => g.to))).toBeTruthy();
    const body = decoded(mail!.body);
    expect(body).toContain('Checked in: Asha Rao');
    expect(body).toContain('Studio test Asha Rao checked in');
    expect(mail!.from).toBe(COMPANY);
    const [row] = await messages({ to_email: people.asha.email, studio_event: 'employee.attendance_marked' });
    expect(row).toMatchObject({ status: 'sent', template: 'studio.employee.attendance_marked', studio_template_id: templateId, sent_via: 'company' });
    // The same punch is never emailed twice.
    await run();
    await deliver();
    expect(await messages({ to_email: people.asha.email, studio_event: 'employee.attendance_marked' })).toHaveLength(1);
  });

  let ruleId = '';
  it('runs automation rules: recipients, conditions, reminders, no duplicates, test run', async () => {
    const created = ok(
      await as('super')
        .post('/email-studio/rules')
        .send({
          name: 'Check-outs to operations',
          eventKey: 'attendance.check_out',
          recipients: ['emails'],
          emails: [OPS],
          templateRef: 'event:attendance.check_out',
          conditions: [{ field: 'department_name', op: 'is', value: 'Operations' }],
          delayMinutes: 0,
          repeatEveryHours: 0,
          repeatTimes: 0,
        }),
      201,
    );
    ruleId = created.id;
    const never = ok(
      await as('super')
        .post('/email-studio/rules')
        .send({
          name: 'Never (Finance only)',
          eventKey: 'attendance.check_out',
          recipients: ['emails'],
          emails: [`fin@${domain}`],
          templateRef: 'event:attendance.check_out',
          conditions: [{ field: 'department_name', op: 'is', value: 'Finance' }],
        }),
      201,
    );
    ok(await punch('asha', 'out'), 201);
    await run();
    const got = await deliver();
    expect(got.filter((m) => m.to.includes(OPS))).toHaveLength(1);
    expect(got.some((m) => m.to.includes(`fin@${domain}`))).toBe(false);
    expect(decoded(got.find((m) => m.to.includes(OPS))!.body)).toContain('Subject: Checked out at');
    await run();
    expect((await deliver()).filter((m) => m.to.includes(OPS))).toHaveLength(0);
    const rules = ok(await as('super').get('/email-studio/rules')) as any;
    expect(rules.find((r: any) => r.id === ruleId).stats).toMatchObject({ fired: 1, sent: 1 });
    // Test run as myself (Super Workspace owner has no Operations department: the condition stops it).
    const tested = ok(await as('super').post(`/email-studio/rules/${never.id}/test`).send({ to: OPS }));
    expect(tested.queued).toBe(0);
    expect((await as('hr').get('/email-studio/rules')).status).toBe(403);
  });

  it('hands Email Studio to the HR Workspace, with approval by the Super Workspace', async () => {
    ok(
      await as('super')
        .put('/email-studio/distribution')
        .send({
          hr: { capabilities: ['view', 'create', 'edit', 'activate', 'logs', 'branding', 'toggles'], categories: ['attendance', 'leave'] },
          employee: { capabilities: ['logs'], categories: [] },
          approvalRequired: true,
          tracking: true,
        }),
    );
    const hr = ok(await as('hr').get('/email-studio/access'));
    expect(hr.capabilities).toEqual(expect.arrayContaining(['create', 'edit', 'activate', 'branding']));
    const lib = ok(await as('hr').get('/email-studio/library'));
    expect(new Set(lib.events.map((e: any) => e.category))).toEqual(new Set(['attendance', 'leave']));
    const payroll = (ok(await as('super').get('/email-studio/library')).events as any[]).find((e) => e.category === 'payroll').key;
    expect((await as('hr').get(`/email-studio/templates/system:${payroll}`)).status).toBe(403);
    const mine = ok(
      await as('hr')
        .post('/email-studio/templates')
        .send({
          name: 'HR check-out',
          subject: 'Bye {{employee_first_name}}',
          design: 'vibrant',
          blocks: [{ type: 'heading', text: 'See you tomorrow' }],
          category: 'attendance',
          eventKey: 'attendance.check_out',
        }),
      201,
    );
    expect(mine.scope).toBe('hr');
    const sent = ok(
      await as('hr')
        .put(`/email-studio/templates/${mine.id}`)
        .send({ name: 'HR check-out', subject: 'Bye {{employee_first_name}}', design: 'vibrant', blocks: [{ type: 'heading', text: 'See you tomorrow' }], mode: 'activate' }),
    );
    expect(sent).toMatchObject({ status: 'pending_approval', needsApproval: true });
    expect((await as('hr').put(`/email-studio/templates/${templateId}`).send({ name: 'x', subject: 'x', design: 'vibrant', blocks: [], mode: 'draft' })).status).toBe(403);
    const waiting = ok(await as('super').get('/email-studio/approvals')) as any;
    expect(waiting.map((w: any) => w.id)).toContain(mine.id);
    const done = ok(await as('super').post(`/email-studio/approvals/${mine.id}`).send({ approve: true, note: 'Looks good' }));
    expect(done).toMatchObject({ status: 'active', approvalNote: 'Looks good' });
    // HR may not switch security emails off either, and its switches only cover its own categories.
    expect(
      (
        await as('hr')
          .put('/email-studio/toggles')
          .send({ changes: [{ eventKey: payroll, state: 'off' }] })
      ).status,
    ).toBe(403);
  });

  it('saves branding with an uploaded logo that email clients can load', async () => {
    const up = ok(await as('super').post('/email-studio/assets/logo').attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' }), 201);
    expect(up.url).toMatch(/\/api\/v1\/email-links\/asset\//);
    const fake = await as('super').post('/email-studio/assets/logo').attach('file', Buffer.from('not a png at all'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(400);
    ok(
      await as('super')
        .put('/email-studio/branding')
        .send({ companyName: 'Acme Studio Ltd', tagline: 'People first', primary: '#0f766e', logoAssetId: up.id, footerText: 'Acme Studio, Pune', website: 'https://acme.example' }),
    );
    const b = ok(await as('super').get('/email-studio/branding'));
    expect(b.brand).toMatchObject({ companyName: 'Acme Studio Ltd', logoUrl: up.url });
    const token = String(up.url).split('/').pop();
    const img = await api(app).get(`/email-links/asset/${token}`);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    const art = await api(app).get('/email-links/art/trophy.png');
    expect(art.status).toBe(200);
    // Deleting asks for the password (the test helper confirms it first); a picture used in the branding is refused.
    expect((await api(app, tokens.super, { confirmDelete: false }).delete(`/email-studio/assets/${up.id}`)).body.error?.code).toBe('delete_password_required');
    expect((await as('super').delete(`/email-studio/assets/${up.id}`)).status).toBe(409);
    expect((await as('asha').put('/email-studio/branding').send({ companyName: 'Hacked' })).status).toBe(403);
  });

  it('sends a test with the real result, tracks opens and clicks, and honours unsubscribe', async () => {
    const test = ok(
      await as('super')
        .post(`/email-studio/templates/${templateId}/test`)
        .send({ to: [`qa@${domain}`, `nobody@${domain}`] }),
    );
    expect(test.ids).toHaveLength(2);
    const got = await deliver();
    const qa = got.find((m) => m.to.includes(`qa@${domain}`));
    expect(decoded(qa!.body)).toContain('[Test]');
    expect(decoded(qa!.body)).toContain('Acme Studio Ltd');
    const status = ok(await as('super').get(`/email-studio/messages?ids=${test.ids.join(',')}`)) as any;
    expect(status.find((s: any) => s.to === `qa@${domain}`).status).toBe('sent');
    const bounced = status.find((s: any) => s.to === `nobody@${domain}`);
    expect(bounced.status).toBe('bounced');
    expect(bounced.error).toContain('550');

    // Tracking (switched on above): the check-out email Ravi gets has a pixel and tracked links.
    ok(await punch('ravi', 'in'), 201);
    ok(await punch('ravi', 'out'), 201);
    await run();
    await deliver();
    const [rule] = await messages({ to_email: OPS, studio_event: 'attendance.check_out', subject_membership_id: people.ravi.membershipId });
    expect(rule.track_token).toBeTruthy();
    expect(rule.track_links.length).toBeGreaterThan(0);
    expect((await api(app).get(`/email-links/o/${rule.track_token}.gif`)).status).toBe(200);
    const click = await api(app).get(`/email-links/c/${rule.track_token}/0`);
    expect(click.status).toBe(302);
    const [after] = await messages({ id: rule.id });
    expect(after.open_count).toBe(1);
    expect(after.click_count).toBe(1);

    // Unsubscribe from optional attendance emails: the next one is skipped, with the reason in the log.
    const page = await api(app).get(`/email-links/u/${rule.track_token}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Unsubscribe');
    expect((await api(app).post(`/email-links/u/${rule.track_token}`)).status).toBe(200);
    ok(await punch('ravi', 'in'), 201);
    ok(await punch('ravi', 'out'), 201);
    await run();
    await deliver();
    const skipped = (await messages({ to_email: OPS, studio_event: 'attendance.check_out' })).at(-1)!;
    expect(skipped.status).toBe('skipped');
    expect(skipped.last_error).toContain('unsubscribed');
  });

  it('shows logs and analytics by level, and exports them', async () => {
    const all = ok(await as('super').get('/email-studio/logs?limit=200'));
    expect(all.total).toBeGreaterThanOrEqual(4);
    const a = ok(await as('super').get('/email-studio/analytics'));
    expect(a.totals.sent).toBeGreaterThanOrEqual(3);
    expect(a.totals.bounced).toBeGreaterThanOrEqual(1);
    expect(a.rules.find((r: any) => r.id === ruleId).sent).toBeGreaterThanOrEqual(1);
    const csv = await as('super').get('/email-studio/logs/export.csv');
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Queued at (UTC)');
    const xlsx = await as('super').get('/email-studio/logs/export.xlsx').buffer(true);
    expect(xlsx.status).toBe(200);
    // Asha sees only her own emails.
    const mine = ok(await as('asha').get('/email-studio/mine/history'));
    expect(mine.rows.length).toBeGreaterThan(0);
    expect(mine.rows.every((r: any) => r.to === people.asha.email)).toBe(true);
    const own = ok(await as('asha').get('/email-studio/logs'));
    expect(own.rows.every((r: any) => r.to === people.asha.email)).toBe(true);
    const prefs = ok(
      await as('asha')
        .put('/email-studio/mine/preferences')
        .send({ changes: [{ category: 'learning', subscribed: false }] }),
    );
    expect(prefs.unsubscribed).toContain('learning');
  });

  it('is controlled by the Console: off for a company, ceilings, defaults, reports and audit', async () => {
    const companies = ok(await con().get('/platform/email-studio/companies')) as any;
    expect(companies.find((c: any) => c.id === t.id)).toMatchObject({ on: true });
    const s = ok(await con().get('/platform/email-studio/settings'));
    ok(
      await con()
        .put('/platform/email-studio/settings')
        .send({
          enabled: s.enabled,
          allowTransfer: { hr: false, employee: false },
          ceilings: s.ceilings,
          allowBranding: true,
          allowCustomHtml: false,
          disabledCategories: [],
          disabledEvents: [],
          dailyLimit: 0,
        }),
    );
    forgetRules();
    const hr = ok(await as('hr').get('/email-studio/access'));
    expect(hr.capabilities).toEqual(['logs']);
    expect(ok(await as('super').get('/email-studio/access')).capabilities).not.toContain('html');
    ok(
      await con()
        .put('/platform/email-studio/settings')
        .send({ ...s, updatedAt: undefined, updatedBy: undefined, brand: undefined, allowTransfer: { hr: true, employee: true } }),
    );

    ok(
      await con()
        .put(`/platform/email-studio/companies/${t.id}`)
        .send({ access: 'off', dailyLimit: null, allowTransfer: null, allowBranding: null, allowCustomHtml: null, disabledCategories: null, note: 'Paused' }),
    );
    forgetRules();
    const off = ok(await as('super').get('/email-studio/access'));
    expect(off.available).toBe(false);
    expect(off.reason).toBeTruthy();
    expect((await as('super').get('/email-studio/library')).body.events).toHaveLength(0);
    ok(
      await con()
        .put(`/platform/email-studio/companies/${t.id}`)
        .send({ access: 'inherit', dailyLimit: null, allowTransfer: null, allowBranding: null, allowCustomHtml: null, disabledCategories: null }),
    );
    forgetRules();

    const tpl = ok(await con().get('/platform/email-studio/templates/hr.general'));
    ok(
      await con()
        .put('/platform/email-studio/templates/hr.general')
        .send({ name: tpl.name, subject: 'From SAMPLEDGE: {{notice_title}}', preheader: '', design: 'white_gold', blocks: tpl.blocks, html: null, status: 'active' }),
    );
    const view = ok(await as('super').get('/email-studio/templates/console:' + (await pool.platform((tx) => tx.collection('platform_email_templates').findOne({ event_key: 'hr.general' })))!.id));
    expect(view).toMatchObject({ scope: 'console', design: 'white_gold', isSystem: true });
    const sys = await as('super').delete('/email-studio/templates/' + view.id);
    expect(sys.status).toBe(403);
    expect(sys.body.error?.code).not.toBe('delete_password_required');
    const logs = ok(await con().get(`/platform/email-studio/logs?tenantId=${t.id}`));
    expect(logs.total).toBeGreaterThan(0);
    expect(logs.rows[0].company).toBe(`Tenant ${t.slug}`);
    const audit = ok(await con().get('/platform/email-studio/audit'));
    expect(audit.rows.map((r: any) => r.action)).toEqual(expect.arrayContaining(['email_studio.company_access_saved', 'email_studio.default_template_saved']));
    expect((await as('super').get('/platform/email-studio/settings')).status).toBeGreaterThanOrEqual(401);
  });
});
