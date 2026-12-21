import { Injectable } from '@nestjs/common';
import {
  CENTRAL_GROUP,
  WFH_BULK_PERMISSION,
  WFH_MAX_DAYS_BACK,
  WFH_PERMISSION,
  scheduleWhen,
  wfhBulkInput,
  wfhWeekdayNames,
  zonedTime,
  type PersonWfhView,
  type ScheduleRule,
  type WfhAttendanceRule,
  type WfhBulkResult,
  type WfhBulkRow,
  type WfhConflictKind,
  type WfhEntryView,
  type WfhRangeInput,
  type WfhWeeklyInput,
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
import { WorkSchedulesService } from './work-schedules.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
type BulkInput = z.output<typeof wfhBulkInput>;

const { addDays } = zonedTime;
/** Days of the preview (and of a person's "next days"): the first four weeks from the start. */
const PREVIEW_DAYS = 28;

/** One of a person's work from home entries as stored (their own work schedule entries, day type wfh). */
interface Entry {
  id: string;
  kind: 'weekly' | 'range';
  weekdays: number[];
  start: string;
  end: string | null;
  reason: string;
  wfhAttendance: WfhAttendanceRule;
  by: string | null;
  at: Date;
}

const toEntry = (r: Doc): Entry => ({
  id: r.id, kind: r.pattern === 'weekly' ? 'weekly' : 'range', weekdays: ((r.weekdays as number[] | null) ?? []).map(Number),
  start: r.start_date, end: r.end_date ?? null, reason: r.reason, wfhAttendance: (r.wfh_attendance as WfhAttendanceRule | null) ?? 'check_in',
  by: (r.created_by_membership_id as string | null) ?? null, at: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
});

const covers = (x: Entry, date: string) => date >= x.start && (!x.end || date <= x.end) && (x.kind === 'range' || x.weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()));
const when = (x: { kind: 'weekly' | 'range'; weekdays: number[]; start: string; end: string | null }) =>
  scheduleWhen({ pattern: x.kind === 'weekly' ? 'weekly' : 'dates', startDate: x.start, endDate: x.end, weekdays: x.weekdays });

/** A stand-in entry that makes recomputing cover every day of a person from a date. */
const fromDate = (employeeIds: string[], start: string): ScheduleRule => ({
  id: 'wfh', day_type: 'wfh', pattern: 'dates', start_date: start, end_date: null, weekdays: [], reason: 'Work from home',
  wfh_attendance: null, applies_to: 'selected', employee_ids: employeeIds, hr_workspace_ids: null, created_at: new Date(),
});

interface Person {
  id: string;
  name: string;
  code: string;
  department: string | null;
  joined: string;
  membershipId: string | null;
  status: string;
}

/**
 * Work from home assignments (issue #191, contracts wfh-assignments.ts). Each assignment is one of the person's own
 * work schedule entries (day type wfh, for that one person), so the attendance engine, the calendars, Team Status,
 * My Day and the leave count all read it through the one resolver (scheduleFor in contracts work-schedules.ts):
 * Holiday / weekly off / approved leave > work from home > office.
 *
 * Who: the Super Workspace for everyone; an HR Workspace with attendance:wfh:manage (one person) or
 * attendance:wfh:bulk (many), only for the people it looks after (never Super Workspace people or other HR
 * Workspace admins). Employee Workspace sees its own days, read only.
 */
