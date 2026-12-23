import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import {
  STUDIO_DAILY,
  studioEvent,
  studioEventsForAudit,
  studioEventsForDaily,
  studioEventsForPunch,
  studioSends,
  type StudioDaily,
  type StudioEventDef,
  type StudioRecipient,
  type StudioVars,
} from '@crew/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, usersTable, type PlatformTx } from '../../platform/database/mongo.service';
import { superWorkspaceMembers } from '../communication/identity';
import { cachedRules, companySettings, eventSending, type Doc } from './studio-core';
import { deviceOf, fmtDateTime, fmtTime, personVars, asEmployee } from './studio-vars';

const TICK_MS = 15_000;
const BATCH = 300;
const PUNCH_LAG_MS = 20_000;

/** Local date parts of an instant in a time zone. */
function local(tz: string, d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, md: `${p.month}-${p.day}`, year: Number(p.year), hour: Number(p.hour), weekday: p.weekday as string };
}
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface QueueInput {
  tenantId: string;
  event: StudioEventDef;
  to: string;
  recipientMembershipId: string | null;
  subjectMembershipId: string | null;
  vars: StudioVars;
  resourceType?: string | null;
  resourceId?: string | null;
  link?: string | null;
  templateId?: string | null;
  ruleId?: string | null;
  senderLevel?: 'super' | 'hr' | 'system';
  dedupeKey: string;
  sendAt?: Date;
  hrWorkspaceId?: string | null;
}

/** Queues one Email Studio email unless the same one (dedupe key) is already queued or sent. The mailer designs it. */
export async function queueStudioEmail(tx: PlatformTx, q: QueueInput): Promise<string | null> {
  if (await tx.collection('email_messages').exists({ dedupe_key: q.dedupeKey })) return null;
  const row = await tx.collection('email_messages').insert({
    tenant_id: q.tenantId,
    to_email: q.to.toLowerCase(),
    subject: q.event.name,
    text_body: '',
    template: `studio.${q.event.key}`,
    studio_event: q.event.key,
    studio_category: q.event.category,
    studio_vars: Object.fromEntries(Object.entries(q.vars).filter(([, v]) => v != null && v !== '')),
    studio_template_id: q.templateId ?? null,
    recipient_membership_id: q.recipientMembershipId,
    subject_membership_id: q.subjectMembershipId,
    resource_type: q.resourceType ?? null,
    resource_id: q.resourceId ?? null,
    link: q.link ?? null,
    rule_id: q.ruleId ?? null,
    sender_level: q.senderLevel ?? 'system',
    dedupe_key: q.dedupeKey,
    hr_workspace_id: q.hrWorkspaceId ?? null,
    ...(q.sendAt ? { next_attempt_at: q.sendAt } : {}),
  });
  return row.id as string;
}

/**
 * Email Studio's triggers and automation rules. Every 15 seconds, for each company with Email Studio on:
 *  1. reads what happened since last time, each source from where it stopped (the audit trail by chain_seq, punches by
 *     arrival, failed sign-ins, and once a day birthdays, anniversaries, deadlines, leave and renewals), and records one
 *     activity per thing (email_studio_events, deduplicated: an activity is never recorded twice);
 *  2. turns each new activity into emails: Email Studio's own email for it when switched on, and the emails of every
 *     automation rule waiting for it (now, later, and its reminders). An email key stops the same email twice.
 * It starts from the moment Email Studio is on for a company: nothing from before is sent.
 */
