import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  detectMailProvider, effectiveSmtpSecurity, EMAIL_CATEGORIES, emailCategoryOf, mailFromLine, providerName,
  type CommActivityPage, type CommCheck, type CommProblem, type CommSmtpInput, type CommSmtpView, type CommTestResult, type EmailCategory, type MailProviderKey,
} from '@crew/contracts';
import { createTransport } from 'nodemailer';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { logActivity } from './comm-activity';
import { classifyMailError, CommCredentials, hint, OAUTH_ENDPOINTS, OAuthExpiredError } from './comm-credentials';
import { requireSuperWorkspace } from './comm-scope';
import type { commActivityQuery } from '@crew/contracts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/** Problems of a connection, worst first, in plain words. */
function connectionProblems(row: Doc): CommProblem[] {
  const out: CommProblem[] = [];
  if (row.status !== 'active') out.push({ code: 'disabled', title: 'Switched off', fix: 'Press Switch on to send through it again.' });
  const check = row.last_check as CommCheck | null;
  if (row.health === 'failed' && check && !check.ok) out.push({ code: check.code ?? 'refused', title: check.title ?? 'The last check failed', fix: check.fix ?? 'Press Test to try again.' });
  if (row.health === 'unknown' && row.status === 'active') out.push({ code: 'never_tested', title: 'Not tested yet', fix: 'Press Test to check the sign-in.' });
  if (row.rate_limited_until && new Date(row.rate_limited_until as string) > new Date()) {
    out.push({ code: 'rate_limit', title: 'The provider is limiting sending for now', fix: `SampCrew tries again after ${new Date(row.rate_limited_until as string).toUTCString()}.` });
  }
  return out;
}

/**
 * Mail setup (16 December 2026, Kunal): the company's SMTP connections, set up by the Super Workspace only. SampCrew
 * sends notifications, newsletters and every other mail category through them; nothing is received, and nobody has a
 * mailbox. Passwords are encrypted with the field key and never leave the server: views carry a hint only.
 */
