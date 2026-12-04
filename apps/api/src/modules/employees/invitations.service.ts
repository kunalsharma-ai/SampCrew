import { Inject, Injectable } from '@nestjs/common';
import {
  inviteRecipients, missingOfferFields, type InvitationStatus, type InvitationView, type InviteDelivery, type OfferSalaryLine, type WelcomeEmailData,
  type WelcomeOffer, welcomeEmailHtml, welcomeEmailSubject, welcomeEmailText,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { type EmailAttachment, MailerService } from '../../platform/notify/mailer.service';
import { StorageService } from '../../platform/storage/storage.service';
import { offerLetterFile } from '../offer-letters/offer-letter-document';
import { displayName } from './employee-view';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = Record<string, any>;

/** The template name of the welcome email: the mailer removes its body once sent, so the password is not kept. */
export const WELCOME_TEMPLATE = 'employee.welcome';
/** An offer letter emailed to someone who already signs in with their own password (no temporary password). */
export const OFFER_LETTER_TEMPLATE = 'employee.offer_letter';
const LOGO_CID = 'company-logo';

/** What goes with the email when an offer letter is attached (4 December 2026, Kunal). */
export interface OfferForEmail { offerLetterId: string; note?: string | null }

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/**
 * The welcome email of a new employee (Add Employee redesign, 1 December 2026): their sign-in name (the work email), a
 * temporary password, how to sign in and change it, the onboarding documents HR asked for and what happens next. It
 * goes to the work email, the personal email, or a separate copy to each, and every send is kept against the
 * employee with its delivery status (sent only once the mail server accepted it).
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly mailer: MailerService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Whether email is set up for this company (its own server, or SampCrew's). */
  mailReady() {
    return this.mailer.isConfigured(requestContext.tenantActor().tenantId);
  }

  /** What the email says, read from the record (never from what the browser sent). */
  async emailData(tx: TenantTx, e: Doc, temporaryPassword: string): Promise<Omit<WelcomeEmailData, 'toPersonal'>> {
    const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1, brand_color: 1 } });
    const [designation, department] = await Promise.all([
      e.current_designation_id ? tx.collection('designations').findOne({ id: e.current_designation_id }, { projection: { name: 1 } }) : null,
      e.current_department_id ? tx.collection('departments').findOne({ id: e.current_department_id }, { projection: { name: 1 } }) : null,
    ]);
    const people = await tx.collection('employees').find({ id: { $in: [e.current_manager_employee_id, e.hr_manager_employee_id].filter(Boolean) } }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, work_email: 1 } });
    const person = (id: unknown) => people.find((p) => p.id === id);
    const manager = person(e.current_manager_employee_id);
    const hr = person(e.hr_manager_employee_id);
    const requests = await tx.collection('document_requests').find({ employee_id: e.id, checklist_id: { $ne: null }, status: { $nin: ['cancelled', 'completed'] } }, { sort: { created_at: 1 }, projection: { title: 1, mandatory: 1, library_item_id: 1 } });
    const items = new Map((await tx.collection('onboarding_doc_items').find({ id: { $in: requests.map((r) => r.library_item_id).filter(Boolean) } }, { projection: { description: 1 } })).map((i) => [i.id as string, i]));
    // Questions go to the HR manager; without one, to whoever sends the invitation.
    const me = requestContext.tenantActor();
    const sender = me.membershipId ? (await tx.collection('memberships').findOne({ id: me.membershipId }, { projection: { user_id: 1 } })) : null;
    const senderEmail = sender ? ((await tx.unscoped('users').findOne({ id: sender.user_id }, { projection: { email: 1 } }))?.email as string | undefined) ?? null : null;
    return {
      company: (tenant?.name as string | undefined) ?? 'your new company',
      firstName: (e.preferred_name as string | null) || (e.first_name as string),
      fullName: `${e.first_name} ${e.last_name ?? ''}`.trim(),
      username: e.work_email,
      temporaryPassword,
      loginUrl: `${this.config.WEB_PUBLIC_URL}/login`,
      joiningDate: e.date_of_joining ?? null,
      designation: (designation?.name as string | undefined) ?? null,
      department: (department?.name as string | undefined) ?? null,
      reportingManager: manager ? displayName(manager as never) : ((e.manager_name as string | null) ?? null),
      hrManager: hr ? { name: displayName(hr as never), email: (hr.work_email as string | null) ?? null } : e.hr_manager_name ? { name: e.hr_manager_name as string, email: null } : null,
      documents: requests.map((r) => ({ name: r.title as string, description: (items.get(r.library_item_id)?.description as string | undefined) ?? null, mandatory: r.mandatory !== false })),
      supportEmail: senderEmail,
      accent: (tenant?.brand_color as string | null) ?? null,
    };
  }

  /**
   * The offer letter to attach (4 December 2026, Kunal): linked to this employee, made final when it is still a draft
   * (every required detail filled in, else the send is refused and nothing goes), and rendered as the PDF the employee
   * receives, stored for the mail queue.
   */
  async prepareOffer(tx: TenantTx, employeeId: string, offer: OfferForEmail): Promise<{ attachment: EmailAttachment; offer: WelcomeOffer; letterId: string }> {
    const row = await tx.collection('offer_letters').findOne({ id: offer.offerLetterId });
    if (!row) throw Errors.notFound('Offer letter');
    if (row.employee_id && row.employee_id !== employeeId) throw Errors.conflict('offer_letter_other_employee', 'This offer letter belongs to another employee');
    const set: Record<string, unknown> = {};
    if (!row.employee_id) set.employee_id = employeeId;
    if (row.status === 'draft') {
      const missing = missingOfferFields(row.values ?? {}, (row.salary ?? []) as OfferSalaryLine[]);
      if (missing.length) throw Errors.validation(missing.map((f) => ({ path: `offerLetter.${f.key}`, message: `Offer letter: ${f.label} is needed before it can be sent` })));
      set.status = 'final';
      set.finalized_at = new Date();
    }
    if (Object.keys(set).length) {
      await tx.collection('offer_letters').updateOne({ id: row.id }, { $set: set });
      Object.assign(row, set);
      if (set.status) await this.audit.record(tx, { action: 'offer_letter.finalized', resourceType: 'offer_letter', resourceId: row.id, changes: { status: { from: 'draft', to: 'final' }, reason: 'sent to the employee' } });
    }
    const file = await offerLetterFile(tx, this.storage, row, 'pdf');
    const key = this.storage.newKey(requestContext.tenantActor().tenantId);
    await this.storage.put(key, file.content);
    const values = (row.values ?? {}) as Record<string, string>;
    return {
      letterId: row.id,
      attachment: { filename: file.fileName, contentType: 'application/pdf', storageKey: key },
      offer: {
        code: row.code, title: row.title, fileName: file.fileName, designation: values.designation || null, joiningDate: values.date_of_joining || null,
        acceptBy: values.acceptance_by || null, note: offer.note?.trim() || null,
      },
    };
  }

  /** Keeps the send on the letter, newest first, with the queued emails so its delivery can be shown. */
  private async recordOfferSend(tx: TenantTx, letterId: string, to: string[], withLogin: boolean, messageIds: string[]) {
    const row = await tx.collection('offer_letters').findOne({ id: letterId }, { projection: { sends: 1 } });
    const sends = [{ at: new Date().toISOString(), to, with_login: withLogin, by: requestContext.tenantActor().membershipId ?? null, email_message_ids: messageIds }, ...((row?.sends ?? []) as unknown[])].slice(0, 20);
    await tx.collection('offer_letters').updateOne({ id: letterId }, { $set: { sends } });
    await this.audit.record(tx, { action: 'offer_letter.sent', resourceType: 'offer_letter', resourceId: letterId, changes: { to, withLogin } });
  }

  /** The company logo (Email signatures settings) as an inline picture of the email, when there is one. */
  private async logo(tx: TenantTx): Promise<EmailAttachment | null> {
    const s = await tx.collection('signature_settings').findOne({}, { projection: { logo_key: 1, logo_content_type: 1 } });
    if (!s?.logo_key || !s.logo_content_type) return null;
    return { filename: s.logo_content_type === 'image/png' ? 'logo.png' : 'logo.jpg', contentType: s.logo_content_type, storageKey: s.logo_key, cid: LOGO_CID };
  }

  /**
   * Queues the welcome email(s) for an employee whose login has just been given this temporary password, and keeps a
   * record of the send. Runs in the caller's transaction: the login and the email go together or not at all. With an
   * offer letter, the letter goes as a PDF attachment of the same email.
   */
  async queueWelcome(tx: TenantTx, employeeId: string, deliverTo: InviteDelivery, temporaryPassword: string, opts: { offer?: OfferForEmail } = {}): Promise<InvitationView> {
    const actor = requestContext.tenantActor();
    const e = await tx.collection('employees').findOne({ id: employeeId });
    if (!e) throw Errors.notFound('Employee');
    const r = inviteRecipients(deliverTo, e.work_email, e.personal_email);
    if (r.problem) throw Errors.badRequest('invite_recipient', r.problem);
    const data = await this.emailData(tx, e, temporaryPassword);
    const offer = opts.offer ? await this.prepareOffer(tx, employeeId, opts.offer) : null;
    const logo = await this.logo(tx);
    const attachments = [...(offer ? [offer.attachment] : []), ...(logo ? [logo] : [])];
    const emails: Doc[] = [];
    for (const to of r.to) {
      const d: WelcomeEmailData = { ...data, toPersonal: to.kind === 'personal', signIn: 'temporary', offer: offer?.offer ?? null, logoCid: logo ? LOGO_CID : null };
      const m = await tx.collection('email_messages').insert({
        tenant_id: actor.tenantId, to_email: to.email, subject: welcomeEmailSubject(d), text_body: welcomeEmailText(d), html_body: welcomeEmailHtml(d),
        template: WELCOME_TEMPLATE, reply_to: data.hrManager?.email ?? data.supportEmail ?? null, ...(attachments.length ? { attachments } : {}),
      });
      emails.push({ kind: to.kind, email: to.email, email_message_id: m.id, status: 'sending', error: null, sent_at: null });
    }
    const row = await tx.collection('employee_invitations').insert({
      employee_id: employeeId, deliver_to: deliverTo, emails, username: e.work_email, documents: data.documents.map((x) => x.name), sent_by_membership_id: actor.membershipId,
      ...(offer ? { offer_letter_id: offer.letterId } : {}),
    });
    await tx.collection('employees').updateOne({ id: employeeId }, { $set: { invited_at: new Date(), invitation_id: row.id } });
    await this.audit.record(tx, {
      action: 'employee.invitation_sent', resourceType: 'employee', resourceId: employeeId,
      changes: { deliverTo, to: r.to.map((x) => x.email), documents: data.documents.length, ...(offer ? { offerLetter: offer.offer.code } : {}) },
    });
    if (offer) await this.recordOfferSend(tx, offer.letterId, r.to.map((x) => x.email), true, emails.map((x) => x.email_message_id));
    return (await this.views(tx, [row]))[0]!;
  }

  /**
   * The offer letter by email to someone who already signs in with their own password: the same designed email with
   * the letter attached, their sign-in name and the documents still to upload, without a temporary password.
   */
  async queueOfferOnly(tx: TenantTx, employeeId: string, deliverTo: InviteDelivery, offer: OfferForEmail): Promise<{ to: string[] }> {
    const actor = requestContext.tenantActor();
    const e = await tx.collection('employees').findOne({ id: employeeId });
    if (!e) throw Errors.notFound('Employee');
    const r = inviteRecipients(deliverTo, e.work_email, e.personal_email);
    if (r.problem) throw Errors.badRequest('invite_recipient', r.problem);
    const data = await this.emailData(tx, e, '');
    const prepared = await this.prepareOffer(tx, employeeId, offer);
    const logo = await this.logo(tx);
    const attachments = [prepared.attachment, ...(logo ? [logo] : [])];
    const ids: string[] = [];
    for (const to of r.to) {
      const d: WelcomeEmailData = { ...data, toPersonal: to.kind === 'personal', signIn: 'existing', offer: prepared.offer, logoCid: logo ? LOGO_CID : null };
      const m = await tx.collection('email_messages').insert({
        tenant_id: actor.tenantId, to_email: to.email, subject: welcomeEmailSubject(d), text_body: welcomeEmailText(d), html_body: welcomeEmailHtml(d),
        template: OFFER_LETTER_TEMPLATE, reply_to: data.hrManager?.email ?? data.supportEmail ?? null, attachments,
      });
      ids.push(m.id);
    }
    await this.recordOfferSend(tx, prepared.letterId, r.to.map((x) => x.email), false, ids);
    return { to: r.to.map((x) => x.email) };
  }

  /** Copies delivery results from the mail queue: sent once the server accepted it, not sent when email is not set up. */
  private async sync(tx: TenantTx, rows: Doc[]) {
    const waiting = rows.filter((r) => (r.emails as Doc[]).some((x) => x.status === 'sending'));
    if (!waiting.length) return;
    const ids = waiting.flatMap((r) => (r.emails as Doc[]).filter((x) => x.status === 'sending').map((x) => x.email_message_id));
    const messages = await this.db.platform((p) => p.collection('email_messages').find({ id: { $in: ids } }, { projection: { status: 1, last_error: 1, sent_at: 1 } }));
    const byId = new Map(messages.map((m) => [m.id as string, m]));
    for (const r of waiting) {
      let changed = false;
      const emails = (r.emails as Doc[]).map((x) => {
        const m = byId.get(x.email_message_id);
        if (x.status !== 'sending' || !m) return x;
        if (m.status === 'queued') {
          if (m.last_error && m.last_error !== x.error) { changed = true; return { ...x, error: m.last_error }; }
          return x;
        }
        changed = true;
        const status: InvitationStatus = m.status === 'sent' ? 'sent' : m.status === 'skipped' ? 'not_sent' : 'failed';
        return { ...x, status, error: status === 'sent' ? null : ((m.last_error as string | undefined) ?? 'The mail server did not accept the email'), sent_at: m.sent_at ?? null };
      });
      if (changed) {
        await tx.collection('employee_invitations').updateOne({ id: r.id }, { $set: { emails } });
        r.emails = emails;
      }
    }
  }

  async views(tx: TenantTx, rows: Doc[]): Promise<InvitationView[]> {
    await this.sync(tx, rows);
    const names = await membershipUserNames(tx, rows.map((r) => r.sent_by_membership_id).filter(Boolean));
    return rows.map((r) => ({
      id: r.id, deliverTo: r.deliver_to, username: r.username, documents: r.documents ?? [],
      emails: (r.emails as Doc[]).map((x) => ({ kind: x.kind, email: x.email, status: x.status, error: x.error ?? null, sentAt: iso(x.sent_at) })),
      sentBy: r.sent_by_membership_id ? names.get(r.sent_by_membership_id) ?? null : null, createdAt: iso(r.created_at)!,
    }));
  }

  /** Every invitation sent to one employee, newest first. */
  async history(tx: TenantTx, employeeId: string): Promise<InvitationView[]> {
    return this.views(tx, await tx.collection('employee_invitations').find({ employee_id: employeeId }, { sort: { created_at: -1 }, limit: 20 }));
  }
}
