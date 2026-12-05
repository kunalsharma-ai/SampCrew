import { Injectable } from '@nestjs/common';
import {
  CALENDAR_KIND_INFO,
  CENTRAL_GROUP,
  DEFAULT_HOLIDAY_CALENDAR_SETTINGS,
  greetingsFrom,
  markToSchedule,
  occasionEmoji,
  scheduleCovers,
  scheduleOn,
  scheduleToMark,
  zonedTime,
  type CalendarDay,
  type CalendarDayKind,
  type CalendarMark,
  type CalendarMarkInput,
  type HolidayCalendarSettings,
  type HolidayCalendarView,
  type HolidayGreetings,
  type ScheduleRule,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { AttendanceAccessService, type AttendanceViewer } from './attendance-access.service';
import { AttendanceDaysService } from './attendance-days.service';
import { WorkSchedulesService } from './work-schedules.service';
import { weeklyOffFor, weeklyOffSummary } from './weekly-off-rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const MARK_TYPES = ['holiday', 'weekly_off', 'event'];
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Days looked ahead for a greeting, so a long break ("a 4-day break") is counted. */
const GREETING_LOOKAHEAD = 12;

/** Who a viewer is for the holiday calendar and what their marks cover. */
interface CalendarViewer {
  v: AttendanceViewer;
  /** The viewer's HR Workspace as an employee (for which marks cover them). */
  ownGroup: string | null;
  /** May mark days now (level allowed by the Super Workspace). */
  canMark: boolean;
  blocked: string | null;
  /** The HR Workspaces a new mark covers; null for the whole company. */
  scope: string[] | null;
  scopeLabel: string | null;
}

/**
 * The holiday calendar (contracts holiday-calendar.ts): one full-year calendar for every level, marks for festivals,
 * holidays, company events and extra weekend days, and the festive dashboard greetings.
 *
 * Marks are work schedule entries for everyone (or for an HR Workspace's people), so attendance, leave and every
 * other calendar follow them through WorkSchedulesService. Who may mark:
 *  - Super Workspace: always, for the whole company; it also decides the settings below.
 *  - HR Workspace: while "HR Workspaces may mark days" is on (default on). Company-wide HR marks for the company, the
 *    admin of named HR Workspaces for the people of those HR Workspaces.
 *  - Employee Workspace: only while "Employee Workspaces may mark days" is on (default off); a mark covers the
 *    people of their HR Workspace (the company when they have none) and they change only their own marks.
 */
@Injectable()
export class HolidayCalendarService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly access: AttendanceAccessService,
    private readonly days: AttendanceDaysService,
    private readonly schedules: WorkSchedulesService,
  ) {}

  // ------------------------------------------------------------------------------------------------ settings

  private async settingsOf(tx: TenantTx): Promise<HolidayCalendarSettings> {
    const s = await tx.collection('holiday_calendar_settings').findOne({});
    if (!s) return { ...DEFAULT_HOLIDAY_CALENDAR_SETTINGS };
    return { hrMayMark: s.hr_may_mark !== false, employeeMayMark: s.employee_may_mark === true, reminderDayBefore: s.reminder_day_before !== false, weekendGreeting: s.weekend_greeting !== false };
  }

  async settings(): Promise<HolidayCalendarSettings> {
    return this.db.tenant((tx) => this.settingsOf(tx));
  }

  /** Only the Super Workspace decides who may mark days and which greetings show. */
  async saveSettings(input: HolidayCalendarSettings): Promise<HolidayCalendarSettings> {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      if (v.level !== 'super') throw Errors.forbiddenCode('super_workspace_only', 'Only the Super Workspace decides who may mark holidays.');
      const before = await this.settingsOf(tx);
      const values = { hr_may_mark: input.hrMayMark, employee_may_mark: input.employeeMayMark, reminder_day_before: input.reminderDayBefore, weekend_greeting: input.weekendGreeting, updated_by_membership_id: actor.membershipId };
      const row = await tx.collection('holiday_calendar_settings').findOne({});
      if (row) await tx.collection('holiday_calendar_settings').updateOne({ id: row.id }, { $set: values });
      else await tx.collection('holiday_calendar_settings').insert(values);
      await this.audit.record(tx, { action: 'holiday_calendar.settings_changed', resourceType: 'holiday_calendar', resourceId: row?.id ?? null, changes: { before, after: input } });
      return this.settingsOf(tx);
    });
  }

  // ------------------------------------------------------------------------------------------------ who may mark

  private async viewer(tx: TenantTx, settings: HolidayCalendarSettings): Promise<CalendarViewer> {
    const v = await this.access.viewer(tx);
    const own = v.employeeId ? await tx.collection('employees').findOne({ id: v.employeeId }, { projection: { hr_workspace_id: 1 } }) : null;
    const ownGroup = (own?.hr_workspace_id as string | null | undefined) ?? null;
    const groupNames = async (ids: string[]) => (await tx.collection('hr_workspaces').find({ id: { $in: ids } }, { projection: { name: 1 } })).map((g) => g.name as string);
    if (v.level === 'super') return { v, ownGroup, canMark: true, blocked: null, scope: null, scopeLabel: 'Everyone in the company' };
    if (v.level === 'hr') {
      if (!settings.hrMayMark) return { v, ownGroup, canMark: false, blocked: 'The Super Workspace has not allowed HR Workspaces to mark days.', scope: null, scopeLabel: null };
      if (v.homeGroups.includes(CENTRAL_GROUP)) return { v, ownGroup, canMark: true, blocked: null, scope: null, scopeLabel: 'Everyone in the company' };
      if (!v.homeGroups.length) return { v, ownGroup, canMark: false, blocked: 'You do not look after an HR Workspace yet.', scope: null, scopeLabel: null };
      return { v, ownGroup, canMark: true, blocked: null, scope: v.homeGroups, scopeLabel: `The people of ${(await groupNames(v.homeGroups)).join(', ') || 'your HR Workspace'}` };
    }
    if (!settings.employeeMayMark) return { v, ownGroup, canMark: false, blocked: 'Holidays are marked by the Super Workspace and HR Workspaces.', scope: null, scopeLabel: null };
    if (!v.employeeId) return { v, ownGroup, canMark: false, blocked: 'Your login is not linked to an employee record.', scope: null, scopeLabel: null };
    return ownGroup
      ? { v, ownGroup, canMark: true, blocked: null, scope: [ownGroup], scopeLabel: `The people of ${(await groupNames([ownGroup]))[0] ?? 'your HR Workspace'}` }
      : { v, ownGroup, canMark: true, blocked: null, scope: null, scopeLabel: 'Everyone in the company' };
  }

  /** May this viewer change this mark? */
  private canEdit(r: Doc, c: CalendarViewer): boolean {
    if (!c.canMark || r.applies_to !== 'all' || !MARK_TYPES.includes(r.day_type)) return false;
    if (c.v.level === 'employee' && r.created_by_membership_id !== c.v.membershipId) return false;
    const ids = (r.hr_workspace_ids as string[] | null) ?? null;
    if (!c.scope) return c.v.level !== 'employee' || !ids?.length;
    return !!ids?.length && ids.every((g) => c.scope!.includes(g));
  }

  /** Does the viewer see this mark? Managers see the marks of the people they look after; everyone sees their own. */
  private sees(r: Doc, c: CalendarViewer): boolean {
    if (r.applies_to !== 'all') return false;
    const ids = (r.hr_workspace_ids as string[] | null) ?? null;
    if (!ids?.length) return true;
    if (c.v.level === 'super' || c.v.homeGroups.includes(CENTRAL_GROUP)) return true;
    if (c.v.level === 'hr' && ids.some((g) => c.v.homeGroups.includes(g))) return true;
    return !!c.ownGroup && ids.includes(c.ownGroup);
  }

  // ------------------------------------------------------------------------------------------------ days

  /**
   * The viewer's holidays, festivals, events and weekend days between two dates. With an employee record these are
   * their own days (the same the attendance engine uses); otherwise the company's: the default holiday calendar, its
   * weekly offs and company-wide marks.
   */
  private async dayMap(tx: TenantTx, c: CalendarViewer, from: string, to: string): Promise<{ days: Map<string, CalendarDay>; weeklyOffs: number[] }> {
    const rules = await tx.collection('work_schedule_rules').find({ removed_at: null, day_type: { $in: [...MARK_TYPES, 'working', 'wfh'] }, start_date: { $lte: to }, $or: [{ end_date: null }, { end_date: { $gte: from } }] });
    const byId = new Map(rules.map((r) => [r.id as string, r]));
    const out = new Map<string, CalendarDay>();
    const put = (date: string, kind: CalendarDayKind, name: string, source: CalendarDay['source'], markId: string | null, emoji?: string | null) =>
      out.set(date, { date, kind, name, emoji: occasionEmoji(name, kind, emoji), source, markId });
    const person = c.v.employeeId ? await this.days.employee(tx, c.v.employeeId) : undefined;
    let weeklyOffs: number[];
    if (person) {
      const plan = await this.days.plan(tx, person, from, to);
      const offs = new Set<number>();
      for (const [date, p] of plan) {
        if (p.dayType === 'working') continue;
        const rule = p.scheduleId ? byId.get(p.scheduleId) : undefined;
        if (rule) {
          const kind = scheduleToMark(rule.day_type, rule.holiday_kind);
          if (kind) put(date, kind, rule.reason, 'mark', rule.id, rule.emoji);
        } else if (p.dayType === 'holiday') {
          put(date, 'public', p.holidayName ?? 'Holiday', 'calendar', null);
        } else {
          offs.add(new Date(`${date}T00:00:00Z`).getUTCDay());
          put(date, 'weekly_off', 'Weekend', 'weekly', null);
        }
      }
      const cal = await this.companyCalendar(tx, person.location_id, person.legal_entity_id);
      weeklyOffs = cal?.weeklyOffs ?? [...offs].sort();
    } else {
      // The company's days: the default holiday calendar and its weekly offs, then company-wide marks (newest wins).
      const cal = await this.companyCalendar(tx, null, null);
      weeklyOffs = cal?.weeklyOffs ?? [0, 6];
      const holidays = cal?.id ? await tx.collection('holidays').find({ calendar_id: cal.id, is_optional: false, holiday_date: { $gte: from, $lte: to } }) : [];
      const named = new Map(holidays.map((h) => [h.holiday_date as string, h.name as string]));
      // The company weekly off set by the Super Workspace (1 December 2026), else the calendar's weekdays.
      const offOn = await weeklyOffFor(tx, null, weeklyOffs);
      const companyRules = rules.filter((r) => r.applies_to === 'all' && !r.hr_workspace_ids?.length && r.day_type !== 'event').sort((a, b) => (a.created_at as Date).getTime() - (b.created_at as Date).getTime());
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
        let rule: Doc | undefined;
        for (const r of companyRules) if (scheduleOn(toRule(r), d)) rule = r;
        if (rule) {
          const kind = scheduleToMark(rule.day_type, rule.holiday_kind);
          if (kind) put(d, kind, rule.reason, 'mark', rule.id, rule.emoji);
          continue;
        }
        if (named.has(d)) put(d, 'public', named.get(d)!, 'calendar', null);
        else if (offOn(d).off) put(d, 'weekly_off', 'Weekend', 'weekly', null);
      }
    }
    // Company events never change the day: shown on working days only.
    const events = rules.filter((r) => r.day_type === 'event');
    for (const r of events) {
      if (person ? !scheduleCovers(toRule(r), { id: person.id, hrWorkspaceId: person.hr_workspace_id ?? null }) : (r.applies_to !== 'all' || r.hr_workspace_ids?.length)) continue;
      const end = (r.end_date as string | null) ?? to;
      for (let d = r.start_date > from ? r.start_date : from; d <= end && d <= to; d = addDays(d, 1)) if (!out.has(d)) put(d, 'event', r.reason, 'mark', r.id, r.emoji);
    }
    return { days: new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b))), weeklyOffs };
  }

  private async companyCalendar(tx: TenantTx, locationId: string | null, entityId: string | null) {
    const calendars = await tx.collection('holiday_calendars').find({ $or: [...(locationId ? [{ location_id: locationId }] : []), ...(entityId ? [{ location_id: null, legal_entity_id: entityId }] : []), { is_default: true }] });
    const cal = calendars.find((x) => locationId && x.location_id === locationId) ?? calendars.find((x) => !x.location_id && entityId && x.legal_entity_id === entityId) ?? calendars.find((x) => x.is_default);
    return cal ? { id: cal.id as string, weeklyOffs: ((cal.weekly_offs as number[]) ?? []).map(Number) } : null;
  }

  private async todayOf(tx: TenantTx, c: CalendarViewer): Promise<string> {
    const person = c.v.employeeId ? await this.days.employee(tx, c.v.employeeId) : undefined;
    const tenant = person?.tz ? null : await tx.collection('tenants').findOne({});
    return zonedTime.toLocal(Date.now(), person?.tz ?? (tenant?.timezone as string) ?? 'UTC').date;
  }

  // ------------------------------------------------------------------------------------------------ reads

  /** The whole year: every holiday, festival, event and weekend day, the marks and who may change them. */
  async year(year?: number): Promise<HolidayCalendarView> {
    return this.db.tenant(async (tx) => {
      const settings = await this.settingsOf(tx);
      const c = await this.viewer(tx, settings);
      const today = await this.todayOf(tx, c);
      const y = year ?? Number(today.slice(0, 4));
      const from = `${y}-01-01`;
      const to = `${y}-12-31`;
      const { days } = await this.dayMap(tx, c, from, to);
      // Issue #156: the weekly off as it is set now (Weekly off tab), not the old weekdays of the Settings calendar.
      const person = c.v.employeeId ? await this.days.employee(tx, c.v.employeeId) : undefined;
      const weekly = await weeklyOffSummary(tx, { id: person?.id ?? null, hrWorkspaceId: person?.hr_workspace_id ?? null, locationId: person?.location_id ?? null, legalEntityId: person?.legal_entity_id ?? null }, today);
      const rows = (await tx.collection('work_schedule_rules').find({ removed_at: null, day_type: { $in: MARK_TYPES }, applies_to: 'all', start_date: { $lte: to }, end_date: { $gte: from } }, { sort: { start_date: 1, created_at: 1 } }))
        .filter((r) => this.sees(r, c));
      const names = await membershipUserNames(tx, rows.map((r) => r.created_by_membership_id));
      const groupIds = [...new Set(rows.flatMap((r) => (r.hr_workspace_ids as string[] | null) ?? []))];
      const groups = new Map((groupIds.length ? await tx.collection('hr_workspaces').find({ id: { $in: groupIds } }, { projection: { name: 1 } }) : []).map((g) => [g.id as string, g.name as string]));
      const marks: CalendarMark[] = rows.map((r) => {
        const kind = scheduleToMark(r.day_type, r.holiday_kind)!;
        return {
          id: r.id, kind, name: r.reason, emoji: occasionEmoji(r.reason, kind, r.emoji), startDate: r.start_date, endDate: r.end_date ?? r.start_date,
          covers: r.hr_workspace_ids?.length ? (r.hr_workspace_ids as string[]).map((g) => groups.get(g) ?? 'HR Workspace').join(', ') : 'Everyone',
          canEdit: this.canEdit(r, c), createdBy: names.get(r.created_by_membership_id) ?? null, updatedAt: (r.updated_at as Date).toISOString(),
        };
      });
      // Marks for other HR Workspaces' people a manager looks after show on their calendar too (on days still free).
      for (const m of marks) {
        for (let d = m.startDate; d <= m.endDate; d = addDays(d, 1)) if (d >= from && d <= to && !days.has(d)) days.set(d, { date: d, kind: m.kind, name: m.name, emoji: m.emoji, source: 'mark', markId: m.id });
      }
      const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
      const counts = Object.fromEntries((Object.keys(CALENDAR_KIND_INFO) as CalendarDayKind[]).map((k) => [k, list.filter((d) => d.kind === k).length])) as Record<CalendarDayKind, number>;
      return {
        year: y, today, weeklyOffs: weekly.weekdays, weeklyOffDescription: weekly.description, weeklyOffSource: weekly.source,
        canManageWeeklyOff: c.v.level === 'super' || c.v.level === 'hr', days: list, marks, settings,
        canMark: c.canMark, markBlockedReason: c.blocked, markScope: c.scopeLabel,
        canChangeSettings: c.v.level === 'super', counts,
      };
    });
  }

  /** Today's greeting (a holiday or weekend) and tomorrow's reminder, for every dashboard and My Day. */
  async greetings(): Promise<HolidayGreetings> {
    return this.db.tenant(async (tx) => {
      const settings = await this.settingsOf(tx);
      const c = await this.viewer(tx, settings);
      const today = await this.todayOf(tx, c);
      const { days } = await this.dayMap(tx, c, today, addDays(today, GREETING_LOOKAHEAD));
      return greetingsFrom(days, today, settings);
    });
  }

  // ------------------------------------------------------------------------------------------------ writes

  async create(input: CalendarMarkInput) {
    return this.save(null, input);
  }

  async update(id: string, input: CalendarMarkInput) {
    return this.save(id, input);
  }

  private async save(id: string | null, input: CalendarMarkInput): Promise<CalendarMark> {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const c = await this.viewer(tx, await this.settingsOf(tx));
      if (!c.canMark) throw Errors.forbiddenCode('calendar_marking_off', c.blocked ?? 'You may not mark days on the holiday calendar.');
      const before = id ? await tx.collection('work_schedule_rules').findOne({ id, removed_at: null }) : null;
      if (id && !before) throw Errors.notFound('Calendar day');
      if (before && !this.canEdit(before, c)) throw Errors.forbiddenCode('calendar_mark_not_yours', c.v.level === 'employee' ? 'You can change only the days you marked yourself.' : 'This day covers people beyond the HR Workspaces you look after, so only the Super Workspace can change it.');
      const start = input.startDate;
      const end = input.endDate ?? input.startDate;
      const { dayType, holidayKind } = markToSchedule(input.kind);
      // One mark per day for the same people: a second one on a taken day is refused (change the first one).
      const scope = before ? ((before.hr_workspace_ids as string[] | null) ?? null) : c.scope;
      const clash = (await tx.collection('work_schedule_rules').find({ removed_at: null, applies_to: 'all', day_type: { $in: MARK_TYPES }, start_date: { $lte: end }, end_date: { $gte: start }, ...(id ? { id: { $ne: id } } : {}) }))
        .find((r) => JSON.stringify([...((r.hr_workspace_ids as string[] | null) ?? [])].sort()) === JSON.stringify([...(scope ?? [])].sort()));
      if (clash) throw Errors.conflict('calendar_day_taken', `${short(clash.start_date)} already has "${clash.reason}". Change that day instead.`);
      const values = {
        day_type: dayType, pattern: 'dates', start_date: start, end_date: end, weekdays: [], reason: input.name,
        holiday_kind: holidayKind, emoji: input.emoji?.trim() || null, wfh_attendance: null, applies_to: 'all', employee_ids: [],
        hr_workspace_ids: scope?.length ? scope : null, updated_by_membership_id: actor.membershipId,
      };
      let row: Doc;
      if (before) {
        await tx.collection('work_schedule_rules').updateOne({ id: before.id }, { $set: values });
        row = (await tx.collection('work_schedule_rules').findOne({ id: before.id }))!;
      } else {
        row = await tx.collection('work_schedule_rules').insert({ ...values, created_by_membership_id: actor.membershipId });
      }
      await this.audit.record(tx, {
        action: before ? 'holiday_calendar.mark_changed' : 'holiday_calendar.marked', resourceType: 'work_schedule', resourceId: row.id,
        changes: { ...(before ? { before: { kind: scheduleToMark(before.day_type, before.holiday_kind), name: before.reason, start: before.start_date, end: before.end_date } } : {}), after: { kind: input.kind, name: input.name, start, end, emoji: values.emoji } },
      });
      const rules = [...(before ? [toRule(before)] : []), toRule(row)];
      const affected = await this.schedules.affected(tx, rules);
      await this.tell(tx, row, affected, before ? 'changed' : 'added');
      return { row, rules, affected, c };
    });
    await this.schedules.refresh(out.affected, out.rules.filter((r) => r.day_type !== 'event'));
    return this.markView(out.row.id as string);
  }

  async remove(id: string): Promise<void> {
    const out = await this.db.tenant(async (tx) => {
      const actor = requestContext.tenantActor();
      const c = await this.viewer(tx, await this.settingsOf(tx));
      const before = await tx.collection('work_schedule_rules').findOne({ id, removed_at: null });
      if (!before || !MARK_TYPES.includes(before.day_type)) throw Errors.notFound('Calendar day');
      if (!this.canEdit(before, c)) throw Errors.forbiddenCode('calendar_mark_not_yours', c.blocked ?? 'You may not remove this day.');
      await tx.collection('work_schedule_rules').updateOne({ id }, { $set: { removed_at: new Date(), removed_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId } });
      await this.audit.record(tx, { action: 'holiday_calendar.unmarked', resourceType: 'work_schedule', resourceId: id, changes: { before: { name: before.reason, start: before.start_date, end: before.end_date } } });
      const rules = [toRule(before)];
      const affected = await this.schedules.affected(tx, rules);
      await this.tell(tx, before, affected, 'removed');
      return { rules, affected };
    });
    await this.schedules.refresh(out.affected, out.rules.filter((r) => r.day_type !== 'event'));
  }

  private async markView(id: string): Promise<CalendarMark> {
    const y = await this.db.tenant(async (tx) => (await tx.collection('work_schedule_rules').findOne({ id }))?.start_date as string);
    const view = await this.year(Number(y.slice(0, 4)));
    const m = view.marks.find((x) => x.id === id);
    if (!m) throw Errors.notFound('Calendar day');
    return m;
  }

  /** Tells everyone the day covers (except the person who marked it); the bell opens the holiday calendar. */
  private async tell(tx: TenantTx, r: Doc, people: { membershipId: string | null }[], what: 'added' | 'changed' | 'removed') {
    const actor = requestContext.tenantActor();
    const members = [...new Set(people.map((p) => p.membershipId).filter((x): x is string => !!x && x !== actor.membershipId))];
    if (!members.length) return;
    const kind = scheduleToMark(r.day_type, r.holiday_kind) ?? 'company';
    const emoji = occasionEmoji(r.reason, kind, r.emoji);
    const when = r.end_date && r.end_date !== r.start_date ? `${short(r.start_date)} to ${short(r.end_date)}` : short(r.start_date);
    const title = what === 'removed' ? `${r.reason} removed from the holiday calendar (${when})` : `${emoji} ${r.reason} ${what === 'changed' ? 'changed on' : 'added to'} the holiday calendar: ${when}`;
    const body = what === 'removed' ? 'The day is back to normal.' : CALENDAR_KIND_INFO[kind].checkIn ? 'A company event. It is a working day, so check in as usual.' : `${CALENDAR_KIND_INFO[kind].label}. No check-in or check-out needed that day.`;
    await this.notifications.notify(tx, { membershipIds: members, kind: 'attendance.schedule', title, body, link: `/holidays?year=${String(r.start_date).slice(0, 4)}` });
    await this.notifications.signal(tx, members, 'attendance.changed', { schedule: r.id });
  }
}

const toRule = (r: Doc): ScheduleRule => ({
  id: r.id, day_type: r.day_type, pattern: r.pattern, start_date: r.start_date, end_date: r.end_date ?? null,
  weekdays: ((r.weekdays as number[] | null) ?? []).map(Number), reason: r.reason, wfh_attendance: r.wfh_attendance ?? null,
  applies_to: r.applies_to, employee_ids: r.employee_ids ?? [], hr_workspace_ids: r.hr_workspace_ids ?? null, created_at: r.created_at,
});