@Injectable()
export class CommAdminService {
  private readonly logger = new Logger('MailSetup');

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly creds: CommCredentials,
  ) {}

  private noPlainSecurity(security: string, path: string) {
    if (this.config.isProductionLike && security === 'none') throw Errors.validation([{ path, message: 'Use STARTTLS or TLS: the password would otherwise cross the network unencrypted' }]);
  }

  private async smtpViews(tx: TenantTx, rows: Doc[]): Promise<CommSmtpView[]> {
    const since = new Date(Date.now() - 86_400_000);
    const sent = rows.length ? await tx.collection('comm_activity').aggregate([
      { $match: { tenant_id: tx.tenantId, kind: 'smtp', event: 'sent', created_at: { $gte: since }, connection_id: { $in: rows.map((r) => r.id) } } },
      { $group: { _id: '$connection_id', n: { $sum: 1 } } },
    ]) : [];
    const sentBy = new Map(sent.map((s) => [s.id as string, s.n as number]));
    const settings = await tx.collection('comm_settings').findOne({}, { projection: { category_routes: 1, activity_mail_enabled: 1, activity_mail_smtp_id: 1 } });
    const routes = (settings?.category_routes as Record<string, string | null> | undefined) ?? {};
    return rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, displayName: r.display_name ?? '', provider: r.provider, providerName: providerName(r.provider), host: r.host, port: r.port,
      security: r.security, authMethod: r.auth_method, username: r.username ?? '',
      passwordHint: r.auth_method === 'oauth2' ? (r.secrets_enc ? `Signed in with ${r.oauth_provider === 'google' ? 'Google' : 'Microsoft'}` : null) : (r.secret_hint ?? null),
      replyTo: r.reply_to ?? '', status: r.status, health: r.health, isDefault: Boolean(r.is_default),
      lastCheck: (r.last_check as CommCheck | null) ?? null, problems: connectionProblems(r), lastSentAt: iso(r.last_sent_at), rateLimitedUntil: iso(r.rate_limited_until),
      sentToday: sentBy.get(r.id as string) ?? 0,
      categories: EMAIL_CATEGORIES.filter((c) => routes[c] === r.id),
      activityLog: Boolean(settings?.activity_mail_enabled) && settings?.activity_mail_smtp_id === r.id,
      createdAt: iso(r.created_at)!, createdBy: r.created_by_name ?? null, updatedAt: iso(r.updated_at)!,
    }));
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Delivery log
  // ---------------------------------------------------------------------------------------------------------------

  /** Connection changes, tests and sends, and the latest emails of the outgoing queue (no bodies). */
  activity(q: z.infer<typeof commActivityQuery>): Promise<CommActivityPage> {
    return this.db.tenant(async (tx) => {
      await requireSuperWorkspace(tx);
      const filter: Doc = {
        kind: q.kind ?? { $in: ['smtp', 'config'] },
        ...(q.outcome ? { outcome: q.outcome } : {}),
        ...(q.before ? { created_at: { $lt: new Date(q.before) } } : {}),
      };
      const rows = await tx.collection('comm_activity').find(filter, { sort: { created_at: -1 }, limit: q.limit + 1 });
      const page = rows.slice(0, q.limit);
      const queue = await this.db.platform((p) => p.collection('email_messages').find({ tenant_id: tx.tenantId }, { sort: { created_at: -1 }, limit: 50, projection: { to_email: 1, subject: 1, status: 1, created_at: 1, sent_at: 1, last_error: 1, sent_via: 1, sent_from: 1, template: 1 } }));
      return {
        rows: page.map((r) => ({
          id: r.id, at: iso(r.created_at)!, kind: r.kind, event: r.event, outcome: r.outcome, summary: r.summary,
          connectionName: r.connection_name ?? null, actor: r.actor_name ?? null, detail: r.detail ?? null,
        })),
        next: rows.length > q.limit ? iso(page.at(-1)!.created_at) : null,
        queue: queue.map((m) => ({
          id: m.id, to: m.to_email, subject: m.subject, status: m.status === 'cancelled' ? 'skipped' : m.status, at: iso(m.sent_at ?? m.created_at)!,
          via: m.sent_via ?? null, from: m.sent_from ?? null, error: m.last_error ?? null, category: emailCategoryOf(m.template as string | null) as EmailCategory,
        })),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // SMTP connections
  // ---------------------------------------------------------------------------------------------------------------

  listSmtp(): Promise<CommSmtpView[]> {
    return this.db.tenant(async (tx) => {
      await requireSuperWorkspace(tx);
      return this.smtpViews(tx, await tx.collection('comm_smtp_connections').find({}, { sort: { is_default: -1, name: 1 } }));
    });
  }

  private async smtpRow(tx: TenantTx, id: string): Promise<Doc> {
    const row = await tx.collection('comm_smtp_connections').findOne({ id });
    if (!row) throw Errors.notFound('SMTP connection');
    return row;
  }

  private async setDefault(tx: TenantTx, id: string) {
    await tx.collection('comm_smtp_connections').update({ is_default: true, id: { $ne: id } }, { $set: { is_default: false } });
    await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { is_default: true } });
  }

  async createSmtp(input: CommSmtpInput): Promise<CommSmtpView> {
    this.noPlainSecurity(input.security, 'security');
    const id = await this.db.tenant(async (tx) => {
      const me = await requireSuperWorkspace(tx);
      if (input.username && !input.password) throw Errors.validation([{ path: 'password', message: 'Type the password (or app password) for this sign-in' }]);
      // The first connection becomes the company connection: mail starts going out as soon as it is added.
      const first = !(await tx.collection('comm_smtp_connections').findOne({ is_default: true, status: 'active' }, { projection: { id: 1 } }));
      const row = await tx.collection('comm_smtp_connections').insert({
        name: input.name, email: input.email, display_name: input.displayName, provider: input.provider, host: input.host, port: input.port, security: effectiveSmtpSecurity(input.port, input.security),
        auth_method: 'password', username: input.password ? (input.username || input.email) : input.username, secrets_enc: input.password ? this.creds.seal({ password: input.password }) : '', secret_hint: input.password ? hint(input.password) : null,
        reply_to: input.replyTo, owner_group: 'super', status: 'active', health: 'unknown', is_default: false, created_by: me.membershipId, created_by_name: me.name, updated_by: me.membershipId,
      });
      if (input.isDefault ?? first) await this.setDefault(tx, row.id as string);
      await this.audit.record(tx, { action: 'comms.smtp_created', resourceType: 'comm_smtp_connection', resourceId: row.id as string, changes: { name: input.name, email: input.email, host: input.host, port: input.port } });
      await logActivity(tx, { kind: 'config', event: 'smtp_created', summary: `SMTP connection "${input.name}" (${input.email}) added`, connection: { id: row.id as string, name: input.name }, actor: me });
      return row.id as string;
    });
    await this.testSmtp(id);
    return this.oneSmtp(id);
  }

  private oneSmtp(id: string): Promise<CommSmtpView> {
    return this.db.tenant(async (tx) => (await this.smtpViews(tx, [await this.smtpRow(tx, id)]))[0]!);
  }

  async updateSmtp(id: string, input: CommSmtpInput): Promise<CommSmtpView> {
    this.noPlainSecurity(input.security, 'security');
    await this.db.tenant(async (tx) => {
      const me = await requireSuperWorkspace(tx);
      const before = await this.smtpRow(tx, id);
      const old = this.creds.secrets(before);
      const set: Doc = {
        name: input.name, email: input.email, display_name: input.displayName, provider: input.provider, host: input.host, port: input.port, security: effectiveSmtpSecurity(input.port, input.security),
        reply_to: input.replyTo, updated_by: me.membershipId, health: 'unknown',
      };
      if (before.auth_method !== 'oauth2' || input.password) {
        // A connection signed in with Google or Microsoft (before Mail setup) moves to a password when one is typed.
        if (input.password) Object.assign(set, { auth_method: 'password', oauth_provider: null, secrets_enc: this.creds.seal({ password: input.password }), secret_hint: hint(input.password) });
        else if (!old.password && input.username) throw Errors.validation([{ path: 'password', message: 'Type the password (or app password) for this sign-in' }]);
        set.username = input.password || old.password ? (input.username || input.email) : input.username;
      }
      if (input.isDefault === true && before.status !== 'active') throw Errors.badRequest('not_active', 'Switch this connection on first.');
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: set });
      if (input.isDefault === true) await this.setDefault(tx, id);
      if (input.isDefault === false) await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { is_default: false } });
      const plain = (r: Doc) => ({ name: r.name, email: r.email, host: r.host, port: r.port, security: r.security, username: r.username, replyTo: r.reply_to });
      await this.audit.record(tx, { action: 'comms.smtp_changed', resourceType: 'comm_smtp_connection', resourceId: id, changes: { before: plain(before), after: plain({ ...before, ...set }), passwordChanged: Boolean(input.password) } });
      await logActivity(tx, { kind: 'config', event: 'smtp_changed', summary: `SMTP connection "${input.name}" changed${input.password ? ' (new password)' : ''}`, connection: { id, name: input.name }, actor: me });
    });
    this.creds.forget(id);
    await this.testSmtp(id);
    return this.oneSmtp(id);
  }

  /** Signs in (verify) and, given an address, sends a real test email. The result is saved on the connection. */
  async testSmtp(id: string, sendTo?: string): Promise<CommTestResult & { connection: CommSmtpView }> {
    const { row, me } = await this.db.tenant(async (tx) => ({ me: await requireSuperWorkspace(tx), row: await this.smtpRow(tx, id) }));
    const result = await this.smtpCheck(row, sendTo);
    await this.db.tenant(async (tx) => {
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { last_check: result.check, health: result.ok ? 'ok' : 'failed', ...(result.ok ? { last_success_at: new Date(), rate_limited_until: null } : {}), ...(result.ok && sendTo ? { last_sent_at: new Date() } : {}) } });
      await logActivity(tx, { kind: 'smtp', event: result.ok ? 'test_ok' : 'test_failed', outcome: result.ok ? 'ok' : 'failed', summary: result.ok ? `Test passed${sendTo ? `, test email sent to ${sendTo}` : ''}` : `Test failed: ${result.check.title}`, detail: result.check.raw, connection: { id, name: row.name }, actor: me });
      await this.audit.record(tx, { action: 'comms.smtp_tested', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { ok: result.ok, sendTo: sendTo ?? null } });
    });
    return { ...result, connection: await this.oneSmtp(id) };
  }

  private async smtpCheck(row: Doc, sendTo?: string): Promise<CommTestResult> {
    const at = new Date().toISOString();
    try {
      const t = createTransport(await this.creds.smtpOptions(row));
      try {
        await t.verify();
        if (sendTo) {
          await t.sendMail({
            from: mailFromLine(row.display_name ?? '', row.email as string), to: sendTo, subject: 'SampCrew: SMTP connection test',
            text: `This is a test email from SampCrew Mail setup, sent through ${row.host as string}:${row.port as number} from ${row.email as string}.\n\nIf you can read it, SampCrew can send mail through this connection.`,
          });
        }
      } finally {
        t.close();
      }
      return { ok: true, message: sendTo ? `Connected. A test email was sent from ${row.email as string} to ${sendTo}.` : `Connected. SampCrew signed in to ${row.host as string} as ${(row.username as string) || (row.email as string)}.`, check: { at, ok: true, title: null, fix: null, raw: null, code: null } };
    } catch (e) {
      const raw = e instanceof OAuthExpiredError ? e.message : String((e as Error).message ?? e).slice(0, 500);
      const p = classifyMailError(raw, row.provider as MailProviderKey);
      return { ok: false, message: `${p.title}. ${p.fix}`, check: { at, ok: false, title: p.title, fix: p.fix, raw, code: p.code } };
    }
  }

  async setSmtpStatus(id: string, status: 'active' | 'disabled'): Promise<CommSmtpView> {
    await this.db.tenant(async (tx) => {
      const me = await requireSuperWorkspace(tx);
      const row = await this.smtpRow(tx, id);
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { status, ...(status !== 'active' ? { is_default: false } : {}) } });
      await this.audit.record(tx, { action: 'comms.smtp_status', resourceType: 'comm_smtp_connection', resourceId: id, changes: { from: row.status, to: status } });
      await logActivity(tx, { kind: 'config', event: `smtp_${status}`, summary: `SMTP connection "${row.name as string}" ${status === 'active' ? 'switched on' : 'switched off'}`, connection: { id, name: row.name }, actor: me });
    });
    return this.oneSmtp(id);
  }

  async makeDefaultSmtp(id: string): Promise<CommSmtpView> {
    await this.db.tenant(async (tx) => {
      const me = await requireSuperWorkspace(tx);
      const row = await this.smtpRow(tx, id);
      if (row.status !== 'active') throw Errors.badRequest('not_active', 'Switch this connection on first.');
      await this.setDefault(tx, id);
      await this.audit.record(tx, { action: 'comms.default_sender', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { email: row.email } });
      await logActivity(tx, { kind: 'config', event: 'default_changed', summary: `The company connection is now ${row.email as string}`, connection: { id, name: row.name }, actor: me });
    });
    return this.oneSmtp(id);
  }

  async deleteSmtp(id: string): Promise<{ deleted: true }> {
    const row = await this.db.tenant(async (tx) => {
      const me = await requireSuperWorkspace(tx);
      const row = await this.smtpRow(tx, id);
      // Categories and the activity log that used it fall back to the company connection.
      const settings = await tx.collection('comm_settings').findOne({});
      if (settings) {
        const routes = { ...((settings.category_routes as Record<string, string | null> | undefined) ?? {}) };
        for (const k of Object.keys(routes)) if (routes[k] === id) routes[k] = null;
        await tx.collection('comm_settings').updateOne({ id: settings.id }, { $set: { category_routes: routes, ...(settings.activity_mail_smtp_id === id ? { activity_mail_smtp_id: null } : {}) } });
      }
      await tx.collection('comm_smtp_connections').delete({ id });
      await this.audit.record(tx, { action: 'comms.smtp_deleted', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { name: row.name, email: row.email } });
      await logActivity(tx, { kind: 'config', event: 'smtp_deleted', summary: `SMTP connection "${row.name as string}" deleted; its saved sign-in was erased`, connection: { id, name: row.name }, actor: me });
      return row;
    });
    await this.revokeToken(row);
    this.creds.forget(id);
    return { deleted: true };
  }

  /** Google: the refresh token of an older OAuth connection is revoked at Google too. */
  private async revokeToken(row: Doc) {
    if (row.auth_method !== 'oauth2' || row.oauth_provider !== 'google') return;
    const token = this.creds.secrets(row).refreshToken;
    if (!token) return;
    await fetch(`${OAUTH_ENDPOINTS.google.revoke}?token=${encodeURIComponent(token)}`, { method: 'POST', signal: AbortSignal.timeout(10_000) }).catch((e: Error) => this.logger.warn(`Token revoke at Google failed: ${e.message}`));
  }

  /** The provider and its SMTP server for an address (from its domain, then its MX records), to fill the form. */
  async discover(email: string) {
    const { resolveMx } = await import('node:dns/promises');
    const domain = email.split('@')[1] ?? '';
    let mx: string[] = [];
    try {
      mx = await Promise.race([resolveMx(domain).then((r) => r.sort((a, b) => a.priority - b.priority).map((x) => x.exchange)), new Promise<string[]>((r) => setTimeout(() => r([]), 3000).unref())]);
    } catch {
      mx = [];
    }
    const found = detectMailProvider(email, mx);
    return { provider: found.provider, providerName: providerName(found.provider), smtp: found.server };
  }
}
