import { z } from 'zod';

/**
 * Work schedule & holiday management (issue #93, 28 November 2026).
 *
 * HR (and the Super Workspace) mark days for everyone, for selected people or for one person:
 *  - holiday      a public or company holiday: nobody is absent, leave does not count it;
 *  - weekly_off   an off day (a fixed weekday such as Friday, or one date): nobody is absent, leave does not count it;
 *  - wfh          work from home: a working day worked from home, under the WFH attendance policy of the entry;
 *  - working      a special working day: work as usual even on a weekly off or holiday (a Saturday make-up day).
 *
 * An entry covers a date range (dates) or chosen weekdays (weekly, from a start date, optionally until an end date).
 * Entries are kept with their reason and who made them. They feed the attendance engine (absent days, late marks,
 * WFH), the leave day count, and every calendar, for HR and for the employee alike, so both always agree.
 *
 * When entries overlap on a day, the most specific one wins: an entry for named people beats one for everyone, an
 * entry for dates beats a weekly one, and the newer beats the older. Without any entry, the holiday calendar and
 * weekly offs of the person's location (or legal entity, or company) apply, as before.
 */

export const SCHEDULE_DAY_TYPES = ['holiday', 'weekly_off', 'wfh', 'working', 'event'] as const;
export type ScheduleDayType = (typeof SCHEDULE_DAY_TYPES)[number];

export const SCHEDULE_DAY_TYPE_INFO: Record<ScheduleDayType, { label: string; short: string; description: string; color: string }> = {
  holiday: { label: 'Holiday', short: 'Holiday', description: 'A public or company holiday. Nobody is marked absent and leave does not count the day.', color: '#dc2626' },
  weekly_off: { label: 'Weekly off', short: 'Off', description: 'An off day. Nobody is marked absent and leave does not count the day.', color: '#64748b' },
  wfh: { label: 'Work from home', short: 'WFH', description: 'A working day worked from home, under the WFH attendance rule you choose.', color: '#0d9488' },
  working: { label: 'Working day', short: 'Working', description: 'A special working day: people work as usual, even on a weekly off or holiday.', color: '#2563eb' },
  // Holiday calendar (1 December 2026): a company event is shown on every calendar and greeted on the dashboards,
  // but the day stays what it was (attendance and leave ignore it).
  event: { label: 'Company event', short: 'Event', description: 'A company event or celebration. It shows on every calendar and dashboard; the day itself stays a working day (check in as usual).', color: '#d97706' },
};

export const HOLIDAY_KINDS = ['public', 'company', 'festival'] as const;
export type HolidayKind = (typeof HOLIDAY_KINDS)[number];
export const HOLIDAY_KIND_LABEL: Record<HolidayKind, string> = { public: 'Public holiday', company: 'Company holiday', festival: 'Festival' };

/**
 * How attendance is recorded on a WFH day: check_in (the person checks in and out as usual, from anywhere; the day
 * counts as worked from home and the location is not held against them) or auto_present (counted as present without
 * a check-in).
 */
export const WFH_ATTENDANCE_RULES = ['check_in', 'auto_present'] as const;
export type WfhAttendanceRule = (typeof WFH_ATTENDANCE_RULES)[number];
export const WFH_ATTENDANCE_LABEL: Record<WfhAttendanceRule, string> = {
  check_in: 'Check in and out from home as usual',
  auto_present: 'Counted as present without a check-in',
};

export const SCHEDULE_PATTERNS = ['dates', 'weekly'] as const;
export type SchedulePattern = (typeof SCHEDULE_PATTERNS)[number];

export const SCHEDULE_AUDIENCES = ['all', 'selected'] as const;
export type ScheduleAudience = (typeof SCHEDULE_AUDIENCES)[number];

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
/** How far one dated entry may run, so a slip of the year does not mark a decade. */
export const SCHEDULE_MAX_RANGE_DAYS = 366;
export const SCHEDULE_MAX_PEOPLE = 1000;

const dayCount = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

const base = z.object({
  dayType: z.enum(SCHEDULE_DAY_TYPES),
  pattern: z.enum(SCHEDULE_PATTERNS).default('dates'),
  startDate: isoDate,
  /** Required for dates; optional for weekly (no end: until changed). */
  endDate: isoDate.nullable().optional(),
  /** Weekly only: 0 Sunday to 6 Saturday. */
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters').max(300),
  holidayKind: z.enum(HOLIDAY_KINDS).nullable().optional(),
  wfhAttendance: z.enum(WFH_ATTENDANCE_RULES).nullable().optional(),
  appliesTo: z.enum(SCHEDULE_AUDIENCES).default('all'),
  /** Selected only: the people it applies to (one person is a selection of one). */
  employeeIds: z.array(z.uuid()).max(SCHEDULE_MAX_PEOPLE).default([]),
  /** Holiday calendar: the emoji shown with the day on calendars and in the dashboard greeting (optional). */
  emoji: z.string().trim().max(16).nullable().optional(),
}).strict();

type Draft = z.infer<typeof base>;