@Injectable()
export class WfhAssignmentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly access: AttendanceAccessService,
    private readonly days: AttendanceDaysService,
    private readonly schedules: WorkSchedulesService,
  ) {}

  // ------------------------------------------------------------------------------------------------ who may do what

  private async today(tx: TenantTx) {
    const tenant = await tx.collection('tenants').findOne({});
    return zonedTime.localToday((tenant?.timezone as string) ?? 'UTC');
  }

  /** Why the viewer may not assign work from home at all (one person, or in bulk), or null. */
  private blocked(v: AttendanceViewer, permission: string): string | null {
    if (v.level === 'employee') return 'Work from home is set by HR. Ask your HR Workspace if it should change.';
    if (v.level === 'super') return null;
    if (!hasPermission(v.subject, permission).allowed) {
      return permission === WFH_BULK_PERMISSION
        ? 'The Super Workspace has not given your HR Workspace "Assign work from home in bulk" (Workspace Permissions > Attendance Management).'
        : 'The Super Workspace has not given your HR Workspace "Assign work from home" (Workspace Permissions > Attendance Management).';
    }
    return null;
  }

  /** The people this viewer may assign work from home to: the permission's scope, never people above them. */
  private async manageable(tx: TenantTx, v: AttendanceViewer, permission: string): Promise<Doc> {
    const scope = await this.authz.filter(permission, EMPLOYEE_FIELDS, tx);
    if (v.level === 'super') return scope;
    const hidden = [...v.superMemberships, ...[...v.hrMemberships].filter((x) => x !== v.membershipId)];
    const and: Doc[] = [scope, { membership_id: { $nin: hidden } }];
    if (!v.homeGroups.includes(CENTRAL_GROUP)) and.push({ hr_workspace_id: { $in: v.homeGroups } });
    return { $and: and };
  }

  private async people(tx: TenantTx, filter: Doc): Promise<Person[]> {
    const rows = await tx.collection('employees').find(filter, {
      projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, current_department_id: 1, date_of_joining: 1, membership_id: 1, status: 1 },
    });
    const depIds = [...new Set(rows.map((r) => r.current_department_id).filter(Boolean))];
    const deps = new Map(depIds.length ? (await tx.collection('departments').find({ id: { $in: depIds } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]) : []);
    return rows.map((e) => ({
      id: e.id as string, name: displayName(e as never), code: (e.employee_code as string) ?? '', department: deps.get(e.current_department_id) ?? null,
      joined: e.date_of_joining as string, membershipId: (e.membership_id as string | null) ?? null, status: e.status as string,
    }));
  }

  private async entries(tx: TenantTx, employeeId: string): Promise<Entry[]> {
    const rows = await tx.collection('work_schedule_rules').find(
      { removed_at: null, day_type: 'wfh', applies_to: 'selected', employee_ids: [employeeId] },
      { sort: { start_date: 1, created_at: 1 } },
    );
    return rows.map(toEntry);
  }

  /** Ends an entry from a date: it stops the day before, or goes when it had not started by then. */
  private async endFrom(tx: TenantTx, x: Entry, from: string) {
    const actor = requestContext.tenantActor();
    if (x.end && x.end < from) return false;
    if (x.start >= from) {
      await tx.collection('work_schedule_rules').updateOne({ id: x.id }, { $set: { removed_at: new Date(), removed_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId } });
    } else {
      await tx.collection('work_schedule_rules').updateOne({ id: x.id }, { $set: { end_date: addDays(from, -1), updated_by_membership_id: actor.membershipId } });
    }
    return true;
  }

  private async insert(tx: TenantTx, employeeId: string, x: { kind: 'weekly' | 'range'; weekdays: number[]; start: string; end: string | null; reason: string; wfhAttendance?: WfhAttendanceRule }) {
    const actor = requestContext.tenantActor();
    return tx.collection('work_schedule_rules').insert({
      day_type: 'wfh', pattern: x.kind === 'weekly' ? 'weekly' : 'dates', start_date: x.start, end_date: x.end, weekdays: x.kind === 'weekly' ? [...x.weekdays].sort() : [],
      reason: x.reason, holiday_kind: null, wfh_attendance: x.wfhAttendance ?? 'check_in', applies_to: 'selected', employee_ids: [employeeId], hr_workspace_ids: null,
      created_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId,
    });
  }

  /** The weekly work from home weekdays in force on a date, and the entries that give them. */
  private static weeklyOn(entries: Entry[], date: string) {
    const inForce = entries.filter((x) => x.kind === 'weekly' && x.start <= date && (!x.end || x.end >= date));
    return { days: [...new Set(inForce.flatMap((x) => x.weekdays))].sort(), inForce };
  }

  /** Days in the first four weeks from `from` that a new assignment would cover but stay as they are, or already are WFH. */
  private async conflicts(tx: TenantTx, employeeId: string, from: string, to: string | null, hit: (d: string) => boolean) {
    const e = await this.days.employee(tx, employeeId);
    const last = to && to < addDays(from, PREVIEW_DAYS - 1) ? to : addDays(from, PREVIEW_DAYS - 1);
    const out = new Map<WfhConflictKind, string[]>();
    if (!e) return [];
    const plan = await this.days.plan(tx, e, from, last);
    const { leave } = await this.days.leaveParts(tx, employeeId, from, last);
    for (let d = from; d <= last; d = addDays(d, 1)) {
      if (!hit(d)) continue;
      const day = plan.get(d);
      const kind: WfhConflictKind | null = day?.dayType === 'holiday' ? 'holiday' : day?.dayType === 'weekly_off' ? 'weekly_off' : leave.get(d) === 'full' ? 'leave' : day?.wfh ? 'existing_wfh' : null;
      if (kind) out.set(kind, [...(out.get(kind) ?? []), d]);
    }
    return [...out].map(([kind, dates]) => ({ kind, dates }));
  }

  // ------------------------------------------------------------------------------------------------ one person

  private async personView(tx: TenantTx, v: AttendanceViewer, employeeId: string): Promise<PersonWfhView> {
    const self = v.employeeId === employeeId;
    const visible = self ? { id: employeeId } : { $and: [await this.access.visibleFilter(tx, v), { id: employeeId }] };
    const [p] = await this.people(tx, { $and: [visible, { erased_at: null }] });
    if (!p) throw Errors.notFound('Employee');
    const today = await this.today(tx);
    const entries = await this.entries(tx, employeeId);
    const names = await membershipUserNames(tx, entries.map((x) => x.by));
    const weekly = WfhAssignmentsService.weeklyOn(entries, today);
    const since = weekly.inForce.reduce<Entry | null>((a, x) => (!a || x.start > a.start ? x : a), null);
    let blockedReason = this.blocked(v, WFH_PERMISSION);
    if (!blockedReason && p.status === 'exited') blockedReason = 'This person has left.';
    if (!blockedReason && v.level !== 'super' && !(await tx.collection('employees').exists({ $and: [await this.manageable(tx, v, WFH_PERMISSION), { id: employeeId }] }))) {
      blockedReason = 'This person is not one of the people your HR Workspace looks after.';
    }
    const next: PersonWfhView['next'] = [];
    const e = await this.days.employee(tx, employeeId);
    if (e) {
      const last = addDays(today, 13);
      const plan = await this.days.plan(tx, e, today, last);
      const { leave } = await this.days.leaveParts(tx, employeeId, today, last);
      for (let d = today; d <= last; d = addDays(d, 1)) {
        const listed = entries.some((x) => covers(x, d));
        const day = plan.get(d);
        const keptOff = !listed ? null : day?.dayType === 'holiday' ? 'holiday' : day?.dayType === 'weekly_off' ? 'weekly_off' : leave.get(d) === 'full' ? 'leave' : null;
        next.push({ date: d, wfh: !!day?.wfh && day.dayType === 'working' && !keptOff, keptOff });
      }
    }
    const view = (x: Entry): WfhEntryView => ({
      id: x.id, kind: x.kind, weekdays: x.weekdays, startDate: x.start, endDate: x.end, reason: x.reason, wfhAttendance: x.wfhAttendance,
      when: when(x), setBy: names.get(x.by ?? '') ?? null, setAt: x.at.toISOString(),
      state: x.end && x.end < today ? 'ended' : x.start > today ? 'upcoming' : 'current',
    });
    return {
      employeeId, name: p.name, weekdays: weekly.days,
      weeklySince: since ? { from: since.start, setBy: names.get(since.by ?? '') ?? null } : null,
      entries: entries.map(view).sort((a, b) => (a.state === 'ended' ? 1 : 0) - (b.state === 'ended' ? 1 : 0) || a.startDate.localeCompare(b.startDate)),
      next, today, earliestStart: addDays(today, -WFH_MAX_DAYS_BACK), joined: p.joined,
      canEdit: !blockedReason, blockedReason,
    };
  }

  /** One person's work from home (their profile; anyone who may see them). */
  person(employeeId: string) {
    return this.db.tenant(async (tx) => this.personView(tx, await this.access.viewer(tx), employeeId));
  }

  /** The signed-in person's own work from home (Employee Workspace, read only). */
  mine() {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      if (!v.employeeId) return null;
      const out = await this.personView(tx, v, v.employeeId);
      return { ...out, canEdit: false, blockedReason: 'Work from home is set by HR. Ask your HR Workspace if it should change.' };
    });
  }

  /** Checks the viewer may change this person and the start date, and returns the person. */
  private async editable(tx: TenantTx, v: AttendanceViewer, employeeId: string, start: string) {
    const view = await this.personView(tx, v, employeeId);
    if (!view.canEdit) throw Errors.forbiddenCode('wfh_not_allowed', view.blockedReason ?? 'You cannot change this person\'s work from home.');
    if (start < view.earliestStart) throw Errors.badRequest('too_far_back', `Work from home can start at most ${WFH_MAX_DAYS_BACK} days back.`);
    if (view.joined && start < view.joined) throw Errors.badRequest('before_joining', `${view.name} joined on ${view.joined}; work from home cannot start before that.`);
    return view;
  }

  private async tell(tx: TenantTx, people: { membershipId: string | null }[], title: string, body: string, email: boolean) {
    const actor = requestContext.tenantActor();
    const members = [...new Set(people.map((p) => p.membershipId).filter((m): m is string => !!m && m !== actor.membershipId))];
    if (!members.length) return;
    await this.notifications.notify(tx, { membershipIds: members, kind: 'attendance.schedule', title, body, link: '/attendance', email });
    await this.notifications.signal(tx, members, 'attendance.changed', { wfh: true });
  }

  private async recompute(tx: TenantTx, employeeIds: string[], start: string) {
    const people = await this.schedules.affected(tx, [fromDate(employeeIds, start)]);
    return { people, rules: [fromDate(employeeIds, start)] };
  }

  /** Sets the person's recurring work from home weekdays from a date (an empty list ends them from that date). */
  async setWeekly(employeeId: string, input: WfhWeeklyInput) {
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const view = await this.editable(tx, v, employeeId, input.effectiveFrom);
      const entries = await this.entries(tx, employeeId);
      const wanted = [...new Set(input.weekdays)].sort();
      const before = WfhAssignmentsService.weeklyOn(entries, input.effectiveFrom).days;
      if (wanted.length === before.length && wanted.every((d, i) => d === before[i]) && !entries.some((x) => x.kind === 'weekly' && x.start > input.effectiveFrom)) {
        throw Errors.badRequest('wfh_unchanged', wanted.length ? `${view.name} already works from home every ${wfhWeekdayNames(wanted)} from ${input.effectiveFrom}.` : `${view.name} has no weekly work from home from ${input.effectiveFrom}.`);
      }
      for (const x of entries.filter((e) => e.kind === 'weekly')) await this.endFrom(tx, x, input.effectiveFrom);
      const reason = input.reason?.trim() || `Works from home every ${wfhWeekdayNames(wanted)}`;
      const row = wanted.length ? await this.insert(tx, employeeId, { kind: 'weekly', weekdays: wanted, start: input.effectiveFrom, end: null, reason, wfhAttendance: input.wfhAttendance }) : null;
      await this.audit.record(tx, {
        action: 'attendance.wfh.weekly_set', resourceType: 'employee', resourceId: employeeId,
        metadata: { name: view.name, weekdays: wanted, before, effectiveFrom: input.effectiveFrom, entryId: row?.id ?? null, reason: input.reason?.trim() || null },
      });
      const re = await this.recompute(tx, [employeeId], input.effectiveFrom);
      const title = wanted.length ? `You work from home every ${wfhWeekdayNames(wanted)} from ${input.effectiveFrom}` : `Your weekly work from home ends from ${input.effectiveFrom}`;
      await this.tell(tx, re.people, title, 'Set by HR for you. Office check-in rules do not apply on these days.', false);
      return re;
    });
    await this.schedules.refresh(out.people, out.rules);
    return this.person(employeeId);
  }

  /** Adds a date range of work from home (temporary), with a reason. */
  async addRange(employeeId: string, input: WfhRangeInput) {
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const view = await this.editable(tx, v, employeeId, input.startDate);
      const clash = (await this.entries(tx, employeeId)).find((x) => x.kind === 'range' && x.start <= input.endDate && (!x.end || x.end >= input.startDate));
      if (clash) throw Errors.conflict('wfh_overlap', `${view.name} already works from home ${when(clash)}. Change or remove that range first.`);
      const row = await this.insert(tx, employeeId, { kind: 'range', weekdays: [], start: input.startDate, end: input.endDate, reason: input.reason.trim(), wfhAttendance: input.wfhAttendance });
      await this.audit.record(tx, {
        action: 'attendance.wfh.range_added', resourceType: 'employee', resourceId: employeeId,
        metadata: { name: view.name, entryId: row.id, startDate: input.startDate, endDate: input.endDate, reason: input.reason.trim() },
      });
      const re = await this.recompute(tx, [employeeId], input.startDate);
      await this.tell(tx, re.people, `You work from home ${scheduleWhen({ pattern: 'dates', startDate: input.startDate, endDate: input.endDate, weekdays: [] })}`, input.reason.trim(), false);
      return re;
    });
    await this.schedules.refresh(out.people, out.rules);
    return this.person(employeeId);
  }

  /** Ends one entry from today (an entry that has not started yet goes). */
  async end(employeeId: string, entryId: string) {
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const today = await this.today(tx);
      const view = await this.personView(tx, v, employeeId);
      if (!view.canEdit) throw Errors.forbiddenCode('wfh_not_allowed', view.blockedReason ?? 'You cannot change this person\'s work from home.');
      const x = (await this.entries(tx, employeeId)).find((e) => e.id === entryId);
      if (!x) throw Errors.notFound('Work from home entry');
      if (x.end && x.end < today) throw Errors.badRequest('wfh_ended', 'This work from home has already ended.');
      await this.endFrom(tx, x, today);
      await this.audit.record(tx, {
        action: 'attendance.wfh.ended', resourceType: 'employee', resourceId: employeeId,
        metadata: { name: view.name, entryId, when: when(x), from: today },
      });
      const re = await this.recompute(tx, [employeeId], today);
      await this.tell(tx, re.people, `Work from home ended: ${when(x)}`, 'From today you work from the office on these days.', false);
      return re;
    });
    await this.schedules.refresh(out.people, out.rules);
    return this.person(employeeId);
  }

  // ------------------------------------------------------------------------------------------------ many people

  /** People the viewer may assign work from home to in bulk (the Employees list chooses among them). */
  candidates(q: { q?: string; departmentId?: string; locationId?: string }) {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const blocked = this.blocked(v, WFH_BULK_PERMISSION);
      if (blocked) throw Errors.forbiddenCode('wfh_not_allowed', blocked);
      const and: Doc[] = [await this.manageable(tx, v, WFH_BULK_PERMISSION), { status: { $ne: 'exited' } }, { erased_at: null }];
      if (q.departmentId) and.push({ current_department_id: q.departmentId });
      if (q.locationId) and.push({ current_location_id: q.locationId });
      if (q.q?.trim()) {
        const rx = new RegExp(q.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        and.push({ $or: [{ first_name: rx }, { last_name: rx }, { preferred_name: rx }, { employee_code: rx }] });
      }
      return (await this.people(tx, { $and: and })).slice(0, 500).map((p) => ({ id: p.id, name: p.name, code: p.code, department: p.department }));
    });
  }

  /**
   * Adds, replaces or removes work from home for many people at once. With dryRun (the default) nothing changes and
   * the answer is the preview: who changes, who is skipped and why, and the days in the first four weeks that stay as
   * they are (holiday, weekly off, approved leave) or already are work from home. Applying does every person in one
   * transaction: all change, or none (a failure leaves everyone as they were).
   */
  async bulk(raw: BulkInput): Promise<WfhBulkResult> {
    const input = raw;
    const weekly = input.weekdays.length > 0;
    const end = input.endDate ?? null;
    const label = input.action === 'remove'
      ? (weekly ? `No more work from home on ${wfhWeekdayNames(input.weekdays)} from ${input.startDate}` : `No more work from home from ${input.startDate}`)
      : when({ kind: weekly ? 'weekly' : 'range', weekdays: input.weekdays, start: input.startDate, end });
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const blocked = this.blocked(v, WFH_BULK_PERMISSION);
      if (blocked) throw Errors.forbiddenCode('wfh_not_allowed', blocked);
      const today = await this.today(tx);
      if (input.startDate < addDays(today, -WFH_MAX_DAYS_BACK)) throw Errors.badRequest('too_far_back', `Work from home can start at most ${WFH_MAX_DAYS_BACK} days back.`);
      const all = await this.people(tx, { id: { $in: input.employeeIds }, erased_at: null });
      const allowed = new Set((await tx.collection('employees').find({ $and: [await this.manageable(tx, v, WFH_BULK_PERMISSION), { id: { $in: input.employeeIds } }] }, { projection: { _id: 1 } })).map((e) => e.id as string));
      const byId = new Map(all.map((p) => [p.id, p]));
      const rows: WfhBulkRow[] = [];
      const changed: Person[] = [];
      for (const id of input.employeeIds) {
        const p = byId.get(id);
        const row: WfhBulkRow = { employeeId: id, name: p?.name ?? 'Unknown person', code: p?.code ?? '', department: p?.department ?? null, status: 'ok', reason: null, conflicts: [] };
        rows.push(row);
        const skip = (reason: string) => { row.status = 'skipped'; row.reason = reason; };
        if (!p) { skip('Not found.'); continue; }
        if (!allowed.has(id)) { skip('Not one of the people you may assign work from home to.'); continue; }
        if (p.status === 'exited') { skip('Has left.'); continue; }
        if (input.action !== 'remove' && p.joined && input.startDate < p.joined) { skip(`Joins on ${p.joined}, after the start.`); continue; }
        const entries = await this.entries(tx, id);
        const current = WfhAssignmentsService.weeklyOn(entries, input.startDate).days;
        const touched = entries.filter((x) => !x.end || x.end >= input.startDate);
        const hasDay = (x: Entry) => x.kind === 'weekly' && x.weekdays.some((d) => input.weekdays.includes(d));
        // What changes for this person: entries ended from the start date, and entries added.
        const ends: Entry[] = [];
        const adds: { kind: 'weekly' | 'range'; weekdays: number[]; start: string; end: string | null; reason: string }[] = [];
        const reason = input.reason?.trim() || '';
        if (input.action === 'remove') {
          if (weekly) {
            // Only the chosen weekdays stop; the other weekdays of the same entries carry on as they were.
            const hit = touched.filter(hasDay);
            if (!hit.length) { skip(`Does not work from home on ${wfhWeekdayNames(input.weekdays)}.`); continue; }
            for (const x of hit) {
              ends.push(x);
              const left = x.weekdays.filter((d) => !input.weekdays.includes(d));
              if (left.length) adds.push({ kind: 'weekly', weekdays: left, start: x.start > input.startDate ? x.start : input.startDate, end: x.end, reason: x.reason });
            }
          } else {
            if (!touched.length) { skip('Has no work from home from this date.'); continue; }
            ends.push(...touched);
          }
        } else if (weekly) {
          if (input.action === 'add') {
            // Adds the weekdays they do not have yet; what they have stays.
            const extra = input.weekdays.filter((d) => !current.includes(d)).sort();
            if (!extra.length) { skip(`Already works from home every ${wfhWeekdayNames(input.weekdays)}.`); continue; }
            adds.push({ kind: 'weekly', weekdays: extra, start: input.startDate, end, reason: reason || `Works from home every ${wfhWeekdayNames(extra)}` });
          } else {
            const same = touched.length === 1 && touched[0]!.kind === 'weekly' && touched[0]!.start <= input.startDate && touched[0]!.end === end
              && touched[0]!.weekdays.length === input.weekdays.length && input.weekdays.every((d) => touched[0]!.weekdays.includes(d));
            if (same) { skip(`Already works from home every ${wfhWeekdayNames(input.weekdays)}.`); continue; }
            ends.push(...touched);
            adds.push({ kind: 'weekly', weekdays: [...input.weekdays].sort(), start: input.startDate, end, reason: reason || `Works from home every ${wfhWeekdayNames(input.weekdays)}` });
          }
          row.conflicts = await this.conflicts(tx, id, input.startDate, end, (d) => input.weekdays.includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
        } else {
          const clash = input.action === 'add' ? entries.find((x) => x.kind === 'range' && x.start <= end! && (!x.end || x.end >= input.startDate)) : undefined;
          if (clash) { skip(`Already works from home ${when(clash)}.`); continue; }
          if (input.action === 'replace') ends.push(...touched);
          adds.push({ kind: 'range', weekdays: [], start: input.startDate, end, reason: reason || 'Work from home' });
          row.conflicts = await this.conflicts(tx, id, input.startDate, end, () => true);
        }
        if (input.dryRun) continue;
        for (const x of ends) await this.endFrom(tx, x, input.startDate);
        for (const a of adds) await this.insert(tx, id, { ...a, wfhAttendance: input.wfhAttendance });
        row.status = 'done';
        changed.push(p);
      }
      const ok = rows.filter((r) => r.status !== 'skipped').length;
      if (!input.dryRun && changed.length) {
        await this.audit.record(tx, {
          action: 'attendance.wfh.bulk', resourceType: 'employee', resourceId: changed[0]!.id,
          metadata: {
            action: input.action, when: label, weekdays: input.weekdays, startDate: input.startDate, endDate: end, reason: input.reason?.trim() || null,
            changed: changed.map((p) => ({ id: p.id, name: p.name })), skipped: rows.filter((r) => r.status === 'skipped').map((r) => ({ id: r.employeeId, name: r.name, reason: r.reason })),
          },
        });
        const title = input.action === 'remove' ? label : `You work from home: ${label}`;
        await this.tell(tx, changed, title, input.reason?.trim() || 'Set by HR for you.', input.email);
      }
      const re = !input.dryRun && changed.length ? await this.recompute(tx, changed.map((p) => p.id), input.startDate) : null;
      return { rows, ok, re };
    });
    if (out.re) await this.schedules.refresh(out.re.people, out.re.rules);
    return { dryRun: input.dryRun, action: input.action, when: label, total: out.rows.length, ok: out.ok, skipped: out.rows.length - out.ok, rows: out.rows };
  }
}
