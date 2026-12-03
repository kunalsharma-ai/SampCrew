import { Injectable } from '@nestjs/common';
import {
  ATTENDANCE_TONES,
  attendanceDayTone,
  describeWeeklyOff,
  isWeeklyOffDate,
  occasionEmoji,
  scheduleCovers,
  scheduleOn,
  scheduleToMark,
  weekdaysToDays,
  weeklyOffRuleFor,
  zonedTime,
  CALENDAR_KIND_INFO,
  type AttendanceCalendarCell,
  type AttendanceCalendarMonth,
  type AttendanceTone,
  type CalendarDayKind,
  type ScheduleRule,
} from '@crew/contracts';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { AttendanceAccessService } from './attendance-access.service';
import { AttendanceDaysService, type EmployeeCtx } from './attendance-days.service';
import { AttendanceService } from './attendance.service';
import { loadWeeklyOffRules } from './weekly-off-rules';

const { addDays, localToday, toLocal } = zonedTime;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** Breaks allowed in a day when the shift has no break of its own. */
const DEFAULT_MAX_BREAK_MINUTES = 60;
const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
};
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const toRule = (r: Doc): ScheduleRule => ({
  id: r.id, day_type: r.day_type, pattern: r.pattern, start_date: r.start_date, end_date: r.end_date ?? null,
  weekdays: ((r.weekdays as number[] | null) ?? []).map(Number), reason: r.reason, wfh_attendance: r.wfh_attendance ?? null,
  applies_to: r.applies_to, employee_ids: r.employee_ids ?? [], hr_workspace_ids: r.hr_workspace_ids ?? null, created_at: r.created_at,
});

/**
 * The attendance calendar (contracts attendance-calendar.ts): one month of one person, each day with its check-in and
 * check-out, hours against the day's target, breaks, the holiday, festival, event or weekly off it falls on, and its
 * colour. The same answer feeds the Employee, HR and Super Workspace attendance pages, every dashboard and the phone.
 */
@Injectable()
export class AttendanceCalendarService {
  constructor(
    private readonly db: DatabaseService,
    private readonly days: AttendanceDaysService,
    private readonly access: AttendanceAccessService,
    private readonly attendance: AttendanceService,
  ) {}

