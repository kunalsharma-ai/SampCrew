import { Injectable } from '@nestjs/common';
import {
  confirmationDraft, type ConfirmationData, type ConfirmationDraft, type ConfirmationEmailInput,
  type ConfirmationEmailView, type RequestCorrection, type RequestFormKey, type RequestPerson, type RequestView,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { MailerService } from '../../platform/notify/mailer.service';
import { NotificationService } from '../../platform/notify/notification.service';
import { memberIdentities } from '../communication/identity';
import { syncRequestEmails } from './request-email-delivery';
import { RequestsService } from './requests.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = Record<string, any>;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The approved-request email as HTML: the sender's message, then the type's formal record, in the type's colour. */
export function confirmationHtml(d: ConfirmationDraft, body: string, company: string | null): string {
  const paragraphs = body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px;font:14px/1.6 Arial,sans-serif;color:#374151">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const table = (title: string, rows: { label: string; value: string }[]) => `
    <tr><td style="padding:16px 28px 6px;font:600 12px/1.4 Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:${esc(d.accent)}">${esc(title)}</td></tr>
    <tr><td style="padding:0 28px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e5e7eb">
      ${rows.map((r, i) => `<tr style="background:${i % 2 ? '#ffffff' : '#f9fafb'}"><td style="padding:9px 12px;width:40%;font:13px/1.45 Arial,sans-serif;color:#6b7280;border-bottom:1px solid #eef0f3">${esc(r.label)}</td><td style="padding:9px 12px;font:600 13px/1.45 Arial,sans-serif;color:#111827;border-bottom:1px solid #eef0f3">${esc(r.value)}</td></tr>`).join('')}
    </table></td></tr>`;
  return `<!doctype html><html><body style="margin:0;background:#f3f4f6">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:24px 0"><tr><td align="center">
  <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
    <tr><td style="background:${esc(d.accent)};padding:22px 28px;color:#ffffff">
      ${company ? `<div style="font:600 12px/1.4 Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;opacity:.85">${esc(company)}</div>` : ''}
      <div style="font:700 21px/1.3 Arial,sans-serif;margin-top:4px">${esc(d.title)}</div>
      <div style="font:13px/1.4 Arial,sans-serif;margin-top:6px;opacity:.9">For records only: this request is already approved. No further approval is needed.</div>
    </td></tr>
    <tr><td style="padding:22px 28px 4px">${paragraphs}</td></tr>
    ${d.sections.map((s) => table(s.title, s.rows)).join('')}
    <tr><td style="padding:18px 28px 26px;font:12px/1.6 Arial,sans-serif;color:#6b7280">Sent from SampCrew by the employee named above. Replies go to them.</td></tr>
  </table></td></tr></table></body></html>`;
}

/** The plain-text copy: the message, then the record. */
export function confirmationText(d: ConfirmationDraft, body: string): string {
  return [body, '', ...d.sections.flatMap((s) => [s.title.toUpperCase(), ...s.rows.map((r) => `${r.label}: ${r.value}`), ''])].join('\n');
}

/**
 * Approved-request emails (30 November 2026, Kunal's spec). After every approver approved a request, its requester
 * emails it to their HR manager (To) and reporting manager (CC), or whoever they choose from the directory, as the
 * formal record. Each type has its own email (see @crew/contracts request-forms.ts). Sending it never starts another
 * approval and never changes the request: it is documentation only. An email is "sent" only once the mail server
 * accepted it; failed sends can be retried, and every send is kept against the request.
 */
@Injectable()
export class RequestEmailsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly requests: RequestsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly mailer: MailerService,
  ) {}

  /** The caller's own approved request (anything else cannot be emailed). */
  private async approvedOwn(tx: TenantTx, id: string): Promise<{ row: Doc; view: RequestView }> {
    const actor = requestContext.tenantActor();
    const row = await this.requests.visible(tx, id, actor.membershipId);
    if (row.requester_membership_id !== actor.membershipId) throw Errors.forbidden('Only the person who raised the request can email its approval');
    const view = await this.requests.viewOf(tx, row);
    if (!view.can.email) throw Errors.conflict('not_approved', 'Only a fully approved request can be emailed. It is sent after approval, as a record.');
    return { row, view };
  }

  /** Everything the email is made from, read from the request and the people on it. */
  private async dataOf(tx: TenantTx, row: Doc, view: RequestView, toName: string | null): Promise<ConfirmationData> {
    const c = await this.requests.circle(tx, row.requester_membership_id);
    const people = await this.requests.peopleOf(tx, [c.manager, c.hr[0]]);
    const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1 } });
    const le = c.employee?.current_legal_entity_id ? await tx.collection('legal_entities').findOne({ id: c.employee.current_legal_entity_id }, { projection: { name: 1 } }) : null;
    const approvedBy = view.approvers.filter((a) => a.status === 'approved').map((a) => `${a.name}${a.designation ? ` (${a.designation})` : ` (${a.levelLabel})`}`);
    const lastApproval = view.approvers.map((a) => a.decidedAt).filter((d): d is string => Boolean(d)).sort().at(-1) ?? view.decidedAt;
    const leave = view.leave;
    const half = leave && leave.duration === 'half' && view.startDate === view.endDate ? (leave.startHalf === 'second_half' ? 'second_half' : 'first_half') : null;
    return {
      formKey: view.formKey as RequestFormKey,
      company: (le?.name as string | undefined) ?? (tenant?.name as string | undefined) ?? null,
      employee: {
        name: view.requester.name, code: view.requester.employeeCode, designation: view.requester.designation, department: view.requester.department,
        reportingManager: c.manager ? people.get(c.manager)?.name ?? null : null, hrManager: c.hr[0] ? people.get(c.hr[0])?.name ?? null : null,
      },
      request: {
        ref: view.ref, typeLabel: view.kindLabel, leaveTypeName: leave?.leaveTypeName ?? null, appliedOn: view.createdAt.slice(0, 10),
        startDate: view.startDate, endDate: view.endDate, startTime: view.startTime, endTime: view.endTime, workedOn: view.workedOn,
        days: leave ? leave.days : String(view.days), half, durationLabel: leave ? (leave.duration === 'half' ? 'Half day' : leave.duration === 'hours' ? 'Hours' : 'Full day') : null,
        reason: view.reason, remarks: view.details.remarks ?? null, workLocation: view.details.workLocation ?? null,
        correction: (view.details.correction as RequestCorrection | undefined) ?? null, extraHours: view.details.extraHours ?? null, handover: leave?.handoverTo ?? null,
        approvedBy, approvalDate: lastApproval ? lastApproval.slice(0, 10) : null,
      },
      toName,
    };
  }

  syncDelivery(tx: TenantTx, requestIds?: string[]) {
    return syncRequestEmails(this.db, tx, requestIds);
  }

  private async viewsOf(tx: TenantTx, rows: Doc[]): Promise<ConfirmationEmailView[]> {
    const who = await memberIdentities(tx, rows.flatMap((r) => [...r.to_membership_ids, ...r.cc_membership_ids]));
    const person = (ids: string[], emails: string[]) => ids.map((m, i) => ({ membershipId: m, name: who.get(m)?.name ?? 'Unnamed', email: emails[i] ?? who.get(m)?.email ?? '' }));
    return rows.map((r) => ({
      id: r.id, requestId: r.request_id, formKey: r.form_key, subject: r.subject,
      to: person(r.to_membership_ids, r.to_emails), cc: person(r.cc_membership_ids, r.cc_emails),
      status: r.status, error: r.error ?? null, attempts: r.attempts ?? 0, createdAt: iso(r.created_at)!, sentAt: iso(r.sent_at),
      canRetry: r.status === 'failed' || r.status === 'not_sent',
    }));
  }

  /** The email to send: the type's draft, who it goes to by default (HR manager in To, reporting manager in CC), and earlier sends. */
  draft(id: string) {
    return this.db.tenant(async (tx) => {
      const { row, view } = await this.approvedOwn(tx, id);
      const c = await this.requests.circle(tx, row.requester_membership_id);
      // To: the HR manager (else the primary approver). CC: the reporting manager, when not already in To.
      const toId = c.hr[0] ?? view.approvers[0]?.membershipId ?? null;
      const ccId = c.manager && c.manager !== toId ? c.manager : null;
      const people = await this.requests.peopleOf(tx, [toId, ccId]);
      const tag = (m: string | null, roleLabel: string, role: RequestPerson['role']) => (m && people.get(m) ? [{ ...people.get(m)!, role, roleLabel }] : []);
      const to = tag(toId, c.hr[0] === toId ? 'Your HR manager' : 'Primary approver', c.hr[0] === toId ? 'hr' : null);
      const cc = tag(ccId, 'Your reporting manager', 'manager');
      const draft = confirmationDraft(await this.dataOf(tx, row, view, to[0]?.name ?? null));
      await this.syncDelivery(tx, [id]);
      const history = await tx.collection('request_emails').find({ request_id: id }, { sort: { created_at: -1 }, limit: 20 });
      const actor = requestContext.tenantActor();
      return {
        request: view, draft, to, cc,
        // Suggested people: approvers of this request, the manager and HR (the directory has everyone else).
        suggested: [...(await this.requests.peopleOf(tx, [...view.approvers.map((a) => a.membershipId), c.manager, ...c.hr.slice(0, 3)])).values()],
        mailReady: await this.mailer.isConfigured(actor.tenantId),
        history: await this.viewsOf(tx, history),
      };
    });
  }

  /** Sends the email (documentation only: the request and its approval are not touched). */
  send(id: string, input: ConfirmationEmailInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const { row, view } = await this.approvedOwn(tx, id);
      // Issue #198: one email per approved request. While one is with the mail server, or once it was accepted, a second
      // send is refused (a failed one is sent again with Retry, or replaced by a new one).
      await this.syncDelivery(tx, [id]);
      const latest = (await tx.collection('request_emails').find({ request_id: id }, { sort: { created_at: -1 }, limit: 1, projection: { status: 1 } }))[0];
      if (latest?.status === 'sending') throw Errors.conflict('email_in_progress', 'This approved request is already being emailed. Wait until it shows Sent or Failed.');
      if (latest?.status === 'sent') throw Errors.conflict('already_emailed', 'This approved request was already emailed. Its email shows as Sent.');
      const all = [...input.toIds, ...input.ccIds];
      if (all.includes(actor.membershipId)) throw Errors.badRequest('self_recipient', 'You get a copy as the sender. Choose the people the email is for.');
      const active = await tx.collection('memberships').find({ id: { $in: all }, status: 'active' }, { projection: { _id: 1 } });
      if (active.length !== new Set(all).size) throw Errors.badRequest('unknown_person', 'Someone you chose is not an active member of this workspace');
      const who = await memberIdentities(tx, [...all, actor.membershipId]);
      const missing = all.filter((m) => !who.get(m)?.email);
      if (missing.length) throw Errors.badRequest('no_email', `${missing.map((m) => who.get(m)?.name ?? 'Someone').join(', ')} has no email address in SampCrew`);
      const toEmails = input.toIds.map((m) => who.get(m)!.email!);
      const ccEmails = input.ccIds.map((m) => who.get(m)!.email!);
      // The record in the email is built here from the request, never from what the browser sent.
      const draft = confirmationDraft(await this.dataOf(tx, row, view, who.get(input.toIds[0]!)?.name ?? null));
      const message = await tx.collection('email_messages').insert({
        tenant_id: actor.tenantId, to_email: toEmails.join(', '), cc_emails: ccEmails, reply_to: who.get(actor.membershipId)?.email ?? null, sender_membership_id: actor.membershipId,
        subject: input.subject, text_body: confirmationText(draft, input.body), html_body: confirmationHtml(draft, input.body, await this.companyName(tx)),
        template: `request.confirmation.${draft.formKey}`,
      });
      const email = await tx.collection('request_emails').insert({
        request_id: id, sender_membership_id: actor.membershipId, form_key: draft.formKey, to_membership_ids: input.toIds, cc_membership_ids: input.ccIds,
        to_emails: toEmails, cc_emails: ccEmails, subject: input.subject, body: input.body, email_message_id: message.id, status: 'sending', attempts: 1,
      });
      await tx.collection('staff_request_events').insert({ request_id: id, action: 'emailed', membership_id: actor.membershipId, comment: `To ${input.toIds.map((m) => who.get(m)?.name).join(', ')}${input.ccIds.length ? `, CC ${input.ccIds.map((m) => who.get(m)?.name).join(', ')}` : ''}`, round: row.round ?? 1 });
      await this.audit.record(tx, {
        action: 'staff_request.confirmation_emailed', resourceType: 'staff_request', resourceId: id,
        changes: { formKey: draft.formKey, to: input.toIds, cc: input.ccIds, subject: input.subject }, metadata: { reference: view.ref, emailId: email.id },
      });
      await this.notifications.signal(tx, [actor.membershipId], 'approvals.changed');
      return (await this.viewsOf(tx, [(await tx.collection('request_emails').findOne({ id: email.id }))!]))[0]!;
    });
  }

  private async companyName(tx: TenantTx) {
    return ((await tx.collection('tenants').findOne({}, { projection: { name: 1 } }))?.name as string | undefined) ?? null;
  }

  /** Sends a failed (or not sent) email again, to the same people with the same words. */
  retry(id: string, emailId: string) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const { row, view } = await this.approvedOwn(tx, id);
      await this.syncDelivery(tx, [id]);
      const e = await tx.collection('request_emails').findOne({ id: emailId, request_id: id });
      if (!e) throw Errors.notFound('Email');
      if (e.status !== 'failed' && e.status !== 'not_sent') throw Errors.conflict('invalid_state', e.status === 'sent' ? 'This email was already sent' : 'This email is still being sent');
      const newer = await tx.collection('request_emails').exists({ request_id: id, id: { $ne: emailId }, status: { $in: ['sending', 'sent'] } });
      if (newer) throw Errors.conflict('already_emailed', 'Another email for this approved request is being sent or was sent already.');
      const draft = confirmationDraft(await this.dataOf(tx, row, view, null));
      const company = await this.companyName(tx);
      const message = await tx.collection('email_messages').insert({
        tenant_id: actor.tenantId, to_email: (e.to_emails as string[]).join(', '), cc_emails: e.cc_emails, reply_to: (await memberIdentities(tx, [actor.membershipId])).get(actor.membershipId)?.email ?? null, sender_membership_id: actor.membershipId,
        subject: e.subject, text_body: confirmationText(draft, e.body), html_body: confirmationHtml(draft, e.body, company), template: `request.confirmation.${e.form_key}`,
      });
      await tx.collection('request_emails').updateOne({ id: emailId }, { $set: { email_message_id: message.id, status: 'sending', error: null, sent_at: null }, $inc: { attempts: 1 } });
      await this.audit.record(tx, { action: 'staff_request.confirmation_retried', resourceType: 'staff_request', resourceId: id, metadata: { emailId } });
      return (await this.viewsOf(tx, [(await tx.collection('request_emails').findOne({ id: emailId }))!]))[0]!;
    });
  }

  /** Every email sent for one request, newest first, with its delivery status. */
  history(id: string) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      await this.requests.visible(tx, id, actor.membershipId);
      await this.syncDelivery(tx, [id]);
      return { items: await this.viewsOf(tx, await tx.collection('request_emails').find({ request_id: id }, { sort: { created_at: -1 }, limit: 50 })) };
    });
  }
}
