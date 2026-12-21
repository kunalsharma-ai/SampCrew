import { z } from 'zod';
import { WFH_ATTENDANCE_RULES, type WfhAttendanceRule } from './work-schedules';

/**
 * Work from home assignments (issue #191, 21 December 2026): the Super Workspace, and HR Workspaces it allows, decide
 * which days an employee works from home, for one person (their profile, next to Weekly off) or for many at once
 * (Employees list, chosen people).
 *
 * Two kinds, kept as the person's own work schedule entries (work_schedule_rules, day_type 'wfh', for that one person),
 * so the attendance engine, the leave count, the calendars, Team Status and My Day all read the same days:
 *  - recurring weekdays (every Wednesday and Friday) from a date, until changed;
 *  - a date range (from - to) for temporary work from home, with a reason.
 *
 * Rules:
 *  - Holiday / weekly off / approved leave > work from home > office. Work from home never makes a day off a working
 *    day; on an approved leave day the leave counts.
 *  - On a work from home day the office geofence is not checked at check-in and the day shows as WFH everywhere.
 *  - A range cannot end before it starts or start before the person joined, and the same days cannot be given twice.
 *  - Backdating: up to WFH_MAX_DAYS_BACK days (attendance from then is worked out again; days in a locked payroll
 *    period stay as they were).
 *  - Who: Super Workspace always; an HR Workspace only with the Workspace Permissions switches "Assign work from home"
 *    (attendance:wfh:manage) and "Assign work from home in bulk" (attendance:wfh:bulk; the issue said bulk_manage, but
 *    permission keys allow letters only), and only for the people it looks after (checked by the API). Employee Workspace sees its own days, read only.
 */

export const WFH_MAX_DAYS_BACK = 62;
export const WFH_MAX_RANGE_DAYS = 366;
export const WFH_BULK_MAX = 500;
export const WFH_PERMISSION = 'attendance:wfh:manage';
export const WFH_BULK_PERMISSION = 'attendance:wfh:bulk';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const weekdays = z.array(z.number().int().min(0).max(6)).max(7)
  .refine((v) => new Set(v).size === v.length, { message: 'A weekday is chosen twice' });
const reason = z.string().trim().max(300);
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** Recurring work from home weekdays from a date. An empty list ends them from that date. */
export const wfhWeeklyInput = z.object({
  weekdays,
  effectiveFrom: isoDate,
  reason: reason.optional(),
  wfhAttendance: z.enum(WFH_ATTENDANCE_RULES).optional(),
}).strict();
export type WfhWeeklyInput = z.infer<typeof wfhWeeklyInput>;

/** A date range of work from home (temporary). */
export const wfhRangeInput = z.object({
  startDate: isoDate,
  endDate: isoDate,
  reason: reason.min(3, 'Give a reason of at least 3 characters'),
  wfhAttendance: z.enum(WFH_ATTENDANCE_RULES).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The last date is before the first' });
  else if (days(v.startDate, v.endDate) > WFH_MAX_RANGE_DAYS) ctx.addIssue({ code: 'custom', path: ['endDate'], message: `One range covers at most ${WFH_MAX_RANGE_DAYS} days` });
});
export type WfhRangeInput = z.infer<typeof wfhRangeInput>;

export const WFH_BULK_ACTIONS = ['add', 'replace', 'remove'] as const;
export type WfhBulkAction = (typeof WFH_BULK_ACTIONS)[number];
export const WFH_BULK_ACTION_LABEL: Record<WfhBulkAction, string> = {
  add: 'Add to their work from home',
  replace: 'Replace their work from home',
  remove: 'Remove their work from home',
};

/**
 * Many people at once. Weekdays (recurring from startDate, until endDate when given) and/or a range (startDate -
 * endDate, when no weekdays are chosen). add keeps what they have; replace ends what they have from startDate first;
 * remove ends their work from home from startDate (only the chosen weekdays, when some are chosen). dryRun returns the
 * preview without changing anything.
 */
