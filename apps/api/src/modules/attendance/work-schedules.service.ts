import { Injectable, Logger } from '@nestjs/common';
import {
  CENTRAL_GROUP,
  SCHEDULE_DAY_TYPE_INFO,
  scheduleCovers,
  scheduleOn,
  scheduleWhen,
  zonedTime,
  type ScheduleCalendarDay,
  type ScheduleRule,
  type WorkScheduleInput,
  type WorkScheduleView,
  type workScheduleInput,
} from '@crew/contracts';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { hasPermission } from '../../platform/authz/policy';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { EMPLOYEE_FIELDS } from '../employees/employee-attrs';
import { displayName } from '../employees/employee-view';
import { AttendanceAccessService, type AttendanceViewer } from './attendance-access.service';
import { AttendanceDaysService } from './attendance-days.service';
import { loadScheduleRules } from './work-schedule-rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
type Input = z.infer<typeof workScheduleInput>;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Past days recomputed when an entry changes: today and this many days back (older days stay as they were). */
const RECOMPUTE_DAYS_BACK = 62;
/** Up to this many person-days are recomputed before the answer; larger changes finish just after it. */
const RECOMPUTE_INLINE_LIMIT = 600;

const toRule = (r: Doc): ScheduleRule => ({
  id: r.id, day_type: r.day_type, pattern: r.pattern, start_date: r.start_date, end_date: r.end_date ?? null,
  weekdays: ((r.weekdays as number[] | null) ?? []).map(Number), reason: r.reason, wfh_attendance: r.wfh_attendance ?? null,
  applies_to: r.applies_to, employee_ids: r.employee_ids ?? [], hr_workspace_ids: r.hr_workspace_ids ?? null, created_at: r.created_at,
});

/**
 * Work schedule & holiday management (issue #93, contracts work-schedules.ts). HR Workspace and the Super Workspace
 * mark holidays, weekly offs, work from home and special working days for everyone they look after, for selected
 * people or for one person. The attendance engine, the leave day count and every calendar read the same entries, so
 * HR and employees always see the same days. Changing or removing an entry recomputes the attendance days it touched.
 *
 * Who manages what:
 *  - The Super Workspace and company-wide HR: every entry; "everyone" means the whole company.
 *  - HR Workspace admins of named HR Workspaces: entries for the people of their HR Workspaces only; "everyone"
 *    means the people of those HR Workspaces. They see company-wide entries too, read only.
 *  - Employee Workspace: no entries; they see their own days on their calendars.
 */
