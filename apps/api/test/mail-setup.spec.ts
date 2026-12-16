import { createServer, type Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { m0640SmtpOnly } from '../../../packages/db/src/mongo/migrations/0640_smtp_only';
import { OAUTH_ENDPOINTS } from '../src/modules/communication-settings/comm-credentials';
import { encryptField } from '../src/platform/auth/crypto';
import { loadConfig, resetConfigForTests } from '../src/platform/config/config';
import { MailerService } from '../src/platform/notify/mailer.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */

const domain = `mail-setup-${Date.now()}.example`;
const NOTIFY = `notifications@${domain}`;
const NEWS = `newsletters@${domain}`;
const PASS = 'smtp-app-pass';

/** An SMTP server that wants a sign-in (password, or an OAuth access token for XOAUTH2). */
function smtpServer(passwords: Map<string, string>, tokens: Set<string>) {
  const received: { from: string; to: string[]; body: string; user: string | null }[] = [];
  const server = new SMTPServer({
    authMethods: ['PLAIN', 'LOGIN', 'XOAUTH2'],
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _session, cb) {
      if (auth.method === 'XOAUTH2' ? tokens.has(String(auth.accessToken)) : passwords.get(String(auth.username).toLowerCase()) === auth.password) return cb(null, { user: auth.username });
      const err = new Error('5.7.8 Username and Password not accepted') as Error & { responseCode: number };
      err.responseCode = 535;
      return cb(err);
    },
    onData(stream, session, cb) {
      let body = '';
      stream.on('data', (c: Buffer) => (body += c.toString()));
      stream.on('end', () => {
        received.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((r) => r.address), body, user: (session.user as string | undefined) ?? null });
        cb();
      });
    },
  });
  return { server, received };
}

