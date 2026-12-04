import { z } from 'zod';
import { CALENDAR_KIND_INFO, type CalendarDayKind } from './holiday-calendar';
import { WEEKDAY_NAMES } from './work-schedules';

/**
 * Attendance calendar and weekly offs (Kunal, 1 December 2026).
 *
 * Weekly offs are not fixed to Saturday and Sunday. The Super Workspace sets the company's weekly off (any days, and
 * for a weekday only some weeks of the month, such as the 2nd and 4th Saturday), and an HR Workspace may set its own
 * for its people. Each setting starts on a date, so earlier days keep the weekly off they had. The attendance engine,
 * the leave day count, payroll and every calendar read the same rule.
 *
 * Every attendance calendar (Employee, HR and Super Workspace, the dashboards and the phone) shows each day with its
 * check-in and check-out, hours worked against the day's target, breaks, and a colour: on time, late in or early out,
 * short hours, too much break, absent, leave, holiday, festival, event and weekly off.
 */

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th'];

/** One weekly off weekday; weeks lists the weeks of the month it applies to (1 = days 1-7 ...), empty for every week. */
export interface WeeklyOffDay {
  weekday: number;
  weeks: number[];
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const weeklyOffDaySchema = z.object({
  weekday: z.number().int().min(0).max(6),
  weeks: z.array(z.number().int().min(1).max(5)).max(5).default([]),
}).strict();

export const WEEKLY_OFF_SCOPES = ['company', 'hr_workspace'] as const;
export type WeeklyOffScope = (typeof WEEKLY_OFF_SCOPES)[number];

/** Setting the weekly off of the company (Super Workspace) or of one HR Workspace. */
export const weeklyOffInput = z.object({
  scope: z.enum(WEEKLY_OFF_SCOPES),
  hrWorkspaceId: z.string().uuid().optional(),
  /** The off days; null (HR Workspace only) to follow the company's weekly off again. An empty list means no weekly off. */
  days: z.array(weeklyOffDaySchema).max(7).nullable(),
  /** The first day it applies to; earlier days keep the weekly off they had. */
  effectiveFrom: isoDate,
  note: z.string().trim().max(200).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.scope === 'hr_workspace' && !v.hrWorkspaceId) ctx.addIssue({ code: 'custom', path: ['hrWorkspaceId'], message: 'Choose the HR Workspace' });
  if (v.scope === 'company' && v.days === null) ctx.addIssue({ code: 'custom', path: ['days'], message: 'Choose the company weekly off days (or none)' });
  if (v.days) {
    const seen = new Set<number>();
    for (const d of v.days) {
      if (seen.has(d.weekday)) ctx.addIssue({ code: 'custom', path: ['days'], message: `${WEEKDAY_NAMES[d.weekday]} is listed twice` });
      seen.add(d.weekday);
    }
    if (v.days.length === 7 && v.days.every((d) => !d.weeks.length)) ctx.addIssue({ code: 'custom', path: ['days'], message: 'At least one day of the week must be a working day' });
  }
});
export type WeeklyOffInput = z.input<typeof weeklyOffInput>;

/**
 * Issue #145: one person's own weekly off (an exception to their HR Workspace's or the company's), set from their
 * profile by the Super Workspace or their HR Workspace. `offDays` are the weekdays off every week (0 = Sunday); null
 * makes the person follow the default weekly off again. Employees only see theirs.
 */
export const personWeeklyOffInput = z.object({
  offDays: z.array(z.number().int().min(0).max(6)).max(6, 'At least one day of the week must be a working day').nullable(),
  effectiveFrom: isoDate,
  note: z.string().trim().max(200).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.offDays && new Set(v.offDays).size !== v.offDays.length) ctx.addIssue({ code: 'custom', path: ['offDays'], message: 'A day is listed twice' });
});
export type PersonWeeklyOffInput = z.input<typeof personWeeklyOffInput>;