@Injectable()
export class WorkSchedulesService {
  private readonly log = new Logger('WorkSchedules');

  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly access: AttendanceAccessService,
    private readonly days: AttendanceDaysService,
  ) {}

  // ------------------------------------------------------------------------------------------------ who may do what

  /** The Super Workspace or HR Workspace with shift management; Employee Workspace may not manage schedules. */
  private async manager(tx: TenantTx): Promise<{ v: AttendanceViewer; companyWide: boolean; groups: string[] }> {
    const v = await this.access.viewer(tx);
    if (v.level === 'employee' || !hasPermission(v.subject, 'shifts:manage').allowed) {
      throw Errors.forbiddenCode('schedule_hr_only', 'Work schedules and holidays are managed by HR Workspace and the Super Workspace.');
    }
    const companyWide = v.level === 'super' || v.homeGroups.includes(CENTRAL_GROUP);
    return { v, companyWide, groups: companyWide ? [] : v.homeGroups };
  }

  /**
   * Holidays, weekly offs and company events are holiday calendar days: an HR Workspace marks them only while the
   * Super Workspace allows it (holiday calendar settings, on by default). WFH and special working days are not affected.
   */
  private async calendarAllowed(tx: TenantTx, m: { v: AttendanceViewer }, ...dayTypes: (string | undefined)[]) {
    if (m.v.level !== 'hr' || !dayTypes.some((t) => t === 'holiday' || t === 'weekly_off' || t === 'event')) return;
    const s = await tx.collection('holiday_calendar_settings').findOne({});
    if (s && s.hr_may_mark === false) throw Errors.forbiddenCode('calendar_marking_off', 'The Super Workspace has not allowed HR Workspaces to mark holidays, weekends or events.');
  }

  /** The people this manager may schedule: those they look after for attendance, never Super Workspace people above them. */
  private async manageableFilter(tx: TenantTx, m: { v: AttendanceViewer; companyWide: boolean; groups: string[] }): Promise<Doc> {
    const scope = await this.authz.filter('shifts:manage', EMPLOYEE_FIELDS, tx);
    if (m.v.level === 'super') return scope;
    const hidden = [...m.v.superMemberships, ...[...m.v.hrMemberships].filter((x) => x !== m.v.membershipId)];
    const and: Doc[] = [scope, { membership_id: { $nin: hidden } }];
    if (!m.companyWide) and.push({ hr_workspace_id: { $in: m.groups } });
    return { $and: and };
  }

  private canManage(r: Doc, m: { companyWide: boolean; groups: string[] }, manageable: ReadonlySet<string>): boolean {
    if (m.companyWide) return true;
    if (r.applies_to === 'selected') return (r.employee_ids as string[]).every((id) => manageable.has(id));
    const ids = (r.hr_workspace_ids as string[] | null) ?? null;
    return !!ids?.length && ids.every((g) => m.groups.includes(g));
  }

  // ------------------------------------------------------------------------------------------------ reads

  async list(q: { from?: string; to?: string; dayType?: string; employeeId?: string }): Promise<WorkScheduleView[]> {
    return this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      const manageable = new Set((await tx.collection('employees').find(await this.manageableFilter(tx, m), { projection: { _id: 1 } })).map((e) => e.id as string));
      const filter: Doc = { removed_at: null };
      if (q.dayType) filter.day_type = q.dayType;
      const and: Doc[] = [];
      if (q.to) and.push({ start_date: { $lte: q.to } });
      if (q.from) and.push({ $or: [{ end_date: null }, { end_date: { $gte: q.from } }] });
      if (and.length) filter.$and = and;
      let rows = await tx.collection('work_schedule_rules').find(filter, { sort: { start_date: 1, created_at: 1 }, limit: 1000 });
      if (!m.companyWide) {
        // Their own HR Workspaces' entries, entries naming their people, and company-wide entries (read only).
        rows = rows.filter((r) => r.applies_to === 'selected'
          ? (r.employee_ids as string[]).some((id) => manageable.has(id))
          : !r.hr_workspace_ids?.length || (r.hr_workspace_ids as string[]).some((g) => m.groups.includes(g)));
      }
      if (q.employeeId) {
        const e = await tx.collection('employees').findOne({ id: q.employeeId }, { projection: { hr_workspace_id: 1 } });
        rows = e ? rows.filter((r) => scheduleCovers(toRule(r), { id: e.id, hrWorkspaceId: e.hr_workspace_id ?? null })) : [];
      }
      return this.views(tx, rows, m, manageable);
    });
  }

  private async views(tx: TenantTx, rows: Doc[], m: { companyWide: boolean; groups: string[] }, manageable: ReadonlySet<string>): Promise<WorkScheduleView[]> {
    const ids = [...new Set(rows.flatMap((r) => (r.employee_ids as string[]) ?? []))];
    const people = new Map((ids.length ? await tx.collection('employees').find({ id: { $in: ids } }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1 } }) : []).map((e) => [e.id as string, { id: e.id as string, name: displayName(e as never), code: (e.employee_code as string) ?? '' }]));
    const groupIds = [...new Set(rows.flatMap((r) => (r.hr_workspace_ids as string[] | null) ?? []))];
    const groups = new Map((groupIds.length ? await tx.collection('hr_workspaces').find({ id: { $in: groupIds } }, { projection: { name: 1 } }) : []).map((g) => [g.id as string, g.name as string]));
    const names = await membershipUserNames(tx, rows.flatMap((r) => [r.created_by_membership_id, r.updated_by_membership_id]).filter(Boolean));
    return rows.map((r) => ({
      id: r.id, dayType: r.day_type, pattern: r.pattern, startDate: r.start_date, endDate: r.end_date ?? null, weekdays: ((r.weekdays as number[]) ?? []).map(Number),
      reason: r.reason, holidayKind: r.holiday_kind ?? null, emoji: r.emoji ?? null, wfhAttendance: r.wfh_attendance ?? null, appliesTo: r.applies_to,
      employees: ((r.employee_ids as string[]) ?? []).map((id) => people.get(id) ?? { id, name: 'Someone no longer listed', code: '' }),
      hrWorkspaces: r.hr_workspace_ids?.length ? (r.hr_workspace_ids as string[]).map((id) => ({ id, name: groups.get(id) ?? 'HR Workspace' })) : null,
      canManage: this.canManage(r, m, manageable),
      createdBy: names.get(r.created_by_membership_id) ?? null, updatedBy: names.get(r.updated_by_membership_id) ?? null,
      createdAt: (r.created_at as Date).toISOString(), updatedAt: (r.updated_at as Date).toISOString(),
    }));
  }

  /** The people a manager may pick for an entry (search by name or code). */
  async people(q: string | undefined) {
    return this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      const and: Doc[] = [await this.manageableFilter(tx, m), { status: { $ne: 'exited' } }];
      if (q?.trim()) {
        const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        and.push({ $or: [{ first_name: rx }, { last_name: rx }, { preferred_name: rx }, { employee_code: rx }] });
      }
      const rows = await tx.collection('employees').find({ $and: and }, { sort: { first_name: 1, last_name: 1 }, limit: 200, projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, current_department_id: 1, hr_workspace_id: 1 } });
      return rows.map((e) => ({ id: e.id as string, name: displayName(e as never), code: (e.employee_code as string) ?? '' }));
    });
  }

  /**
   * One person's planned days (their own, or someone they may see for attendance): what each day is and why, so the
   * attendance and leave calendars of HR and of the employee show the same holidays, offs, WFH and working days.
   */
  async calendar(q: { from: string; to: string; employeeId?: string }): Promise<{ employeeId: string; days: ScheduleCalendarDay[] }> {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const id = q.employeeId ?? v.employeeId;
      if (!id) throw Errors.badRequest('no_employee_record', 'Your login is not linked to an employee record');
      if (id !== v.employeeId && !(await tx.collection('employees').exists({ $and: [await this.access.visibleFilter(tx, v), { id }] }))) throw Errors.notFound('Employee');
      const e = await this.days.employee(tx, id);
      if (!e) throw Errors.notFound('Employee');
      const plan = await this.days.plan(tx, e, q.from, q.to);
      const days: ScheduleCalendarDay[] = [];
      for (let d = q.from; d <= q.to; d = addDays(d, 1)) {
        const p = plan.get(d)!;
        const fromSchedule = p.source === 'schedule';
        days.push({
          date: d,
          kind: p.wfh ? 'wfh' : p.dayType,
          source: fromSchedule ? 'schedule' : p.dayType === 'holiday' ? 'calendar' : p.dayType === 'weekly_off' ? 'weekly' : 'none',
          label: fromSchedule ? p.scheduleReason ?? null : p.holidayName,
          scheduleId: p.scheduleId ?? null,
          wfhAttendance: p.wfh ?? null,
          special: fromSchedule && p.dayType === 'working' && !p.wfh,
        });
      }
      return { employeeId: id, days };
    });
  }

  // ------------------------------------------------------------------------------------------------ writes

  async create(input: Input) {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      await this.calendarAllowed(tx, m, input.dayType);
      const values = await this.values(tx, m, input);
      const row = await tx.collection('work_schedule_rules').insert({ ...values, created_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId });
      await this.audit.record(tx, { action: 'work_schedule.created', resourceType: 'work_schedule', resourceId: row.id, changes: { after: this.auditView(row) } });
      const affected = await this.affected(tx, [toRule(row)]);
      await this.tell(tx, row, affected, 'created');
      return { row, affected, m };
    });
    await this.refresh(out.affected, [toRule(out.row)]);
    return this.one(out.row.id as string);
  }

  async update(id: string, input: Input) {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      const before = await this.load(tx, id, m);
      await this.calendarAllowed(tx, m, input.dayType, before.day_type);
      const values = await this.values(tx, m, input);
      await tx.collection('work_schedule_rules').updateOne({ id }, { $set: { ...values, updated_by_membership_id: actor.membershipId } });
      const after = (await tx.collection('work_schedule_rules').findOne({ id }))!;
      await this.audit.record(tx, { action: 'work_schedule.updated', resourceType: 'work_schedule', resourceId: id, changes: { before: this.auditView(before), after: this.auditView(after) } });
      const rules = [toRule(before), toRule(after)];
      const affected = await this.affected(tx, rules);
      await this.tell(tx, after, affected, 'updated');
      return { rules, affected };
    });
    await this.refresh(out.affected, out.rules);
    return this.one(id);
  }

  /** Removes an entry (kept as history with who removed it); the days it touched go back to the calendar. */
  async remove(id: string) {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      const before = await this.load(tx, id, m);
      await this.calendarAllowed(tx, m, before.day_type);
      await tx.collection('work_schedule_rules').updateOne({ id }, { $set: { removed_at: new Date(), removed_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId } });
      await this.audit.record(tx, { action: 'work_schedule.removed', resourceType: 'work_schedule', resourceId: id, changes: { before: this.auditView(before) } });
      const rules = [toRule(before)];
      const affected = await this.affected(tx, rules);
      await this.tell(tx, before, affected, 'removed');
      return { rules, affected };
    });
    await this.refresh(out.affected, out.rules);
  }

  private async one(id: string): Promise<WorkScheduleView> {
    return this.db.tenant(async (tx) => {
      const m = await this.manager(tx);
      const manageable = new Set((await tx.collection('employees').find(await this.manageableFilter(tx, m), { projection: { _id: 1 } })).map((e) => e.id as string));
      const row = await tx.collection('work_schedule_rules').findOne({ id });
      return (await this.views(tx, [row!], m, manageable))[0]!;
    });
  }

  private async load(tx: TenantTx, id: string, m: { v: AttendanceViewer; companyWide: boolean; groups: string[] }) {
    const r = await tx.collection('work_schedule_rules').findOne({ id, removed_at: null });
    if (!r) throw Errors.notFound('Schedule entry');
    const manageable = new Set((await tx.collection('employees').find(await this.manageableFilter(tx, m), { projection: { _id: 1 } })).map((e) => e.id as string));
    if (!this.canManage(r, m, manageable)) throw Errors.forbiddenCode('schedule_not_yours', 'This entry covers people beyond the HR Workspaces you look after, so only the Super Workspace or company-wide HR can change it.');
    return r;
  }

  /** The stored fields from the input, after checking the people chosen are ones this manager looks after. */
  private async values(tx: TenantTx, m: { v: AttendanceViewer; companyWide: boolean; groups: string[] }, input: Input) {
    if (input.appliesTo === 'selected') {
      const found = await tx.collection('employees').find({ $and: [await this.manageableFilter(tx, m), { id: { $in: input.employeeIds } }] }, { projection: { _id: 1 } });
      if (found.length !== input.employeeIds.length) throw Errors.badRequest('people_out_of_scope', 'Some of the people chosen are not people you look after');
    } else if (!m.companyWide && !m.groups.length) {
      throw Errors.forbiddenCode('schedule_not_yours', 'You do not look after an HR Workspace, so you can only choose people');
    }
    return {
      day_type: input.dayType,
      pattern: input.pattern,
      start_date: input.startDate,
      end_date: input.pattern === 'dates' ? input.endDate! : input.endDate ?? null,
      weekdays: input.pattern === 'weekly' ? [...input.weekdays].sort() : [],
      reason: input.reason,
      holiday_kind: input.dayType === 'holiday' ? input.holidayKind ?? 'company' : null,
      emoji: input.dayType === 'holiday' || input.dayType === 'weekly_off' || input.dayType === 'event' ? input.emoji?.trim() || null : null,
      wfh_attendance: input.dayType === 'wfh' ? input.wfhAttendance ?? 'check_in' : null,
      applies_to: input.appliesTo,
      employee_ids: input.appliesTo === 'selected' ? input.employeeIds : [],
      // "Everyone" from an HR Workspace admin means the people of their HR Workspaces.
      hr_workspace_ids: input.appliesTo === 'all' && !m.companyWide ? m.groups : null,
    };
  }

  private auditView(r: Doc) {
    return {
      dayType: r.day_type, when: scheduleWhen({ pattern: r.pattern, startDate: r.start_date, endDate: r.end_date ?? null, weekdays: r.weekdays ?? [] }), reason: r.reason,
      appliesTo: r.applies_to, employeeIds: r.employee_ids ?? [], hrWorkspaceIds: r.hr_workspace_ids ?? null, wfhAttendance: r.wfh_attendance ?? null, holidayKind: r.holiday_kind ?? null, emoji: r.emoji ?? null,
    };
  }

  /** Everyone an entry (or its old and new versions) covers, with what recomputing needs. */
  async affected(tx: TenantTx, rules: ScheduleRule[]): Promise<{ id: string; membershipId: string | null; joined: string; tz: string }[]> {
    const or: Doc[] = [];
    for (const r of rules) {
      if (r.applies_to === 'selected') or.push({ id: { $in: r.employee_ids } });
      else if (r.hr_workspace_ids?.length) or.push({ hr_workspace_id: { $in: r.hr_workspace_ids } });
      else or.push({});
    }
    const docs = await tx.collection('employees').find({ $and: [{ $or: or }, { status: { $ne: 'exited' } }] }, { projection: { membership_id: 1, date_of_joining: 1, current_location_id: 1, current_legal_entity_id: 1 } });
    const tenant = await tx.collection('tenants').findOne({});
    return docs.map((e) => ({ id: e.id as string, membershipId: (e.membership_id as string | null) ?? null, joined: e.date_of_joining as string, tz: (tenant?.timezone as string) ?? 'UTC' }));
  }

  /** Tells the people covered (and refreshes open attendance pages) so every calendar follows at once. */
  private async tell(tx: TenantTx, r: Doc, people: { membershipId: string | null }[], what: 'created' | 'updated' | 'removed') {
    const actor = requestContext.tenantActor();
    const members = [...new Set(people.map((p) => p.membershipId).filter((x): x is string => !!x && x !== actor.membershipId))];
    if (!members.length) return;
    // A company event changes nobody's day: it is announced on the holiday calendar and greeted on the dashboard.
    if (r.day_type === 'event') return;
    const label = SCHEDULE_DAY_TYPE_INFO[r.day_type as keyof typeof SCHEDULE_DAY_TYPE_INFO].label;
    const when = scheduleWhen({ pattern: r.pattern, startDate: r.start_date, endDate: r.end_date ?? null, weekdays: r.weekdays ?? [] });
    const title = what === 'removed' ? `${label} removed from your schedule: ${when}` : what === 'updated' ? `${label} changed on your schedule: ${when}` : `${label} on your schedule: ${when}`;
    await this.notifications.notify(tx, { membershipIds: members, kind: 'attendance.schedule', title, body: r.reason, link: '/attendance' });
    await this.notifications.signal(tx, members, 'attendance.changed', { schedule: r.id });
  }

  /**
   * Recomputes the attendance days the entries touch, from today back RECOMPUTE_DAYS_BACK days (future days are
   * worked out when they come). Small changes finish before the answer; large ones (a company-wide holiday in the past
   * for thousands of people) continue right after it, one person at a time.
   */
  async refresh(people: { id: string; joined: string; tz: string }[], rules: ScheduleRule[]) {
    if (!people.length) return;
    const tenantId = requestContext.tenantActor().tenantId;
    const work: { id: string; dates: string[] }[] = [];
    let total = 0;
    for (const p of people) {
      const today = zonedTime.toLocal(Date.now(), p.tz).date;
      const from = addDays(today, -RECOMPUTE_DAYS_BACK);
      const dates: string[] = [];
      for (const r of rules) {
        const start = r.start_date > from ? r.start_date : from;
        const end = r.end_date && r.end_date < today ? r.end_date : today;
        for (let d = start; d <= end; d = addDays(d, 1)) if (d >= p.joined && scheduleOn(r, d) && !dates.includes(d)) dates.push(d);
      }
      if (dates.length) {
        work.push({ id: p.id, dates: dates.sort() });
        total += dates.length;
      }
    }
    if (!work.length) return;
    const run = async () => {
      for (const w of work) {
        await this.db.tenant(async (tx) => {
          // Contiguous runs are recomputed together.
          let start = w.dates[0]!;
          let prev = start;
          for (const d of [...w.dates.slice(1), null]) {
            if (d && d === addDays(prev, 1)) { prev = d; continue; }
            await this.days.recompute(tx, w.id, start, prev);
            if (d) { start = d; prev = d; }
          }
        }, { tenantId });
      }
    };
    if (total <= RECOMPUTE_INLINE_LIMIT) await run();
    else void run().catch((err) => this.log.error(`Recomputing days after a schedule change failed: ${err instanceof Error ? err.message : String(err)}`));
  }

  /** Every active entry (for tests and the attendance engine's callers). */
  async rules(tx: TenantTx) {
    return loadScheduleRules(tx);
  }
}

export type { WorkScheduleInput };
