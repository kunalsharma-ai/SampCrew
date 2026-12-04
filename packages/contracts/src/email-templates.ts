import { z } from 'zod';

/**
 * Company email templates (issue #89 point 13): a company imports its own HTML design, for every email it sends
 * (layout) or for one kind of email. The message SampCrew writes goes where the template has {{content}}.
 * Without an active template an email goes out as plain text, as before.
 */
export const EMAIL_TEMPLATE_KEYS = ['layout', 'account', 'notification', 'recruitment', 'communication'] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];
export const EMAIL_TEMPLATE_LABEL: Record<EmailTemplateKey, { name: string; description: string }> = {
  layout: { name: 'Every email', description: 'Used for every email your company sends, unless a kind below has its own template.' },
  account: { name: 'Logins and invitations', description: 'Invitations to SampCrew, new logins and workspace setup emails.' },
  notification: { name: 'Notifications', description: 'Approvals, reminders, leave, attendance, documents and other notices sent by email.' },
  recruitment: { name: 'Candidates', description: 'Emails to job applicants: application received, interviews, offers and messages.' },
  communication: { name: 'Emails from HR', description: 'Emails HR writes to employees from Communication.' },
};

/** The kind of template an email uses, from the template name the email was queued with. */
export function emailTemplateGroup(template: string | null | undefined): Exclude<EmailTemplateKey, 'layout'> {
  const t = template ?? '';
  if (t.startsWith('candidate.')) return 'recruitment';
  if (t.startsWith('communication.')) return 'communication';
  if (t === 'invitation' || t.startsWith('membership.') || t.startsWith('tenant.') || t.startsWith('auth.')) return 'account';
  return 'notification';
}

export const EMAIL_PLACEHOLDERS = [
  { key: 'content', description: 'The message itself. Required.' },
  { key: 'subject', description: 'The email subject.' },
  { key: 'company_name', description: 'Your company name.' },
  { key: 'recipient_email', description: 'Who the email is going to.' },
  { key: 'year', description: 'The current year, for a copyright line.' },
] as const;

export const EMAIL_TEMPLATE_MAX_CHARS = 200_000;

/** Takes out what email clients block anyway and what could run code in a preview: scripts, handlers, javascript: links. */
export function cleanEmailHtml(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<(iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(iframe|object|embed|form|meta|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"');
}

export const emailTemplateInput = z.object({
  name: z.string().trim().max(120).optional(),
  /** The subject line; {{subject}} keeps the one SampCrew wrote. Empty keeps it unchanged. */
  subject: z.string().trim().max(300).optional(),
  html: z.string().max(EMAIL_TEMPLATE_MAX_CHARS, 'The template is too large: keep it under 200 KB').refine((h) => /\{\{\s*content\s*\}\}/.test(h), 'Put {{content}} where the message should go'),
  active: z.boolean().default(true),
  sourceFileName: z.string().trim().max(200).optional(),
}).strict();
export type EmailTemplateInput = z.infer<typeof emailTemplateInput>;
export const emailTemplatePreviewInput = z.object({ html: z.string().max(EMAIL_TEMPLATE_MAX_CHARS), subject: z.string().max(300).optional() }).strict();
export const emailTemplateTestInput = z.object({ sendTo: z.email().max(254), html: z.string().max(EMAIL_TEMPLATE_MAX_CHARS).optional(), subject: z.string().max(300).optional() }).strict();

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** Plain text as HTML paragraphs, with links clickable. */
export function textToHtml(text: string): string {
  return text.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join('\n');
}

export interface EmailVars { content: string; subject: string; company_name: string; recipient_email: string; year: string }

/** Fills a template. {{content}} is HTML already; every other value is escaped. Unknown placeholders are left empty. */
export function renderEmailTemplate(html: string, vars: EmailVars): string {
  return cleanEmailHtml(html).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k: string) => (k === 'content' ? vars.content : k in vars ? escapeHtml(String(vars[k as keyof EmailVars])) : ''));
}

export function renderEmailSubject(subject: string | null | undefined, vars: Pick<EmailVars, 'subject' | 'company_name'>): string {
  if (!subject?.trim()) return vars.subject;
  return subject.replace(/\{\{\s*(subject|company_name)\s*\}\}/g, (_, k: 'subject' | 'company_name') => vars[k]).slice(0, 300);
}

