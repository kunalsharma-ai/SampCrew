import {
  innerBody,
  plainText,
  renderStudioEmail,
  splitEmailFooter,
  studioEscape,
  studioEvent,
  studioEventForTemplate,
  studioValue,
  type StudioAudience,
  type StudioEventDef,
  type StudioVars,
} from '@crew/contracts';
import { randomToken } from '../../platform/auth/crypto';
import type { AppConfig } from '../../platform/config/config';
import type { MongoService as DatabaseService, PlatformTx } from '../../platform/database/mongo.service';
import {
  artBaseUrl,
  brandFor,
  cachedRules,
  companySettings,
  consoleBrand,
  eventSending,
  platformStudio,
  templateById,
  templateForSend,
  baseTemplate,
  type Doc,
  type ResolvedTemplate,
} from './studio-core';
import { asEmployee, asRecipient, companyVars, personVars, resourceVars } from './studio-vars';

/** What Email Studio does with one queued email at the moment it is sent. */
export type StudioOutcome =
  | { kind: 'none' }
  | { kind: 'skip'; reason: string; set?: Doc }
  | { kind: 'defer'; until: Date; reason: string }
  | { kind: 'render'; subject: string; html: string; text: string | null; fromName: string | null; replyTo: string | null; headers: Record<string, string>; set: Doc };

export interface QueuedForStudio {
  id: string;
  tenant_id?: string | null;
  template?: string | null;
  to_email: string;
  subject: string;
  text_body: string;
  html_body?: string | null;
  studio_event?: string | null;
  studio_vars?: Record<string, string | null> | null;
  studio_template_id?: string | null;
  resource_type?: string | null;
  resource_id?: string | null;
  link?: string | null;
  recipient_membership_id?: string | null;
  subject_membership_id?: string | null;
  hr_workspace_id?: string | null;
  sender_level?: string | null;
  rule_id?: string | null;
  comm_account_id?: string | null;
}

/** Emails Email Studio never redesigns: the activity log (a plain record by design) and tests of other designers. */
const LEFT_ALONE = /^(comm\.activity_log|email_template\.test|salary\.payslip\.test|communication\.email)/;
const LINK_LINE = /^(?:([^\n:]{2,60}):\s*)?(https?:\/\/[^\s<>"]+)$/;

/**
 * The message SampCrew wrote, ready for the "SampCrew message" block: without its greeting (the design has its own),
 * paragraphs and links kept, and its last "Open ...: https://..." line taken out to become the design's button.
 */
export function messageParts(text: string): { html: string; text: string; actionUrl: string | null; actionLabel: string | null } {
  const { message } = splitEmailFooter(text);
  let paras = message.trim().split(/\n{2,}/);
  if (paras.length > 1 && /^(hello|hi|dear)\b[^\n]{0,60},?$/i.test(paras[0]!.trim())) paras = paras.slice(1);
  let actionUrl: string | null = null;
  let actionLabel: string | null = null;
  const last = paras[paras.length - 1];
  if (last) {
    const lines = last.split('\n');
    const m = LINK_LINE.exec(lines[lines.length - 1]!.trim());
    if (m) {
      actionUrl = m[2]!;
      actionLabel = (m[1] ?? 'Open link').trim().replace(/^Open SampCrew$/i, 'Open in SampCrew');
      const rest = lines.slice(0, -1).join('\n').trim();
      paras = rest ? [...paras.slice(0, -1), rest] : paras.slice(0, -1);
    }
  }
  const html = paras
    .map(
      (p) =>
        `<p style="margin:0 0 14px">${studioEscape(p)
          .replace(/\n/g, '<br>')
          .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:inherit;text-decoration:underline">$1</a>')}</p>`,
    )
    .join('');
  return { html, text: paras.join('\n\n'), actionUrl, actionLabel };
}

/** The level of a member in a company: Super, HR or Employee Workspace. */
export async function levelOf(tx: PlatformTx, tenantId: string, membershipId: string | null): Promise<'super' | 'hr' | 'employee' | null> {
  if (!membershipId) return null;
  const roles = await tx.collection('roles').find({ tenant_id: tenantId, is_system: true, key: { $in: ['super_workspace', 'hr_workspace'] } }, { projection: { id: 1, key: 1 } });
  const assigned = await tx.collection('role_assignments').find({ tenant_id: tenantId, membership_id: membershipId, role_id: { $in: roles.map((r) => r.id) } }, { projection: { role_id: 1 } });
  const keys = new Set(assigned.map((a) => roles.find((r) => r.id === a.role_id)?.key as string));
  return keys.has('super_workspace') ? 'super' : keys.has('hr_workspace') ? 'hr' : 'employee';
}

/** Start of the next day (UTC): when a company over its daily limit sends again. */
const nextDay = () => {
  const d = new Date();
  d.setUTCHours(24, 0, 0, 0);
  return d;
};

/** Replaces links with SampCrew's click counter and adds the open-tracking picture (only where the company switched tracking on). */
function track(html: string, base: string, token: string, skip: string[]): { html: string; links: string[] } {
  const links: string[] = [];
  const out = html.replace(/href="(https?:\/\/[^"]+)"/g, (all, url: string) => {
    if (skip.includes(url) || url.startsWith(base)) return all;
    links.push(url.replace(/&amp;/g, '&'));
    return `href="${base}/c/${token}/${links.length - 1}"`;
  });
  return { html: out.replace('</body>', `<img src="${base}/o/${token}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;opacity:0"></body>`), links };
}