  async month(q: { month?: string; employeeId?: string }): Promise<AttendanceCalendarMonth> {
    // Who it is and the month (the person's own time zone).
    const who = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const id = q.employeeId ?? v.employeeId;
      if (!id) throw Errors.badRequest('no_employee_record', 'Your login is not linked to an employee record yet. Ask HR to link it.');
      if (id !== v.employeeId && !(await tx.collection('employees').exists({ $and: [await this.access.visibleFilter(tx, v), { id }] }))) throw Errors.notFound('Employee');
      const e = await this.days.employee(tx, id);
      if (!e) throw Errors.notFound('Employee');
      return { e, own: id === v.employeeId, manager: v.level === 'super' || v.level === 'hr' };
    });
    const today = localToday(who.e.tz);
    const month = q.month ?? today.slice(0, 7);
    const from = `${month}-01`;
    const to = monthEnd(month);
    // Computes any missing past days (and checks again that the caller may see them).
    await this.attendance.employeeDays(who.e.id, from, to);
    return this.db.tenant((tx) => this.build(tx, who.e, month, from, to, today, who.own || who.manager));
  }

  private async build(tx: TenantTx, e: EmployeeCtx, month: string, from: string, to: string, today: string, seesCoordinates: boolean): Promise<AttendanceCalendarMonth> {
    const plan = await this.days.plan(tx, e, from, to);
    const stored = new Map((await tx.collection('attendance_days').find({ employee_id: e.id, work_date: { $gte: from, $lte: to } })).map((d) => [d.work_date as string, d]));
    const shifts = new Map((await tx.collection('shift_templates').find({})).map((s) => [s.id as string, s]));
    const wm = await tx.collection('work_mode_settings').findOne({});
    const standard = (wm?.standard_minutes as number | undefined) ?? 480;

    // Marks (festival, public or company holiday, extra weekend, event) from the holiday calendar.
    const rules = await tx.collection('work_schedule_rules').find({ removed_at: null, start_date: { $lte: to }, $or: [{ end_date: null }, { end_date: { $gte: from } }] });
    const ruleById = new Map(rules.map((r) => [r.id as string, r]));
    const person = { id: e.id, hrWorkspaceId: e.hr_workspace_id ?? null };
    const events = rules.filter((r) => r.day_type === 'event' && scheduleCovers(toRule(r), person));

    // Approved leave by date, with its type's name.
    const leaves = await tx.collection('leave_requests').find({ employee_id: e.id, status: 'approved', start_date: { $lte: to }, end_date: { $gte: from } });
    const types = new Map((await tx.collection('leave_types').find({ id: { $in: [...new Set(leaves.map((l) => l.leave_type_id))] } }, { projection: { name: 1 } })).map((t) => [t.id as string, t.name as string]));
    const leaveOn = new Map<string, string>();
    // Leave that counts as unpaid (on probation, or nothing assigned: 3 December 2026) says so on the calendar.
    for (const l of leaves) for (let d = l.start_date as string; d <= l.end_date && d <= to; d = addDays(d, 1)) if (d >= from) leaveOn.set(d, `${types.get(l.leave_type_id) ?? 'Leave'}${l.unpaid ? ' (unpaid)' : ''}`);

    // The day's last known location (check-in, check-out or a location update).
    const locByDate = new Map<string, AttendanceCalendarCell['location']>();
    if (seesCoordinates) {
      const locs = await tx.collection('attendance_locations').find(
        { employee_id: e.id, captured_at: { $gte: new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000), $lt: new Date(Date.parse(`${to}T00:00:00Z`) + 2 * 86_400_000) }, latitude: { $ne: null }, purged_at: null },
        { sort: { captured_at: 1 } },
      );
      const events2 = new Map((await tx.collection('attendance_events').find({ id: { $in: locs.map((l) => l.event_id).filter(Boolean) } }, { projection: { direction: 1 } })).map((x) => [x.id as string, x.direction as string]));
      for (const l of locs) {
        const date = toLocal((l.captured_at as Date).getTime(), e.tz).date;
        const dir = l.event_id ? events2.get(l.event_id) : null;
        locByDate.set(date, { latitude: num(l.latitude)!, longitude: num(l.longitude)!, accuracyM: num(l.accuracy_m), at: (l.captured_at as Date).toISOString(), kind: l.kind === 'checkpoint' ? 'update' : dir === 'out' ? 'check_out' : 'check_in' });
      }
    }

    const cells: AttendanceCalendarCell[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const p = plan.get(d)!;
      const s = stored.get(d);
      const shiftRow = (s?.shift_template_id ? shifts.get(s.shift_template_id) : null) ?? p.shift ?? null;
      let off: AttendanceCalendarCell['off'] = null;
      if (p.dayType !== 'working') {
        const rule = p.scheduleId ? ruleById.get(p.scheduleId) : undefined;
        const kind: CalendarDayKind = rule ? (scheduleToMark(rule.day_type, rule.holiday_kind) ?? 'weekly_off') : p.dayType === 'holiday' ? 'public' : 'weekly_off';
        const name = rule ? (rule.reason as string) : p.dayType === 'holiday' ? p.holidayName ?? 'Holiday' : 'Weekly off';
        off = { kind, name, emoji: occasionEmoji(name, kind, rule?.emoji ?? null) };
      }
      const ev = events.filter((r) => scheduleOn(toRule(r), d)).at(-1);
      const event = ev ? { name: ev.reason as string, emoji: occasionEmoji(ev.reason, 'event', ev.emoji ?? null) } : null;
      const status = (s?.status as string | undefined) ?? (d > today ? null : null);
      const targetMinutes = p.dayType === 'working' ? ((shiftRow?.full_day_minutes as number | undefined) ?? standard) : 0;
      const maxBreakMinutes = shiftRow && Number(shiftRow.break_minutes) > 0 ? Number(shiftRow.break_minutes) : DEFAULT_MAX_BREAK_MINUTES;
      const punchedBreaks = (s?.punched_break_minutes as number | undefined) ?? 0;
      const worked = (s?.worked_minutes as number | undefined) ?? 0;
      const future = d > today;
      const { tone, issues } = attendanceDayTone({
        status: status ?? (future ? 'upcoming' : 'absent'), offKind: off?.kind ?? null, wfh: Boolean(p.wfh), future,
        workedMinutes: worked, targetMinutes, lateMinutes: (s?.late_minutes as number) ?? 0, earlyLeaveMinutes: (s?.early_leave_minutes as number) ?? 0,
        breakMinutes: punchedBreaks, maxBreakMinutes,
      });
      cells.push({
        date: d, tone: d < e.date_of_joining || (e.last_working_day && d > e.last_working_day) ? 'not_joined' : (!s && !future && !off ? 'upcoming' : tone), issues, status: status ?? null,
        off, event, wfh: Boolean(p.wfh), leaveName: leaveOn.get(d) ?? null,
        firstIn: s?.first_in ? (s.first_in as Date).toISOString() : null, lastOut: s?.last_out ? (s.last_out as Date).toISOString() : null,
        workedMinutes: worked, targetMinutes, breakCount: (s?.break_count as number | undefined) ?? 0, breakMinutes: punchedBreaks, maxBreakMinutes,
        lateMinutes: (s?.late_minutes as number) ?? 0, earlyLeaveMinutes: (s?.early_leave_minutes as number) ?? 0, overtimeMinutes: (s?.overtime_minutes as number) ?? 0,
        shift: shiftRow ? { code: shiftRow.code as string, start: String(shiftRow.start_time).slice(0, 5), end: String(shiftRow.end_time).slice(0, 5) } : null,
        workMode: (s?.work_mode as string | null | undefined) ?? null,
        location: locByDate.get(d) ?? null,
      });
    }

    const counts: Partial<Record<AttendanceTone, number>> = {};
    for (const c of cells) counts[c.tone] = (counts[c.tone] ?? 0) + 1;
    for (const t of ATTENDANCE_TONES) if (!counts[t]) delete counts[t];
    const past = cells.filter((c) => c.date <= today && c.tone !== 'not_joined');
    const worked = past.filter((c) => c.workedMinutes > 0);
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const localMinutes = (iso: string) => toLocal(Date.parse(iso), e.tz).minutes;
    const rulesNow = await loadWeeklyOffRules(tx);
    const inForce = weeklyOffRuleFor(rulesNow, e.hr_workspace_id ?? null, today);
    const cal = await tx.collection('holiday_calendars').findOne({ is_default: true });
    const calendarDays = weekdaysToDays(cal ? ((cal.weekly_offs as number[]) ?? []).map(Number) : [0, 6]);
    return {
      employee: { id: e.id, name: e.name, code: e.code, timeZone: e.tz },
      month, today,
      weeklyOff: inForce?.days ? { description: describeWeeklyOff(inForce.days), source: inForce.scope, days: inForce.days } : { description: describeWeeklyOff(calendarDays), source: 'calendar', days: calendarDays },
      days: cells,
      counts,
      summary: {
        workedMinutes: past.reduce((t, c) => t + c.workedMinutes, 0),
        targetMinutes: past.reduce((t, c) => t + (c.off || c.status === 'on_leave' ? 0 : c.targetMinutes), 0),
        workingDays: past.filter((c) => !c.off).length,
        presentDays: past.filter((c) => c.status === 'present' || c.status === 'half_day' || c.status === 'in_progress').length,
        onTimeDays: past.filter((c) => c.tone === 'on_time').length,
        lateDays: past.filter((c) => c.issues.includes('late')).length,
        earlyOutDays: past.filter((c) => c.issues.includes('early_out')).length,
        shortDays: past.filter((c) => c.issues.includes('short_hours')).length,
        excessBreakDays: past.filter((c) => c.issues.includes('excess_break')).length,
        absentDays: past.filter((c) => c.tone === 'absent').length,
        leaveDays: past.filter((c) => c.tone === 'leave').length,
        offDays: cells.filter((c) => c.off).length,
        breakCount: past.reduce((t, c) => t + c.breakCount, 0),
        breakMinutes: past.reduce((t, c) => t + c.breakMinutes, 0),
        averageInMinutes: avg(worked.filter((c) => c.firstIn && !c.off).map((c) => localMinutes(c.firstIn!))),
        averageOutMinutes: avg(worked.filter((c) => c.lastOut && !c.off).map((c) => localMinutes(c.lastOut!))),
      },
    };
  }

  /**
   * The company (or the people a Super or HR Workspace looks after) as a month: for each date the holiday, festival or
   * weekly off it is for the company, and how many people were on time, late, absent and on leave. For dashboards.
   */
  async team(q: { month?: string }) {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      if (v.level === 'employee') throw Errors.forbidden('The team calendar is for the Super Workspace and HR Workspaces.');
      const tenant = await tx.collection('tenants').findOne({});
      const tz = (tenant?.timezone as string) ?? 'UTC';
      const today = localToday(tz);
      const month = q.month ?? today.slice(0, 7);
      const from = `${month}-01`;
      const to = monthEnd(month);
      const visible = await this.access.visibleFilter(tx, v);
      const people = await tx.collection('employees').find({ $and: [visible, { status: { $ne: 'exited' } }, ...(v.employeeId ? [{ id: { $ne: v.employeeId } }] : [])] }, { projection: { _id: 1 } });
      const ids = people.map((p) => p.id as string);
      const rows = ids.length ? await tx.collection('attendance_days').find({ employee_id: { $in: ids }, work_date: { $gte: from, $lte: to } }, { projection: { work_date: 1, status: 1, late_minutes: 1, early_leave_minutes: 1, worked_minutes: 1, day_type: 1 } }) : [];
      // The company's days off: marks for everyone, the default calendar's holidays and the company weekly off.
      const marks = await tx.collection('work_schedule_rules').find({ removed_at: null, applies_to: 'all', start_date: { $lte: to }, $or: [{ end_date: null }, { end_date: { $gte: from } }] });
      const cal = await tx.collection('holiday_calendars').findOne({ is_default: true });
      const holidays = cal ? new Map((await tx.collection('holidays').find({ calendar_id: cal.id, is_optional: false, holiday_date: { $gte: from, $lte: to } })).map((h) => [h.holiday_date as string, h.name as string])) : new Map<string, string>();
      const offRules = await loadWeeklyOffRules(tx);
      const calWeekdays = cal ? ((cal.weekly_offs as number[]) ?? []).map(Number) : [0, 6];
      const days = [];
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const mark = marks.filter((r) => !r.hr_workspace_ids?.length && (r.day_type === 'holiday' || r.day_type === 'weekly_off' || r.day_type === 'event') && scheduleOn(toRule(r), d)).at(-1);
        const rule = weeklyOffRuleFor(offRules.filter((r) => r.scope === 'company'), null, d);
        const weeklyOff = rule?.days ? isWeeklyOffDate(d, rule.days) : calWeekdays.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
        let off: { kind: CalendarDayKind; name: string; emoji: string } | null = null;
        let event: { name: string; emoji: string } | null = null;
        if (mark && mark.day_type === 'event') event = { name: mark.reason, emoji: occasionEmoji(mark.reason, 'event', mark.emoji ?? null) };
        else if (mark) { const k = scheduleToMark(mark.day_type, mark.holiday_kind)!; off = { kind: k, name: mark.reason, emoji: occasionEmoji(mark.reason, k, mark.emoji ?? null) }; }
        else if (holidays.has(d)) off = { kind: 'public', name: holidays.get(d)!, emoji: occasionEmoji(holidays.get(d)!, 'public', null) };
        else if (weeklyOff) off = { kind: 'weekly_off', name: 'Weekly off', emoji: CALENDAR_KIND_INFO.weekly_off.emoji };
        const on = rows.filter((r) => r.work_date === d);
        const n = (f: (r: Doc) => boolean) => on.filter(f).length;
        days.push({
          date: d, off, event, people: ids.length,
          present: n((r) => ['present', 'half_day', 'in_progress'].includes(r.status)),
          onTime: n((r) => ['present', 'in_progress'].includes(r.status) && !r.late_minutes && !r.early_leave_minutes),
          late: n((r) => r.late_minutes > 0), earlyOut: n((r) => r.early_leave_minutes > 0),
          absent: n((r) => r.status === 'absent'), leave: n((r) => r.status === 'on_leave' || r.status === 'half_day_leave'), missing: n((r) => r.status === 'missing_punch'),
          workedMinutes: on.reduce((t, r) => t + ((r.worked_minutes as number) ?? 0), 0),
        });
      }
      const inForce = weeklyOffRuleFor(offRules.filter((r) => r.scope === 'company'), null, today);
      return { month, today, people: ids.length, weeklyOff: inForce?.days ? describeWeeklyOff(inForce.days) : describeWeeklyOff(weekdaysToDays(calWeekdays)), days };
    });
  }
}