@Injectable()
export class StudioEngineService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('EmailStudio');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true') return;
    this.timer = setInterval(() => void this.runDue().catch((e: Error) => this.logger.error(`Email Studio tick failed: ${e.message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass over every company. Exposed for tests and a worker process. */
  async runDue(now = new Date()): Promise<{ companies: number; events: number; emails: number }> {
    const out = { companies: 0, events: 0, emails: 0 };
    if (this.running) return out;
    this.running = true;
    try {
      const tenants = await this.db.platform((tx) => tx.collection('tenants').find({ status: 'active' }, { projection: { id: 1 } }));
      await this.failedSignIns(now).catch((e: Error) => this.logger.warn(`Failed sign-ins: ${e.message}`));
      for (const t of tenants) {
        const tenantId = t.id as string;
        const rules = await cachedRules(this.db, tenantId).catch(() => null);
        if (!rules?.on) continue;
        try {
          out.events += await this.ingest(tenantId, now);
          out.emails += await this.process(tenantId, now);
          out.companies++;
        } catch (e) {
          this.logger.warn(`Email Studio for company ${tenantId} failed: ${(e as Error).message}`);
          await this.db
            .platform((tx) => tx.collection('email_studio_settings').updateOne({ tenant_id: tenantId }, { $set: { last_error: (e as Error).message.slice(0, 500) } }))
            .catch(() => undefined);
        }
      }
    } finally {
      this.running = false;
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // 1. Picking up activities
  // -------------------------------------------------------------------------------------------------------------------

  /** The settings row with its cursors, created (at "now": no backfill) the first time a company is seen. */
  private async cursorRow(tx: PlatformTx, tenantId: string, now: Date): Promise<Doc> {
    const row = await tx.collection('email_studio_settings').findOne({ tenant_id: tenantId });
    if (row && row.started_at) return row;
    const last = await tx.collection('audit_events').findOne({ tenant_id: tenantId, chain_seq: { $ne: null } }, { sort: { chain_seq: -1 }, projection: { chain_seq: 1 } });
    const start = { cursor_seq: (last?.chain_seq as number | undefined) ?? 0, cursor_punch_at: now, cursor_punch_ids: [], started_at: now };
    if (row) {
      await tx.collection('email_studio_settings').updateOne({ id: row.id }, { $set: start });
      return { ...row, ...start };
    }
    return tx.collection('email_studio_settings').insert({ tenant_id: tenantId, ...start });
  }

  private async record(
    tx: PlatformTx,
    tenantId: string,
    ev: {
      key: string;
      source: 'audit' | 'punch' | 'daily' | 'notice' | 'test';
      dedupe: string;
      at?: Date;
      subjectMembershipId?: string | null;
      subjectEmployeeId?: string | null;
      actorMembershipId?: string | null;
      resourceType?: string | null;
      resourceId?: string | null;
      vars?: StudioVars;
      link?: string | null;
    },
  ): Promise<boolean> {
    if (await tx.collection('email_studio_events').exists({ tenant_id: tenantId, dedupe_key: ev.dedupe })) return false;
    await tx.collection('email_studio_events').insert({
      tenant_id: tenantId,
      event_key: ev.key,
      source: ev.source,
      dedupe_key: ev.dedupe,
      occurred_at: ev.at ?? new Date(),
      subject_membership_id: ev.subjectMembershipId ?? null,
      subject_employee_id: ev.subjectEmployeeId ?? null,
      actor_membership_id: ev.actorMembershipId ?? null,
      resource_type: ev.resourceType ?? null,
      resource_id: ev.resourceId ?? null,
      vars: Object.fromEntries(Object.entries(ev.vars ?? {}).filter(([, v]) => v != null)),
      link: ev.link ?? null,
    });
    return true;
  }

  private async ingest(tenantId: string, now: Date): Promise<number> {
    return this.db.platform(async (tx) => {
      const row = await this.cursorRow(tx, tenantId, now);
      const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { timezone: 1 } });
      const tz = (tenant?.timezone as string | undefined) || 'UTC';
      let n = 0;
      const set: Doc = { last_run_at: now };

      // The audit trail, in chain order.
      const seq = (row.cursor_seq as number | undefined) ?? 0;
      const audits = await tx.collection('audit_events').find({ tenant_id: tenantId, chain_seq: { $gt: seq } }, { sort: { chain_seq: 1 }, limit: BATCH });
      if (audits.length) set.cursor_seq = audits.at(-1)!.chain_seq as number;
      for (const a of audits) n += await this.fromAudit(tx, tenantId, tz, a);

      // Punches, in arrival order (20 seconds behind, so a punch still being saved is never skipped).
      const at = row.cursor_punch_at ? new Date(row.cursor_punch_at as string) : now;
      const seen = (row.cursor_punch_ids as string[] | undefined) ?? [];
      const punches = await tx
        .collection('attendance_events')
        .find(
          { tenant_id: tenantId, received_at: { $gte: at, $lte: new Date(now.getTime() - PUNCH_LAG_MS) }, ...(seen.length ? { id: { $nin: seen } } : {}) },
          { sort: { received_at: 1, id: 1 }, limit: BATCH },
        );
      if (punches.length) {
        const lastAt = new Date(punches.at(-1)!.received_at as string);
        const atLast = punches.filter((p) => new Date(p.received_at as string).getTime() === lastAt.getTime()).map((p) => p.id as string);
        set.cursor_punch_at = lastAt;
        set.cursor_punch_ids = lastAt.getTime() === at.getTime() ? [...seen, ...atLast] : atLast;
      }
      for (const p of punches) n += await this.fromPunch(tx, tenantId, tz, p);

      // Once a day, from 08:00 in the company's time zone.
      const today = local(tz, now);
      if (row.daily_on !== today.date && today.hour >= 8) {
        for (const d of STUDIO_DAILY)
          n += await this.daily(tx, tenantId, tz, d, today.date, today.md, today.year, today.weekday).catch((e: Error) => {
            this.logger.warn(`Daily ${d}: ${e.message}`);
            return 0;
          });
        set.daily_on = today.date;
      }
      await tx.collection('email_studio_settings').updateOne({ id: row.id }, { $set: set });
      return n;
    });
  }

  /** The member an audit event is about: its membership, employee, session or user, else whoever did it. */
  private async auditSubject(tx: PlatformTx, tenantId: string, a: Doc): Promise<{ membershipId: string | null; session?: Doc }> {
    const viaUser = async (userId: string | null | undefined) =>
      userId ? (((await tx.collection('memberships').findOne({ tenant_id: tenantId, user_id: userId }, { projection: { id: 1 } }))?.id as string | undefined) ?? null) : null;
    if (a.resource_type === 'membership' && a.resource_id) return { membershipId: a.resource_id as string };
    if (a.resource_type === 'employee' && a.resource_id) {
      const e = await tx.collection('employees').findOne({ tenant_id: tenantId, id: a.resource_id }, { projection: { membership_id: 1 } });
      return { membershipId: (e?.membership_id as string | undefined) ?? null };
    }
    if (a.resource_type === 'session' && a.resource_id) {
      const s = await tx.collection('sessions').findOne({ id: a.resource_id });
      return { membershipId: await viaUser(s?.user_id as string | undefined), session: s };
    }
    if (a.resource_type === 'user' && a.resource_id) return { membershipId: await viaUser(a.resource_id as string) };
    return { membershipId: await viaUser(a.actor_id as string | undefined) };
  }

  private async fromAudit(tx: PlatformTx, tenantId: string, tz: string, a: Doc): Promise<number> {
    const events = studioEventsForAudit(a.action as string);
    if (!events.length) return 0;
    const { membershipId, session } = await this.auditSubject(tx, tenantId, a);
    const at = new Date(a.created_at as string);
    const vars: StudioVars = {};
    if (a.action === 'auth.login' || a.action === 'auth.logout') {
      vars.login_time = fmtDateTime(session?.created_at ?? at, tz);
      vars.logout_time = a.action === 'auth.logout' ? fmtDateTime(at, tz) : null;
      vars.login_ip = (session?.ip as string | undefined) ?? (a.ip as string | undefined) ?? null;
      vars.login_device = deviceOf((session?.user_agent as string | undefined) ?? (a.user_agent as string | undefined), session?.client as string | undefined);
    }
    if (a.resource_type === 'department' && a.resource_id)
      vars.department_name = ((await tx.collection('departments').findOne({ tenant_id: tenantId, id: a.resource_id }, { projection: { name: 1 } }))?.name as string | undefined) ?? null;
    if (a.resource_type === 'designation' && a.resource_id)
      vars.designation = ((await tx.collection('designations').findOne({ tenant_id: tenantId, id: a.resource_id }, { projection: { name: 1 } }))?.name as string | undefined) ?? null;
    if (a.resource_type === 'hr_workspace' && a.resource_id)
      vars.hr_workspace_name = ((await tx.collection('hr_workspaces').findOne({ tenant_id: tenantId, id: a.resource_id }, { projection: { name: 1 } }))?.name as string | undefined) ?? null;
    if (a.action === 'work_mode.office_created')
      vars.work_location = ((a.changes as Doc | undefined)?.name as string | undefined) ?? ((a.metadata as Doc | undefined)?.name as string | undefined) ?? null;
    let n = 0;
    for (const e of events) {
      // Sign-in alerts only when something is new about it (and never on a person's very first sign-in).
      if (a.action === 'auth.login' && (e.key === 'account.new_device' || e.key === 'account.new_location') && session) {
        const earlier = { user_id: session.user_id, id: { $ne: session.id }, created_at: { $lt: session.created_at, $gte: new Date(at.getTime() - 180 * 86_400_000) } };
        if (!(await tx.collection('sessions').exists(earlier))) continue;
        const same = e.key === 'account.new_device' ? { user_agent: session.user_agent ?? null, client: session.client ?? null } : { ip: session.ip ?? null };
        if (await tx.collection('sessions').exists({ ...earlier, ...same })) continue;
      }
      if (a.action === 'auth.login_failed') continue;
      if ((e.audience === 'employee' || e.category === 'account') && !membershipId) continue;
      if (
        await this.record(tx, tenantId, {
          key: e.key,
          source: 'audit',
          dedupe: `audit:${a.id as string}:${e.key}`,
          at,
          subjectMembershipId: membershipId,
          resourceType: a.resource_type as string,
          resourceId: a.resource_id as string,
          vars,
        })
      )
        n++;
    }
    return n;
  }

  /** Failed sign-ins are recorded outside any company: each one is told to every company the person belongs to. */
  private async failedSignIns(now: Date) {
    await this.db.platform(async (tx) => {
      const state = await tx.collection('platform_email_studio').findOne({ key: 'engine' });
      const since = state?.data?.failed_at ? new Date(state.data.failed_at as string) : now;
      const seen = (state?.data?.failed_ids as string[] | undefined) ?? [];
      const rows = await tx
        .collection('audit_events')
        .find({ tenant_id: null, action: 'auth.login_failed', created_at: { $gte: since, $lte: now }, ...(seen.length ? { id: { $nin: seen } } : {}) }, { sort: { created_at: 1 }, limit: 200 });
      const data: Doc = {
        failed_at: rows.length ? rows.at(-1)!.created_at : (state?.data?.failed_at ?? now),
        failed_ids: rows.length ? rows.filter((r) => String(r.created_at) === String(rows.at(-1)!.created_at)).map((r) => r.id) : seen,
      };
      if (state) await tx.collection('platform_email_studio').updateOne({ id: state.id }, { $set: { data } });
      else await tx.collection('platform_email_studio').insert({ key: 'engine', data });
      for (const r of rows) {
        const user = await (await usersTable(tx)).findOne({ id: r.resource_id }, { projection: { failed_login_count: 1, locked_until: 1 } });
        const members = await tx.collection('memberships').find({ user_id: r.resource_id, status: 'active' }, { projection: { id: 1, tenant_id: 1 } });
        for (const m of members) {
          const tenantId = m.tenant_id as string;
          if (!(await cachedRules(this.db, tenantId)).on) continue;
          const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { timezone: 1 } });
          const tz = (tenant?.timezone as string | undefined) || 'UTC';
          const locked = user?.locked_until && new Date(user.locked_until as string) > now;
          const vars = {
            failed_attempts: String((user?.failed_login_count as number | undefined) ?? 1),
            login_ip: (r.ip as string | undefined) ?? null,
            lock_until: locked ? fmtDateTime(user!.locked_until, tz) : null,
          };
          await this.record(tx, tenantId, {
            key: 'account.login_failed',
            source: 'audit',
            dedupe: `audit:${r.id as string}:account.login_failed`,
            at: new Date(r.created_at as string),
            subjectMembershipId: m.id as string,
            vars,
          });
          if (locked)
            await this.record(tx, tenantId, {
              key: 'account.locked',
              source: 'audit',
              dedupe: `lock:${r.resource_id as string}:${String(user!.locked_until)}`,
              at: new Date(r.created_at as string),
              subjectMembershipId: m.id as string,
              vars,
            });
        }
      }
    });
  }

  private async fromPunch(tx: PlatformTx, tenantId: string, tz: string, p: Doc): Promise<number> {
    if (!p.employee_id || (p.raw as Doc | null)?.purpose === 'break' || (p.direction !== 'in' && p.direction !== 'out')) return 0;
    const emp = await tx.collection('employees').findOne({ tenant_id: tenantId, id: p.employee_id }, { projection: { membership_id: 1 } });
    const at = new Date(p.captured_at as string);
    const day = local(tz, at).date;
    const dayStart = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 3_600_000);
    const firstIn =
      p.direction === 'out'
        ? await tx
            .collection('attendance_events')
            .findOne({ tenant_id: tenantId, employee_id: p.employee_id, direction: 'in', captured_at: { $gte: dayStart, $lte: at } }, { sort: { captured_at: 1 } })
        : p;
    const remote = p.work_zone === 'remote' || p.work_place_kind === 'home';
    const vars: StudioVars = {
      check_in_time: firstIn ? fmtTime(firstIn.captured_at, tz) : null,
      check_out_time: p.direction === 'out' ? fmtTime(at, tz) : null,
      work_mode: remote ? 'Work from home' : 'Work from office',
      work_location: (p.work_place_name as string | undefined) ?? (remote ? 'Home' : null),
      attendance_status: 'Present',
    };
    let n = 0;
    for (const e of studioEventsForPunch(p.direction as 'in' | 'out')) {
      if (e.key === 'attendance.wfh' && !remote) continue;
      if (e.key === 'attendance.wfo' && remote) continue;
      // Early check-out: less than 8 hours after the day's first check-in.
      if (e.key === 'attendance.early_out' && (!firstIn || at.getTime() - new Date(firstIn.captured_at as string).getTime() >= 8 * 3_600_000)) continue;
      if (
        await this.record(tx, tenantId, {
          key: e.key,
          source: 'punch',
          dedupe: `punch:${p.id as string}:${e.key}`,
          at,
          subjectMembershipId: (emp?.membership_id as string | undefined) ?? null,
          subjectEmployeeId: p.employee_id as string,
          vars,
        })
      )
        n++;
    }
    return n;
  }

  private async daily(tx: PlatformTx, tenantId: string, tz: string, d: StudioDaily, today: string, md: string, year: number, weekday: string): Promise<number> {
    const events = studioEventsForDaily(d);
    if (!events.length) return 0;
    const t = { tenant_id: tenantId };
    const active = { ...t, status: { $nin: ['exited', 'terminated', 'inactive'] }, erased_at: null };
    const items: { key: string; subjectEmployeeId?: string | null; subjectMembershipId?: string | null; resourceType?: string; resourceId?: string; vars?: StudioVars }[] = [];
    const empItem = (e: Doc, vars: StudioVars = {}) => ({ key: e.id as string, subjectEmployeeId: e.id as string, subjectMembershipId: (e.membership_id as string | undefined) ?? null, vars });
    switch (d) {
      case 'birthday': {
        const rows = await tx.collection('employees').find({ ...active, date_of_birth: { $ne: null } }, { projection: { id: 1, membership_id: 1, date_of_birth: 1 } });
        for (const e of rows) if (String(e.date_of_birth).slice(5, 10) === md) items.push(empItem(e));
        break;
      }
      case 'anniversary': {
        const rows = await tx.collection('employees').find({ ...active, date_of_joining: { $ne: null } }, { projection: { id: 1, membership_id: 1, date_of_joining: 1 } });
        for (const e of rows) {
          const s = String(e.date_of_joining);
          if (s.slice(5, 10) === md && Number(s.slice(0, 4)) < year) items.push(empItem(e, { years_of_service: String(year - Number(s.slice(0, 4))) }));
        }
        break;
      }
      case 'task_due':
      case 'task_overdue': {
        const due = d === 'task_due' ? addDays(today, 1) : addDays(today, -1);
        const rows = await tx
          .collection('employee_tasks')
          .find({ ...t, due_on: due, status: { $nin: ['completed', 'done', 'cancelled', 'approved'] } }, { projection: { id: 1, employee_id: 1 }, limit: 2000 });
        for (const r of rows) items.push({ key: r.id as string, subjectEmployeeId: r.employee_id as string, resourceType: 'employee_task', resourceId: r.id as string });
        break;
      }
      case 'leave_tomorrow':
      case 'leave_return': {
        const rows = await tx
          .collection('leave_requests')
          .find({ ...t, status: 'approved', ...(d === 'leave_tomorrow' ? { start_date: addDays(today, 1) } : { end_date: today }) }, { projection: { id: 1, employee_id: 1 }, limit: 2000 });
        for (const r of rows) items.push({ key: r.id as string, subjectEmployeeId: r.employee_id as string, resourceType: 'leave_request', resourceId: r.id as string });
        break;
      }
      case 'pending_leave': {
        const rows = await tx
          .collection('leave_requests')
          .find({ ...t, status: 'pending', created_at: { $lte: new Date(Date.now() - 2 * 86_400_000) } }, { projection: { id: 1, employee_id: 1 }, limit: 2000 });
        for (const r of rows) items.push({ key: `${r.id as string}:${today}`, subjectEmployeeId: r.employee_id as string, resourceType: 'leave_request', resourceId: r.id as string });
        break;
      }
      case 'no_check_in':
      case 'no_check_out': {
        if (['Sat', 'Sun'].includes(weekday)) break;
        const day = d === 'no_check_in' ? today : addDays(today, -1);
        const from = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 3_600_000);
        const to = new Date(Date.parse(`${day}T23:59:59Z`) + 14 * 3_600_000);
        const punches = await tx.collection('attendance_events').find({ ...t, captured_at: { $gte: from, $lte: to } }, { projection: { employee_id: 1, direction: 1, captured_at: 1 } });
        const onDay = punches.filter((p) => local(tz, new Date(p.captured_at as string)).date === day);
        const onLeave = new Set(
          (await tx.collection('leave_requests').find({ ...t, status: 'approved', start_date: { $lte: day }, end_date: { $gte: day } }, { projection: { employee_id: 1 } })).map(
            (l) => l.employee_id as string,
          ),
        );
        if (d === 'no_check_out') {
          const ins = new Set(onDay.filter((p) => p.direction === 'in').map((p) => p.employee_id as string));
          const outs = new Set(onDay.filter((p) => p.direction === 'out').map((p) => p.employee_id as string));
          for (const id of ins) if (!outs.has(id)) items.push({ key: `${id}:${day}`, subjectEmployeeId: id });
        } else if (local(tz).hour >= 8) {
          // Only for people who use SampCrew attendance (they checked in at least once in the last 30 days).
          const recent = new Set(await tx.collection('attendance_events').distinct<string>('employee_id', { ...t, captured_at: { $gte: new Date(Date.now() - 30 * 86_400_000) } }));
          const present = new Set(onDay.map((p) => p.employee_id as string));
          for (const id of recent) if (id && !present.has(id) && !onLeave.has(id)) items.push({ key: `${id}:${day}`, subjectEmployeeId: id, vars: { attendance_status: 'Not marked' } });
        }
        break;
      }
      case 'probation_due': {
        const rows = await tx.collection('employees').find({ ...active, probation_end_date: addDays(today, 7) }, { projection: { id: 1, membership_id: 1 } });
        for (const e of rows) items.push(empItem(e));
        break;
      }
      case 'joining_tomorrow': {
        const rows = await tx.collection('employees').find({ ...t, date_of_joining: addDays(today, 1) }, { projection: { id: 1, membership_id: 1 } });
        for (const e of rows) items.push(empItem(e));
        break;
      }
      case 'notice_period_end': {
        const rows = await tx.collection('employees').find({ ...t, last_working_day: addDays(today, 7) }, { projection: { id: 1, membership_id: 1 } });
        for (const e of rows) items.push(empItem(e));
        break;
      }
      case 'learning_due': {
        const rows = await tx
          .collection('course_assignments')
          .find({ ...t, due_on: addDays(today, 2), status: { $nin: ['completed', 'cancelled', 'expired'] } }, { projection: { id: 1, employee_id: 1 }, limit: 2000 });
        for (const r of rows) items.push({ key: r.id as string, subjectEmployeeId: r.employee_id as string, resourceType: 'course_assignment', resourceId: r.id as string });
        break;
      }
      case 'subscription_expiry': {
        const sub = await tx.collection('subscriptions').findOne(t);
        if (!sub) break;
        const end = String(sub.status === 'trialing' ? (sub.trial_ends_on ?? '') : (sub.current_period_end ?? '')).slice(0, 10);
        if (!end) break;
        const left = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
        if (![7, 3, 1].includes(left)) break;
        const plan = await tx.collection('plans').findOne({ id: sub.plan_id }, { projection: { name: 1 } });
        const vars = {
          subscription_plan: (plan?.name as string | undefined) ?? null,
          subscription_end_date: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${end}T12:00:00Z`)),
        };
        const renews = sub.status === 'active' && !sub.cancel_at_period_end;
        for (const e of events) if ((e.key === 'system.renewal_reminder') === renews) await this.record(tx, tenantId, { key: e.key, source: 'daily', dedupe: `daily:${e.key}:${end}:${left}`, vars });
        return 1;
      }
    }
    let n = 0;
    for (const e of events)
      for (const it of items) {
        if (
          await this.record(tx, tenantId, {
            key: e.key,
            source: 'daily',
            dedupe: `daily:${e.key}:${today}:${it.key}`,
            subjectEmployeeId: it.subjectEmployeeId,
            subjectMembershipId: it.subjectMembershipId,
            resourceType: it.resourceType,
            resourceId: it.resourceId,
            vars: it.vars,
          })
        )
          n++;
      }
    return n;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // 2. Turning activities into emails
  // -------------------------------------------------------------------------------------------------------------------

  async process(tenantId: string, now = new Date(), only?: { eventId: string; ruleId?: string; to?: string }): Promise<number> {
    return this.db.platform(async (tx) => {
      const rules = await cachedRules(this.db, tenantId);
      const settings = await companySettings(tx, tenantId);
      const pending = only
        ? await tx.collection('email_studio_events').find({ tenant_id: tenantId, id: only.eventId })
        : await tx.collection('email_studio_events').find({ tenant_id: tenantId, status: 'pending', occurred_at: { $lte: now } }, { sort: { occurred_at: 1 }, limit: 200 });
      let emails = 0;
      for (const ev of pending) {
        const e = studioEvent(ev.event_key as string);
        let count = 0;
        try {
          if (!e) throw new Error(`Unknown activity ${ev.event_key as string}`);
          const tz = ((await tx.collection('tenants').findOne({ id: tenantId }, { projection: { timezone: 1 } }))?.timezone as string | undefined) || 'UTC';
          const subject =
            ev.subject_membership_id || ev.subject_employee_id
              ? await personVars(tx, tenantId, tz, { membershipId: ev.subject_membership_id as string | null, employeeId: ev.subject_employee_id as string | null })
              : null;
          const base = {
            tenantId,
            event: e,
            subjectMembershipId: subject?.membershipId ?? null,
            vars: (ev.vars ?? {}) as StudioVars,
            resourceType: ev.resource_type as string | null,
            resourceId: ev.resource_id as string | null,
            link: ev.link as string | null,
            hrWorkspaceId: subject?.hrGroup ?? null,
          };

          // Email Studio's own email for the activity, to whoever it is for.
          if (!only && ev.source !== 'notice' && studioSends(e) && eventSending(e, rules, settings, subject?.hrGroup ?? null).on) {
            for (const r of await this.recipients(tx, tenantId, tz, defaultRecipients(e.audience), subject, [])) {
              if (await queueStudioEmail(tx, { ...base, to: r.email, recipientMembershipId: r.membershipId, dedupeKey: `sys:${ev.id as string}:${r.email}` })) count++;
            }
          }

          // Automation rules waiting for this activity.
          const ruleRows = await tx.collection('email_studio_rules').find({ tenant_id: tenantId, event_key: ev.event_key, ...(only?.ruleId ? { id: only.ruleId } : { enabled: true }) });
          for (const rule of ruleRows) {
            const known: StudioVars = { ...(subject ? asEmployee(subject.vars) : {}), ...base.vars };
            if (!conditionsHold((rule.conditions ?? []) as { field: string; op: string; value: string }[], known)) continue;
            if (rule.scope === 'hr' && subject?.hrGroup !== rule.owner_id) continue;
            const recipients = only?.to ? [{ email: only.to, membershipId: null }] : await this.recipients(tx, tenantId, tz, rule.recipients as StudioRecipient[], subject, rule.emails as string[]);
            const times = 1 + ((rule.repeat_times as number) || 0);
            const start = new Date(ev.occurred_at as string).getTime() + ((rule.delay_minutes as number) || 0) * 60_000;
            for (const r of recipients) {
              for (let k = 0; k < times; k++) {
                const due = start + k * ((rule.repeat_every_hours as number) || 0) * 3_600_000;
                const sendAt = due > Date.now() + 1000 ? new Date(due) : undefined;
                const templateRef = rule.template_ref as string;
                const id = await queueStudioEmail(tx, {
                  ...base,
                  to: r.email,
                  recipientMembershipId: r.membershipId,
                  ruleId: rule.id as string,
                  senderLevel: rule.sender as 'super' | 'hr',
                  templateId: templateRef.startsWith('event:') && templateRef.slice(6) === e.key ? null : templateRef,
                  sendAt,
                  event: templateRef.startsWith('event:') ? (studioEvent(templateRef.slice(6)) ?? e) : e,
                  dedupeKey: `rule:${rule.id as string}:${ev.id as string}:${r.email}:${k}${only ? ':test' : ''}`,
                });
                if (id) count++;
              }
            }
            await tx.collection('email_studio_rules').updateOne({ id: rule.id }, { $inc: { fired: 1 }, $set: { last_fired_at: now } });
          }
          if (!only) await tx.collection('email_studio_events').updateOne({ id: ev.id }, { $set: { status: 'done', processed_at: now, emails: count } });
          emails += count;
        } catch (err) {
          await tx
            .collection('email_studio_events')
            .updateOne({ id: ev.id }, { $set: { status: ((ev.attempts as number) ?? 0) >= 4 ? 'failed' : 'pending', last_error: (err as Error).message.slice(0, 500) }, $inc: { attempts: 1 } });
        }
      }
      return emails;
    });
  }

  /** Email addresses for recipient types, about one person. */
  async recipients(
    tx: PlatformTx,
    tenantId: string,
    tz: string,
    kinds: readonly StudioRecipient[],
    subject: Awaited<ReturnType<typeof personVars>> | null,
    emails: string[],
  ): Promise<{ email: string; membershipId: string | null }[]> {
    const out = new Map<string, string | null>();
    const addMember = async (membershipId: string | null | undefined) => {
      if (!membershipId) return;
      const p = await personVars(tx, tenantId, tz, { membershipId });
      if (p.email) out.set(p.email.toLowerCase(), membershipId);
    };
    const addEmployee = async (employeeId: string | null | undefined) => {
      if (!employeeId) return;
      const p = await personVars(tx, tenantId, tz, { employeeId });
      if (p.email) out.set(p.email.toLowerCase(), p.membershipId);
    };
    for (const k of kinds) {
      if (k === 'subject') {
        if (subject?.membershipId) await addMember(subject.membershipId);
        else if (subject?.email) out.set(subject.email.toLowerCase(), null);
      }
      if ((k === 'manager' || k === 'hr') && subject?.employeeId) {
        const e = await tx
          .collection('employees')
          .findOne({ tenant_id: tenantId, id: subject.employeeId }, { projection: { current_manager_employee_id: 1, hr_manager_employee_id: 1, hr_workspace_id: 1 } });
        if (k === 'manager') await addEmployee(e?.current_manager_employee_id as string | undefined);
        if (k === 'hr') {
          await addEmployee(e?.hr_manager_employee_id as string | undefined);
          if (e?.hr_workspace_id) {
            for (const m of await hrWorkspaceMembers(tx, tenantId, e.hr_workspace_id as string)) await addMember(m);
          }
        }
      }
      if (k === 'super' || (k === 'hr' && !out.size)) for (const m of await superWorkspaceMembers(tx, tenantId)) await addMember(m);
      if (k === 'emails') for (const e of emails) out.set(e.toLowerCase(), null);
    }
    return [...out].map(([email, membershipId]) => ({ email, membershipId }));
  }
}

