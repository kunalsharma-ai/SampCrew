import { Inject, Injectable } from '@nestjs/common';
import {
  categoryOfKind, inQuietHours, partForWebPath, kindNeedsAction, resolveNotificationPreferences, type NotificationCategory, type QuietHours, type NotificationPriority, type NotificationView,
} from '@crew/contracts';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { requestContext } from '../context/request-context';
import { type AnyTx, type PlatformTx, type TenantTx, usersTable } from '../database/mongo.service';
import { membersWithPart } from '../entitlements/entitlements.service';
import { recordNoticeForRules, studioForcedFor, studioNoticeContext } from '../../modules/email-studio/studio-hooks';

/**
 * One notification for one or more people. This is the API every module uses (see docs/architecture/notifications.md):
 *
 *   await this.notifications.notify(tx, { membershipIds: [m], kind: 'leave.approved', title: 'Leave approved', link: '/leave' });
 *
 * Only `membershipIds`, `kind` and `title` are needed. Everything else is optional and has a sensible default.
 */
export interface Notice {
  /** Recipients by workspace membership. Suspended members, duplicates and empty values are skipped. */
  membershipIds: (string | null | undefined)[];
  /** What happened, as `module.event` (e.g. `leave.approved`). The prefix decides the category unless one is given. */
  kind: string;
  title: string;
  body?: string;
  /** Path inside the Web Portal, e.g. /leave. Opening the notice goes there. */
  link?: string;
  /** Also send an email (queued in the same transaction, delivered by MailerService), unless the person turned email off for this category. */
  email?: boolean;
  /** Overrides the category worked out from `kind` (contracts NOTIFICATION_CATEGORIES). */
  category?: NotificationCategory;
  /** low, normal (default), high or urgent. High and urgent stand out in the bell and may play a sound. */
  priority?: NotificationPriority;
  /**
   * Repeated events with the same key fold into one unread notice per person instead of piling up (for example one
   * notice per chat conversation: "3 new messages from Asha"). The notice's text is replaced and its count goes up.
   */
  dedupeKey?: string;
  /** The record this is about, so its page can mark its notices read when opened. */
  resource?: { type: string; id: string };
  /** Who caused it; shown as "from" in the Notification Center. Defaults to nobody. */
  actorMembershipId?: string | null;
  /**
   * Issue #174: a notice whose link opens a switchable page goes only to people that page is switched on for (plan,
   * Feature management, Employee Workspace sections, HR Workspace modules). Set true for a notice that must reach
   * people even so (security, sign-in).
   */
  evenIfPageOff?: boolean;
  /**
   * The notice asks the person to do something (decide, complete, acknowledge). Shown as "Action needed" in the bell,
   * Home and the module's page. Worked out from the kind when left out (contracts kindNeedsAction).
   */
  action?: boolean;
  /**
   * Also tell the person who caused it. By default nobody is told about their own action (issue #83: "I approved
   * it, I don't need a notice saying so"); security and system notices always go out.
   */
  includeActor?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * The text of a notice sent by email (issue #142): a greeting by first name, what happened, and the page to open as
 * the last line, which the standard email design shows as a button.
 */
export const NOTICE_EMAIL_REPEAT_MINUTES = 10;

export function noticeEmailText(firstName: string, notice: Pick<Notice, 'title' | 'body'>, url: string): string {
  return [`Hello ${firstName || 'there'},`, notice.body?.trim() || notice.title, `Open in SampCrew: ${url}`].join('\n\n');
}

/** A stored notification as the API returns it; older rows without the newer fields get their derived values. */
export function notificationView(n: Doc, names?: Map<string, string | null>): NotificationView {
  return {
    id: n.id,
    kind: n.kind,
    category: (n.category as NotificationCategory | undefined) ?? categoryOfKind(n.kind),
    priority: (n.priority as NotificationPriority | undefined) ?? 'normal',
    title: n.title,
    body: n.body ?? null,
    link: n.link ?? null,
    count: n.count ?? 1,
    actorName: n.actor_membership_id ? names?.get(n.actor_membership_id) ?? null : null,
    actorMembershipId: (n.actor_membership_id as string | null) ?? null,
    actionRequired: typeof n.action_required === 'boolean' ? n.action_required : kindNeedsAction(n.kind),
    readAt: n.read_at ?? null,
    createdAt: n.created_at,
    updatedAt: n.updated_at ?? n.created_at,
  };
}

/**
 * In-app notifications, their email copies, phone pushes and live updates. Everything is written in the caller's
 * transaction, so a notification exists if and only if the change that caused it was committed, and the live stream
 * only ever shows committed changes.
 */
@Injectable()
export class NotificationService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async notify(tx: TenantTx | PlatformTx, notice: Notice): Promise<number> {
    let ids = [...new Set(notice.membershipIds.filter((x): x is string => !!x))];
    if (!ids.length) return 0;
    const category = notice.category ?? categoryOfKind(notice.kind);
    // Issue #174: nobody hears about a page that is switched off for them.
    const part = notice.link && !notice.evenIfPageOff && category !== 'system' && !notice.kind.startsWith('security.') && !notice.kind.startsWith('auth.') && 'tenantId' in tx
      ? partForWebPath(notice.link) : undefined;
    if (part) ids = await membersWithPart(tx as TenantTx, ids, part.key);
    if (!ids.length) return 0;
    const priority = notice.priority ?? 'normal';
    const memberships = await tx.collection('memberships').find({ id: { $in: ids } });
    const users = await (await usersTable(tx)).find({ id: { $in: memberships.map((m) => m.user_id) } }, { projection: { email: 1, full_name: 1 } });
    const emails = new Map(users.map((u) => [u.id as string, u.email as string]));
    const firstNames = new Map(users.map((u) => [u.id as string, String(u.full_name ?? '').trim().split(/\s+/)[0] ?? '']));
    // The organisation's policy (Super Workspace) sits above each person's own choices.
    const policies = new Map<string, unknown>();
    for (const t of new Set(memberships.map((m) => m.tenant_id as string))) {
      policies.set(t, (await tx.collection('notification_policies').findOne({ tenant_id: t }, { projection: { policy: 1 } }))?.policy);
    }
    const tenantOf = new Map(memberships.map((m) => [m.id as string, m.tenant_id as string]));
    const studio = await studioNoticeContext(tx, [...new Set(memberships.map((m) => m.tenant_id as string))], notice.kind);
    const saved = new Map(
      (await tx.collection('member_preferences').find({ membership_id: { $in: ids } }, { projection: { membership_id: 1, notifications: 1 } }))
        .map((p) => [p.membership_id as string, p.notifications]),
    );
    const resolved = new Map(ids.map((id) => [id, resolveNotificationPreferences(saved.get(id), policies.get(tenantOf.get(id) ?? ''))]));
    const prefs = new Map([...resolved].map(([id, p]) => [id, p.categories[category]]));
    const active = memberships.filter((m) => m.status === 'active').map((m) => ({ id: m.id as string, tenant_id: m.tenant_id as string, email: emails.get(m.user_id)!, firstName: firstNames.get(m.user_id) ?? '' }));
    const live: Doc[] = [];
    // Who caused it, so their own open page does not pop up a notice about what they just did.
    const by = (() => { const a = requestContext.get()?.actor; return a?.kind === 'user' ? a.membershipId : null; })();
    const toActor = notice.includeActor || category === 'system' || notice.kind.startsWith('security.') || notice.kind.startsWith('auth.');
    // Who did it: the notice's own actor when it names one (a scheduled announcement published while someone else
    // opens a feed is still the publisher's), else the person whose request this is.
    const doer = notice.actorMembershipId !== undefined ? notice.actorMembershipId : by;
    for (const r of active) {
      if (doer && r.id === doer && !toActor) continue;
      const channel = prefs.get(r.id) ?? { inApp: true, email: true, push: true, sound: true };
      // Issue #142: the same notice raised again within a few minutes (a double click, a retried job) is emailed once.
      const since = new Date(Date.now() - NOTICE_EMAIL_REPEAT_MINUTES * 60_000);
      const repeat = notice.email
        ? await tx.collection('notifications').exists({ membership_id: r.id, kind: notice.kind, title: notice.title, body: notice.body ?? null, link: notice.link ?? null, $or: [{ created_at: { $gte: since } }, { updated_at: { $gte: since } }] })
        : false;
      if (channel.inApp) {
        const n = await this.store(tx, r, notice, category, priority);
        live.push({ tenant_id: r.tenant_id, membership_ids: [r.id], type: 'notification', data: { notificationId: n.id, folded: n.folded, by } });
        if (!n.folded && channel.push) {
          // A push to each signed-in phone. It carries only the notification id; the app loads the text after sign-in.
          const devices = await tx.collection('mobile_devices').find({ membership_id: r.id, push_token: { $ne: null }, revoked_at: null }, { projection: { _id: 1, tenant_id: 1 } });
          if (devices.length) {
            // Quiet hours hold a phone push until they end (urgent notices go at once); the notice is in the app meanwhile.
            const quiet = resolved.get(r.id)?.quiet;
            const holdUntil = quiet && priority !== 'urgent' ? await this.quietUntil(tx, r.tenant_id, quiet) : null;
            await tx.collection('push_messages').insertMany(devices.map((d) => ({
              tenant_id: d.tenant_id, mobile_device_id: d.id, notification_id: n.id, category, priority, silent: !channel.sound,
              ...(holdUntil ? { next_attempt_at: holdUntil } : {}),
            })));
          }
        }
      }
      // Email Studio (23 December 2026): the Super or HR Workspace can switch the email of a notice on even when the
      // module does not email it; the mailer then designs it (and skips it when Email Studio switches it off).
      const studioOn = !notice.email && studio.forced.size ? studioForcedFor(studio, notice.kind, r.tenant_id) : null;
      if ((notice.email || studioOn) && (channel.email || category === 'system')) {
        if (!repeat || studioOn) {
          await tx.collection('email_messages').insert({
            tenant_id: r.tenant_id, to_email: r.email, subject: notice.title, template: notice.kind,
            text_body: `${noticeEmailText(r.firstName, notice, this.webUrl(notice.link ?? '/'))}\n\n--\nSampCrew by SAMPLEDGE. You received this because you have an account in a SampCrew workspace.`,
            recipient_membership_id: r.id, link: notice.link ?? null, resource_type: notice.resource?.type ?? null, resource_id: notice.resource?.id ?? null,
            ...(studioOn ? { studio_event: studioOn } : {}),
          });
        }
      }
    }
    await recordNoticeForRules(tx, studio, notice, active.map((r) => ({ id: r.id, tenantId: r.tenant_id })));
    if (live.length) await tx.collection('live_events').insertMany(live);
    return active.length;
  }

  /** When the person's quiet hours end, if they are in them now (read in the workspace's time zone), else null. */
  private async quietUntil(tx: TenantTx | PlatformTx, tenantId: string, q: QuietHours): Promise<Date | null> {
    if (!q.enabled) return null;
    let tz = 'UTC';
    try {
      tz = ((await tx.collection('tenants').findOne({ id: tenantId }, { projection: { timezone: 1 } }))?.timezone as string | undefined) ?? 'UTC';
    } catch {
      // Outside a workspace (Console) there is no tenant to read: UTC.
    }
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const now = Number(parts.find((x) => x.type === 'hour')!.value) * 60 + Number(parts.find((x) => x.type === 'minute')!.value);
    if (!inQuietHours(q, now)) return null;
    const end = Number(q.to.slice(0, 2)) * 60 + Number(q.to.slice(3, 5));
    return new Date(Date.now() + (((end - now + 1440) % 1440) || 1440) * 60_000);
  }

  /** Inserts the notice, or folds it into the person's unread notice with the same dedupe key. */
  private async store(tx: TenantTx | PlatformTx, r: { id: string; tenant_id: string }, notice: Notice, category: string, priority: string) {
    const now = new Date();
    const fields = {
      kind: notice.kind, title: notice.title, body: notice.body ?? null, link: notice.link ?? null, category, priority,
      resource_type: notice.resource?.type ?? null, resource_id: notice.resource?.id ?? null, actor_membership_id: notice.actorMembershipId ?? null, updated_at: now,
      action_required: notice.action ?? kindNeedsAction(notice.kind),
    };
    if (notice.dedupeKey) {
      const folded = await tx.collection('notifications').updateAndGet(
        { membership_id: r.id, dedupe_key: notice.dedupeKey, read_at: null },
        { $set: fields, $inc: { count: 1 } },
      );
      if (folded) return { id: folded.id as string, folded: true };
    }
    const n = await tx.collection('notifications').insert({ tenant_id: r.tenant_id, membership_id: r.id, dedupe_key: notice.dedupeKey ?? null, count: 1, ...fields });
    return { id: n.id as string, folded: false };
  }

  /**
   * Tells people's open browsers that something changed (no notification is stored), for example a chat message
   * they are looking at, or a read receipt. Written in the caller's transaction like everything else.
   */
  async signal(tx: TenantTx, membershipIds: (string | null | undefined)[], type: string, data: Record<string, unknown> = {}) {
    const ids = [...new Set(membershipIds.filter((x): x is string => !!x))];
    if (ids.length) await tx.collection('live_events').insert({ tenant_id: tx.tenantId, membership_ids: ids, type, data });
  }

  /**
   * A request was decided: its "please act" notices are done for everyone who can no longer act on it, wherever they
   * are shown (bell, Home, the module page, the phone). Those who still can (`stillActing`) keep theirs.
   */
  async resolveByLink(tx: TenantTx, link: string, stillActing: string[] = []) {
    const rows = await tx.collection('notifications').find({ link, read_at: null, action_required: true, membership_id: { $nin: stillActing } });
    if (!rows.length) return 0;
    const n = await tx.collection('notifications').update({ id: { $in: rows.map((r) => r.id as string) } }, { $set: { read_at: new Date() } });
    // Each person is told which of their own notices closed, so their bell and pages drop exactly those.
    const byMember = new Map<string, string[]>();
    for (const r of rows) byMember.set(r.membership_id as string, [...(byMember.get(r.membership_id as string) ?? []), r.id as string]);
    for (const [m, ids] of byMember) await this.signal(tx, [m], 'notifications.read', { ids });
    return n;
  }

  /** Marks read the caller's notices about one page or record (called when that page is opened). */
  async markReadByLink(tx: TenantTx, membershipId: string, link: string) {
    const n = await tx.collection('notifications').update({ membership_id: membershipId, link, read_at: null }, { $set: { read_at: new Date() } });
    if (n) await this.signal(tx, [membershipId], 'notifications.read');
    return n;
  }

  /**
   * Queues an email. `footer` replaces the default member footer, for example for job applicants, who have no
   * SampCrew account.
   */
  /** Queues an email with a designed HTML body (a leave application form) and its plain-text copy. */
  async queueHtmlEmail(tx: AnyTx, tenantId: string | null, to: string, subject: string, text: string, html: string, template: string) {
    const foot = 'SampCrew by SAMPLEDGE. You received this because you have an account in a SampCrew workspace.';
    await tx.collection('email_messages').insert({ tenant_id: tenantId, to_email: to, subject, text_body: `${text}\n\n--\n${foot}`, html_body: html, template });
  }

  /** The Web Portal address links in emails point to (never with a double slash). */
  webUrl(path = ''): string {
    const base = this.config.WEB_PUBLIC_URL.replace(/\/+$/, '');
    return path ? `${base}${path.startsWith('/') ? path : `/${path}`}` : base;
  }

  async queueEmail(tx: AnyTx, tenantId: string | null, to: string, subject: string, text: string, template: string, footer?: string, more: Record<string, unknown> = {}) {
    const foot = footer ?? 'SampCrew by SAMPLEDGE. You received this because you have an account in a SampCrew workspace.';
    await tx.collection('email_messages').insert({ tenant_id: tenantId, to_email: to, subject, text_body: `${text}\n\n--\n${foot}`, template, ...more });
  }
}