/** The rules every entry follows, shared by create and change. */
export function scheduleProblems(v: Draft): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (v.pattern === 'dates') {
    if (!v.endDate) out.push({ path: 'endDate', message: 'Choose the last date (the same as the first for one day)' });
    else if (v.endDate < v.startDate) out.push({ path: 'endDate', message: 'The last date is before the first' });
    else if (dayCount(v.startDate, v.endDate) > SCHEDULE_MAX_RANGE_DAYS) out.push({ path: 'endDate', message: `One entry covers at most ${SCHEDULE_MAX_RANGE_DAYS} days` });
  } else {
    if (!v.weekdays.length) out.push({ path: 'weekdays', message: 'Choose at least one weekday' });
    if (new Set(v.weekdays).size !== v.weekdays.length) out.push({ path: 'weekdays', message: 'A weekday is chosen twice' });
    if (v.endDate && v.endDate < v.startDate) out.push({ path: 'endDate', message: 'The end is before the start' });
  }
  if (v.appliesTo === 'selected' && !v.employeeIds.length) out.push({ path: 'employeeIds', message: 'Choose at least one person' });
  if (v.appliesTo === 'all' && v.employeeIds.length) out.push({ path: 'employeeIds', message: 'People are chosen only for "Selected employees"' });
  if (new Set(v.employeeIds).size !== v.employeeIds.length) out.push({ path: 'employeeIds', message: 'A person is chosen twice' });
  if (v.dayType === 'event' && v.appliesTo === 'selected') out.push({ path: 'appliesTo', message: 'A company event is for everyone' });
  if (v.holidayKind && v.dayType !== 'holiday') out.push({ path: 'holidayKind', message: 'Only a holiday has a holiday kind' });
  if (v.wfhAttendance && v.dayType !== 'wfh') out.push({ path: 'wfhAttendance', message: 'Only a work from home day has a WFH attendance rule' });
  return out;
}

/** A new entry, or the whole of a changed one (PUT replaces every field). */
export const workScheduleInput = base.superRefine((v, ctx) => {
  for (const p of scheduleProblems(v)) ctx.addIssue({ code: 'custom', message: p.message, path: [p.path] });
});
export type WorkScheduleInput = z.input<typeof workScheduleInput>;

export const workScheduleListQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  dayType: z.enum(SCHEDULE_DAY_TYPES).optional(),
  employeeId: z.uuid().optional(),
}).strict();

export const workScheduleCalendarQuery = z.object({
  from: isoDate,
  to: isoDate,
  employeeId: z.uuid().optional(),
}).strict().refine((v) => v.to >= v.from && dayCount(v.from, v.to) <= 400, { message: 'Choose up to 400 days, from before to', path: ['to'] });

