import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { explainMailError, mailFromLine, type MailProviderKey } from '@crew/contracts';
import { createTransport, type Transporter } from 'nodemailer';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { MongoService as DatabaseService } from '../database/mongo.service';
import { PlatformIntegrationsService } from '../integrations/platform-integrations.service';
import { StorageService } from '../storage/storage.service';
import { connectionTransport, isSignInRefusal } from '../../modules/mail-setup/email-connection-transport';
import { applyCompanyEmailTemplate } from '../../modules/mail-setup/email-templates';
import { companyMailRuntime, connectable } from '../../modules/mail-setup/mail-setup.service';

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

interface QueuedEmail { id: string; tenant_id?: string | null; template?: string | null; to_email: string; cc_emails?: string[] | null; reply_to?: string | null; sender_membership_id?: string | null; subject: string; text_body: string; html_body?: string | null; attempts: number; attachments: EmailAttachment[]; next_attempt_at: Date }

/**
 * Sends queued email over SMTP, with the email settings SAMPLEDGE saved in the Super Admin Console (Integrations),
 * else SMTP_URL from the environment. While email is not set up nothing is sent: messages are marked 'skipped' with
 * a clear reason, so the product never claims an email went out when it did not.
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
  private built?: { hash: string; transport: Transporter; from: string };
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly storage: StorageService,
    private readonly integrations: PlatformIntegrationsService,
  ) {}

  /** Whether an email for this company (or, without one, a platform email) would be sent now. */
  async isConfigured(tenantId?: string | null, senderMembershipId?: string | null) {
    if (await this.integrations.email()) return true;
    if (tenantId && senderMembershipId && (await this.ownMailboxOf(tenantId, senderMembershipId))) return true;
    if (!tenantId) return false;
    return this.db.platform(async (tx) => Boolean(await tx.collection('tenant_mail_settings').findOne({ tenant_id: tenantId, enabled: true })));
  }

  /** Companies' own email servers (Settings > Email setup), rebuilt only when their settings change. */
  private readonly companies = new Map<string, { hash: string; transport: Transporter; from: string; replyTo: string | null }>();
  private async companyTransport(tenantId: string) {
    const r = await this.db.platform((tx) => companyMailRuntime(tx, tenantId, this.config));
    const cached = this.companies.get(tenantId);
    if (!r) {
      cached?.transport.close();
      this.companies.delete(tenantId);
      return null;
    }
    if (cached?.hash === r.hash) return cached;
    cached?.transport.close();
    const built = { hash: r.hash, transport: createTransport(r.transport), from: r.from, replyTo: r.replyTo };
    this.companies.set(tenantId, built);
    return built;
  }

  /**
   * The sender's own connected work mailbox (Email connections), when it is connected for their current work email.
   * Read outside any request, by the sender.
   */
  async ownMailboxOf(tenantId: string, membershipId: string): Promise<{ row: Record<string, unknown>; from: string } | null> {
    return this.db.platform(async (tx) => {
      const e = await tx.collection('employees').findOne({ tenant_id: tenantId, membership_id: membershipId, status: { $ne: 'exited' } }, { projection: { id: 1, work_email: 1, first_name: 1, last_name: 1, preferred_name: 1 } });
      if (!e?.work_email) return null;
      const c = await tx.collection('email_connections').findOne({ tenant_id: tenantId, employee_id: e.id, status: 'connected' });
      if (!c || String(c.email).toLowerCase() !== String(e.work_email).toLowerCase()) return null;
      const name = `${(e.preferred_name as string | null) ?? (e.first_name as string)} ${(e.last_name as string | null) ?? ''}`.trim();
      return { row: c, from: mailFromLine(name, c.email as string) };
    });
  }

  private readonly mailboxes = new Map<string, { hash: string; transport: Transporter }>();
  private async ownTransport(row: Record<string, unknown>): Promise<Transporter> {
    const hash = `${row.id as string}:${new Date(row.updated_at as string).getTime()}`;
    const cached = this.mailboxes.get(row.id as string);
    if (cached?.hash === hash) return cached.transport;
    cached?.transport.close();
    const transport = createTransport(await connectable(connectionTransport(row, this.config), this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true'));
    this.mailboxes.set(row.id as string, { hash, transport });
    return transport;
  }

  /**
   * Sends one email from the sender's own mailbox. True when it went; false when the mailbox could not send it (the
   * email then goes out from the company's address instead). A refused sign-in marks the connection Failed, with the
   * reason, so the Email connections page shows it.
   */
  private async sendFromOwn(m: QueuedEmail, mail: Record<string, unknown>): Promise<string | null> {
    if (!m.tenant_id || !m.sender_membership_id) return null;
    const own = await this.ownMailboxOf(m.tenant_id, m.sender_membership_id).catch(() => null);
    if (!own) return null;
    try {
      const t = await this.ownTransport(own.row);
      await t.sendMail({ ...mail, from: own.from });
      await this.db.platform((tx) => tx.collection('email_connections').updateOne({ id: own.row.id }, { $set: { last_sent_at: new Date() } }));
      return own.row.email as string;
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; message?: string };
      this.logger.warn(`Email ${m.id}: the sender's own mailbox did not send it (${e.message ?? 'error'}); sending from the company address`);
      if (isSignInRefusal(e)) {
        const p = explainMailError(e.message ?? '', own.row.provider as MailProviderKey);
        await this.db.platform((tx) => tx.collection('email_connections').updateOne({ id: own.row.id }, { $set: { status: 'failed', last_check: { at: new Date().toISOString(), ok: false, title: p.title, fix: p.fix, raw: (e.message ?? '').slice(0, 500) } } })).catch(() => undefined);
      }
      return null;
    }
  }

  /** The SMTP transport for the settings in effect, rebuilt only when they change. */
  private async transport(): Promise<{ transport: Transporter; from: string } | null> {
    const e = await this.integrations.email();
    if (!e) return null;
    if (this.built?.hash !== e.hash) {
      this.built?.transport.close();
      this.built = { hash: e.hash, transport: createTransport(e.transport), from: e.from };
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
    for (const c of this.companies.values()) c.transport.close();
    for (const c of this.mailboxes.values()) c.transport.close();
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
      const smtp = await this.transport();
      const update = (id: string, set: Record<string, unknown>, inc?: Record<string, number>) =>
        this.db.platform((tx) => tx.collection('email_messages').updateOne({ id }, { $set: set, ...(inc ? { $inc: inc } : {}) }));
      for (let n = 0; n < batch; n++) {
        // Each message is taken under a short lease and sent outside any transaction, so a retried transaction
        // never sends an email twice.
        const m = await this.claim();
        if (!m) break;
        // A company with its own email server (Settings > Email setup) sends through it, from its own address.
        let company: Awaited<ReturnType<MailerService['companyTransport']>> = null;
        try {
          company = m.tenant_id ? await this.companyTransport(m.tenant_id) : null;
        } catch (err) {
          // The company's server name did not resolve or points somewhere SampCrew does not connect to: retry later.
          const attempts = m.attempts + 1;
          await update(m.id, { attempts, last_error: (err as Error).message.slice(0, 1000), status: attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', next_attempt_at: new Date(Date.now() + Math.min(30 * 2 ** attempts, 3600) * 1000) });
          out.failed++;
          continue;
        }
        const via = company ?? smtp;
        // An employee's own email (to their HR manager and reporting manager) goes out from their own connected mailbox.
        if (m.sender_membership_id) {
          try {
            const attachments = await Promise.all((m.attachments ?? []).map(async (a) => ({ filename: a.filename, contentType: a.contentType, content: await this.read(a.storageKey), ...(a.cid ? { cid: a.cid, contentDisposition: 'inline' as const } : {}) })));
            const made = await this.db.platform((tx) => applyCompanyEmailTemplate(tx, m));
            const sentFrom = await this.sendFromOwn(m, { to: m.to_email, ...(m.cc_emails?.length ? { cc: m.cc_emails } : {}), subject: made.subject, text: m.text_body, ...(made.html ? { html: made.html } : {}), attachments });
            if (sentFrom) {
              await update(m.id, { status: 'sent', sent_at: new Date(), last_error: null, sent_via: 'own_mailbox', sent_from: sentFrom, ...redacted(m) }, { attempts: 1 });
              out.sent++;
              continue;
            }
          } catch (err) {
            this.logger.warn(`Email ${m.id}: own mailbox step failed: ${(err as Error).message}`);
          }
        }
        if (!via) {
          await update(m.id, { status: 'skipped', last_error: 'Email delivery is not set up (Settings > Email setup in the workspace, or Super Admin Console > Integrations > Email)', ...redacted(m) });
          out.skipped++;
          continue;
        }
        try {
          const attachments = await Promise.all((m.attachments ?? []).map(async (a) => ({ filename: a.filename, contentType: a.contentType, content: await this.read(a.storageKey), ...(a.cid ? { cid: a.cid, contentDisposition: 'inline' as const } : {}) })));
          // The company's own email design (Settings > Email templates), when it has one switched on.
          const made = await this.db.platform((tx) => applyCompanyEmailTemplate(tx, m));
          // An email can name its own reply address (an employee's approved-request email) and people in CC.
          const replyTo = m.reply_to ?? company?.replyTo ?? null;
          await via.transport.sendMail({ from: via.from, ...(replyTo ? { replyTo } : {}), to: m.to_email, ...(m.cc_emails?.length ? { cc: m.cc_emails } : {}), subject: made.subject, text: m.text_body, ...(made.html ? { html: made.html } : {}), attachments });
          await update(m.id, { status: 'sent', sent_at: new Date(), last_error: null, sent_via: company ? 'company' : 'sampcrew', sent_from: via.from, ...redacted(m) }, { attempts: 1 });
          out.sent++;
        } catch (err) {
          const attempts = m.attempts + 1;
          const final = attempts >= MAX_ATTEMPTS;
          await update(m.id, {
            attempts, last_error: (err as Error).message.slice(0, 1000), status: final ? 'failed' : 'queued', ...(final ? redacted(m) : {}),
            next_attempt_at: new Date(Date.now() + Math.min(30 * 2 ** attempts, 3600) * 1000),
          });
          this.logger.warn(`Email ${m.id} failed (attempt ${attempts}): ${(err as Error).message}`);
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