describe('Mail setup: SMTP only, Super Workspace only, one connection per mail category', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const passwords = new Map<string, string>([[NOTIFY, PASS], [NEWS, PASS]]);
  const oauthTokens = new Set<string>();
  const smtp = smtpServer(passwords, oauthTokens);
  let port = 0;
  let oauthServer: Server;
  const tokens: Record<string, string> = {};
  const people: Record<string, { email: string; membershipId: string }> = {};
  const conn: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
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
  const smtpInput = (over: Record<string, unknown> = {}) => ({ name: 'Notifications', email: NOTIFY, displayName: 'Acme HR', provider: 'custom', host: '127.0.0.1', port, security: 'none', username: NOTIFY, password: PASS, ...over });

  beforeAll(async () => {
    await new Promise<void>((resolve) => smtp.server.listen(0, '127.0.0.1', resolve));
    port = (smtp.server.server.address() as { port: number }).port;
    // Google's token endpoint, played by a local server (an SMTP connection signed in with Google before Mail setup).
    oauthServer = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const p = Object.fromEntries(new URLSearchParams(body));
        res.setHeader('content-type', 'application/json');
        if (p.client_secret !== 'google-secret') return res.writeHead(401).end(JSON.stringify({ error: 'invalid_client' }));
        if (p.grant_type === 'refresh_token' && p.refresh_token === 'refresh-1') {
          oauthTokens.add('access-2');
          return res.end(JSON.stringify({ access_token: 'access-2', expires_in: 3600 }));
        }
        return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
      });
    });
    await new Promise<void>((resolve) => oauthServer.listen(0, '127.0.0.1', resolve));
    const oauthPort = (oauthServer.address() as { port: number }).port;
    OAUTH_ENDPOINTS.google = { ...OAUTH_ENDPOINTS.google, token: () => `http://127.0.0.1:${oauthPort}/token`, revoke: null };

    resetConfigForTests();
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    tokens.super = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'HR Central' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    people.emp = await addMember(pool, t, { name: 'Neha Test' });
    tokens.emp = (await login(app, people.emp.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await new Promise<void>((resolve) => smtp.server.close(() => resolve()));
    await new Promise<void>((resolve) => oauthServer.close(() => resolve()));
    resetConfigForTests();
  });

  it('is the Super Workspace’s only: HR and Employee Workspaces are refused', async () => {
    expect(ok(await as('super').get('/communication-settings/smtp'))).toEqual([]);
    for (const who of ['hr', 'emp']) {
      const r = await as(who).get('/communication-settings/smtp');
      expect(r.status).toBe(403);
      if (who === 'hr') expect(r.body.error.code).toBe('super_workspace_only');
      expect((await as(who).post('/communication-settings/smtp').send(smtpInput())).status).toBe(403);
      expect((await as(who).get('/communication-settings/activity')).status).toBe(403);
    }
  });

  it('the mailbox, IMAP and access parts are gone', async () => {
    for (const path of ['/communication-settings/imap', '/communication-settings/accounts', '/communication-settings/overview', '/communication-settings/delegations', '/communication-settings/oauth-apps', '/mail/mailboxes']) {
      expect((await as('super').get(path)).status, path).toBe(404);
    }
    expect((await as('super').post('/communication-settings/wizard').send({})).status).toBe(404);
  });

  it('adds an SMTP connection: tested, password encrypted and never shown, and the first one becomes the company connection', async () => {
    const bad = ok(await as('super').post('/communication-settings/smtp').send(smtpInput({ password: 'wrong-pass' })), 201);
    expect(bad).toMatchObject({ health: 'failed', isDefault: true, lastCheck: { ok: false, code: 'auth' } });
    expect(JSON.stringify(bad)).not.toContain('wrong-pass');
    conn.notify = bad.id;
    const fixed = ok(await as('super').put(`/communication-settings/smtp/${conn.notify}`).send(smtpInput()));
    expect(fixed).toMatchObject({ health: 'ok', isDefault: true, passwordHint: expect.stringMatching(/^••••/) });
    const row = await pool.one('comm_smtp_connections', { id: conn.notify });
    expect(row!.secrets_enc).not.toContain(PASS);
    expect(row).toMatchObject({ owner_group: 'super' });
    expect(JSON.stringify(ok(await as('super').get('/communication-settings/smtp')))).not.toContain(PASS);
    // A real test email.
    const before = smtp.received.length;
    const r = ok(await as('super').post(`/communication-settings/smtp/${conn.notify}/test`).send({ sendTo: 'me@ext.example' }));
    expect(r.ok).toBe(true);
    expect(smtp.received.slice(before).find((m) => m.to.includes('me@ext.example'))).toMatchObject({ from: NOTIFY, user: NOTIFY });
    // The second one is not the company connection unless asked.
    conn.news = ok(await as('super').post('/communication-settings/smtp').send(smtpInput({ name: 'Newsletters', email: NEWS, username: NEWS })), 201).id;
    expect(ok(await as('super').get('/communication-settings/smtp')).find((c: any) => c.id === conn.news)).toMatchObject({ isDefault: false, health: 'ok' });
  });

  it('sends every mail category through the company connection, or through the connection picked for that category', async () => {
    ok(await as('super').put('/communication-settings/sending').send({
      activityMail: { enabled: false, to: '', smtpConnectionId: null, mode: 'instant', everyMinutes: 60, categories: ['attendance'] },
      categoryRoutes: { announcements: conn.news },
    }));
    const news = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'all@ext.example', subject: 'December newsletter', text_body: 'News', template: 'communication.announcement.published' });
    const notice = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'neha@ext.example', subject: 'Leave approved', text_body: 'Approved', template: 'leave.approved' });
    const own = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'manager@ext.example', subject: 'Approved WFH', text_body: 'For the records', template: 'request.confirmation.wfh', sender_membership_id: people.emp!.membershipId });
    const mails = await deliver();
    expect(await pool.one('email_messages', { id: news.id })).toMatchObject({ status: 'sent', sent_via: 'connection', sent_from: NEWS });
    expect(await pool.one('email_messages', { id: notice.id })).toMatchObject({ status: 'sent', sent_via: 'company', sent_from: expect.stringContaining(NOTIFY) });
    expect(await pool.one('email_messages', { id: own.id })).toMatchObject({ status: 'sent', sent_via: 'company' });
    expect(mails.find((m) => m.to.includes('all@ext.example'))).toMatchObject({ from: NEWS, user: NEWS });
    expect(mails.find((m) => m.to.includes('neha@ext.example'))).toMatchObject({ from: NOTIFY });
    const list = ok(await as('super').get('/communication-settings/smtp')) as any[];
    expect(list.find((c) => c.id === conn.news)).toMatchObject({ categories: ['announcements'] });

    // The delivery log shows each email, its category and how it went out.
    const log = ok(await as('super').get('/communication-settings/activity?limit=50'));
    expect(log.queue.find((q: any) => q.id === news.id)).toMatchObject({ status: 'sent', category: 'announcements', via: 'connection', from: NEWS });
    expect(log.queue.find((q: any) => q.id === notice.id)).toMatchObject({ category: 'employee', via: 'company' });
    expect(log.rows.some((r: any) => r.event === 'smtp_created')).toBe(true);
    expect(log.rows.every((r: any) => ['smtp', 'config'].includes(r.kind))).toBe(true);
  });

  it('a switched-off category connection is skipped, and deleting it sends its category back to the company connection', async () => {
    ok(await as('super').post(`/communication-settings/smtp/${conn.news}/status`).send({ status: 'disabled' }));
    const a = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'all2@ext.example', subject: 'Survey', text_body: 'Survey', template: 'survey.launched' });
    await deliver();
    expect(await pool.one('email_messages', { id: a.id })).toMatchObject({ status: 'sent', sent_via: 'company' });
    ok(await as('super').post(`/communication-settings/smtp/${conn.news}/status`).send({ status: 'active' }));
    ok(await as('super').delete(`/communication-settings/smtp/${conn.news}`));
    const view = ok(await as('super').get('/communication-settings/sending'));
    expect(view.categories.find((c: any) => c.key === 'announcements')).toMatchObject({ smtpConnectionId: null, route: `the company connection, Notifications (${NOTIFY})` });
    expect(await pool.count('comm_smtp_connections', { tenant_id: t.id })).toBe(1);
  });

  it('keeps sending through an SMTP connection signed in with Google before Mail setup (short-lived access tokens)', async () => {
    const keys = loadConfig().fieldKeys;
    await pool.insert('comm_oauth_apps', { tenant_id: t.id, provider: 'google', client_id: 'cid.apps.googleusercontent.com', directory: 'organizations', secrets_enc: encryptField(JSON.stringify({ clientSecret: 'google-secret' }), keys) });
    const ops = await pool.insert('comm_smtp_connections', {
      tenant_id: t.id, name: 'Ops (Google)', email: `ops@${domain}`, display_name: 'Ops', provider: 'google', host: '127.0.0.1', port, security: 'none', auth_method: 'oauth2', oauth_provider: 'google',
      username: `ops@${domain}`, secrets_enc: encryptField(JSON.stringify({ refreshToken: 'refresh-1' }), keys), reply_to: '', owner_group: 'super', status: 'active', health: 'ok', is_default: false,
    });
    ok(await as('super').put('/communication-settings/sending').send({
      activityMail: { enabled: false, to: '', smtpConnectionId: null, mode: 'instant', everyMinutes: 60, categories: ['attendance'] },
      categoryRoutes: { payroll: ops.id },
    }));
    const slip = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'neha@ext.example', subject: 'Your payslip', text_body: 'Payslip', template: 'payslip.published' });
    const mails = await deliver();
    expect(await pool.one('email_messages', { id: slip.id })).toMatchObject({ status: 'sent', sent_via: 'connection', sent_from: `ops@${domain}` });
    expect(mails.find((m) => m.to.includes('neha@ext.example') && m.body.includes('Payslip'))).toMatchObject({ from: `ops@${domain}`, user: `ops@${domain}` });
  });

  it('migration 0640 switches off IMAP and personal mailboxes, keeps shared SMTP, and picks a company connection when there is only one', async () => {
    const t2 = await createTenant(pool);
    const m = await addMember(pool, t2, { name: 'Old Mailbox' });
    const sealed = encryptField(JSON.stringify({ password: 'x' }), loadConfig().fieldKeys);
    const base = { tenant_id: t2.id, provider: 'custom', host: 'smtp.acme.example', port: 587, security: 'starttls', auth_method: 'password', username: 'u', secrets_enc: sealed, reply_to: '', health: 'ok', is_default: false, status: 'active' };
    const shared = await pool.insert('comm_smtp_connections', { ...base, name: 'Company', email: 'hr@acme.example', display_name: '', owner_group: 'central' });
    const personal = await pool.insert('comm_smtp_connections', { ...base, name: 'Old (work email)', email: 'old@acme.example', display_name: '', owner_group: 'central' });
    const imap = await pool.insert('comm_imap_connections', { tenant_id: t2.id, name: 'Inbox', email: 'hr@acme.example', provider: 'custom', host: 'imap.acme.example', port: 993, security: 'tls', auth_method: 'password', username: 'u', secrets_enc: sealed, owner_group: 'super', status: 'active', health: 'ok' });
    await pool.insert('comm_accounts', { tenant_id: t2.id, name: 'Company', email: 'hr@acme.example', display_name: '', provider: 'custom', sharing: 'shared', owner_group: 'super', status: 'active', smtp_connection_id: shared.id, imap_connection_id: imap.id });
    const own = await pool.insert('comm_accounts', { tenant_id: t2.id, name: 'Old', email: 'old@acme.example', display_name: '', provider: 'custom', sharing: 'private', owner_group: 'central', status: 'active', smtp_connection_id: personal.id, imap_connection_id: null });
    await pool.insert('comm_access', { tenant_id: t2.id, account_id: own.id, membership_id: m.membershipId, permissions: ['send'], read_only: false, is_default_sender: true, status: 'active' });

    const db = (await pool.database()) as never;
    await m0640SmtpOnly.up!(db);
    await m0640SmtpOnly.up!(db);
    expect(await pool.one('comm_imap_connections', { id: imap.id })).toMatchObject({ status: 'disabled' });
    expect(await pool.one('comm_accounts', { id: own.id })).toMatchObject({ status: 'disabled' });
    expect(await pool.one('comm_smtp_connections', { id: personal.id })).toMatchObject({ status: 'disabled', owner_group: 'super' });
    expect(await pool.one('comm_smtp_connections', { id: shared.id })).toMatchObject({ status: 'active', is_default: true, owner_group: 'super' });
    expect(await pool.one('comm_access', { tenant_id: t2.id, account_id: own.id })).toMatchObject({ status: 'revoked' });
    // Nothing was deleted.
    expect(await pool.count('comm_smtp_connections', { tenant_id: t2.id })).toBe(2);
    expect(await pool.count('comm_accounts', { tenant_id: t2.id })).toBe(2);
  });
});