/**
 * Email Studio's part in sending one email (called by the mailer for every queued email):
 *  - not a company email: SAMPLEDGE's emails (password resets) get the Console design while Email Studio is on;
 *  - the company has no Email Studio (Console, plan): nothing changes (kind none);
 *  - the activity's email is switched off, or the person unsubscribed from it: not sent (skip), never for security emails;
 *  - the company is over its daily limit: waits until tomorrow (security emails never wait);
 *  - else the email gets its template, branding, variables, sender name and (if switched on) tracking.
 */
export async function studioOutcome(db: DatabaseService, config: Pick<AppConfig, 'API_PUBLIC_URL' | 'WEB_PUBLIC_URL'>, m: QueuedForStudio): Promise<StudioOutcome> {
  const template = m.template ?? '';
  if (!m.studio_event && (LEFT_ALONE.test(template) || m.comm_account_id)) return { kind: 'none' };
  const links = `${config.API_PUBLIC_URL.replace(/\/+$/, '')}/api/v1/email-links`;
  const web = config.WEB_PUBLIC_URL.replace(/\/+$/, '');

  if (!m.tenant_id) return consoleEmail(db, config, m, web);

  const tenantId = m.tenant_id;
  const rules = await cachedRules(db, tenantId);
  if (!rules.on) return m.studio_event ? { kind: 'skip', reason: 'Not sent: Email Studio is switched off for this company.' } : { kind: 'none' };

  return db.platform(async (tx) => {
    const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1, timezone: 1 } });
    const tz = (tenant?.timezone as string | undefined) || 'UTC';
    const recipient = await personVars(tx, tenantId, tz, { membershipId: m.recipient_membership_id, email: m.to_email });
    const level = await levelOf(tx, tenantId, recipient.membershipId);
    const audience: StudioAudience = /^(candidate|career)\./.test(template) ? 'candidate' : level === 'super' ? 'super' : level === 'hr' ? 'hr' : 'employee';
    const e: StudioEventDef | undefined = m.studio_event ? studioEvent(m.studio_event) : studioEventForTemplate(template, audience);
    if (!e) return { kind: 'none' };

    const res = await resourceVars(tx, tenantId, tz, m.resource_type, m.resource_id);
    const subjectPerson = m.subject_membership_id || res._employeeId ? await personVars(tx, tenantId, tz, { membershipId: m.subject_membership_id, employeeId: res._employeeId ?? null }) : recipient;
    const hrGroup = m.hr_workspace_id ?? subjectPerson.hrGroup ?? recipient.hrGroup;
    const settings = await companySettings(tx, tenantId);
    const set: Doc = { studio_event: e.key, studio_category: e.category, recipient_membership_id: recipient.membershipId, hr_workspace_id: hrGroup };

    // Switched off (Console, Super Workspace, HR Workspace)? Module emails were asked for by the module, so "default" sends.
    const isTest = template === 'studio.test';
    if (!e.security && !isTest) {
      const state = eventSending(e, rules, settings, hrGroup, m.studio_event && !template.startsWith('studio.') ? 'forced' : true);
      if (!state.on) return { kind: 'skip', reason: `Not sent: "${e.name}" emails are switched off in Email Studio (${state.blockedBy}).`, set };
      const unsub = await tx.collection('email_studio_unsubscribes').exists({ tenant_id: tenantId, email: m.to_email.toLowerCase(), category: { $in: [e.category, `event:${e.key}`] } });
      if (unsub && (!e.essential || (await tx.collection('email_studio_unsubscribes').exists({ tenant_id: tenantId, email: m.to_email.toLowerCase(), category: `event:${e.key}` })))) {
        return { kind: 'skip', reason: `Not sent: ${m.to_email} unsubscribed from "${e.name}" emails.`, set };
      }
      if (rules.dailyLimit > 0) {
        const since = new Date();
        since.setUTCHours(0, 0, 0, 0);
        const sent = await tx.collection('email_messages').count({ tenant_id: tenantId, status: 'sent', sent_at: { $gte: since }, studio_event: { $ne: null } });
        if (sent >= rules.dailyLimit)
          return { kind: 'defer', until: nextDay(), reason: `Waiting: the company reached its Email Studio limit of ${rules.dailyLimit} emails today (Console). It goes out tomorrow.` };
      }
    }

    const chosen: ResolvedTemplate | null = m.studio_template_id ? await templateById(tx, tenantId, m.studio_template_id) : null;
    const found = chosen ?? (await templateForSend(tx, tenantId, e, { recipientMembershipId: recipient.membershipId, hrGroup }));
    if (!found) return { kind: 'none' };
    // A test send renders the editor's working copy, exactly as it was on screen.
    const { _test_template: testJson, ...studioVars } = (m.studio_vars ?? {}) as Record<string, string | null | undefined>;
    let t: ResolvedTemplate = found;
    if (isTest && typeof testJson === 'string') {
      try {
        const w = JSON.parse(testJson) as Partial<ResolvedTemplate>;
        t = {
          ...found,
          subject: `[Test] ${w.subject ?? found.subject}`,
          preheader: w.preheader ?? found.preheader,
          design: w.design ?? found.design,
          useBrandColours: Boolean(w.useBrandColours),
          blocks: w.blocks ?? found.blocks,
          html: w.html ?? null,
        };
      } catch {
        // Unreadable copy: the saved template is used.
      }
    }

    const brand = await brandFor(tx, config, tenantId, hrGroup, rules.allowBranding && settings.distribution.hr.capabilities.includes('branding'));
    const senderLevel = (m.sender_level as 'super' | 'hr' | 'employee' | null) ?? (t.scope === 'hr' ? 'hr' : 'super');
    const sender = settings.senders[senderLevel] ?? settings.senders.super;
    if (sender?.signature) brand.signatureText = sender.signature;

    const fromModule = !m.studio_event || m.text_body.trim().length > 0;
    const msg = m.html_body ? null : fromModule ? messageParts(m.text_body) : null;
    const action = msg?.actionUrl ?? (m.link ? `${web}${m.link.startsWith('/') ? m.link : `/${m.link}`}` : null) ?? `${web}/`;
    const vars: StudioVars = {
      ...companyVars(tenant, brand, tz, web),
      ...asEmployee(subjectPerson.vars),
      ...asRecipient(recipient.vars),
      recipient_email: m.to_email,
      ...Object.fromEntries(Object.entries(res).filter(([k]) => !k.startsWith('_'))),
      notice_title: m.subject,
      message: msg?.text ?? null,
      action_url: action,
      action_label: msg?.actionLabel ?? 'Open in SampCrew',
      ...studioVars,
    };
    const token = randomToken(18);
    const unsubscribeUrl = !e.essential && !e.security ? `${links}/u/${token}` : null;
    const out = renderStudioEmail({
      design: t.design,
      useBrandColours: t.useBrandColours,
      subject: t.subject,
      preheader: t.preheader,
      blocks: t.blocks,
      html: t.html,
      vars,
      brand,
      artBaseUrl: artBaseUrl(config),
      messageHtml: m.html_body ? innerBody(m.html_body) : (msg?.html ?? null),
      unsubscribeUrl,
      footerNote: `This email was sent to ${m.to_email} by ${studioValue(vars, 'company_name')} through SampCrew.`,
    });
    let html = out.html;
    let trackLinks: string[] = [];
    if (settings.tracking && !e.security) {
      const tr = track(html, links, token, unsubscribeUrl ? [unsubscribeUrl] : []);
      html = tr.html;
      trackLinks = tr.links;
    }
    return {
      kind: 'render',
      subject: out.subject,
      html,
      // Module emails keep the text SampCrew wrote; Email Studio's own emails get the text of the design.
      text: fromModule && m.text_body.trim() ? null : plainText({ blocks: t.blocks, vars, brand, unsubscribeUrl, html: t.html }),
      fromName: sender?.fromName || null,
      replyTo: sender?.replyTo || null,
      headers: unsubscribeUrl ? { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : ({} as Record<string, string>),
      set: { ...set, studio_template_id: t.id, sender_level: senderLevel, track_token: token, track_links: trackLinks, ...(sender?.fromName ? { from_name: sender.fromName } : {}) },
    };
  });
}