/** One person's weekly off as their profile, the holiday calendar and their own Employee Workspace show it. */
export interface PersonWeeklyOffView {
  employeeId: string;
  name: string;
  /** The weekdays off every week now (0 = Sunday), after their own exception if they have one. */
  offDays: number[];
  description: string;
  /** What they follow without an exception: their HR Workspace's or the company's weekly off. */
  defaultOffDays: number[];
  defaultDescription: string;
  defaultSource: 'company' | 'hr_workspace' | 'holiday_calendar';
  /** Their own exception in force today, or null when they follow the default. */
  own: { offDays: number[]; description: string; effectiveFrom: string; setBy: string | null } | null;
  upcoming: { offDays: number[] | null; description: string; effectiveFrom: string }[];
  canEdit: boolean;
  /** Why the viewer cannot change it (null when they can). */
  blockedReason: string | null;
  today: string;
  earliestStart: string;
}

/** The weekdays as a weekly off description ("Saturday and Sunday"). */
export const describeOffDays = (offDays: readonly number[]) => describeWeeklyOff(weekdaysToDays(offDays));

export const weeklyOffQuery = z.object({ hrWorkspaceId: z.string().uuid().optional() }).strict();

/** The week of the month a date falls in: days 1-7 are week 1, 8-14 week 2 and so on. */
export const weekOfMonth = (date: string) => Math.ceil(Number(date.slice(8, 10)) / 7);
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Whether a date is a weekly off under a list of off days. */
export function isWeeklyOffDate(date: string, days: readonly WeeklyOffDay[]): boolean {
  const wd = weekdayOf(date);
  const w = weekOfMonth(date);
  return days.some((d) => d.weekday === wd && (!d.weeks.length || d.weeks.includes(w)));
}

/** A stored weekly off setting (the fields the resolver needs). */
export interface WeeklyOffRule {
  id: string;
  scope: WeeklyOffScope;
  hr_workspace_id: string | null;
  days: WeeklyOffDay[] | null;
  effective_from: string;
  created_at: Date | string;
}

const stamp = (r: WeeklyOffRule) => `${r.effective_from}|${new Date(r.created_at).toISOString()}`;

/**
 * The setting that decides a date for a person: their HR Workspace's (latest one started on or before the date), else
 * the company's, else none (the holiday calendar's weekdays apply, as before weekly off settings existed).
 */
export function weeklyOffRuleFor(rules: readonly WeeklyOffRule[], hrWorkspaceId: string | null, date: string): WeeklyOffRule | null {
  const latest = (list: WeeklyOffRule[]) => list.filter((r) => r.effective_from <= date).sort((a, b) => stamp(a).localeCompare(stamp(b))).at(-1) ?? null;
  if (hrWorkspaceId) {
    const own = latest(rules.filter((r) => r.scope === 'hr_workspace' && r.hr_workspace_id === hrWorkspaceId));
    if (own && own.days) return own;
  }
  return latest(rules.filter((r) => r.scope === 'company'));
}

/** Weekly off for a person on a date: from the settings, falling back to the holiday calendar's weekdays. */
export function weeklyOffResolver(rules: readonly WeeklyOffRule[], hrWorkspaceId: string | null, calendarWeekdays: readonly number[]) {
  return (date: string): { off: boolean; source: 'hr_workspace' | 'company' | 'calendar'; ruleId: string | null } => {
    const r = weeklyOffRuleFor(rules, hrWorkspaceId, date);
    if (r && r.days) return { off: isWeeklyOffDate(date, r.days), source: r.scope, ruleId: r.id };
    return { off: calendarWeekdays.includes(weekdayOf(date)), source: 'calendar', ruleId: null };
  };
}

/** "Sunday and the 2nd and 4th Saturday", "Tuesday", "No weekly off". */
export function describeWeeklyOff(days: readonly WeeklyOffDay[] | null | undefined): string {
  if (!days || !days.length) return 'No weekly off';
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const sorted = [...days].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7));
  return join(sorted.map((d) => (d.weeks.length && d.weeks.length < 5 ? `the ${join([...d.weeks].sort().map((w) => ORDINAL[w]!))} ${WEEKDAY_NAMES[d.weekday]}` : WEEKDAY_NAMES[d.weekday]!)));
}

/** Weekdays (every week) as WeeklyOffDay entries, for the holiday calendar's plain list. */
export const weekdaysToDays = (weekdays: readonly number[]): WeeklyOffDay[] => [...new Set(weekdays)].sort().map((weekday) => ({ weekday, weeks: [] }));

