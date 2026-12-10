import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import {
  ACTIVITY_MAIL_CATEGORIES, ACTIVITY_MAIL_DEFAULT_CATEGORIES, activityActionLabel, activityCategoryOf, EMAIL_CATEGORIES, EMAIL_CATEGORY_INFO,
  emailCategoryOf, emailTypeLabel, routesByCategory, type EmailCategory,
  type ActivityMailCategory, type CommHealth, type CommConnectionStatus, type CommSendingInput, type CommSendingView,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { logActivity } from './comm-activity';
import { commActor, requireSuper } from './comm-scope';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** Most items read from each source in one run (one run every 30 seconds per company). */
const BATCH = 200;
/** Lines in one summary email; the rest are counted. */
const DIGEST_LINES = 500;
/** Punches are read once they are this old, so a punch whose save is still finishing is never skipped. */
const PUNCH_LAG_MS = 20_000;
const TICK_MS = 30_000;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

const SOURCE_LABEL: Record<string, string> = {
  web: 'Web Portal', mobile: 'phone app', qr: 'QR kiosk', device: 'biometric device', import: 'import', correction: 'attendance correction',
};

/** One thing that happened, as one line of the log. */
interface Item {
  at: Date;
  category: ActivityMailCategory;
  /** Short, for the subject of an instant email: "Asha Rao checked in". */
  title: string;
  /** Every detail, one per line. */
  lines: string[];
}

/** "10 Dec 2026, 09:02" in the company's time zone. */
function when(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  } catch {
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
}

/** "Asha Rao <asha@acme.com>" -> "Asha Rao (asha@acme.com)": the log reads cleanly in any mail client. */
const who = (label: string | null | undefined) => (label ? label.replace(/\s*<([^>]+)>\s*$/, ' ($1)') : 'System');

/**
 * Sending rules and the activity log email (10 December 2026, Kunal).
 *
 * The activity log reads two sources, each from where it stopped last time:
 *  - punches (attendance_events), in arrival order: check-in, check-out, breaks, from every channel;
 *  - the audit trail (audit_events), in chain order (chain_seq), which already records every leave, request, approval,
 *    people change and setting change, with who did it.
 * It then queues either one email per activity or one summary, through the chosen SMTP connection only. It starts
 * from the moment it is switched on: nothing from before is sent.
 */
@Injectable()
export class CommActivityMailService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('ActivityLogEmail');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly platform: PlatformIntegrationsService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true') return;
    this.timer = setInterval(() => void this.runDue().catch((e: Error) => this.logger.error(`Activity log tick failed: ${e.message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Settings (Super Workspace)
  // ---------------------------------------------------------------------------------------------------------------

  private async superOnly(tx: TenantTx) {
    requireSuper(await commActor(tx), 'Only the Super Workspace sets the company’s sending rules and the activity log email');
  }

  view(): Promise<CommSendingView> {
    return this.db.tenant(async (tx) => {
      await this.superOnly(tx);
      return this.viewOf(tx);
    });
  }

  private async viewOf(tx: TenantTx): Promise<CommSendingView> {
    const row = await tx.collection('comm_settings').findOne({});
    const smtp = await tx.collection('comm_smtp_connections').find({}, { sort: { is_default: -1, name: 1 } });
    const def = smtp.find((s) => s.is_default && s.status === 'active');
    const platformFallback = Boolean(await this.platform.email());
    const chosen = row?.activity_mail_smtp_id ? smtp.find((s) => s.id === row.activity_mail_smtp_id) : null;
    const route = row?.activity_mail_smtp_id
      ? chosen && chosen.status === 'active' ? `${chosen.name as string} (${chosen.email as string})` : null
      : def ? `the company connection, ${def.name as string} (${def.email as string})` : platformFallback ? 'SampCrew’s own email server (no company connection yet)' : null;
    // The outgoing queue is read on the platform side (a workspace transaction may only add to it), for this company only.
    const recent = await this.db.platform((p) => p.collection('email_messages').find({ tenant_id: tx.tenantId, template: { $in: ['comm.activity_log', 'comm.activity_log.digest', 'comm.activity_log.test'] } }, { sort: { created_at: -1 }, limit: 10, projection: { id: 1, subject: 1, status: 1, created_at: 1, sent_at: 1, last_error: 1 } }));
    // The email types sent in the last 90 days, by category.
    const since = new Date(Date.now() - 90 * 86_400_000);
    const sent = await this.db.platform((p) => p.collection('email_messages').aggregate([
      { $match: { tenant_id: tx.tenantId, created_at: { $gte: since } } },
      { $group: { _id: '$template', sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $in: ['$status', ['failed', 'skipped']] }, 1, 0] } }, lastAt: { $max: '$created_at' } } },
    ]));
    const routes = (row?.category_routes as Record<string, string | null> | undefined) ?? {};
    const companyRoute = def ? `the company connection, ${def.name as string} (${def.email as string})` : platformFallback ? 'SampCrew’s own email server (no company connection yet)' : null;
    const categories = EMAIL_CATEGORIES.map((key) => {
      const id = routes[key] ?? null;
      const c = id ? smtp.find((x) => x.id === id) : null;
      return {
        key, ...EMAIL_CATEGORY_INFO[key], smtpConnectionId: id,
        // A switched-off or deleted connection is skipped: the company connection sends instead.
        route: c && c.status === 'active' ? `${c.name as string} (${c.email as string})` : companyRoute,
        types: sent
          .map((g) => ({ template: (g.id as string | null) ?? '', sent: g.sent as number, failed: g.failed as number, lastAt: iso(g.lastAt) }))
          .filter((g) => g.template && routesByCategory(g.template) && emailCategoryOf(g.template) === key)
          .map((g) => ({ ...g, label: emailTypeLabel(g.template) }))
          .sort((a, b) => b.sent + b.failed - (a.sent + a.failed)),
      };
    });
    return {
      categories,
      company: def ? { id: def.id as string, name: def.name as string, email: def.email as string, health: def.health as CommHealth, status: def.status as CommConnectionStatus } : null,
      platformFallback,
      forceDefaultSender: Boolean(row?.force_default_sender),
      connections: smtp.filter((s) => s.status === 'active').map((s) => ({ id: s.id as string, name: s.name as string, email: s.email as string, isDefault: Boolean(s.is_default), health: s.health as CommHealth })),
      activityMail: {
        enabled: Boolean(row?.activity_mail_enabled),
        to: (row?.activity_mail_to as string | undefined) ?? '',
        smtpConnectionId: (row?.activity_mail_smtp_id as string | undefined) ?? null,
        route,
        mode: (row?.activity_mail_mode as 'instant' | 'digest' | undefined) ?? 'instant',
        everyMinutes: (row?.activity_mail_every_min as number | undefined) ?? 60,
        categories: row ? (row.activity_mail_categories as ActivityMailCategory[]) : [...ACTIVITY_MAIL_DEFAULT_CATEGORIES],
        lastSentAt: iso(row?.activity_last_sent_at),
        lastError: (row?.activity_last_error as string | undefined) ?? null,
        sentCount: (row?.activity_sent_count as number | undefined) ?? 0,
        recent: recent.map((m) => ({ id: m.id as string, subject: m.subject as string, status: m.status as string, at: iso(m.sent_at ?? m.created_at)!, error: (m.last_error as string | undefined) ?? null })),
        updatedAt: iso(row?.updated_at),
        updatedBy: (row?.updated_by_name as string | undefined) ?? null,
      },
    };
  }

  save(input: CommSendingInput): Promise<CommSendingView> {
    return this.db.tenant(async (tx) => {
      await this.superOnly(tx);
      const a = input.activityMail;
      if (a.smtpConnectionId) {
        const s = await tx.collection('comm_smtp_connections').findOne({ id: a.smtpConnectionId });
        if (!s) throw Errors.validation([{ path: 'activityMail.smtpConnectionId', message: 'That SMTP connection does not exist' }]);
        if (s.status !== 'active') throw Errors.validation([{ path: 'activityMail.smtpConnectionId', message: `The SMTP connection "${s.name as string}" is switched off: activate it first` }]);
      }
      const routes: Partial<Record<EmailCategory, string>> = {};
      for (const [cat, id] of Object.entries(input.categoryRoutes ?? {}) as [EmailCategory, string | null][]) {
        if (!id) continue;
        const s = await tx.collection('comm_smtp_connections').findOne({ id });
        if (!s) throw Errors.validation([{ path: `categoryRoutes.${cat}`, message: 'That SMTP connection does not exist' }]);
        if (s.status !== 'active') throw Errors.validation([{ path: `categoryRoutes.${cat}`, message: `The SMTP connection "${s.name as string}" is switched off: activate it first` }]);
        routes[cat] = id;
      }
      const before = await tx.collection('comm_settings').findOne({});
      const me = requestContext.tenantActor();
      const set: Doc = {
        force_default_sender: input.forceDefaultSender, category_routes: routes,
        activity_mail_enabled: a.enabled, activity_mail_to: a.to || null, activity_mail_smtp_id: a.smtpConnectionId,
        activity_mail_mode: a.mode, activity_mail_every_min: a.everyMinutes,
        activity_mail_categories: ACTIVITY_MAIL_CATEGORIES.filter((c) => a.categories.includes(c)),
        updated_by: me.membershipId, updated_by_name: me.label,
      };
      // Switched on (or on for the first time): the log starts now, nothing from before is sent.
      if (a.enabled && !before?.activity_mail_enabled) Object.assign(set, await this.startCursors(tx, tx.tenantId), { activity_last_error: null, activity_last_run_at: new Date() });
      if (before) await tx.collection('comm_settings').updateOne({ id: before.id }, { $set: set });
      else await tx.collection('comm_settings').insert({ tenant_id: tx.tenantId, ...set });
      const changes: string[] = [];
      if (Boolean(before?.force_default_sender) !== input.forceDefaultSender) changes.push(input.forceDefaultSender ? 'every email now goes out from the company connection' : 'people’s own sending accounts are used again');
      if (Boolean(before?.activity_mail_enabled) !== a.enabled) changes.push(a.enabled ? `activity log email switched on (${a.to})` : 'activity log email switched off');
      else if (a.enabled) changes.push(`activity log email settings changed (${a.to})`);
      const beforeRoutes = (before?.category_routes as Record<string, string> | undefined) ?? {};
      for (const cat of EMAIL_CATEGORIES) if ((beforeRoutes[cat] ?? null) !== (routes[cat] ?? null)) changes.push(`${EMAIL_CATEGORY_INFO[cat].label} now go out through ${routes[cat] ? 'their own connection' : 'the company connection'}`);
      await this.audit.record(tx, {
        action: 'comms.sending_rules_changed', resourceType: 'comm_settings', resourceId: (before?.id as string | undefined) ?? null,
        changes: { forceDefaultSender: input.forceDefaultSender, categoryRoutes: routes, activityMail: { enabled: a.enabled, to: a.to, smtpConnectionId: a.smtpConnectionId, mode: a.mode, everyMinutes: a.everyMinutes, categories: a.categories } },
      });
      await logActivity(tx, { kind: 'config', event: 'sending_rules_changed', summary: `Sending rules: ${changes.join('; ') || 'saved'}`, actor: { membershipId: me.membershipId, name: me.label } });
      return this.viewOf(tx);
    });
  }

  /** Queues a test email to the log address now, through the log's route. */
  sendTest(): Promise<{ queued: true; to: string; route: string }> {
    return this.db.tenant(async (tx) => {
      await this.superOnly(tx);
      const row = await tx.collection('comm_settings').findOne({});
      const to = row?.activity_mail_to as string | undefined;
      if (!to) throw Errors.badRequest('no_address', 'Save the activity log address first.');
      const r = await this.route(tx, tx.tenantId, row!);
      if ('problem' in r) throw Errors.badRequest('no_route', r.problem);
      const tenant = await tx.collection('tenants').findOne({ id: tx.tenantId }, { projection: { name: 1, timezone: 1 } });
      const me = requestContext.tenantActor();
      await tx.collection('email_messages').insert({
        tenant_id: tx.tenantId, to_email: to, template: 'comm.activity_log.test', smtp_connection_id: r.smtpId,
        subject: `[Activity log] Test from ${(tenant?.name as string | undefined) ?? 'SampCrew'}`,
        text_body: [
          `This is a test of the SampCrew activity log email, sent ${when(new Date(), (tenant?.timezone as string | undefined) ?? 'UTC')} by ${who(me.label)}.`,
          '',
          `It went out through ${r.label}.`,
          row!.activity_mail_enabled ? 'The activity log is switched on: check-ins, check-outs and the other activities you ticked arrive at this address.' : 'The activity log is switched off: switch it on in Communication Settings > Sending rules to start receiving activities.',
        ].join('\n'),
      });
      return { queued: true as const, to, route: r.label };
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The log itself
  // ---------------------------------------------------------------------------------------------------------------

  /** Where each source stands now: the log starts from here. */
  private async startCursors(tx: TenantTx | PlatformTx, tenantId: string): Promise<Doc> {
    const last = await tx.collection('audit_events').findOne({ tenant_id: tenantId, chain_seq: { $ne: null } }, { sort: { chain_seq: -1 }, projection: { chain_seq: 1 } });
    return { activity_cursor_seq: (last?.chain_seq as number | undefined) ?? 0, activity_cursor_punch_at: new Date(), activity_cursor_punch_ids: [] };
  }

  /** The SMTP connection the log goes through: the one chosen for it, else the company connection, else SampCrew's server. */
  private async route(tx: TenantTx | PlatformTx, tenantId: string, row: Doc): Promise<{ smtpId: string | null; label: string } | { problem: string }> {
    if (row.activity_mail_smtp_id) {
      const s = await tx.collection('comm_smtp_connections').findOne({ tenant_id: tenantId, id: row.activity_mail_smtp_id });
      if (!s) return { problem: 'The SMTP connection chosen for the activity log was deleted. Pick another in Communication Settings > Sending rules.' };
      if (s.status !== 'active') return { problem: `The SMTP connection "${s.name as string}" chosen for the activity log is switched off.` };
      return { smtpId: s.id as string, label: `${s.name as string} (${s.email as string})` };
    }
    const def = await tx.collection('comm_smtp_connections').findOne({ tenant_id: tenantId, is_default: true, status: 'active' });
    if (def) return { smtpId: def.id as string, label: `the company connection, ${def.name as string} (${def.email as string})` };
    if (await this.platform.email()) return { smtpId: null, label: 'SampCrew’s own email server' };
    return { problem: 'No SMTP connection can send the activity log: add one in Communication Settings > SMTP Management and make it the default, or pick one for the log.' };
  }

  /**
   * One pass over every company with the log switched on. Exposed for tests and a worker process; `now` moves the
   * clock (punches younger than 20 seconds wait for the next pass).
   */
  async runDue(now = new Date()): Promise<{ companies: number; activities: number; emails: number }> {
    const out = { companies: 0, activities: 0, emails: 0 };
    if (this.running) return out;
    this.running = true;
    try {
      const rows = await this.db.platform((tx) => tx.collection('comm_settings').find({ activity_mail_enabled: true }));
      for (const row of rows) {
        if (row.activity_mail_mode === 'digest' && row.activity_last_run_at && now.getTime() - new Date(row.activity_last_run_at as string).getTime() < ((row.activity_mail_every_min as number) || 60) * 60_000) continue;
        try {
          const r = await this.runCompany(row, now);
          out.companies++;
          out.activities += r.activities;
          out.emails += r.emails;
        } catch (e) {
          this.logger.warn(`Activity log for company ${row.tenant_id as string} failed: ${(e as Error).message}`);
          await this.db.platform((tx) => tx.collection('comm_settings').updateOne({ id: row.id }, { $set: { activity_last_error: (e as Error).message.slice(0, 500) } })).catch(() => undefined);
        }
      }
    } finally {
      this.running = false;
    }
    return out;
  }

  private runCompany(row: Doc, now: Date): Promise<{ activities: number; emails: number }> {
    const tenantId = row.tenant_id as string;
    return this.db.platform(async (tx) => {
      const fresh = await tx.collection('comm_settings').findOne({ id: row.id });
      if (!fresh?.activity_mail_enabled) return { activities: 0, emails: 0 };
      const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1, timezone: 1 } });
      const tz = (tenant?.timezone as string | undefined) || 'UTC';
      const company = (tenant?.name as string | undefined) ?? 'SampCrew';
      const wanted = new Set(fresh.activity_mail_categories as string[]);
      const set: Doc = { activity_last_run_at: now };

      // Punches, in arrival order, from where the log stopped.
      const cursorAt = fresh.activity_cursor_punch_at ? new Date(fresh.activity_cursor_punch_at as string) : now;
      const seenIds = (fresh.activity_cursor_punch_ids as string[] | undefined) ?? [];
      const punches = await tx.collection('attendance_events').find(
        { tenant_id: tenantId, received_at: { $gte: cursorAt, $lte: new Date(now.getTime() - PUNCH_LAG_MS) }, ...(seenIds.length ? { id: { $nin: seenIds } } : {}) },
        { sort: { received_at: 1, id: 1 }, limit: BATCH },
      );
      if (punches.length) {
        const lastAt = new Date(punches.at(-1)!.received_at as string);
        const atLast = punches.filter((p) => new Date(p.received_at as string).getTime() === lastAt.getTime()).map((p) => p.id as string);
        set.activity_cursor_punch_at = lastAt;
        set.activity_cursor_punch_ids = lastAt.getTime() === cursorAt.getTime() ? [...seenIds, ...atLast] : atLast;
      } else if (!fresh.activity_cursor_punch_at) set.activity_cursor_punch_at = now;

      // The audit trail, in chain order, from where the log stopped.
      const seq = (fresh.activity_cursor_seq as number | undefined) ?? 0;
      const events = await tx.collection('audit_events').find({ tenant_id: tenantId, chain_seq: { $gt: seq } }, { sort: { chain_seq: 1 }, limit: BATCH });
      if (events.length) set.activity_cursor_seq = events.at(-1)!.chain_seq as number;

      const items = [
        ...(wanted.has('attendance') ? await this.punchItems(tx, tenantId, punches, tz) : []),
        ...(await this.auditItems(tx, tenantId, events.filter((e) => wanted.has(activityCategoryOf(e.action as string))), tz)),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());

      let emails = 0;
      if (items.length) {
        const r = await this.route(tx, tenantId, fresh);
        if ('problem' in r) set.activity_last_error = r.problem;
        else {
          const to = fresh.activity_mail_to as string;
          const base = { tenant_id: tenantId, to_email: to, smtp_connection_id: r.smtpId };
          if (fresh.activity_mail_mode === 'digest') {
            const shown = items.slice(0, DIGEST_LINES);
            const from = when(items[0]!.at, tz);
            const until = when(items.at(-1)!.at, tz);
            const body = [
              `${items.length} ${items.length === 1 ? 'activity' : 'activities'} in ${company}, ${from} to ${until} (${tz}).`,
              '',
              ...shown.flatMap((it) => [`• ${it.lines[0]}`, ...it.lines.slice(1).map((l) => `   ${l}`)]),
              ...(items.length > shown.length ? ['', `…and ${items.length - shown.length} more. Choose fewer kinds of activity or a shorter interval to see every line.`] : []),
              '', '--', `SampCrew activity log, sent through ${r.label}. Change it in Communication Settings > Sending rules.`,
            ].join('\n');
            await tx.collection('email_messages').insert({ ...base, template: 'comm.activity_log.digest', subject: `[Activity log] ${company}: ${items.length} ${items.length === 1 ? 'activity' : 'activities'} (${from} to ${until})`, text_body: body });
            emails = 1;
          } else {
            for (const it of items) {
              await tx.collection('email_messages').insert({
                ...base, template: 'comm.activity_log', subject: `[Activity log] ${it.title}`,
                text_body: [...it.lines, '', '--', `SampCrew activity log of ${company}, sent through ${r.label}. Change it in Communication Settings > Sending rules.`].join('\n'),
              });
            }
            emails = items.length;
          }
          set.activity_last_error = null;
          set.activity_last_sent_at = now;
        }
      }
      await tx.collection('comm_settings').updateOne({ id: fresh.id }, { $set: set, ...(emails ? { $inc: { activity_sent_count: emails } } : {}) });
      return { activities: items.length, emails };
    });
  }

  private async names(tx: PlatformTx, tenantId: string, employeeIds: string[]) {
    const rows = employeeIds.length ? await tx.collection('employees').find({ tenant_id: tenantId, id: { $in: [...new Set(employeeIds)] } }, { projection: { id: 1, first_name: 1, last_name: 1, employee_code: 1 } }) : [];
    return new Map(rows.map((e) => [e.id as string, { name: `${e.first_name as string} ${(e.last_name as string) ?? ''}`.trim(), code: e.employee_code as string }]));
  }

  private async punchItems(tx: PlatformTx, tenantId: string, punches: Doc[], tz: string): Promise<Item[]> {
    const people = await this.names(tx, tenantId, punches.map((p) => p.employee_id as string).filter(Boolean));
    return punches.map((p) => {
      const person = p.employee_id ? people.get(p.employee_id as string) : null;
      const name = person ? `${person.name} (${person.code})` : `Device user ${(p.device_user_id as string | undefined) ?? 'unknown'}`;
      const breakPunch = (p.raw as Doc | null)?.purpose === 'break';
      const what = breakPunch ? (p.direction === 'out' ? 'started a break' : 'ended the break') : p.direction === 'in' ? 'checked in' : p.direction === 'out' ? 'checked out' : 'punched';
      const at = new Date(p.captured_at as string);
      const channel = `${SOURCE_LABEL[p.source as string] ?? (p.source as string)}${p.client_device ? ` on a ${p.client_device as string}` : ''}`;
      const place = (p.work_place_name as string | undefined) ?? (p.work_zone === 'remote' ? 'remote (home)' : (p.work_zone as string | undefined)) ?? null;
      const flags = (p.risk_flags as string[] | undefined) ?? [];
      return {
        at, category: 'attendance' as const,
        title: `${person?.name ?? name} ${what} at ${when(at, tz).split(', ').at(-1)}`,
        lines: [
          `${when(at, tz)}: ${name} ${what}`,
          `Channel: ${channel}`,
          ...(place ? [`Place: ${place}`] : []),
          ...(p.geofence_result && !['not_required', 'not_configured'].includes(p.geofence_result as string) ? [`Location check: ${p.geofence_result as string}${p.distance_m != null ? `, about ${p.distance_m as number} m away` : ''}`] : []),
          ...(flags.length ? [`Flags: ${flags.join(', ')}`] : []),
          ...(p.note ? [`Note: ${p.note as string}`] : []),
          ...(p.arrived_after_lock ? ['Arrived after the period was locked for payroll'] : []),
        ],
      };
    });
  }

  private async auditItems(tx: PlatformTx, tenantId: string, events: Doc[], tz: string): Promise<Item[]> {
    // Details for the most common records: whose leave, which type and dates; which request.
    const leaveIds = events.filter((e) => e.resource_type === 'leave_request' && e.resource_id).map((e) => e.resource_id as string);
    const reqIds = events.filter((e) => e.resource_type === 'staff_request' && e.resource_id).map((e) => e.resource_id as string);
    const empIds = events.filter((e) => e.resource_type === 'employee' && e.resource_id).map((e) => e.resource_id as string);
    const leaves = leaveIds.length ? await tx.collection('leave_requests').find({ tenant_id: tenantId, id: { $in: leaveIds } }) : [];
    const reqs = reqIds.length ? await tx.collection('staff_requests').find({ tenant_id: tenantId, id: { $in: reqIds } }) : [];
    const types = new Map((leaves.length ? await tx.collection('leave_types').find({ tenant_id: tenantId, id: { $in: leaves.map((l) => l.leave_type_id as string) } }, { projection: { id: 1, name: 1 } }) : []).map((t) => [t.id as string, t.name as string]));
    const people = await this.names(tx, tenantId, [...empIds, ...leaves.map((l) => l.employee_id as string), ...reqs.map((r) => r.employee_id as string).filter(Boolean)]);
    const nameOf = (id: string | null | undefined) => (id ? people.get(id) : null);
    return events.map((e) => {
      const at = new Date(e.created_at as string);
      const action = activityActionLabel(e.action as string);
      const by = who(e.actor_label as string | null);
      const lines = [`${when(at, tz)}: ${action}`, `By: ${by}`];
      let about: string | null = null;
      if (e.resource_type === 'leave_request') {
        const l = leaves.find((x) => x.id === e.resource_id);
        if (l) {
          const p = nameOf(l.employee_id as string);
          about = p?.name ?? null;
          lines.push(`Employee: ${p ? `${p.name} (${p.code})` : 'unknown'}`, `Leave: ${types.get(l.leave_type_id as string) ?? 'leave'}, ${l.start_date as string}${l.end_date && l.end_date !== l.start_date ? ` to ${l.end_date as string}` : ''}${l.days != null ? ` (${Number(l.days)} day${Number(l.days) === 1 ? '' : 's'})` : ''}`, `Status: ${l.status as string}`);
        }
      } else if (e.resource_type === 'staff_request') {
        const r = reqs.find((x) => x.id === e.resource_id);
        if (r) {
          const p = nameOf(r.employee_id as string);
          about = p?.name ?? null;
          lines.push(`Request: ${(r.title as string | undefined) ?? (r.kind as string)}${r.start_date ? `, ${r.start_date as string}${r.end_date && r.end_date !== r.start_date ? ` to ${r.end_date as string}` : ''}` : ''}`, ...(p ? [`Employee: ${p.name} (${p.code})`] : []), `Status: ${r.status as string}`);
        }
      } else if (e.resource_type === 'employee') {
        const p = nameOf(e.resource_id as string);
        if (p) {
          about = p.name;
          lines.push(`Employee: ${p.name} (${p.code})`);
        }
      }
      if (!about && e.resource_type && e.resource_type !== 'comm_settings') lines.push(`Record: ${(e.resource_type as string).replace(/_/g, ' ')}${e.resource_id ? ` ${e.resource_id as string}` : ''}`);
      const fields = Object.keys((e.changes as Doc | null) ?? {}).filter((k) => (e.changes as Doc)[k] !== '[redacted]');
      if (fields.length) lines.push(`Changed: ${fields.slice(0, 12).join(', ')}${fields.length > 12 ? '…' : ''}`);
      if (e.ip) lines.push(`From IP: ${e.ip as string}`);
      const actorName = by.replace(/\s*\(.*\)$/, '');
      return { at, category: activityCategoryOf(e.action as string), title: `${action}${about ? `: ${about}` : ''} (by ${actorName})`, lines };
    });
  }
}
