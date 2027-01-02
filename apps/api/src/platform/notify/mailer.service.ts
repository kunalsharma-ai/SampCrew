import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { emailCategoryOf, mailFromLine, routesByCategory, type MailProviderKey } from '@crew/contracts';
import { createTransport, type Transporter } from 'nodemailer';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { MongoService as DatabaseService } from '../database/mongo.service';
import { PlatformIntegrationsService } from '../integrations/platform-integrations.service';
import { StorageService } from '../storage/storage.service';
import { logActivity } from '../../modules/communication-settings/comm-activity';
import { classifyMailError, CommCredentials } from '../../modules/communication-settings/comm-credentials';
import { finishedEmail } from '../../modules/mail-setup/email-templates';
import { studioOutcome, type QueuedForStudio, type StudioOutcome } from '../../modules/email-studio/studio-mail';

/** The same sender address with another display name (Email Studio sender settings). */
function withName(from: string, name: string | null | undefined): string {
  if (!name) return from;
  const email = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  return mailFromLine(name, email);
}

/**
 * A permanent refusal of the recipient by the mail server (550-554 on the address, or every recipient rejected):
 * retrying cannot help, so the email is marked bounced at once.
 */
export function isBounce(err: unknown): boolean {
  const e = err as { responseCode?: number; code?: string; rejected?: string[]; accepted?: string[] };
  if (e?.code === 'EENVELOPE' && (e.rejected?.length ?? 0) > 0 && !(e.accepted?.length)) return true;
  return typeof e?.responseCode === 'number' && e.responseCode >= 550 && e.responseCode <= 554;
}

/** A stored file sent with an email (for example a proposal PDF). */
export interface EmailAttachment {
  filename: string;
  contentType: string;
  storageKey: string;
  /** A picture shown inside the email (<img src="cid:...">) rather than listed as an attachment. */
  cid?: string;
}

const MAX_ATTEMPTS = 5;
/** How long a sender holds a message it took, so another server does not send it too. */
const LEASE_SECONDS = 120;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

interface QueuedEmail extends QueuedForStudio { id: string; tenant_id?: string | null; template?: string | null; to_email: string; cc_emails?: string[] | null; reply_to?: string | null; sender_membership_id?: string | null; bcc_emails?: string[] | null; smtp_connection_id?: string | null; message_id_header?: string | null; in_reply_to?: string | null; references_list?: string[] | null; subject: string; text_body: string; html_body?: string | null; attempts: number; attachments: EmailAttachment[]; next_attempt_at: Date }

/**
 * Sends queued email over SMTP (Mail setup, 16 December 2026: SMTP only, no personal mailboxes). In order: an email
 * that names its SMTP connection (the activity log email) goes through that connection only; an email whose mail
 * category has its own connection goes through that one; the rest through the company connection (the default SMTP
 * connection of Mail setup), else through the email settings SAMPLEDGE saved in the Super Admin Console
 * (Integrations). While email is not set up nothing is sent: messages are marked 'skipped' with a clear reason, so the
 * product never claims an email went out when it did not.
 */
/**
 * Emails that carry a temporary password (the welcome email of a new employee) are not kept once the queue is done
 * with them: the body is replaced, so the password is not stored in the mail queue.
 */
function redacted(m: { template?: string | null }): Record<string, unknown> {
  if (!m.template?.startsWith('employee.welcome')) return {};
  return { text_body: '[Removed after sending: this email carried a temporary password.]', html_body: null };
}