// ---------------------------------------------------------------------------------------------------------------
// The colour of a day
// ---------------------------------------------------------------------------------------------------------------

export const ATTENDANCE_TONES = [
  'on_time', 'late', 'early_out', 'late_early', 'short_hours', 'excess_break', 'half_day', 'in_progress', 'not_in_yet', 'absent', 'missing_punch',
  'leave', 'wfh', 'festival', 'public', 'company', 'event', 'weekend', 'weekly_off', 'upcoming', 'not_joined',
] as const;
export type AttendanceTone = (typeof ATTENDANCE_TONES)[number];

export interface ToneInfo { label: string; emoji: string; color: string; description: string }

const kind = (k: CalendarDayKind, extra?: Partial<ToneInfo>): ToneInfo => ({ label: CALENDAR_KIND_INFO[k].label, emoji: CALENDAR_KIND_INFO[k].emoji, color: CALENDAR_KIND_INFO[k].color, description: CALENDAR_KIND_INFO[k].description, ...extra });

export const ATTENDANCE_TONE_INFO: Record<AttendanceTone, ToneInfo> = {
  on_time: { label: 'On time', emoji: '✅', color: '#16a34a', description: 'Checked in and out on time and worked the full hours.' },
  late: { label: 'Late in', emoji: '⏰', color: '#f97316', description: 'Checked in after the shift start and its grace time.' },
  early_out: { label: 'Early out', emoji: '🏃', color: '#fb923c', description: 'Checked out before the shift end.' },
  late_early: { label: 'Late in and early out', emoji: '⚠️', color: '#ea580c', description: 'Checked in late and left early.' },
  short_hours: { label: 'Short hours', emoji: '⏳', color: '#eab308', description: 'Worked fewer hours than the day needs.' },
  excess_break: { label: 'Too much break', emoji: '☕', color: '#c026d3', description: 'Breaks took longer than allowed.' },
  half_day: { label: 'Half day', emoji: '🌓', color: '#f59e0b', description: 'Worked half a day.' },
  in_progress: { label: 'Working now', emoji: '🟢', color: '#2563eb', description: 'Checked in and still working today.' },
  not_in_yet: { label: 'Not checked in yet', emoji: '🕘', color: '#64748b', description: 'A working day under way with no check-in yet.' },
  absent: { label: 'Absent', emoji: '❌', color: '#991b1b', description: 'No attendance on a working day.' },
  missing_punch: { label: 'Missing punch', emoji: '❗', color: '#e11d48', description: 'A check-in or check-out is missing.' },
  leave: { label: 'Leave', emoji: '🧳', color: '#4f46e5', description: 'On approved leave.' },
  wfh: { label: 'Work from home', emoji: '🏠', color: '#0d9488', description: 'A work from home day.' },
  festival: kind('festival'),
  public: kind('public'),
  company: kind('company'),
  event: kind('event'),
  weekend: kind('weekend'),
  weekly_off: kind('weekly_off', { label: 'Weekly off', description: 'The weekly off set by the Super Workspace or HR Workspace.' }),
  upcoming: { label: 'Upcoming', emoji: '📅', color: '#94a3b8', description: 'A day still to come.' },
  not_joined: { label: 'Not employed', emoji: '·', color: '#cbd5e1', description: 'Before joining or after leaving.' },
};

/** The issues a worked day can have, each shown as its own chip in the day. */
export const DAY_ISSUES = ['late', 'early_out', 'short_hours', 'excess_break'] as const;
export type DayIssue = (typeof DAY_ISSUES)[number];

export interface DayToneInput {
  status: string;
  /** What the day is off for, when it is not a working day (or an event on a working day). */
  offKind?: CalendarDayKind | null;
  wfh?: boolean;
  future: boolean;
  workedMinutes: number;
  targetMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  breakMinutes: number;
  maxBreakMinutes: number;
}

