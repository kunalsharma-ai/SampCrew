import { Injectable } from '@nestjs/common';
import {
  scheduleMakesWorking, TEAM_STATUS_META, TEAM_STATUSES, teamCounts, teamHighlights, teamMemberStatus, zonedTime,
  type TeamDepartmentView, type TeamGroup, type TeamMemberView, type TeamPunch, type TeamStatus, type TeamStatusView } from '@crew/contracts';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { AttendanceAccessService } from '../attendance/attendance-access.service';
import { toRule, eventEmployees, type ShiftRow } from '../attendance/attendance-days.service';
import { AttendanceService } from '../attendance/attendance.service';
import { memberIdentities } from '../communication/identity';
import { legalName } from '../employees/employee-view';
import { roleTagsFor } from '../org-hierarchy/role-tags';
import { loadScheduleRules, personSchedule } from '../attendance/work-schedule-rules';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = Record<string, any>;
const { localToday, toLocal, fromLocal } = zonedTime;

/** Most people one Team Status read works out (a bigger company opens one department at a time). */
const MAX_PEOPLE = 3000;
/** Days older than this are recomputed before they are shown (a person's leave or shift may have changed). */
const REFRESH_LIMIT = 1500;
const NO_DEPARTMENT = 'none';

export interface TeamStatusQuery {
  /** HR and Super Workspace: open one department (its id, or "none" for people without one). */
  department?: string;
  status?: TeamStatus;
  q?: string;
  /** HR or Super Workspace in My Day: only their own department, like an Employee Workspace. */
  mine?: boolean;
  /** Super Workspace, Workspaces view: everyone, the HR Workspaces' people, or the Employee Workspaces' people. */
  group?: TeamGroup;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/**
 * Team Status (30 November 2026, Kunal's spec): who is working right now, by department.
 *
 * - Employee Workspace: their own department's people (colleagues' status only; times are theirs alone).
 * - HR Workspace: every department it may see (the same rule as attendance: its own HR Workspaces, or the whole
 *   company), as cards with live counts; one department opens its people, with search and status filters.
 * - Super Workspace: the whole organization the same way.
 *
 * Statuses come from today's facts (punches, breaks, approved leave and work from home, shift and grace period,
 * holidays and weekly offs), worked out by `teamMemberStatus` in @crew/contracts, so "not checked in yet" never shows
 * as absent before the shift and its grace period say so.
 */
@Injectable()
export class TeamStatusService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AttendanceAccessService,
    private readonly attendance: AttendanceService,
  ) {}

  read(q: TeamStatusQuery): Promise<TeamStatusView> {
    return this.db.tenant(async (tx) => {
      const viewer = await this.access.viewer(tx);
      const tenant = await tx.collection('tenants').findOne({}, { projection: { timezone: 1 } });
      const tz = (tenant?.timezone as string | undefined) ?? 'UTC';
      const now = Date.now();
      const today = localToday(tz, now);
      const nowMinutes = toLocal(now, tz).minutes;
      const employed = [{ date_of_joining: { $lte: today } }, { $or: [{ last_working_day: null }, { last_working_day: { $exists: false } }, { last_working_day: { $gte: today } }] }, { status: { $nin: ['pre_boarding', 'exited', 'terminated'] } }];

      let scope: Doc;
      let orgScope: 'department' | 'organization';
      let myEmployee: Doc | null = null;
      const ownOnly = viewer.level === 'employee' || Boolean(q.mine);
      if (ownOnly) {
        // An Employee Workspace (and HR in My Day) sees its own department (everyone in it, whatever their level).
        myEmployee = (viewer.employeeId ? await tx.collection('employees').findOne({ id: viewer.employeeId }, { projection: { current_department_id: 1 } }) : null) ?? null;
        if (!myEmployee) throw Errors.forbidden('Team Status needs an employee record. Ask HR to link your login.');
        // Issue #171: only the person's own department. Someone without a department sees only themselves, never
        // everybody else who has no department either.
        scope = myEmployee.current_department_id ? { current_department_id: myEmployee.current_department_id } : { id: viewer.employeeId };
        orgScope = 'department';
      } else {
        // HR and Super Workspace: everyone they may see in attendance.
        scope = await this.access.visibleFilter(tx, viewer);
        orgScope = 'organization';
      }
      const docs = await tx.collection('employees').find({ $and: [scope, ...employed] }, {
        limit: MAX_PEOPLE, sort: { first_name: 1, last_name: 1 },
        projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, current_department_id: 1, current_designation_id: 1, membership_id: 1, photo_updated_at: 1, role_tags: 1, date_of_joining: 1, last_working_day: 1, current_location_id: 1, current_legal_entity_id: 1, hr_workspace_id: 1, status: 1 },
      });
      // Each person's workspace level (Super, HR or Employee Workspace), for the Super Workspace's Workspaces view.
      const identities = await memberIdentities(tx, docs.map((e) => e.membership_id));
      const levelOf = (e: Doc): 'super' | 'hr' | 'employee' => (e.membership_id ? identities.get(e.membership_id)?.level : null) ?? 'employee';

      const deptIds = [...new Set(docs.map((e) => e.current_department_id).filter(Boolean))] as string[];
      const departments = deptIds.length ? await tx.collection('departments').find({ id: { $in: deptIds } }, { projection: { name: 1, head_membership_id: 1 } }) : [];
      const deptName = new Map(departments.map((d) => [d.id as string, d.name as string]));

      // Which people need their status worked out: for an organization view without a department chosen, everyone
      // (for the cards); with one chosen, still everyone (the cards stay), but only that department is listed.
      const people = docs;
      if (people.length && people.length <= REFRESH_LIMIT) await this.attendance.refreshDate(tx, people, today);
      const ids = people.map((e) => e.id as string);
      const days = new Map((ids.length ? await tx.collection('attendance_days').find({ employee_id: { $in: ids }, work_date: today }, { projection: { employee_id: 1, day_type: 1, leave_part: 1, schedule_kind: 1, shift_template_id: 1, work_mode: 1 } }) : []).map((d) => [d.employee_id as string, d]));
      const shiftIds = [...new Set([...days.values()].map((d) => d.shift_template_id).filter(Boolean))];
      const shifts = new Map((shiftIds.length ? await tx.collection<ShiftRow>('shift_templates').find({ id: { $in: shiftIds } }) : []).map((s) => [s.id, toRule(s)]));

      // Today's punches (from a few hours before local midnight, for night shifts), with machine punches mapped to people.
      const from = new Date(fromLocal(today, 0, tz) - 4 * 3_600_000);
      const numbers = ids.length ? await tx.collection('device_user_mappings').find({ employee_id: { $in: ids } }, { projection: { device_user_id: 1 } }) : [];
      const events = ids.length ? await tx.collection('attendance_events').find({
        captured_at: { $gte: from, $lte: new Date(now) },
        $or: [{ employee_id: { $in: ids } }, ...(numbers.length ? [{ employee_id: null, device_user_id: { $in: [...new Set(numbers.map((n) => n.device_user_id))] } }] : [])],
      }, { sort: { captured_at: 1 }, projection: { employee_id: 1, device_user_id: 1, device_id: 1, captured_at: 1, direction: 1, note: 1, raw: 1 } }) : [];
      const owner = await eventEmployees(tx, events);
      const punches = new Map<string, TeamPunch[]>();
      for (const ev of events) {
        const who = owner.get(ev.id);
        if (!who) continue;
        const isBreak = (ev.raw as { purpose?: string } | null | undefined)?.purpose === 'break' && ev.direction === 'out';
        const list = punches.get(who) ?? [];
        list.push({ at: new Date(ev.captured_at).getTime(), direction: ev.direction, note: isBreak ? 'Break' : (ev.note as string | null) ?? null });
        punches.set(who, list);
      }

      // Approved leave and work from home today.
      const leaves = ids.length ? await tx.collection('leave_requests').find({ employee_id: { $in: ids }, status: 'approved', start_date: { $lte: today }, end_date: { $gte: today } }, { projection: { employee_id: 1, leave_type_id: 1, start_date: 1, end_date: 1, start_half: 1, end_half: 1 } }) : [];
      const leaveTypes = new Map((leaves.length ? await tx.collection('leave_types').find({ id: { $in: [...new Set(leaves.map((l) => l.leave_type_id))] } }, { projection: { name: 1, code: 1, color: 1 } }) : []).map((t) => [t.id as string, t]));
      const leaveOf = new Map<string, { part: 'full' | 'first_half' | 'second_half'; name: string | null; code: string | null; color: string | null }>();
      for (const l of leaves) {
        const part = l.start_date === today && l.start_half === 'second_half' ? 'second_half' : l.end_date === today && l.end_half === 'first_half' ? 'first_half' : 'full';
        const t = leaveTypes.get(l.leave_type_id);
        leaveOf.set(l.employee_id, { part, name: (t?.name as string | undefined) ?? null, code: (t?.code as string | undefined) ?? null, color: (t?.color as string | undefined) ?? null });
      }
      const wfh = new Set((ids.length ? await tx.collection('staff_requests').find({ employee_id: { $in: ids }, kind: 'wfh', status: 'approved', start_date: { $lte: today }, end_date: { $gte: today } }, { projection: { employee_id: 1 } }) : []).map((r) => r.employee_id as string));
      const holidayOf = await holidaysToday(tx, people, today);
      const tags = await roleTagsFor(tx, people.map((e) => e.id));
      const designations = new Map((await tx.collection('designations').find({ id: { $in: [...new Set(people.map((e) => e.current_designation_id).filter(Boolean))] } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));

      // Issue #171 (12 December 2026, replaces the 30 November rule): Team Status shows who is in, on a break, on leave
      // and so on, but not anyone's check-in or check-out times. A person still sees their own times. HR and Super
      // Workspace keep the late and early flags (they manage attendance); an Employee Workspace sees statuses only.
      const showsTimes = false;
      const showsFlags = !ownOnly && viewer.level !== 'employee';
      const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
      const members: TeamMemberView[] = people.map((e) => {
        const day = days.get(e.id);
        const leave = leaveOf.get(e.id) ?? (day?.leave_part ? { part: day.leave_part, name: null, code: null, color: null } : null);
        const r = teamMemberStatus({
          now, nowMinutes, dayType: (day?.day_type as 'working' | 'weekly_off' | 'holiday' | undefined) ?? holidayOf(e).dayType ?? 'working', holidayName: holidayOf(e).name,
          leave: leave?.part ?? null, leaveTypeName: leave?.name ?? null,
          wfh: wfh.has(e.id) || day?.schedule_kind === 'wfh',
          shift: day?.shift_template_id && shifts.has(day.shift_template_id) ? shifts.get(day.shift_template_id)! : null,
          punches: punches.get(e.id) ?? [],
        });
        const name = legalName(e as never);
        const isMe = e.id === viewer.employeeId;
        const times = showsTimes || isMe;
        const leaveLabel = leave && (leave.name || leave.code) ? { code: leave.code ?? (leave.name ?? 'Leave').split(/\s+/).map((w) => w[0]).join('').toUpperCase(), name: leave.name ?? leave.code ?? 'Leave', color: leave.color } : leave ? { code: 'L', name: 'Leave', color: null } : null;
        return {
          employeeId: e.id, name, initials: initials(name),
          photoUrl: e.photo_updated_at ? `/employee-photos/${e.id}?v=${new Date(e.photo_updated_at).getTime()}` : null,
          designation: designations.get(e.current_designation_id) ?? null,
          roleTags: tags.get(e.id) ?? [],
          department: deptName.get(e.current_department_id) ?? null, departmentId: (e.current_department_id as string | null) ?? null,
          employeeCode: viewer.level !== 'employee' ? (e.employee_code as string | null) ?? null : null,
          status: r.status,
          // Colleagues see the status, not the times (they are the person's own and HR's).
          detail: times ? r.detail + (r.checkedInAt && r.status !== 'checked_out' ? ` · since ${clockOf(r.since ?? r.checkedInAt, tz)}` : '') : TEAM_STATUS_META[r.status].label,
          checkedInAt: times && r.checkedInAt ? new Date(r.checkedInAt).toISOString() : null,
          since: times && r.since ? new Date(r.since).toISOString() : null,
          late: times || showsFlags ? r.late : false,
          lateMinutes: times || showsFlags ? r.lateMinutes : 0,
          checkedOutAt: times ? iso(r.checkedOutAt) : null,
          earlyOutMinutes: times || showsFlags ? r.earlyOutMinutes : 0,
          breaks: r.breaks,
          breakMinutes: r.breakMinutes,
          breakStartedAt: times ? iso(r.breakStartedAt) : null,
          halfDay: r.halfDay,
          leave: leaveLabel,
          level: levelOf(e),
          workMode: (day?.work_mode === 'office' || day?.work_mode === 'remote' || day?.work_mode === 'hybrid' ? day.work_mode : null),
          isMe,
        };
      });

      // Super Workspace, Workspaces view: HR Workspaces' people or Employee Workspaces' people.
      const group: TeamGroup = viewer.level === 'super' && !ownOnly && q.group ? q.group : 'all';
      const groupCounts = viewer.level === 'super' && !ownOnly
        ? (['all', 'hr', 'employee'] as const).map((key) => {
          const list = key === 'all' ? members : members.filter((m) => (key === 'hr' ? m.level !== 'employee' : m.level === 'employee'));
          const c = teamCounts(list.map((m) => m.status));
          return { key, total: c.total, available: c.available };
        })
        : null;
      const inGroup = group === 'all' ? members : members.filter((m) => (group === 'hr' ? m.level !== 'employee' : m.level === 'employee'));
      const groups = new Map<string, TeamMemberView[]>();
      for (const m of inGroup) {
        const k = m.departmentId ?? NO_DEPARTMENT;
        groups.set(k, [...(groups.get(k) ?? []), m]);
      }
      const heads = new Map(departments.map((d) => [d.id as string, d.head_membership_id as string | null]));
      const headNames = new Map((await tx.collection('employees').find({ membership_id: { $in: [...heads.values()].filter(Boolean) } }, { projection: { membership_id: 1, first_name: 1, last_name: 1, preferred_name: 1 } })).map((e) => [e.membership_id as string, legalName(e as never)]));
      const deptView = (k: string, list: TeamMemberView[]): TeamDepartmentView => {
        const counts = teamCounts(list.map((m) => m.status));
        const head = k !== NO_DEPARTMENT ? heads.get(k) : null;
        const faces = [...list].sort((a, b) => TEAM_STATUS_META[a.status].order - TEAM_STATUS_META[b.status].order).slice(0, 5).map((m) => ({ name: m.name, initials: m.initials, photoUrl: m.photoUrl, status: m.status }));
        return { id: k === NO_DEPARTMENT ? null : k, name: k === NO_DEPARTMENT ? 'No department' : deptName.get(k) ?? 'Department', head: head ? headNames.get(head) ?? null : null, counts, highlights: teamHighlights(list), availablePercent: counts.total ? Math.round((counts.available / counts.total) * 100) : 0, faces };
      };
      // Only departments with somebody in them get a card (Kunal, 3 December 2026): an empty one is hidden.
      const cards = [...groups.entries()].filter(([, list]) => list.length > 0).map(([k, list]) => deptView(k, list)).sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name)));

      let chosen: string | null = null;
      if (ownOnly) chosen = (myEmployee?.current_department_id as string | null) ?? NO_DEPARTMENT;
      else if (q.department) {
        if (q.department !== NO_DEPARTMENT && !groups.has(q.department)) throw Errors.notFound('Department');
        chosen = q.department;
      }
      const needle = q.q?.trim().toLowerCase();
      // A search without a department looks across everyone the viewer may see.
      let listed = chosen ? groups.get(chosen) ?? [] : needle || q.status ? inGroup : [];
      if (needle) listed = listed.filter((m) => [m.name, m.designation, m.department, m.employeeCode].some((f) => (f ?? '').toLowerCase().includes(needle)));
      if (q.status) listed = listed.filter((m) => m.status === q.status);
      listed = [...listed].sort((a, b) => Number(b.isMe) - Number(a.isMe) || TEAM_STATUS_META[a.status].order - TEAM_STATUS_META[b.status].order || a.name.localeCompare(b.name));

      return {
        scope: orgScope,
        date: today,
        timeZone: tz,
        serverTime: new Date(now).toISOString(),
        counts: teamCounts(inGroup.map((m) => m.status)),
        highlights: teamHighlights(inGroup),
        departments: orgScope === 'organization' ? cards : [],
        group,
        groups: groupCounts,
        ownDepartmentOnly: ownOnly,
        viewerLevel: viewer.level as 'super' | 'hr' | 'employee',
        members: listed,
        department: chosen ? deptView(chosen, groups.get(chosen) ?? []) : null,
        showsTimes,
      };
    });
  }
}

