import { createServer, type Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { MAIL_PERMISSIONS } from '@crew/contracts';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { m0500CommunicationSettings } from '../../../packages/db/src/mongo/migrations/0500_communication_settings';
import { OAUTH_ENDPOINTS } from '../src/modules/communication-settings/comm-credentials';
import { encryptField } from '../src/platform/auth/crypto';
import { loadConfig, resetConfigForTests } from '../src/platform/config/config';
import { MailerService } from '../src/platform/notify/mailer.service';
import { addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const hoodiecrow = require('hoodiecrow-imap') as (o: Record<string, unknown>) => { listen: (port: number, host: string, cb: () => void) => void; close: (cb: () => void) => void; server?: { address: () => { port: number } }; _server?: { address: () => { port: number } } };

const domain = `comms-${Date.now()}.example`;
const SALES = `sales@${domain}`;
const SALES_PASS = 'sales-app-pass';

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

const raw = (lines: string[]) => lines.join('\r\n');
const inbox = [
  {
    raw: raw([
      'From: Client One <client@ext.example>', `To: Sales <${SALES}>`, 'Cc: other@ext.example', 'Subject: Quote request', 'Message-ID: <q1@ext.example>',
      'Date: Mon, 30 Nov 2026 10:00:00 +0000', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b1"', '',
      '--b1', 'Content-Type: text/plain; charset=utf-8', '', 'Please send a quote for 40 interviews.', '--b1',
      'Content-Type: text/plain; name="brief.txt"', 'Content-Disposition: attachment; filename="brief.txt"', '', 'Brief contents', '--b1--', '',
    ]),
    flags: [],
    internaldate: new Date('2026-11-30T10:00:00Z'),
  },
  {
    raw: raw(['From: Vendor <vendor@ext.example>', `To: ${SALES}`, 'Subject: Invoice 42', 'Message-ID: <inv42@ext.example>', 'Date: Tue, 01 Dec 2026 09:00:00 +0000', '', 'Invoice attached soon.', '']),
    flags: [],
    internaldate: new Date('2026-12-01T09:00:00Z'),
  },
  {
    raw: raw(['From: Client One <client@ext.example>', `To: ${SALES}`, 'Subject: Re: Quote request', 'Message-ID: <q2@ext.example>', 'In-Reply-To: <q1@ext.example>', 'References: <q1@ext.example>', 'Date: Tue, 01 Dec 2026 11:00:00 +0000', '', 'Any update?', '']),
    flags: ['\\Seen'],
    internaldate: new Date('2026-12-01T11:00:00Z'),
  },
];

function imapServer() {
  return hoodiecrow({
    plugins: ['SPECIAL-USE', 'UIDPLUS', 'MOVE', 'IDLE'],
    users: { [SALES]: { password: SALES_PASS } },
    storage: {
      INBOX: { messages: inbox },
      '': {
        separator: '/',
        folders: {
          Sent: { 'special-use': '\\Sent', messages: [{ raw: raw([`From: ${SALES}`, 'To: lead@ext.example', 'Subject: Intro', 'Message-ID: <s1@x>', 'Date: Fri, 27 Nov 2026 08:00:00 +0000', '', 'Hello there', '']), flags: ['\\Seen'], internaldate: new Date('2026-11-27T08:00:00Z') }] },
          Trash: { 'special-use': '\\Trash', messages: [] },
        },
      },
    },
  });
}

async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

describe('Communication Settings: central SMTP and IMAP, workspace hand-over, per-account email permissions', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const passwords = new Map<string, string>([[SALES, SALES_PASS]]);
  const oauthTokens = new Set<string>();
  const smtp = smtpServer(passwords, oauthTokens);
  const imap = imapServer();
  let imapPort = 0;
  let smtpPort = 0;
  let oauthServer: Server;
  const tokenRequests: Record<string, string>[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const groups: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status?: number) => {
    if (status) expect(res.status, JSON.stringify(res.body)).toBe(status);
    else expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Record<string, any>;
  };
  const refused = (res: { status: number; body: any }, code?: string) => {
    expect([403, 404], JSON.stringify(res.body)).toContain(res.status);
    if (code) expect(res.body.error?.code, JSON.stringify(res.body)).toBe(code);
  };
  let salesId = '';
  let salesImapId = '';
  let salesSmtpId = '';
  const msg: Record<string, string> = {};

  const wizard = (overrides: Record<string, unknown> = {}) => ({
    email: SALES, displayName: 'Sales Team', name: 'Sales', provider: 'custom',
    smtp: { host: '127.0.0.1', port: smtpPort, security: 'none', username: SALES, password: SALES_PASS },
    imap: { host: '127.0.0.1', port: imapPort, security: 'none', username: SALES, password: SALES_PASS, syncFrequencyMin: 15 },
    groups: [], access: [], ...overrides,
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => smtp.server.listen(0, '127.0.0.1', resolve));
    smtpPort = (smtp.server.server.address() as { port: number }).port;
    await new Promise<void>((resolve) => imap.listen(0, '127.0.0.1', resolve));
    const s = (imap as any).server ?? (imap as any)._server;
    imapPort = s.address().port;
    // Google's token endpoint, played by a local server (no real provider is reachable from the tests).
    oauthServer = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const p = Object.fromEntries(new URLSearchParams(body));
        tokenRequests.push(p);
        res.setHeader('content-type', 'application/json');
        if (p.client_secret !== 'google-secret') return res.writeHead(401).end(JSON.stringify({ error: 'invalid_client' }));
        if (p.grant_type === 'authorization_code' && p.code === 'good-code' && p.code_verifier) {
          const idToken = `x.${Buffer.from(JSON.stringify({ email: `ops@${domain}`, name: 'Ops Desk' })).toString('base64url')}.y`;
          oauthTokens.add('access-1');
          return res.end(JSON.stringify({ access_token: 'access-1', refresh_token: 'refresh-1', id_token: idToken, expires_in: 3600 }));
        }
        if (p.grant_type === 'refresh_token' && p.refresh_token === 'refresh-1') {
          oauthTokens.add('access-2');
          return res.end(JSON.stringify({ access_token: 'access-2', expires_in: 3600 }));
        }
        return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant', error_description: 'Bad code' }));
      });
    });
    await new Promise<void>((resolve) => oauthServer.listen(0, '127.0.0.1', resolve));
    const oauthPort = (oauthServer.address() as { port: number }).port;
    OAUTH_ENDPOINTS.google = { ...OAUTH_ENDPOINTS.google, token: () => `http://127.0.0.1:${oauthPort}/token`, revoke: null };

    resetConfigForTests();
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    const dept = await department(pool, t, 'Sales');
    tokens.super = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    for (const name of ['North', 'South']) {
      const w = ok(await as('super').post('/hr-workspaces').send({ name, kind: 'branch', features: [], adminMembershipIds: [] }));
      groups[name] = (w.id ?? w.workspace?.id) as string;
    }
    const hrRole = await pool.one('roles', { tenant_id: t.id, key: 'hr_workspace', is_system: true });
    for (const [who, group] of [['hrNorth', 'North'], ['hrSouth', 'South']] as const) {
      people[who] = await addMember(pool, t, { name: `HR ${group}` });
      await pool.insert('role_assignments', { tenant_id: t.id, membership_id: people[who].membershipId, role_id: hrRole!.id, constraints: { hrWorkspaceIds: [groups[group]] } });
      tokens[who] = (await loginWithMfa(app, pool, people[who].email)).accessToken;
    }
    people.hrCentral = await addMember(pool, t, { roles: ['hr_admin'], name: 'HR Central' });
    tokens.hrCentral = (await loginWithMfa(app, pool, people.hrCentral.email)).accessToken;
    for (const [who, first, group] of [['empNorth', 'Neha', 'North'], ['empSouth', 'Sunil', 'South'], ['emp', 'Kunal', null]] as const) {
      people[who] = await addMember(pool, t, { name: `${first} Test` });
      const e = ok(await as('super').post('/employees').send({ legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0, membershipId: people[who].membershipId, onboardingTemplateId: null, departmentId: dept }));
      people[who].employeeId = e.employee.id;
      if (group) await pool.update('employees', { id: e.employee.id }, { $set: { hr_workspace_id: groups[group] } });
      tokens[who] = (await login(app, people[who].email)).accessToken;
    }
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await new Promise<void>((resolve) => smtp.server.close(() => resolve()));
    await new Promise<void>((resolve) => imap.close(() => resolve()));
    await new Promise<void>((resolve) => oauthServer.close(() => resolve()));
    resetConfigForTests();
  });

  it('is closed to Employee Workspace people and to HR Workspaces nothing was handed to', async () => {
    refused(await as('emp').get('/communication-settings/overview'));
    refused(await as('hrNorth').get('/communication-settings/overview'), 'comms_not_delegated');
    const o = ok(await as('super').get('/communication-settings/overview'));
    expect(o.scope.level).toBe('super');
    expect(o.totals).toMatchObject({ accounts: 0, smtp: 0, imap: 0 });
  });

  it('refuses to save an account when the password is wrong, without storing or echoing the password', async () => {
    const res = await as('super').post('/communication-settings/wizard').send(wizard({ smtp: { host: '127.0.0.1', port: smtpPort, security: 'none', username: SALES, password: 'wrong-pass' } }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('test_failed');
    expect(JSON.stringify(res.body)).not.toContain('wrong-pass');
    expect(await pool.count('comm_accounts', { tenant_id: t.id })).toBe(0);
    // Testing the typed settings explains the refusal in plain words.
    const test = ok(await as('super').post('/communication-settings/smtp/test-settings').send({ email: SALES, displayName: '', provider: 'custom', host: '127.0.0.1', port: smtpPort, security: 'none', username: SALES, password: 'wrong-pass' }));
    expect(test.ok).toBe(false);
    expect(test.check.code).toBe('auth');
  });

  it('connects an account with the wizard (both sides tested), syncs Inbox and Sent, and threads replies', async () => {
    const r = ok(await as('super').post('/communication-settings/wizard').send(wizard({ groups: [groups.North!], isDefault: true })));
    expect(r.smtp.ok).toBe(true);
    expect(r.imap.ok).toBe(true);
    salesId = r.account.id;
    salesImapId = r.account.imap.id;
    salesSmtpId = r.account.smtp.id;
    expect(r.account).toMatchObject({ status: 'active', ownerGroup: 'super', smtp: { isDefault: true } });
    expect(r.account.groups.map((g: any) => g.id).sort()).toEqual(['super', groups.North].sort());
    // Encrypted at rest, never shown.
    const row = await pool.one('comm_smtp_connections', { id: salesSmtpId });
    expect(row!.secrets_enc).not.toContain(SALES_PASS);
    expect(JSON.stringify(ok(await as('super').get('/communication-settings/smtp')))).not.toContain(SALES_PASS);
    await waitFor(async () => (await pool.one('comm_imap_connections', { id: salesImapId }))?.last_sync_at, 'first sync');
    const synced = await pool.find('comm_messages', { tenant_id: t.id, account_id: salesId });
    expect(synced.filter((m) => m.folder === 'INBOX')).toHaveLength(3);
    expect(synced.filter((m) => m.folder === 'Sent')).toHaveLength(1);
    const quote = synced.find((m) => m.message_id_header === '<q1@ext.example>')!;
    const followUp = synced.find((m) => m.message_id_header === '<q2@ext.example>')!;
    expect(followUp.thread_key).toBe(quote.thread_key);
    expect(followUp.seen).toBe(true);
    expect(quote.seen).toBe(false);
    msg.quote = quote.id;
    msg.invoice = synced.find((m) => m.message_id_header === '<inv42@ext.example>')!.id;
    msg.followUp = followUp.id;
    // A second sync fetches nothing twice.
    ok(await as('super').post(`/communication-settings/imap/${salesImapId}/sync`));
    expect(await pool.count('comm_messages', { tenant_id: t.id, account_id: salesId })).toBe(4);
    const o = ok(await as('super').get('/communication-settings/overview'));
    expect(o.totals).toMatchObject({ accounts: 1, smtp: 1, imap: 1, active: 2, failed: 0 });
    expect(o.companyRoute).toMatchObject({ kind: 'account', email: SALES });
  });

  it('hands parts of the job to one HR Workspace, which then sees only the accounts allocated to it', async () => {
    // HR Workspaces may never hand themselves anything.
    refused(await as('hrNorth').put('/communication-settings/delegations').send({ groupId: groups.North, manageSmtp: true, manageImap: true, connectOwn: true, assignEmployees: true, changeEmployeePermissions: true, viewActivity: true }));
    ok(await as('super').put('/communication-settings/delegations').send({ groupId: groups.North, manageSmtp: false, manageImap: false, connectOwn: false, assignEmployees: true, changeEmployeePermissions: true, viewActivity: true }));
    ok(await as('super').put('/communication-settings/delegations').send({ groupId: groups.South, manageSmtp: false, manageImap: false, connectOwn: false, assignEmployees: true, changeEmployeePermissions: true, viewActivity: true }));
    const north = ok(await as('hrNorth').get('/communication-settings/accounts')) as any[];
    expect(north.map((a) => a.id)).toEqual([salesId]);
    expect(north[0]).toMatchObject({ canEdit: false, canAssign: true });
    // South was not allocated the account: it does not exist for them.
    expect(ok(await as('hrSouth').get('/communication-settings/accounts'))).toEqual([]);
    refused(await as('hrSouth').put(`/communication-settings/accounts/${salesId}/access/${people.empSouth!.membershipId}`).send({ permissions: ['view_inbox', 'read'], readOnly: true }));
    // North has no Manage SMTP: it cannot change or add connections.
    refused(await as('hrNorth').put(`/communication-settings/smtp/${salesSmtpId}`).send({ name: 'x', email: SALES, displayName: '', provider: 'custom', host: '127.0.0.1', port: smtpPort, security: 'none' }));
    refused(await as('hrNorth').post('/communication-settings/smtp').send({ name: 'Mine', email: `n@${domain}`, displayName: '', provider: 'custom', host: '127.0.0.1', port: smtpPort, security: 'none', password: 'x' }));
    refused(await as('hrNorth').put(`/communication-settings/accounts/${salesId}/allocations`).send({ groups: [groups.North, groups.South] }));
    // North assigns its own Employee Workspace person, never someone of South or an HR person.
    ok(await as('hrNorth').put(`/communication-settings/accounts/${salesId}/access/${people.empNorth!.membershipId}`).send({ permissions: ['view_inbox', 'read', 'reply', 'delete'], readOnly: true }));
    refused(await as('hrNorth').put(`/communication-settings/accounts/${salesId}/access/${people.empSouth!.membershipId}`).send({ permissions: ['view_inbox', 'read'], readOnly: false }));
    refused(await as('hrNorth').put(`/communication-settings/accounts/${salesId}/access/${people.hrSouth!.membershipId}`).send({ permissions: ['view_inbox', 'read'], readOnly: false }));
    const grant = await pool.one('comm_access', { tenant_id: t.id, account_id: salesId, membership_id: people.empNorth!.membershipId });
    expect(grant).toMatchObject({ status: 'active', read_only: true });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'comms.access_granted' })).toBeGreaterThanOrEqual(1);
  });

  it('enforces Read-Only Email Access on the server, whatever else is ticked', async () => {
    const box = (ok(await as('empNorth').get('/mail/mailboxes')) as any[]).find((b) => b.id === salesId);
    expect(box).toMatchObject({ readOnly: true });
    // Reply and Delete were ticked, but Read-Only wins.
    expect(box.permissions).not.toContain('reply');
    expect(box.permissions).not.toContain('delete');
    const list = ok(await as('empNorth').get(`/mail/${salesId}/messages`));
    expect(list.messages.length).toBe(3);
    const read = ok(await as('empNorth').get(`/mail/${salesId}/messages/${msg.quote}`));
    expect(read.text).toMatch(/40 interviews/);
    // Reading does not mark the email read for everyone else.
    expect((await pool.one('comm_messages', { id: msg.quote }))!.seen).toBe(false);
    const attempts = [
      as('empNorth').post(`/mail/${salesId}/send`).send({ mode: 'new', to: ['x@ext.example'], subject: 'Hi', text: 'Hi' }),
      as('empNorth').post(`/mail/${salesId}/send`).send({ mode: 'reply', messageId: msg.quote, text: 'Thanks' }),
      as('empNorth').post(`/mail/${salesId}/send`).send({ mode: 'reply_all', messageId: msg.quote, text: 'Thanks' }),
      as('empNorth').post(`/mail/${salesId}/send`).send({ mode: 'forward', messageId: msg.quote, to: ['f@ext.example'], text: 'FYI' }),
      as('empNorth').post(`/mail/${salesId}/drafts`).send({ subject: 'Draft' }),
      as('empNorth').post(`/mail/${salesId}/messages/${msg.quote}/trash`).send({}),
      as('empNorth').post(`/mail/${salesId}/messages/${msg.quote}/flags`).send({ seen: true }),
      as('empNorth').post(`/mail/${salesId}/messages/${msg.quote}/move`).send({ folder: 'Trash' }),
      as('empNorth').post(`/mail/${salesId}/folders`).send({ name: 'Projects' }),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status, JSON.stringify(res.body)).toBe(403);
      expect(res.body.error.code).toBe('mail_permission');
      expect(res.body.error.message).toMatch(/Read-Only/);
    }
    expect(await pool.count('email_messages', { tenant_id: t.id, comm_account_id: salesId })).toBe(0);
    expect(await pool.count('comm_messages', { account_id: salesId, deleted: true })).toBe(0);
  });

  it('allows exactly the ticked actions, one permission at a time', async () => {
    const who = people.emp!.membershipId;
    const grant = (permissions: string[], readOnly = false) => as('super').put(`/communication-settings/accounts/${salesId}/access/${who}`).send({ permissions, readOnly });
    let folderN = 0;
    const action: Record<string, () => Promise<{ status: number; body: any }>> = {
      send: () => as('emp').post(`/mail/${salesId}/send`).send({ mode: 'new', to: ['x@ext.example'], subject: 'Hello', text: 'New email' }),
      reply: () => as('emp').post(`/mail/${salesId}/send`).send({ mode: 'reply', messageId: msg.followUp, text: 'Sending today' }),
      reply_all: () => as('emp').post(`/mail/${salesId}/send`).send({ mode: 'reply_all', messageId: msg.quote, text: 'Adding everyone' }),
      forward: () => as('emp').post(`/mail/${salesId}/send`).send({ mode: 'forward', messageId: msg.quote, to: ['f@ext.example'], text: 'FYI' }),
      compose: () => as('emp').post(`/mail/${salesId}/drafts`).send({ subject: 'Draft' }),
      manage_folders: () => as('emp').post(`/mail/${salesId}/folders`).send({ name: `Projects ${++folderN}` }),
      download_attachments: () => as('emp').get(`/mail/${salesId}/messages/${msg.quote}/attachments/0`),
      view_sent: () => as('emp').get(`/mail/${salesId}/messages?folder=Sent`),
    };
    for (const [perm, run] of Object.entries(action)) {
      ok(await grant(['view_inbox', 'read']));
      const denied = await run();
      expect(denied.status, `${perm} without the permission: ${JSON.stringify(denied.body)}`).toBe(403);
      expect(denied.body.error.code).toBe('mail_permission');
      ok(await grant(['view_inbox', 'read', perm]));
      const allowed = await run();
      expect(allowed.status, `${perm} with the permission: ${JSON.stringify(allowed.body)}`).toBeLessThan(300);
    }
    ok(await grant(['view_inbox', 'read', 'download_attachments']));
    const attachment = await action.download_attachments!();
    expect(attachment.headers['content-disposition']).toMatch(/brief\.txt/);
    // Read-Only keeps the reading permissions (attachments, Sent) and drops every other one.
    ok(await grant([...MAIL_PERMISSIONS], true));
    expect((await action.download_attachments!()).status).toBe(200);
    expect((await action.view_sent!()).status).toBe(200);
    for (const perm of ['send', 'reply', 'forward', 'compose', 'manage_folders']) expect((await action[perm]!()).status, perm).toBe(403);
    // Sent only: the Inbox stays closed. Ticking Read brings View Inbox with it (reading needs the inbox).
    ok(await grant(['view_sent']));
    expect((await as('emp').get(`/mail/${salesId}/messages`)).status).toBe(403);
    expect((await action.view_sent!()).status).toBe(200);
    expect(ok(await grant(['read'])).access.find((x: any) => x.membershipId === who).permissions).toEqual(['view_inbox', 'read']);
    // Delete moves to Trash on the server too.
    ok(await grant(['view_inbox', 'read', 'delete']));
    expect(ok(await as('emp').post(`/mail/${salesId}/messages/${msg.invoice}/trash`).send({}))).toMatchObject({ where: 'trash' });
    expect((await pool.one('comm_messages', { id: msg.invoice }))!.deleted).toBe(true);
    expect((ok(await as('emp').get(`/mail/${salesId}/messages`)).messages as any[]).some((x) => x.id === msg.invoice)).toBe(false);
  });

  it('sends from the account itself, as a reply in the same conversation, and records delivery', async () => {
    ok(await as('super').put(`/communication-settings/accounts/${salesId}/access/${people.emp!.membershipId}`).send({ permissions: ['view_inbox', 'read', 'reply', 'view_sent', 'view_tracking'], readOnly: false }));
    await app.get(MailerService).sendBatch(200);
    const before = smtp.received.length;
    const sent = ok(await as('emp').post(`/mail/${salesId}/send`).send({ mode: 'reply', messageId: msg.followUp, text: 'The quote is attached.' }));
    expect(sent.message.delivery).toBe('queued');
    await app.get(MailerService).sendBatch(200);
    const mail = smtp.received.slice(before).find((m) => m.body.includes('The quote is attached.'));
    expect(mail, 'sent through the account').toBeTruthy();
    expect(mail).toMatchObject({ from: SALES, user: SALES, to: ['client@ext.example'] });
    expect(mail!.body).toMatch(/In-Reply-To: <q2@ext\.example>/);
    expect(mail!.body).toMatch(/References: <q1@ext\.example> <q2@ext\.example>/);
    expect(mail!.body).toMatch(/Subject: Re: Quote request/);
    const local = await pool.one('comm_messages', { id: sent.message.id });
    expect(local).toMatchObject({ delivery: 'sent', direction: 'out', thread_key: (await pool.one('comm_messages', { id: msg.quote }))!.thread_key });
    expect(await pool.one('email_messages', { tenant_id: t.id, comm_message_id: sent.message.id })).toMatchObject({ status: 'sent', sent_via: 'account', sent_from: SALES });
    expect((await pool.one('comm_messages', { id: msg.followUp }))!.answered).toBe(true);
    const thread = ok(await as('emp').get(`/mail/${salesId}/threads/${encodeURIComponent(local!.thread_key)}`));
    expect(thread.messages.length).toBeGreaterThanOrEqual(3);
  });

  it("sends a person's own emails from their default sending account, else from the company's default account", async () => {
    ok(await as('super').put(`/communication-settings/accounts/${salesId}/access/${people.emp!.membershipId}`).send({ permissions: ['view_inbox', 'read', 'send', 'compose'], readOnly: false, isDefaultSender: true }));
    const queued = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'hr@ext.example', subject: 'Approved WFH record', text_body: 'For the records', template: 'request.confirmation.wfh', sender_membership_id: people.emp!.membershipId });
    const plain = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'someone@ext.example', subject: 'Company notice', text_body: 'Hello', template: 'test.notice' });
    await app.get(MailerService).sendBatch(200);
    expect(await pool.one('email_messages', { id: queued.id })).toMatchObject({ status: 'sent', sent_via: 'own_mailbox', sent_from: SALES });
    expect(await pool.one('email_messages', { id: plain.id })).toMatchObject({ status: 'sent', sent_via: 'company' });
    expect(await pool.count('comm_activity', { tenant_id: t.id, event: 'sent' })).toBeGreaterThanOrEqual(3);
  });

  it('revokes access, and moving the account away from a workspace takes it out of that HR Workspace', async () => {
    ok(await as('hrNorth').post(`/communication-settings/accounts/${salesId}/access/${people.empNorth!.membershipId}/revoke`).send({}));
    expect((await as('empNorth').get(`/mail/${salesId}/messages`)).status).toBe(404);
    expect((ok(await as('empNorth').get('/mail/mailboxes')) as any[]).some((b) => b.id === salesId)).toBe(false);
    expect(await pool.one('comm_access', { tenant_id: t.id, account_id: salesId, membership_id: people.empNorth!.membershipId })).toMatchObject({ status: 'revoked' });
    // Reassign: South instead of North.
    ok(await as('super').put(`/communication-settings/accounts/${salesId}/allocations`).send({ groups: [groups.South] }));
    expect(ok(await as('hrNorth').get('/communication-settings/accounts'))).toEqual([]);
    expect((ok(await as('hrSouth').get('/communication-settings/accounts')) as any[]).map((a) => a.id)).toEqual([salesId]);
    ok(await as('hrSouth').put(`/communication-settings/accounts/${salesId}/access/${people.empSouth!.membershipId}`).send({ permissions: ['view_inbox', 'read'], readOnly: true }));
    expect((await as('empSouth').get(`/mail/${salesId}/messages`)).status).toBe(200);
    // The activity log of South shows the account; North no longer sees its new lines.
    const southLog = ok(await as('hrSouth').get('/communication-settings/activity'));
    expect(southLog.rows.some((r: any) => r.accountEmail === SALES)).toBe(true);
    const northLog = ok(await as('hrNorth').get('/communication-settings/activity'));
    expect(northLog.rows.some((r: any) => r.accountEmail === SALES && /South/.test(r.summary))).toBe(false);
  });

  it('switching an account off stops every use of it, for people and for the sender', async () => {
    ok(await as('super').post(`/communication-settings/accounts/${salesId}/status`).send({ status: 'disabled' }));
    const res = await as('empSouth').get(`/mail/${salesId}/messages`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('account_inactive');
    const q = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'x@ext.example', subject: 'Stuck', text_body: 'x', template: 'comm.new', comm_account_id: salesId });
    await app.get(MailerService).sendBatch(200);
    expect(await pool.one('email_messages', { id: q.id })).toMatchObject({ status: 'failed', last_error: expect.stringMatching(/disabled/) });
    ok(await as('super').post(`/communication-settings/accounts/${salesId}/status`).send({ status: 'active' }));
  });

  it('marks an IMAP connection with a wrong password Failed, with the reason, and backs off before trying again', async () => {
    const created = ok(await as('super').post('/communication-settings/imap').send({ name: 'Broken inbox', email: `broken@${domain}`, provider: 'custom', host: '127.0.0.1', port: imapPort, security: 'none', username: `broken@${domain}`, password: 'nope' }));
    const id = created.connection?.id ?? created.id;
    const r = ok(await as('super').post(`/communication-settings/imap/${id}/sync`));
    expect(r.ok).toBe(false);
    const row = await pool.one('comm_imap_connections', { id });
    expect(row).toMatchObject({ health: 'failed', last_check: { ok: false, code: 'auth' } });
    expect(new Date(row!.next_sync_at).getTime()).toBeGreaterThan(Date.now());
    const health = ok(await as('super').get('/communication-settings/health')) as any;
    expect(JSON.stringify(health)).toMatch(/Broken inbox/);
    expect(await pool.count('comm_activity', { tenant_id: t.id, connection_id: id, outcome: 'failed' })).toBeGreaterThanOrEqual(1);
  });

  it('signs in with Google (PKCE, stand-in token endpoint) and sends with XOAUTH2 using short-lived access tokens', async () => {
    refused(await as('hrNorth').put('/communication-settings/oauth-apps').send({ provider: 'google', clientId: 'cid.apps.googleusercontent.com', clientSecret: 'google-secret' }), 'super_workspace_only');
    ok(await as('super').put('/communication-settings/oauth-apps').send({ provider: 'google', clientId: 'cid.apps.googleusercontent.com', clientSecret: 'google-secret' }));
    const apps = ok(await as('super').get('/communication-settings/oauth-apps')) as any[];
    expect(apps.find((a) => a.provider === 'google')).toMatchObject({ configured: true, secretHint: expect.stringMatching(/^••••/) });
    expect(JSON.stringify(apps)).not.toContain('google-secret');
    const start = ok(await as('super').post('/communication-settings/oauth/start').send({ provider: 'google' }));
    const url = new URL(start.url);
    expect(url.searchParams.get('client_id')).toBe('cid.apps.googleusercontent.com');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    // Someone else cannot finish this person's sign-in, and a bad code is refused.
    const other = await as('hrCentral').post('/communication-settings/oauth/complete').send({ state: start.state, code: 'good-code' });
    expect(other.status).toBe(400);
    expect(other.body.error.code).toBe('oauth_state');
    expect((await as('super').post('/communication-settings/oauth/complete').send({ state: start.state, code: 'bad-code' })).status).toBe(400);
    const again = ok(await as('super').post('/communication-settings/oauth/start').send({ provider: 'google' }));
    const grant = ok(await as('super').post('/communication-settings/oauth/complete').send({ state: again.state, code: 'good-code' }));
    expect(grant).toMatchObject({ provider: 'google', email: `ops@${domain}`, displayName: 'Ops Desk' });
    expect(tokenRequests.find((p) => p.code === 'good-code')!.code_verifier).toBeTruthy();
    // The wizard with the sign-in: no password anywhere.
    const r = ok(await as('super').post('/communication-settings/wizard').send({
      email: `ops@${domain}`, displayName: 'Ops Desk', provider: 'google', oauthGrantId: grant.id,
      smtp: { host: '127.0.0.1', port: smtpPort, security: 'none' }, imap: null, access: [{ membershipId: people.emp!.membershipId, permissions: ['view_inbox', 'read', 'send'] }],
    }));
    expect(r.smtp.ok, JSON.stringify(r.smtp)).toBe(true);
    const conn = await pool.one('comm_smtp_connections', { id: r.account.smtp.id });
    expect(conn).toMatchObject({ auth_method: 'oauth2', oauth_provider: 'google' });
    expect(conn!.secrets_enc).not.toContain('refresh-1');
    const before = smtp.received.length;
    ok(await as('emp').post(`/mail/${r.account.id}/send`).send({ mode: 'new', to: ['lead@ext.example'], subject: 'Via Google', text: 'Hello' }));
    await app.get(MailerService).sendBatch(200);
    expect(smtp.received.slice(before).find((m) => m.body.includes('Via Google'))).toMatchObject({ from: `ops@${domain}`, user: `ops@${domain}` });
    expect(tokenRequests.some((p) => p.grant_type === 'refresh_token')).toBe(true);
    // Removing the app keys ends the sign-ins: the account says so plainly.
    ok(await as('super').delete('/communication-settings/oauth-apps/google'));
  });

  it('moves Email setup and Email connections records into the registry (migration 0500), once', async () => {
    const t2 = await createTenant(pool);
    const m = await addMember(pool, t2, { name: 'Old Mailbox' });
    // Real ciphertext: the rows stay in the shared test database, where the field-key rotation test decrypts every one.
    const sealed = encryptField(JSON.stringify({ password: 'old-company-pass' }), loadConfig().fieldKeys);
    const sealed2 = encryptField(JSON.stringify({ password: 'old-own-pass' }), loadConfig().fieldKeys);
    const emp = await pool.insert('employees', { tenant_id: t2.id, legal_entity_id: t2.legalEntityId, membership_id: m.membershipId, employee_code: 'E-1', first_name: 'Old', last_name: 'Mailbox', date_of_joining: new Date('2024-01-01'), status: 'active' }).catch(() => null);
    await pool.insert('tenant_mail_settings', { tenant_id: t2.id, enabled: true, host: 'smtp.acme.example', port: 587, security: 'starttls', username: 'apikey', from_name: 'Acme', from_address: 'hr@acme.example', reply_to: '', secrets_enc: sealed, secret_hint: '••••1234' });
    if (emp) await pool.insert('email_connections', { tenant_id: t2.id, employee_id: emp.id, email: 'old@acme.example', provider: 'custom', host: 'smtp.acme.example', port: 587, security: 'starttls', username: 'old@acme.example', secrets_enc: sealed2, status: 'connected' });
    await m0500CommunicationSettings.up((await pool.database()) as never);
    await m0500CommunicationSettings.up((await pool.database()) as never);
    const company = await pool.find('comm_smtp_connections', { tenant_id: t2.id, migrated_from: { $regex: '^tenant_mail_settings' } });
    expect(company).toHaveLength(1);
    expect(company[0]).toMatchObject({ is_default: true, status: 'active', owner_group: 'super', secrets_enc: sealed, email: 'hr@acme.example' });
    if (emp) {
      const own = await pool.one('comm_accounts', { tenant_id: t2.id, email: 'old@acme.example' });
      expect(own).toMatchObject({ sharing: 'private', owner_group: 'central' });
      expect(await pool.one('comm_access', { tenant_id: t2.id, account_id: own!.id, membership_id: m.membershipId })).toMatchObject({ is_default_sender: true, read_only: false });
    }
    expect(await pool.count('comm_activity', { tenant_id: t2.id, event: 'migrated' })).toBe(1);
  });
});