/** The starting point offered in the editor: a clean, branded layout to adjust or replace with an imported file. */
export const DEFAULT_EMAIL_LAYOUT = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2430">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0">
      <tr><td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
          <tr><td style="background:#1f2a44;color:#ffffff;padding:20px 28px;font-size:18px;font-weight:bold">{{company_name}}</td></tr>
          <tr><td style="padding:28px;font-size:15px;line-height:1.55">{{content}}</td></tr>
          <tr><td style="padding:16px 28px;border-top:1px solid #e6e8ec;color:#6b7280;font-size:12px">&copy; {{year}} {{company_name}}. This email was sent to {{recipient_email}}.</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

export const SAMPLE_EMAIL_TEXT = 'Hello Priya,\n\nYour leave request for 2 days from 12 December was approved.\n\nOpen SampCrew: https://app.sampcrew.com/leave';

/**
 * Issue #142: every email SampCrew writes itself goes out in one standard design when the company has no template of
 * its own: the company name on top, the subject as the heading, the message, a button for the link it carries and
 * the same footer every time. Emails people write (Email page, Communication) and finished designs (payslips, welcome,
 * announcements) keep their own form.
 */
export function isSystemEmail(m: { template?: string | null; comm_account_id?: string | null; html_body?: string | null }): boolean {
  if (m.html_body || m.comm_account_id) return false;
  const t = m.template ?? '';
  return t !== 'email_template.test' && !t.startsWith('communication.');
}

/** The footer line queueEmail adds after "--", and the message before it. */
export function splitEmailFooter(text: string): { message: string; footer: string | null } {
  const i = text.lastIndexOf('\n\n--\n');
  return i < 0 ? { message: text, footer: null } : { message: text.slice(0, i), footer: text.slice(i + 5).trim() || null };
}

/** A line "Label: https://..." (or a bare link) that ends a paragraph becomes a button with that label. */
const LINK_LINE = /^(?:([^\n:]{2,60}):\s*)?(https?:\/\/[^\s<>"]+)$/;

export function emailButton(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="border-radius:6px;background:#1f2a44"><a href="${escapeHtml(href)}" style="display:inline-block;padding:11px 22px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px">${escapeHtml(label)}</a></td></tr></table>`;
}

/** Plain-text message as the standard email body: paragraphs, links clickable, a trailing link line as a button. */
export function systemEmailContent(text: string): string {
  return text.trim().split(/\n{2,}/).map((p) => {
    const lines = p.split('\n');
    const last = lines[lines.length - 1]!.trim();
    const m = LINK_LINE.exec(last);
    if (!m) return textToHtml(p);
    const label = (m[1] ?? 'Open link').trim().replace(/^Open SampCrew$/i, 'Open in SampCrew');
    const before = lines.slice(0, -1).join('\n').trim();
    return `${before ? textToHtml(before) : ''}${emailButton(label, m[2]!)}<p style="margin:0 0 14px;font-size:12px;color:#6b7280">If the button does not work, copy this link into your browser: <a href="${escapeHtml(m[2]!)}" style="color:#6b7280">${escapeHtml(m[2]!)}</a></p>`;
  }).join('\n');
}

export function systemEmailHtml(p: { subject: string; text: string; company: string; recipientEmail: string; year?: string }): string {
  const { message, footer } = splitEmailFooter(p.text);
  const company = escapeHtml(p.company || 'SampCrew');
  const foot = escapeHtml(footer ?? 'SampCrew by SAMPLEDGE.');
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2430">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0">
      <tr><td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
          <tr><td style="background:#1f2a44;color:#ffffff;padding:18px 28px;font-size:17px;font-weight:bold">${company}</td></tr>
          <tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;line-height:1.3">${escapeHtml(p.subject)}</td></tr>
          <tr><td style="padding:8px 28px 14px;font-size:15px;line-height:1.55">${systemEmailContent(message)}</td></tr>
          <tr><td style="padding:16px 28px;border-top:1px solid #e6e8ec;color:#6b7280;font-size:12px;line-height:1.5">${foot}<br>&copy; ${escapeHtml(p.year ?? String(new Date().getUTCFullYear()))} ${company}. This email was sent to ${escapeHtml(p.recipientEmail)}.</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}