/** The colour of a day and the issues to show in it. Pure, so the web, the phone and the tests agree. */
export function attendanceDayTone(d: DayToneInput): { tone: AttendanceTone; issues: DayIssue[] } {
  const worked = d.workedMinutes > 0;
  const off = d.offKind && d.offKind !== 'event' ? d.offKind : null;
  if (d.status === 'not_joined') return { tone: 'not_joined', issues: [] };
  if (off && !worked) return { tone: off, issues: [] };
  if (d.future) return { tone: d.status === 'on_leave' ? 'leave' : d.wfh ? 'wfh' : 'upcoming', issues: [] };
  if (d.status === 'on_leave') return { tone: 'leave', issues: [] };
  // Today, shift under way, no check-in yet (3 December 2026): its own colour, never "upcoming" or "working now".
  if (d.status === 'not_in_yet') return { tone: 'not_in_yet', issues: [] };
  if (d.status === 'missing_punch') return { tone: 'missing_punch', issues: d.lateMinutes > 0 ? ['late'] : [] };
  const issues: DayIssue[] = [];
  if (d.lateMinutes > 0) issues.push('late');
  if (d.earlyLeaveMinutes > 0 && d.status !== 'in_progress') issues.push('early_out');
  // Half-day leave and half days are judged on their own, not on the full-day target.
  const fullDayExpected = !off && d.status !== 'half_day_leave' && d.status !== 'half_day' && d.status !== 'in_progress';
  if (fullDayExpected && worked && d.targetMinutes > 0 && d.workedMinutes < d.targetMinutes) issues.push('short_hours');
  if (d.maxBreakMinutes > 0 && d.breakMinutes > d.maxBreakMinutes) issues.push('excess_break');
  if (d.status === 'in_progress') return { tone: 'in_progress', issues };
  // Too few hours for even a half day counts as absent; what went wrong is still shown.
  if (d.status === 'absent') return { tone: 'absent', issues };
  if (off) return { tone: off, issues };
  if (d.status === 'half_day_leave') return { tone: 'leave', issues };
  if (issues.includes('late') && issues.includes('early_out')) return { tone: 'late_early', issues };
  if (issues.includes('late')) return { tone: 'late', issues };
  if (issues.includes('early_out')) return { tone: 'early_out', issues };
  if (d.status === 'half_day') return { tone: 'half_day', issues };
  if (issues.includes('short_hours')) return { tone: 'short_hours', issues };
  if (issues.includes('excess_break')) return { tone: 'excess_break', issues };
  if (d.wfh && worked) return { tone: 'on_time', issues };
  return { tone: worked || d.status === 'present' ? 'on_time' : 'upcoming', issues };
}

/** One day of the attendance calendar (GET /attendance/calendar). */
export interface AttendanceCalendarCell {
  date: string;
  tone: AttendanceTone;
  issues: DayIssue[];
  status: string | null;
  /** Holiday, festival, extra weekend or weekly off: its kind, name and emoji. A company event shows here too. */
  off: { kind: CalendarDayKind; name: string; emoji: string } | null;
  event: { name: string; emoji: string } | null;
  wfh: boolean;
  leaveName: string | null;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  targetMinutes: number;
  breakCount: number;
  breakMinutes: number;
  maxBreakMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  shift: { code: string; start: string; end: string } | null;
  workMode: string | null;
  /** The day's last known location (check-in, check-out or Update my location), for people who may see it. */
  location: { latitude: number; longitude: number; accuracyM: number | null; at: string; kind: 'check_in' | 'check_out' | 'update' } | null;
}

export interface AttendanceCalendarMonth {
  employee: { id: string; name: string; code: string; timeZone: string };
  month: string;
  today: string;
  weeklyOff: { description: string; source: 'hr_workspace' | 'company' | 'calendar'; days: WeeklyOffDay[] };
  days: AttendanceCalendarCell[];
  counts: Partial<Record<AttendanceTone, number>>;
  summary: {
    workedMinutes: number;
    targetMinutes: number;
    workingDays: number;
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    earlyOutDays: number;
    shortDays: number;
    excessBreakDays: number;
    absentDays: number;
    leaveDays: number;
    offDays: number;
    breakCount: number;
    breakMinutes: number;
    averageInMinutes: number | null;
    averageOutMinutes: number | null;
  };
}

export const attendanceCalendarQuery = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional(),
  employeeId: z.string().uuid().optional(),
}).strict();

/** A Google Maps link for a coordinate (exports and the day view). */
export const mapLink = (lat: number, lon: number) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`;
export const coordText = (lat: number, lon: number) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