export const wfhBulkInput = z.object({
  employeeIds: z.array(z.uuid()).min(1, 'Choose at least one person').max(WFH_BULK_MAX),
  action: z.enum(WFH_BULK_ACTIONS),
  weekdays: weekdays.default([]),
  startDate: isoDate,
  endDate: isoDate.nullable().optional(),
  reason: reason.optional(),
  wfhAttendance: z.enum(WFH_ATTENDANCE_RULES).optional(),
  /** Also email the people changed (they always get an in-app notification). */
  email: z.boolean().default(false),
  dryRun: z.boolean().default(true),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.employeeIds).size !== v.employeeIds.length) ctx.addIssue({ code: 'custom', path: ['employeeIds'], message: 'A person is chosen twice' });
  if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The end is before the start' });
  if (v.action !== 'remove' && !v.weekdays.length && !v.endDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Choose weekdays, or a last date for a date range' });
  if (v.action !== 'remove' && !v.weekdays.length && v.endDate && days(v.startDate, v.endDate) > WFH_MAX_RANGE_DAYS) ctx.addIssue({ code: 'custom', path: ['endDate'], message: `One range covers at most ${WFH_MAX_RANGE_DAYS} days` });
  if (v.action !== 'remove' && (v.reason ?? '').trim().length < 3) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Give a reason of at least 3 characters' });
});
export type WfhBulkInput = z.input<typeof wfhBulkInput>;

export const wfhPeopleQuery = z.object({
  q: z.string().trim().max(120).optional(),
  departmentId: z.uuid().optional(),
  locationId: z.uuid().optional(),
}).strict();

/** One of a person's work from home entries. */
export interface WfhEntryView {
  id: string;
  kind: 'weekly' | 'range';
  weekdays: number[];
  startDate: string;
  endDate: string | null;
  reason: string;
  wfhAttendance: WfhAttendanceRule;
  /** "Every Wednesday, Friday from 2026-12-01" or "2026-12-24 to 2026-12-31". */
  when: string;
  setBy: string | null;
  setAt: string;
  /** Running today, starts later, or ended. */
  state: 'current' | 'upcoming' | 'ended';
}

/** A person's work from home (their profile card, and their own read-only view). */
export interface PersonWfhView {
  employeeId: string;
  name: string;
  /** Weekdays worked from home every week today (0 Sunday .. 6 Saturday). */
  weekdays: number[];
  /** Who set the weekdays in force and since when ("Set by admin since 2026-12-01"). */
  weeklySince: { from: string; setBy: string | null } | null;
  entries: WfhEntryView[];
  /** The next 14 days: which are work from home, and which stay off (holiday, weekly off, leave) though in a WFH entry. */
  next: { date: string; wfh: boolean; keptOff: 'holiday' | 'weekly_off' | 'leave' | null }[];
  today: string;
  earliestStart: string;
  joined: string;
  canEdit: boolean;
  blockedReason: string | null;
}

export type WfhConflictKind = 'holiday' | 'weekly_off' | 'leave' | 'existing_wfh';

/** One person in a bulk preview or result. */
export interface WfhBulkRow {
  employeeId: string;
  name: string;
  code: string;
  department: string | null;
  status: 'ok' | 'skipped' | 'done';
  /** Why a person is skipped (not in your scope, joins later, nothing to remove, already has these days ...). */
  reason: string | null;
  /** Days in the first four weeks that stay as they are (priority) or already are WFH, for the preview. */
  conflicts: { kind: WfhConflictKind; dates: string[] }[];
}

export interface WfhBulkResult {
  dryRun: boolean;
  action: WfhBulkAction;
  /** "Every Wednesday from 2026-12-22", "2026-12-24 to 2026-12-31". */
  when: string;
  total: number;
  ok: number;
  skipped: number;
  rows: WfhBulkRow[];
}

/** Plain words for a set of weekdays ("Wednesday, Friday"), Monday first. */
export function wfhWeekdayNames(days: readonly number[]): string {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => names[d]).join(', ');
}