@Injectable()
export class MailerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Mailer');
  private built?: { hash: string; transport: Transporter; from: string; replyTo?: string };
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly storage: StorageService,
    private readonly integrations: PlatformIntegrationsService,
    private readonly creds: CommCredentials,
  ) {}

  /** Whether an email for this company (or, without one, a platform email) would be sent now. */
  async isConfigured(tenantId?: string | null) {
    if (await this.integrations.email()) return true;
    if (!tenantId) return false;
    return this.db.platform(async (tx) => Boolean(await tx.collection('comm_smtp_connections').findOne({ tenant_id: tenantId, is_default: true, status: 'active' })));
  }

  /**
   * The SMTP connection the Super Workspace chose for this email's category (Mail setup), when it is active. A
   * switched-off or deleted one is skipped, so the email still goes out from the company connection.
   */
  async categoryConnection(tenantId: string, template: string | null | undefined): Promise<string | null> {
    if (!routesByCategory(template)) return null;
    const row = await this.db.platform((tx) => tx.collection('comm_settings').findOne({ tenant_id: tenantId }, { projection: { category_routes: 1 } }));
    const id = (row?.category_routes as Record<string, string | null> | undefined)?.[emailCategoryOf(template)];
    if (!id) return null;
    const live = await this.db.platform((tx) => tx.collection('comm_smtp_connections').findOne({ tenant_id: tenantId, id, status: 'active' }, { projection: { id: 1 } }));
    return live ? id : null;
  }

  /** The company connection (Mail setup: the default SMTP connection). */
  private async companyDefault(tenantId: string): Promise<{ smtp: Doc } | null> {
    const smtp = await this.db.platform((tx) => tx.collection('comm_smtp_connections').findOne({ tenant_id: tenantId, is_default: true, status: 'active' }));
    return smtp ? { smtp } : null;
  }

  /** SMTP connections' transports, rebuilt when the connection (or its OAuth access token) changes. */
  private readonly connections = new Map<string, { hash: string; transport: Transporter }>();
  private async smtpTransport(row: Doc): Promise<Transporter> {
    const options = await this.creds.smtpOptions(row);
    const auth = options.auth as { accessToken?: string } | undefined;
    const hash = `${new Date(row.updated_at as string).getTime()}:${options.host as string}:${auth?.accessToken ?? ''}`;
    const cached = this.connections.get(row.id as string);
    if (cached?.hash === hash) return cached.transport;
    cached?.transport.close();
    const transport = createTransport(options);
    this.connections.set(row.id as string, { hash, transport });
    return transport;
  }

  /** Writes what happened to a send on the connection and in the delivery log. */
  private async recordSend(m: QueuedEmail, smtp: Doc, ok: boolean, err?: Error, final = true) {
    const tenantId = m.tenant_id!;
    const provider = smtp.provider as MailProviderKey;
    const problem = err ? classifyMailError(err.message ?? '', provider) : null;
    await this.db.platform(async (tx) => {
      const set: Doc = ok
        ? { last_sent_at: new Date(), last_success_at: new Date(), health: 'ok', rate_limited_until: null }
        : problem!.code === 'rate_limit'
          ? { rate_limited_until: new Date(Date.now() + 15 * 60_000) }
          : ['auth', 'oauth_expired', 'tls', 'private', 'connection'].includes(problem!.code)
            ? { health: 'failed', last_check: { at: new Date().toISOString(), ok: false, title: problem!.title, fix: problem!.fix, raw: (err!.message ?? '').slice(0, 500), code: problem!.code } }
            : {};
      if (Object.keys(set).length) await tx.collection('comm_smtp_connections').updateOne({ tenant_id: tenantId, id: smtp.id }, { $set: set });
      if (ok || final || problem?.code !== 'rate_limit') {
        await logActivity(tx, {
          tenantId, kind: 'smtp', event: ok ? 'sent' : 'send_failed', outcome: ok ? 'ok' : 'failed',
          summary: ok ? `Sent "${m.subject.slice(0, 80)}" to ${m.to_email}` : `Could not send "${m.subject.slice(0, 80)}" to ${m.to_email}: ${problem!.title}${final ? '' : ' (will try again)'}`,
          detail: err ? (err.message ?? '').slice(0, 500) : null,
          connection: { id: smtp.id as string, name: smtp.name as string },
          actor: m.sender_membership_id ? { membershipId: m.sender_membership_id, name: null } : null,
        });
      }
    });
    if (problem?.code === 'oauth_expired') this.creds.forget(smtp.id as string);
  }

  private fromOf(smtp: Doc) {
    return mailFromLine(((smtp.display_name as string) || '').trim(), smtp.email as string);
  }

  /** The SMTP transport for the settings in effect, rebuilt only when they change. */
  private async transport(): Promise<{ transport: Transporter; from: string; replyTo?: string } | null> {
    const e = await this.integrations.email();
    if (!e) return null;
    if (this.built?.hash !== e.hash) {
      this.built?.transport.close();
      this.built = { hash: e.hash, transport: createTransport(e.transport), from: e.from, replyTo: e.replyTo };
    }
    return this.built;
  }

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true') return;
    // Like the outbox: a database blip is logged and retried on the next tick, never an unhandled rejection.
    this.timer = setInterval(() => void this.sendBatch().catch((err: Error) => this.logger.error(`Email batch failed: ${err.message}`)), 2000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.built?.transport.close();
    for (const c of this.connections.values()) c.transport.close();
  }

  private async read(key: string): Promise<Buffer> {
    const { stream } = await this.storage.open(key);
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  }

  /** Sends one batch of due messages. Exposed for tests and for a dedicated worker process. */
  async sendBatch(batch = 25): Promise<{ sent: number; failed: number; skipped: number }> {
    const out = { sent: 0, failed: 0, skipped: 0 };
    if (this.running) return out;
    this.running = true;
    try {
      const platform = await this.transport();
      const update = (id: string, set: Record<string, unknown>, inc?: Record<string, number>) =>
        this.db.platform((tx) => tx.collection('email_messages').updateOne({ id }, { $set: set, ...(inc ? { $inc: inc } : {}) }));
      const retry = (m: QueuedEmail, err: Error) => {
        const attempts = m.attempts + 1;
        const final = attempts >= MAX_ATTEMPTS;
        return { final, set: { attempts, last_error: err.message.slice(0, 1000), status: final ? 'failed' : 'queued', ...(final ? redacted(m) : {}), next_attempt_at: new Date(Date.now() + Math.min(30 * 2 ** attempts, 3600) * 1000) } };
      };
      const limited = (smtp: Doc) => smtp.rate_limited_until && new Date(smtp.rate_limited_until as string) > new Date();
      for (let n = 0; n < batch; n++) {
        // Each message is taken under a short lease and sent outside any transaction, so a retried transaction
        // never sends an email twice.
        const m = await this.claim();
        if (!m) break;
        let mail: Record<string, unknown>;
        let studio: StudioOutcome = { kind: 'none' };
        try {
          const attachments = await Promise.all((m.attachments ?? []).map(async (a) => ({ filename: a.filename, contentType: a.contentType, content: await this.read(a.storageKey), ...(a.cid ? { cid: a.cid, contentDisposition: 'inline' as const } : {}) })));
          // Email Studio first (its design, switches, limits); else the company's own email design (Settings > Email
          // templates) when it has one switched on, else the standard one.
          studio = await studioOutcome(this.db, this.config, m).catch((err: Error) => {
            this.logger.warn(`Email Studio could not prepare email ${m.id}: ${err.message}`);
            return { kind: 'none' } as const;
          });
          if (studio.kind === 'skip') {
            await update(m.id, { status: 'skipped', last_error: studio.reason, ...(studio.set ?? {}), ...redacted(m) });
            out.skipped++;
            continue;
          }
          if (studio.kind === 'defer') {
            await update(m.id, { next_attempt_at: studio.until, last_error: studio.reason });
            continue;
          }
          if (studio.kind === 'render') await update(m.id, studio.set);
          const made = studio.kind === 'render' ? { subject: studio.subject, html: studio.html } : await this.db.platform((tx) => finishedEmail(tx, m));
          mail = {
            to: m.to_email, ...(m.cc_emails?.length ? { cc: m.cc_emails } : {}), ...(m.bcc_emails?.length ? { bcc: m.bcc_emails } : {}),
            subject: made.subject, text: studio.kind === 'render' && studio.text ? studio.text : m.text_body, ...(made.html ? { html: made.html } : {}), attachments,
            ...(studio.kind === 'render' && Object.keys(studio.headers).length ? { headers: studio.headers } : {}),
            ...(m.message_id_header ? { messageId: m.message_id_header } : {}), ...(m.in_reply_to ? { inReplyTo: m.in_reply_to } : {}),
            ...(m.references_list?.length ? { references: m.references_list } : {}),
          };
        } catch (err) {
          const r = retry(m, err as Error);
          await update(m.id, r.set);
          out.failed++;
          continue;
        }

        // 1. An email that names its SMTP connection (the activity log email) goes through that connection only; so does
        // an email whose category has its own connection (Mail setup: notifications, newsletters, payslips...).
        const pinned = m.tenant_id ? m.smtp_connection_id ?? (await this.categoryConnection(m.tenant_id, m.template)) : null;
        if (m.tenant_id && pinned) {
          const smtp = await this.db.platform((tx) => tx.collection('comm_smtp_connections').findOne({ tenant_id: m.tenant_id, id: pinned }));
          const problem = !smtp ? 'The SMTP connection chosen for this email was deleted' : smtp.status !== 'active' ? `The SMTP connection "${smtp.name as string}" is ${smtp.status as string}` : null;
          if (problem || !smtp) {
            await update(m.id, { status: 'failed', last_error: problem, ...redacted(m) });
            out.failed++;
            continue;
          }
          if (limited(smtp)) {
            await update(m.id, { next_attempt_at: new Date(smtp.rate_limited_until as string), last_error: 'The provider is limiting this connection for now; waiting' });
            continue;
          }
          try {
            const t = await this.smtpTransport(smtp);
            const from = withName(this.fromOf(smtp), studio.kind === 'render' ? studio.fromName : null);
            const studioReply = studio.kind === 'render' ? studio.replyTo : null;
            await t.sendMail({ ...mail, from, ...(m.reply_to ? { replyTo: m.reply_to } : studioReply ? { replyTo: studioReply } : smtp.reply_to ? { replyTo: smtp.reply_to } : {}) });
            await update(m.id, { status: 'sent', sent_at: new Date(), last_error: null, sent_via: 'connection', sent_from: smtp.email as string, ...redacted(m) }, { attempts: 1 });
            await this.recordSend(m, smtp, true).catch(() => undefined);
            out.sent++;
          } catch (err) {
            const x = isBounce(err) ? { final: true, set: { status: 'bounced', attempts: m.attempts + 1, last_error: `Bounced: ${(err as Error).message}`.slice(0, 1000), ...redacted(m) } } : retry(m, err as Error);
            await update(m.id, x.set);
            await this.recordSend(m, smtp, false, err as Error, x.final).catch(() => undefined);
            this.logger.warn(`Email ${m.id} through connection ${smtp.name as string} failed (attempt ${m.attempts + 1}): ${(err as Error).message}`);
            out.failed++;
          }
          continue;
        }

        // 2. The company connection, else 3. SampCrew's own email server.
        let company: { smtp: Doc } | null = null;
        let via: { transport: Transporter; from: string } | null = null;
        try {
          company = m.tenant_id ? await this.companyDefault(m.tenant_id) : null;
          if (company && limited(company.smtp)) {
            await update(m.id, { next_attempt_at: new Date(company.smtp.rate_limited_until as string), last_error: 'The provider is limiting the company’s sending account for now; waiting' });
            continue;
          }
          via = company ? { transport: await this.smtpTransport(company.smtp), from: this.fromOf(company.smtp) } : platform;
        } catch (err) {
          // The company's server name did not resolve, points somewhere SampCrew does not connect to, or its sign-in expired.
          const x = retry(m, err as Error);
          await update(m.id, x.set);
          if (company) await this.recordSend(m, company.smtp, false, err as Error, x.final).catch(() => undefined);
          out.failed++;
          continue;
        }
        if (!via) {
          await update(m.id, { status: 'skipped', last_error: 'Email delivery is not set up (Mail setup > SMTP connections in the Super Workspace, or Super Admin Console > Integrations > Email)', ...redacted(m) });
          out.skipped++;
          continue;
        }
        try {
          // An email can name its own reply address (an employee's approved-request email) and people in CC.
          const replyTo = m.reply_to ?? (studio.kind === 'render' ? studio.replyTo : null) ?? ((company ? (company.smtp.reply_to as string | undefined) : platform?.replyTo) || null);
          await via.transport.sendMail({ ...mail, from: withName(via.from, studio.kind === 'render' ? studio.fromName : null), ...(replyTo ? { replyTo } : {}) });
          await update(m.id, { status: 'sent', sent_at: new Date(), last_error: null, sent_via: company ? 'company' : 'sampcrew', sent_from: via.from, ...redacted(m) }, { attempts: 1 });
          if (company) await this.recordSend(m, company.smtp, true).catch(() => undefined);
          out.sent++;
        } catch (err) {
          const x = isBounce(err) ? { final: true, set: { status: 'bounced', attempts: m.attempts + 1, last_error: `Bounced: ${(err as Error).message}`.slice(0, 1000), ...redacted(m) } } : retry(m, err as Error);
          await update(m.id, x.set);
          if (company) await this.recordSend(m, company.smtp, false, err as Error, x.final).catch(() => undefined);
          this.logger.warn(`Email ${m.id} failed (attempt ${m.attempts + 1}): ${(err as Error).message}`);
          out.failed++;
        }
      }
    } finally {
      this.running = false;
    }
    return out;
  }

  /** Takes the oldest message that is due, moving next_attempt_at past the lease. */
  private claim(): Promise<QueuedEmail | undefined> {
    return this.db.platform(async (tx) => {
      const messages = tx.collection<QueuedEmail>('email_messages');
      const now = new Date();
      const m = await messages.findOne({ status: 'queued', next_attempt_at: { $lte: now } }, { sort: { created_at: 1 } });
      if (!m) return undefined;
      // Two senders taking the same message write the same document; MongoDB lets only one transaction commit.
      await messages.updateOne({ id: m.id, next_attempt_at: m.next_attempt_at }, { $set: { next_attempt_at: new Date(now.getTime() + LEASE_SECONDS * 1000) } });
      return m;
    });
  }
}