function clockOf(ms: number, tz: string): string {
  const m = toLocal(ms, tz).minutes;
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export const TEAM_STATUS_KEYS = TEAM_STATUSES;

/**
 * Issue #174 (16 December 2026): today's holiday for each person, as attendance and leave read it. A day marked on the
 * Holiday calendar page decides first (a holiday there gives its reason as the name, a working day there is no
 * holiday); else the person's own holiday list (their location's, else their legal entity's, else the default).
 */
async function holidaysToday(tx: TenantTx, people: readonly Doc[], today: string) {
  const rules = await loadScheduleRules(tx, today, today);
  const listed = await tx.collection('holidays').find({ holiday_date: today, is_optional: false }, { projection: { calendar_id: 1, name: 1 } });
  const calendars = listed.length ? await tx.collection('holiday_calendars').find({}, { projection: { location_id: 1, legal_entity_id: 1, is_default: 1 } }) : [];
  const nameOn = new Map(listed.map((h) => [h.calendar_id as string, h.name as string]));
  const listOf = (e: Doc) => (e.current_location_id ? calendars.find((c) => c.location_id === e.current_location_id) : undefined)
    ?? (e.current_legal_entity_id ? calendars.find((c) => !c.location_id && c.legal_entity_id === e.current_legal_entity_id) : undefined)
    ?? calendars.find((c) => c.is_default);
  const memo = new Map<string, { dayType: 'holiday' | 'weekly_off' | undefined; name: string | null }>();
  return (e: Doc) => {
    const id = e.id as string;
    const hit = memo.get(id);
    if (hit) return hit;
    const mark = rules.length ? personSchedule(rules, { id, hrWorkspaceId: (e.hr_workspace_id as string | null) ?? null })(today) : null;
    const listName = (() => { const c = listOf(e); return c ? nameOn.get(c.id as string) ?? null : null; })();
    const out = mark?.day_type === 'holiday' ? { dayType: 'holiday' as const, name: mark.reason || listName }
      : mark?.day_type === 'weekly_off' ? { dayType: 'weekly_off' as const, name: null }
      // Issue #191: work from home alone leaves a holiday a holiday; a special working day (with or without WFH) is worked.
      : scheduleMakesWorking(mark) ? { dayType: undefined, name: null }
      : { dayType: listName ? 'holiday' as const : undefined, name: listName };
    memo.set(id, out);
    return out;
  };
}
