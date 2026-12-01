import type { INestApplication } from '@nestjs/common';
import { detectMailProvider, explainMailError } from '@crew/contracts';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetConfigForTests } from '../src/platform/config/config';
import { MailerService } from '../src/platform/notify/mailer.service';
import { addMember, adminPool, api, clearIntegration, createApp, createTenant, department, login, loginWithMfa, setIntegration, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A mail server that wants a sign-in: each mailbox has its password; a wrong one gets the usual 535. */
function mailServer(passwords: Map<string, string>) {
  const received: { from: string; to: string[]; body: string; user: string | null }[] = [];
  const server = new SMTPServer({
    authMethods: ['PLAIN', 'LOGIN'],
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _session, cb) {
      if (passwords.get(String(auth.username).toLowerCase()) === auth.password) return cb(null, { user: auth.username });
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

/** The company's (or SampCrew's) own server: no sign-in needed. */
function openServer() {
  const received: { from: string; to: string[]; body: string }[] = [];
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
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

const portOf = (s: SMTPServer) => (s.server.address() as { port: number }).port;

describe('Email connections: every employee connects their own work mailbox', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const passwords = new Map<string, string>();
  const own = mailServer(passwords);
  const company = openServer();
  const people: Record<string, { email: string; membershipId: string; employeeId?: string; work?: string }> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  let server: { host: string; port: number; security: 'none' };
  const domain = `mail-${Date.now()}.example`;
  let requestId = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => own.server.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => company.server.listen(0, '127.0.0.1', resolve));
    server = { host: '127.0.0.1', port: portOf(own.server), security: 'none' };
    resetConfigForTests();
    app = await createApp();
    // SampCrew's own server stands in for "the company's address" when an employee's mailbox cannot send.
    await setIntegration(app, 'email', { enabled: true, host: '127.0.0.1', port: portOf(company.server), security: 'none', from: 'SampCrew <no-reply@crew.local>' });
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    const assembly = await department(pool, t, 'Assembly');
    tokens.super = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Simran HR' });
    people.mgr = await addMember(pool, t, { roles: ['department_manager'], name: 'Manish Arora' });
    people.emp = await addMember(pool, t, { name: 'Kunal Sharma' });
    people.noemail = await addMember(pool, t, { name: 'Nina Nomail' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}) => {
      const work = extra.workEmail as string | undefined;
      const body = ok(await as('super').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, departmentId: assembly, ...extra,
      }), 201);
      people[who]!.employeeId = body.employee.id;
      people[who]!.work = work;
    };
    await hire('hr', 'Simran', { workEmail: `simran@${domain}` });
    await hire('mgr', 'Manish', { workEmail: `manish@${domain}` });
    await hire('emp', 'Kunal', { workEmail: `kunal@${domain}`, managerEmployeeId: people.mgr.employeeId });
    await hire('noemail', 'Nina');
    passwords.set(`kunal@${domain}`, 'kunal-app-pass');
    passwords.set(`manish@${domain}`, 'manish-pass');
    for (const who of ['emp', 'mgr']) tokens[who] = (await login(app, people[who]!.email)).accessToken;
  });

  afterAll(async () => {
    await clearIntegration(app, 'email');
    await app?.close();
    await pool?.end();
    await new Promise<void>((resolve) => own.server.close(() => resolve()));
    await new Promise<void>((resolve) => company.server.close(() => resolve()));
    resetConfigForTests();
  });

  it('finds the mail service from the address and explains refusals in plain words', () => {
    expect(detectMailProvider('a@gmail.com')).toMatchObject({ provider: 'google', server: { host: 'smtp.gmail.com', port: 587 } });
    expect(detectMailProvider('a@frequentresearch.com', ['frequentresearch-com.mail.protection.outlook.com'])).toMatchObject({ provider: 'microsoft365', server: { host: 'smtp.office365.com' } });
    expect(detectMailProvider('a@acme.in', ['aspmx.l.google.com.'])).toMatchObject({ provider: 'google' });
    expect(detectMailProvider('a@acme.in', ['mx.zoho.in'])).toMatchObject({ provider: 'zoho', server: { host: 'smtp.zoho.in' } });
    expect(detectMailProvider('a@acme.in', ['mx.zoho.eu'])).toMatchObject({ provider: 'zoho', server: { host: 'smtp.zoho.eu' } });
    expect(detectMailProvider('a@acme.in', ['mail.acme.in'])).toEqual({ provider: 'custom', server: null });
    expect(explainMailError('535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled for the Tenant.', 'microsoft365').title).toMatch(/switched off password sign-in/);
    expect(explainMailError('535-5.7.8 Username and Password not accepted', 'google')).toMatchObject({ title: 'The password was not accepted', fix: expect.stringMatching(/app password/) });
    expect(explainMailError('getaddrinfo ENOTFOUND smtp.nowhere', 'custom').title).toMatch(/could not find the mail server/);
  });

  it('lists every employee with the work email from Add Employee, for the Super Workspace only by default', async () => {
    const v = ok(await as('super').get('/email-connections'));
    const by = (id?: string) => v.rows.find((r: any) => r.employeeId === id);
    expect(by(people.emp.employeeId)).toMatchObject({ name: 'Kunal Test', email: `kunal@${domain}`, status: 'not_connected', department: 'Assembly' });
    expect(by(people.noemail.employeeId)).toMatchObject({ status: 'no_email', email: null });
    expect(v.summary).toMatchObject({ connected: 0, noEmail: expect.any(Number) });
    expect(v.canAllowHr).toBe(true);
    expect(v.hrAccess.find((g: any) => g.groupId === 'central')).toMatchObject({ allowed: false });
    // An Employee Workspace person never sees it; an HR Workspace only once the Super Workspace allows it.
    expect((await as('emp').get('/email-connections')).status).toBe(403);
    expect((await as('hr').get('/email-connections')).status).toBe(403);
    const allowed = ok(await as('super').put('/email-connections/hr-access').send({ groupId: 'central', allowed: true }));
    expect(allowed.hrAccess.find((g: any) => g.groupId === 'central')).toMatchObject({ allowed: true });
    const hrView = ok(await as('hr').get('/email-connections'));
    expect(hrView.canAllowHr).toBe(false);
    expect(hrView.rows.some((r: any) => r.employeeId === people.emp.employeeId)).toBe(true);
    // An HR Workspace can never allow itself.
    expect((await as('hr').put('/email-connections/hr-access').send({ groupId: 'central', allowed: true })).status).toBe(403);
  });

  it('asks for the mail server when it cannot find it, and says Failed with the reason for a wrong password', async () => {
    const empId = people.emp.employeeId!;
    const noServer = await as('super').put(`/email-connections/${empId}`).send({ password: 'wrong' });
    expect(noServer.status).toBe(400);
    expect(noServer.body.error.code).toBe('server_needed');
    const failed = ok(await as('super').put(`/email-connections/${empId}`).send({ password: 'wrong-pass', server }));
    expect(failed).toMatchObject({ ok: false, row: { status: 'failed', lastCheck: { ok: false, title: 'The password was not accepted' } } });
    // Stored encrypted, never shown back.
    const row = await pool.one('email_connections', { tenant_id: t.id, employee_id: empId });
    expect(row!.secrets_enc).not.toContain('wrong-pass');
    expect(JSON.stringify(failed)).not.toContain('wrong-pass');
    expect(JSON.stringify(failed)).not.toContain('secrets');
    expect(failed.row.passwordHint).toBe('••••pass');
  });

  it('connects with the right password, sends a test email from the mailbox, and reuses the server for the same domain', async () => {
    const empId = people.emp.employeeId!;
    const connected = ok(await as('hr').put(`/email-connections/${empId}`).send({ password: 'kunal-app-pass' }));
    expect(connected).toMatchObject({ ok: true, row: { status: 'connected', server: { host: '127.0.0.1' }, connectedBy: expect.any(String) } });
    const before = own.received.length;
    const tested = ok(await as('super').post(`/email-connections/${empId}/test`).send({ sendTo: '' }));
    expect(tested.ok, tested.message).toBe(true);
    expect(own.received.length).toBe(before + 1);
    expect(own.received.at(-1)).toMatchObject({ from: `kunal@${domain}`, to: [`kunal@${domain}`], user: `kunal@${domain}` });
    // The manager's mailbox is on the same domain: the server is already known, only the password is typed.
    const mgr = ok(await as('super').put(`/email-connections/${people.mgr.employeeId}`).send({ password: 'manish-pass' }));
    expect(mgr.row).toMatchObject({ status: 'connected', server: { host: '127.0.0.1', port: server.port } });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'email_connection.connected' })).toBeGreaterThanOrEqual(2);
  });

  it("sends the employee's approved-request email to HR and the reporting manager from their own mailbox", async () => {
    const year = new Date().getUTCFullYear() + 1;
    const r = ok(await as('emp').post('/requests').send({ kind: 'wfh', reason: 'Plumber at home all day', startDate: `${year}-02-03`, endDate: `${year}-02-03`, primaryApproverId: people.mgr.membershipId, typedForm: true, details: { workLocation: 'Home, Pune' } }), 201);
    requestId = r.id;
    ok(await as('mgr').post(`/requests/${requestId}/decision`).send({ decision: 'approve', comment: 'Fine' }));
    const draft = ok(await as('emp').get(`/requests/${requestId}/confirmation`));
    expect(draft).toMatchObject({ mailReady: true, sendsFrom: `kunal@${domain}` });
    ok(await as('emp').post(`/requests/${requestId}/confirmation`).send({ toIds: [people.hr.membershipId], ccIds: [people.mgr.membershipId], subject: 'Approved WFH record', body: 'Please file this approved WFH for the records.' }));
    const before = own.received.length;
    await app.get(MailerService).sendBatch(200);
    const mail = own.received.slice(before).find((m) => m.body.includes('Approved WFH record'));
    expect(mail, 'sent through the employee mailbox').toBeTruthy();
    expect(mail).toMatchObject({ from: `kunal@${domain}`, user: `kunal@${domain}` });
    expect(mail!.body).toMatch(/From: "?Kunal Test"? <kunal@/);
    const msg = await pool.one('email_messages', { tenant_id: t.id, template: 'request.confirmation.wfh' });
    expect(msg).toMatchObject({ status: 'sent', sent_via: 'own_mailbox', sent_from: `kunal@${domain}` });
    const history = ok(await as('emp').get(`/requests/${requestId}/emails`));
    expect(history.items[0]).toMatchObject({ status: 'sent' });
    const row = ok(await as('super').get('/email-connections')).rows.find((x: any) => x.employeeId === people.emp.employeeId);
    expect(row.lastSentAt).toBeTruthy();
  });

  it('still delivers from the company address when the mailbox stops accepting the password, and marks it Failed', async () => {
    passwords.set(`kunal@${domain}`, 'changed-by-the-employee');
    const ownBefore = own.received.length;
    const companyBefore = company.received.length;
    const retryOf = ok(await as('emp').post(`/requests/${requestId}/confirmation`).send({ toIds: [people.hr.membershipId], subject: 'Approved WFH record again', body: 'Sending the approved WFH again for the records.' }));
    expect(retryOf.status).toBe('sending');
    await app.get(MailerService).sendBatch(200);
    expect(own.received.length).toBe(ownBefore);
    const fallback = company.received.slice(companyBefore).find((m) => m.body.includes('Approved WFH record again'));
    expect(fallback, 'sent from the company address').toBeTruthy();
    expect(fallback!.body).toMatch(/Reply-To: .*@/);
    const row = ok(await as('super').get('/email-connections')).rows.find((x: any) => x.employeeId === people.emp.employeeId);
    expect(row).toMatchObject({ status: 'failed', lastCheck: { ok: false, title: 'The password was not accepted' } });
    // The draft now says it goes from the company address.
    expect(ok(await as('emp').get(`/requests/${requestId}/confirmation`)).sendsFrom).toBeNull();
  });

  it('checks every mailbox again, and disconnects', async () => {
    passwords.set(`kunal@${domain}`, 'kunal-app-pass');
    const all = ok(await as('super').post('/email-connections/check-all'));
    expect(all.checked).toBeGreaterThanOrEqual(2);
    expect(all.rows.find((x: any) => x.employeeId === people.emp.employeeId)).toMatchObject({ status: 'connected' });
    const gone = ok(await as('super').delete(`/email-connections/${people.mgr.employeeId}`));
    expect(gone).toMatchObject({ status: 'not_connected', passwordHint: null });
    expect(await pool.count('email_connections', { tenant_id: t.id, employee_id: people.mgr.employeeId })).toBe(0);
  });

  it('asks for a new connection when the work email changes', async () => {
    await pool.update('employees', { id: people.emp.employeeId }, { $set: { work_email: `kunal.sharma@${domain}` } });
    const row = ok(await as('super').get('/email-connections')).rows.find((x: any) => x.employeeId === people.emp.employeeId);
    expect(row).toMatchObject({ status: 'not_connected', emailChanged: true });
    expect((await as('super').post(`/email-connections/${people.emp.employeeId}/test`).send({})).body.error.code).toBe('email_changed');
    // The old mailbox no longer sends for them.
    expect(ok(await as('emp').get(`/requests/${requestId}/confirmation`)).sendsFrom).toBeNull();
  });

  it('stops an HR Workspace again when the Super Workspace takes the permission back', async () => {
    ok(await as('super').put('/email-connections/hr-access').send({ groupId: 'central', allowed: false }));
    expect((await as('hr').get('/email-connections')).status).toBe(403);
  });
});
