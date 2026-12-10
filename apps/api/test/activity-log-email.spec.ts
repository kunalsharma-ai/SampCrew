import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommActivityMailService } from '../src/modules/communication-settings/comm-activity-mail.service';
import { resetConfigForTests } from '../src/platform/config/config';
import { MailerService } from '../src/platform/notify/mailer.service';
import { addMember, adminPool, api, createApp, createTenant, department, leaveType, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Sending rules and the activity log email (10 December 2026, Kunal): one address receives every check-in, check-out,
 * leave and request as it happens, through its own SMTP connection; and the Super Workspace can send every app email
 * from the company connection. Real SMTP sends to a local SMTP server.
 */
const domain = `activity-${Date.now()}.example`;
const COMPANY = `hr@${domain}`;
const LOG_SENDER = `log-sender@${domain}`;
const OWN = `own@${domain}`;
const ACK = `acknowledgements@${domain}`;
const LOG_INBOX = `activity-inbox@${domain}`;
const PASS = 'smtp-pass';

function smtpServer() {
  const received: { from: string; to: string[]; body: string; user: string | null }[] = [];
  const server = new SMTPServer({
    authMethods: ['PLAIN', 'LOGIN'],
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _s, cb) {
      if (auth.password === PASS) return cb(null, { user: auth.username });
      return cb(Object.assign(new Error('5.7.8 Username and Password not accepted'), { responseCode: 535 }));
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

/** The plain-text part of a received email, with quoted-printable soft breaks undone. */
const textOf = (body: string) => body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));

describe('Activity log email and the company sending connection', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const smtp = smtpServer();
  let port = 0;
  const tokens: Record<string, string> = {};
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const conn: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status?: number) => {
    if (status) expect(res.status, JSON.stringify(res.body)).toBe(status);
    else expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Record<string, any>;
  };
  const later = () => new Date(Date.now() + 60_000);
  const deliver = async () => {
    const before = smtp.received.length;
    await app.get(MailerService).sendBatch(500);
    return smtp.received.slice(before);
  };
  const punch = (who: string, direction: 'in' | 'out') => as(who).post('/attendance/punch').send({ direction, source: 'web', clientEventId: `test-${randomUUID()}` });
  const settings = (over: Record<string, unknown> = {}) => ({
    forceDefaultSender: false,
    activityMail: { enabled: true, to: LOG_INBOX, smtpConnectionId: conn.log, mode: 'instant', everyMinutes: 15, categories: ['attendance', 'leave', 'requests', 'people'], ...over },
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => smtp.server.listen(0, '127.0.0.1', resolve));
    port = (smtp.server.server.address() as { port: number }).port;
    resetConfigForTests();
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    const dept = await department(pool, t, 'Operations');
    tokens.super = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'HR Central' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    for (const [who, first] of [['asha', 'Asha'], ['ravi', 'Ravi']] as const) {
      people[who] = await addMember(pool, t, { name: `${first} Rao` });
      const e = ok(await as('super').post('/employees').send({ legalEntityId: t.legalEntityId, firstName: first, lastName: 'Rao', dateOfJoining: '2024-01-01', probationMonths: 0, membershipId: people[who].membershipId, onboardingTemplateId: null, departmentId: dept }));
      people[who].employeeId = e.employee.id;
      tokens[who] = (await login(app, people[who].email)).accessToken;
    }
    ok(await as('super').put('/attendance/policies').send({ locationId: null, geofenceMode: 'off', earlyWindowMinutes: 30 }));
    const add = async (name: string, email: string) => ok(await as('super').post('/communication-settings/smtp').send({ name, email, displayName: name, provider: 'custom', host: '127.0.0.1', port, security: 'none', username: email, password: PASS }), 201).id as string;
    conn.company = await add('Company mail', COMPANY);
    conn.log = await add('Activity log', LOG_SENDER);
    conn.own = await add('Asha own mailbox', OWN);
    conn.ack = await add('Acknowledgements', ACK);
    ok(await as('super').post(`/communication-settings/smtp/${conn.company}/default`).send({}));
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await new Promise<void>((resolve) => smtp.server.close(() => resolve()));
    resetConfigForTests();
  });

  it('shows the company connection, and only the Super Workspace may set the rules', async () => {
    const view = ok(await as('super').get('/communication-settings/sending'));
    expect(view.company).toMatchObject({ id: conn.company, email: COMPANY });
    expect(view.forceDefaultSender).toBe(false);
    expect(view.activityMail).toMatchObject({ enabled: false, to: '', categories: ['attendance', 'leave', 'requests', 'people'] });
    expect(view.connections.map((c: any) => c.id).sort()).toEqual([conn.company, conn.log, conn.own, conn.ack].sort());
    expect(view.categories.map((c: any) => c.key)).toEqual(['acknowledgements', 'announcements', 'employee', 'payroll', 'recruitment', 'account', 'other']);
    expect(view.categories[0]).toMatchObject({ label: 'Acknowledgements', smtpConnectionId: null, route: `the company connection, Company mail (${COMPANY})` });
    expect((await as('hr').get('/communication-settings/sending')).status).toBe(403);
    expect((await as('hr').put('/communication-settings/sending').send(settings())).status).toBe(403);
    expect((await as('asha').get('/communication-settings/sending')).status).toBe(403);
    // Switching it on needs an address and at least one kind of activity.
    expect((await as('super').put('/communication-settings/sending').send(settings({ to: '' }))).status).toBe(422);
    expect((await as('super').put('/communication-settings/sending').send(settings({ categories: [] }))).status).toBe(422);
  });

  it('starts from the moment it is switched on: punches from before are not sent', async () => {
    ok(await punch('ravi', 'in'), 201);
    const saved = ok(await as('super').put('/communication-settings/sending').send(settings()));
    expect(saved.activityMail).toMatchObject({ enabled: true, to: LOG_INBOX, smtpConnectionId: conn.log, route: `Activity log (${LOG_SENDER})` });
    const r = await app.get(CommActivityMailService).runDue(later());
    expect(r.activities).toBe(0);
    expect(await pool.count('email_messages', { tenant_id: t.id, template: 'comm.activity_log' })).toBe(0);
  });

  it('emails every check-in, check-out, leave application and approval to the log address, through its own SMTP connection', async () => {
    ok(await punch('asha', 'in'), 201);
    ok(await punch('asha', 'out'), 201);
    const owner = tokens.super!;
    const typeId = await leaveType(app, owner, { code: 'ALW', name: 'Activity leave', paid: false, category: 'unpaid', policy: { accrualMethod: 'none', annualEntitlement: '0' }, approval: { routes: ['super'] } });
    const day = new Date(Date.now() + 14 * 86_400_000);
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    const leave = ok(await as('asha').post('/leave/requests').send({ leaveTypeId: typeId, startDate: date, endDate: date, reason: 'Family function' }), 201);
    ok(await as('super').post(`/approvals/${leave.approvalId}/approve`).send({}));

    const run = await app.get(CommActivityMailService).runDue(later());
    expect(run.emails).toBeGreaterThanOrEqual(4);
    const mails = await deliver();
    const log = mails.filter((m) => m.to.includes(LOG_INBOX));
    expect(log.length).toBe(run.emails);
    // Every one through the activity log's own connection, never the company one.
    for (const m of log) expect(m).toMatchObject({ from: LOG_SENDER, user: LOG_SENDER });
    const bodies = log.map((m) => textOf(m.body));
    const checkIn = bodies.find((b) => /Subject: \[Activity log\] Asha Rao checked in/.test(b));
    expect(checkIn, bodies.join('\n----\n')).toBeTruthy();
    expect(checkIn).toMatch(/Asha Rao \(EMP[^)]*\) checked in/);
    expect(checkIn).toMatch(/Channel: Web Portal/);
    expect(bodies.some((b) => /Asha Rao checked out/.test(b))).toBe(true);
    expect(bodies.some((b) => /Ravi Rao/.test(b))).toBe(false);
    const applied = bodies.find((b) => /Leave request submitted/.test(b));
    expect(applied, bodies.join('\n----\n')).toMatch(/Leave: Activity leave, \d{4}-\d{2}-\d{2} \(1 day\)/);
    expect(applied).toMatch(/Employee: Asha Rao/);
    expect(bodies.some((b) => /Leave request approved/.test(b))).toBe(true);
    expect(await pool.count('email_messages', { tenant_id: t.id, template: 'comm.activity_log', status: 'sent', sent_via: 'connection', sent_from: LOG_SENDER })).toBe(run.emails);
    // Nothing is sent twice.
    expect((await app.get(CommActivityMailService).runDue(later())).emails).toBe(0);
    const view = ok(await as('super').get('/communication-settings/sending'));
    expect(view.activityMail.sentCount).toBe(run.emails);
    expect(view.activityMail.lastSentAt).toBeTruthy();
    expect(view.activityMail.recent[0]).toMatchObject({ status: 'sent' });
  });

  it('sends one summary per interval in summary mode, and only the ticked kinds of activity', async () => {
    ok(await as('super').put('/communication-settings/sending').send(settings({ mode: 'digest', everyMinutes: 15, categories: ['attendance'] })));
    // Saving while it is on keeps its place: the next summary is due 15 minutes after the last run.
    await pool.update('comm_settings', { tenant_id: t.id }, { $set: { activity_last_run_at: new Date(Date.now() - 16 * 60_000) } });
    ok(await punch('ravi', 'out'), 201);
    ok(await punch('asha', 'in'), 201);
    const run = await app.get(CommActivityMailService).runDue(later());
    expect(run).toMatchObject({ activities: 2, emails: 1 });
    const [summary] = (await deliver()).filter((m) => m.to.includes(LOG_INBOX));
    const text = textOf(summary!.body);
    expect(text).toMatch(/Subject: \[Activity log\] .*: 2 activities/);
    expect(text).toMatch(/Ravi Rao \(EMP[^)]*\) checked out/);
    expect(text).toMatch(/Asha Rao \(EMP[^)]*\) checked in/);
    // Not again until the interval has passed.
    ok(await punch('asha', 'out'), 201);
    expect((await app.get(CommActivityMailService).runDue(later())).companies).toBe(0);
    // An audit action outside the ticked kinds is skipped (the settings change itself is "everything else").
    expect(text).not.toMatch(/Comms sending rules changed/);
  });

  it('sends a test email to the log address through the chosen connection', async () => {
    const r = ok(await as('super').post('/communication-settings/sending/test').send({}));
    expect(r).toMatchObject({ queued: true, to: LOG_INBOX, route: `Activity log (${LOG_SENDER})` });
    const [mail] = (await deliver()).filter((m) => m.to.includes(LOG_INBOX));
    expect(mail).toMatchObject({ from: LOG_SENDER });
    expect(textOf(mail!.body)).toMatch(/test of the SampCrew activity log email/);
  });

  it('a switched-off connection is refused for the log, and without a chosen one the company connection sends it', async () => {
    ok(await as('super').post(`/communication-settings/smtp/${conn.own}/status`).send({ status: 'disabled' }));
    expect((await as('super').put('/communication-settings/sending').send(settings({ smtpConnectionId: conn.own }))).status).toBe(422);
    ok(await as('super').post(`/communication-settings/smtp/${conn.own}/status`).send({ status: 'active' }));
    const saved = ok(await as('super').put('/communication-settings/sending').send(settings({ smtpConnectionId: null, mode: 'instant' })));
    expect(saved.activityMail.route).toBe(`the company connection, Company mail (${COMPANY})`);
    ok(await punch('ravi', 'in'), 201);
    await app.get(CommActivityMailService).runDue(later());
    const log = (await deliver()).filter((m) => m.to.includes(LOG_INBOX));
    expect(log.length).toBeGreaterThanOrEqual(1);
    for (const m of log) expect(m.from).toBe(COMPANY);
  });

  it('with "every email from the company connection" on, a person’s own sending account is not used', async () => {
    const account = ok(await as('super').post('/communication-settings/accounts').send({ email: OWN, displayName: 'Asha', smtpConnectionId: conn.own, imapConnectionId: null, sharing: 'private' }), 201);
    ok(await as('super').put(`/communication-settings/accounts/${account.id}/access/${people.asha!.membershipId}`).send({ permissions: ['send', 'compose'], readOnly: false, isDefaultSender: true }));
    const own = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'manager@ext.example', subject: 'Approved WFH', text_body: 'For the records', template: 'request.confirmation.wfh', sender_membership_id: people.asha!.membershipId });
    await deliver();
    expect(await pool.one('email_messages', { id: own.id })).toMatchObject({ status: 'sent', sent_via: 'own_mailbox', sent_from: OWN });

    ok(await as('super').put('/communication-settings/sending').send({ ...settings(), forceDefaultSender: true }));
    expect(ok(await as('super').get('/communication-settings/sending')).forceDefaultSender).toBe(true);
    const forced = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'manager@ext.example', subject: 'Approved WFH again', text_body: 'For the records', template: 'request.confirmation.wfh', sender_membership_id: people.asha!.membershipId });
    const mails = await deliver();
    expect(await pool.one('email_messages', { id: forced.id })).toMatchObject({ status: 'sent', sent_via: 'company' });
    expect(mails.find((m) => m.to.includes('manager@ext.example'))).toMatchObject({ from: COMPANY });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'comms.sending_rules_changed' })).toBeGreaterThanOrEqual(4);
  });

  it('sends each email category through the connection chosen for it: acknowledgements from one common address', async () => {
    ok(await as('super').put('/communication-settings/sending').send({ ...settings(), forceDefaultSender: false, categoryRoutes: { acknowledgements: conn.ack } }));
    const ack = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'manager@ext.example', subject: 'Approved leave record', text_body: 'For the records', template: 'request.confirmation.leave', sender_membership_id: people.asha!.membershipId });
    const careers = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'candidate@ext.example', subject: 'We received your application', text_body: 'Thanks', template: 'career.received' });
    const notice = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'asha@ext.example', subject: 'Leave cancelled', text_body: 'Your leave was cancelled', template: 'leave.cancelled' });
    const mailbox = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'client@ext.example', subject: 'From the Email page', text_body: 'Hi', template: 'comm.new', comm_account_id: (await pool.one('comm_accounts', { tenant_id: t.id, email: OWN }))!.id });
    const mails = await deliver();
    // The category route wins over the person's own account; the person's mailbox on the Email page is never rerouted.
    expect(await pool.one('email_messages', { id: ack.id })).toMatchObject({ status: 'sent', sent_via: 'connection', sent_from: ACK });
    expect(await pool.one('email_messages', { id: careers.id })).toMatchObject({ status: 'sent', sent_via: 'connection', sent_from: ACK });
    expect(await pool.one('email_messages', { id: notice.id })).toMatchObject({ status: 'sent', sent_via: 'company', sent_from: expect.stringContaining(COMPANY) });
    expect(await pool.one('email_messages', { id: mailbox.id })).toMatchObject({ status: 'sent', sent_via: 'account', sent_from: OWN });
    expect(mails.find((m) => m.to.includes('candidate@ext.example'))).toMatchObject({ from: ACK, user: ACK });

    // The list shows each email type under its category, with counts.
    const view = ok(await as('super').get('/communication-settings/sending'));
    const acks = view.categories.find((c: any) => c.key === 'acknowledgements');
    expect(acks).toMatchObject({ smtpConnectionId: conn.ack, route: `Acknowledgements (${ACK})` });
    expect(acks.types.map((x: any) => x.template)).toEqual(expect.arrayContaining(['request.confirmation.leave', 'career.received', 'request.confirmation.wfh']));
    expect(view.categories.find((c: any) => c.key === 'employee').types.map((x: any) => x.template)).toContain('leave.cancelled');
    expect(view.categories.flatMap((c: any) => c.types.map((x: any) => x.template))).not.toContain('comm.new');

    // A switched-off category connection is skipped: the company connection sends instead.
    ok(await as('super').post(`/communication-settings/smtp/${conn.ack}/status`).send({ status: 'disabled' }));
    const fallback = await pool.insert('email_messages', { tenant_id: t.id, to_email: 'candidate2@ext.example', subject: 'We received your enquiry', text_body: 'Thanks', template: 'career.enquiry_received' });
    await deliver();
    expect(await pool.one('email_messages', { id: fallback.id })).toMatchObject({ status: 'sent', sent_via: 'company' });
    // And a switched-off connection cannot be chosen.
    expect((await as('super').put('/communication-settings/sending').send({ ...settings(), categoryRoutes: { announcements: conn.ack } })).status).toBe(422);
  });
});