export interface WorkScheduleView {
  id: string;
  dayType: ScheduleDayType;
  pattern: SchedulePattern;
  startDate: string;
  endDate: string | null;
  weekdays: number[];
  reason: string;
  holidayKind: HolidayKind | null;
  emoji: string | null;
  wfhAttendance: WfhAttendanceRule | null;
  appliesTo: ScheduleAudience;
  employees: { id: string; name: string; code: string }[];
  /** Limited to the people of these HR Workspaces (an HR Workspace's own entries); null for the whole company. */
  hrWorkspaces: { id: string; name: string }[] | null;
  /** Whether the viewer may change or remove it. */
  canManage: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One day of a person's planned calendar: what the day is and why (for every calendar). */
export interface ScheduleCalendarDay {
  date: string;
  /** What the day is for the person after every rule. */
  kind: 'working' | 'weekly_off' | 'holiday' | 'wfh';
  /** Where it comes from: a schedule entry, the holiday calendar, the weekly offs, or nothing special. */
  source: 'schedule' | 'calendar' | 'weekly' | 'none';
  /** The holiday's name or the entry's reason. */
  label: string | null;
  scheduleId: string | null;
  wfhAttendance: WfhAttendanceRule | null;
  /** A special working day that turned a weekly off or holiday into a working day. */
  special: boolean;
}

// ------------------------------------------------------------------------------------------------ the resolver

/** The fields of a stored entry the resolver needs (shared by the API and its tests). */
export interface ScheduleRule {
  id: string;
  day_type: ScheduleDayType;
  pattern: SchedulePattern;
  start_date: string;
  end_date: string | null;
  weekdays: number[];
  reason: string;
  wfh_attendance: WfhAttendanceRule | null;
  applies_to: ScheduleAudience;
  employee_ids: string[];
  hr_workspace_ids: string[] | null;
  created_at: Date | string;
  /**
   * Set by scheduleFor on a work from home entry when a special working day entry covers the date as well, so the day
   * is worked (from home) even though the calendar has it off.
   */
  on_working_day?: boolean;
}

const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** Does the entry cover this person (by id and HR Workspace)? */
export function scheduleCovers(rule: Pick<ScheduleRule, 'applies_to' | 'employee_ids' | 'hr_workspace_ids'>, person: { id: string; hrWorkspaceId: string | null }): boolean {
  if (rule.applies_to === 'selected') return rule.employee_ids.includes(person.id);
  return !rule.hr_workspace_ids?.length || (!!person.hrWorkspaceId && rule.hr_workspace_ids.includes(person.hrWorkspaceId));
}

/** Does the entry fall on this date? */
export function scheduleOn(rule: Pick<ScheduleRule, 'pattern' | 'start_date' | 'end_date' | 'weekdays'>, date: string): boolean {
  if (date < rule.start_date || (rule.end_date && date > rule.end_date)) return false;
  return rule.pattern === 'dates' || rule.weekdays.includes(weekdayOf(date));
}

const rank = (r: ScheduleRule) => (r.applies_to === 'selected' ? 2 : 0) + (r.pattern === 'dates' ? 1 : 0);
const time = (r: ScheduleRule) => (r.created_at instanceof Date ? r.created_at.getTime() : Date.parse(r.created_at));

/**
 * The entry that decides this person's day, or null when none applies (most specific, then newest).
 *
 * Issue #191 (21 December 2026): Holiday / weekly off / approved leave > work from home > office. Work from home is how
 * a working day is worked, never whether it is worked: a holiday or weekly off entry wins over any WFH entry, and a WFH
 * entry is returned only for a day that is not taken off by an entry. On a day the calendar has off, a WFH entry alone
 * keeps the day off (callers check scheduleMakesWorking); with a special working day entry as well, the day is worked
 * from home (on_working_day). Approved leave is applied by the attendance engine after this, so it wins over WFH too.
 */
export function scheduleFor(rules: readonly ScheduleRule[], person: { id: string; hrWorkspaceId: string | null }, date: string): ScheduleRule | null {
  let other: ScheduleRule | null = null;
  let home: ScheduleRule | null = null;
  const better = (r: ScheduleRule, best: ScheduleRule | null) => !best || rank(r) > rank(best) || (rank(r) === rank(best) && time(r) > time(best));
  for (const r of rules) {
    // A company event never changes the day (it is shown, not scheduled).
    if (r.day_type === 'event' || !scheduleOn(r, date) || !scheduleCovers(r, person)) continue;
    if (r.day_type === 'wfh') { if (better(r, home)) home = r; } else if (better(r, other)) other = r;
  }
  if (other && other.day_type !== 'working') return other;
  if (home) return other ? { ...home, on_working_day: true } : home;
  return other;
}

/** Whether the entry makes the day a working day: a special working day, or WFH on one (WFH alone changes nothing). */
export function scheduleMakesWorking(rule: Pick<ScheduleRule, 'day_type' | 'on_working_day'> | null | undefined): boolean {
  return !!rule && (rule.day_type === 'working' || (rule.day_type === 'wfh' && rule.on_working_day === true));
}

/** A WFH entry that only says how a day is worked (no special working day with it): the calendar decides the day. */
export const wfhOnly = (rule: Pick<ScheduleRule, 'day_type' | 'on_working_day'> | null | undefined): boolean => !!rule && rule.day_type === 'wfh' && !rule.on_working_day;

/**
 * A person's day from their base calendar (holiday calendar and weekly offs) and the schedule entries. Used by the
 * attendance engine and by the leave day count, so attendance and leave always agree.
 */
export function plannedDay(
  base: { dayType: 'working' | 'weekly_off' | 'holiday'; holidayName: string | null; fromCalendar: boolean },
  rule: ScheduleRule | null,
): Omit<ScheduleCalendarDay, 'date'> {
  // Issue #191: WFH alone on a holiday or weekly off leaves the day off.
  if (!rule || rule.day_type === 'event' || (wfhOnly(rule) && base.dayType !== 'working')) {
    return {
      kind: base.dayType, source: base.dayType === 'holiday' ? 'calendar' : base.dayType === 'weekly_off' ? 'weekly' : 'none',
      label: base.holidayName, scheduleId: null, wfhAttendance: null, special: false,
    };
  }
  const special = scheduleMakesWorking(rule) && base.dayType !== 'working';
  return {
    kind: rule.day_type === 'working' ? 'working' : (rule.day_type as Exclude<ScheduleDayType, 'working' | 'event'>),
    source: 'schedule', label: rule.reason, scheduleId: rule.id,
    wfhAttendance: rule.day_type === 'wfh' ? (rule.wfh_attendance ?? 'check_in') : null,
    special,
  };
}

/** Plain words for an entry ("Every Friday from 2026-12-01", "24 Dec 2026 to 26 Dec 2026"). */
export function scheduleWhen(v: { pattern: SchedulePattern; startDate: string; endDate: string | null; weekdays: number[] }): string {
  if (v.pattern === 'weekly') {
    const days = [...v.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_NAMES[d]).join(', ');
    return `Every ${days} from ${v.startDate}${v.endDate ? ` until ${v.endDate}` : ''}`;
  }
  return v.endDate && v.endDate !== v.startDate ? `${v.startDate} to ${v.endDate}` : v.startDate;
}