/** SAMPLEDGE's own emails (no company): the Console's templates and branding, while Email Studio is on in the Console. */
async function consoleEmail(db: DatabaseService, config: Pick<AppConfig, 'API_PUBLIC_URL' | 'WEB_PUBLIC_URL'>, m: QueuedForStudio, web: string): Promise<StudioOutcome> {
  return db.platform(async (tx) => {
    const p = await platformStudio(tx);
    if (!p.enabled) return { kind: 'none' };
    const e = studioEventForTemplate(m.template ?? '', 'employee');
    if (!e || !e.security) return { kind: 'none' };
    const t = await baseTemplate(tx, e);
    const brand = consoleBrand(p);
    const msg = m.html_body ? null : messageParts(m.text_body);
    const vars: StudioVars = {
      company_name: brand.companyName,
      app_url: web,
      recipient_email: m.to_email,
      notice_title: m.subject,
      message: msg?.text ?? null,
      action_url: msg?.actionUrl ?? `${web}/`,
      action_label: msg?.actionLabel ?? 'Open SampCrew',
      current_year: String(new Date().getUTCFullYear()),
    };
    const out = renderStudioEmail({
      design: t.design,
      subject: t.subject,
      preheader: t.preheader,
      blocks: t.blocks,
      html: t.html,
      vars,
      brand,
      artBaseUrl: artBaseUrl(config),
      messageHtml: m.html_body ? innerBody(m.html_body) : (msg?.html ?? null),
      footerNote: `This email was sent to ${m.to_email} by SampCrew.`,
    });
    return {
      kind: 'render',
      subject: out.subject,
      html: out.html,
      text: null,
      fromName: null,
      replyTo: null,
      headers: {},
      set: { studio_event: e.key, studio_category: e.category, studio_template_id: t.id, sender_level: 'console' },
    };
  });
}