/** HR Workspace people for an HR Workspace: assigned to it, or to every HR Workspace (no list). */
export async function hrWorkspaceMembers(tx: PlatformTx, tenantId: string, hrWorkspaceId: string): Promise<string[]> {
  const role = await tx.collection('roles').findOne({ tenant_id: tenantId, key: 'hr_workspace', is_system: true }, { projection: { id: 1 } });
  if (!role) return [];
  const rows = await tx.collection('role_assignments').find({ tenant_id: tenantId, role_id: role.id }, { projection: { membership_id: 1, constraints: 1 } });
  return [
    ...new Set(
      rows
        .filter((r) => {
          const ids = ((r.constraints as Doc | null)?.hrWorkspaceIds ?? []) as string[];
          return !ids.length || ids.includes(hrWorkspaceId);
        })
        .map((r) => r.membership_id as string),
    ),
  ];
}

export function defaultRecipients(audience: StudioEventDef['audience']): StudioRecipient[] {
  return audience === 'manager' ? ['manager'] : audience === 'hr' ? ['hr'] : audience === 'super' || audience === 'console' ? ['super'] : ['subject'];
}

export function conditionsHold(conditions: { field: string; op: string; value: string }[], vars: StudioVars): boolean {
  return conditions.every((c) => {
    const v = String(vars[c.field] ?? '').toLowerCase();
    const want = c.value.toLowerCase();
    return c.op === 'is' ? v === want : c.op === 'is_not' ? v !== want : v.includes(want);
  });
}
