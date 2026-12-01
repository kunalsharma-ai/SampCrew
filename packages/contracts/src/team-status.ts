/**
 * Team Status (30 November 2026, Kunal's spec): who in a department is working right now, at a glance.
 *
 * An Employee Workspace sees its own department; HR and Super Workspaces see every department as a card and open one
 * to see its people. The status of each person is worked out from what really happened today, never typed in:
 * attendance punches (check-in, breaks, check-out), approved leave, approved work from home, their shift and grace
 * period, holidays and weekly offs.
 *
 * "Not checked in yet" is not "absent": a person becomes absent only once their shift has started, the grace period
 * has passed, and too little of the shift is left for even a half day (the shift's own half-day minimum). Holidays,
 * weekly offs, approved leave and approved work from home are never absent.
 */

export const TEAM_STATUSES = ['checked_in', 'on_break', 'wfh', 'on_leave', 'not_checked_in', 'absent', 'checked_out', 'day_off'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

/** Status colours carry white labels (chips, counts), so each one reads at 4.5:1 or more with white (1 December 2026). */
export const TEAM_STATUS_META: Record<TeamStatus, { label: string; short: string; color: string; order: number }> = {
  checked_in: { label: 'Checked in', short: 'In', color: '#15803d', order: 1 },
  wfh: { label: 'Working from home', short: 'WFH', color: '#2563eb', order: 2 },
  on_break: { label: 'On a break', short: 'Break', color: '#c2410c', order: 3 },
  on_leave: { label: 'On leave', short: 'Leave', color: '#9333ea', order: 4 },
  not_checked_in: { label: 'Not checked in yet', short: 'Not in', color: '#64748b', order: 5 },
  absent: { label: 'Absent', short: 'Absent', color: '#dc2626', order: 6 },
  checked_out: { label: 'Checked out', short: 'Out', color: '#475569', order: 7 },
  day_off: { label: 'Day off', short: 'Off', color: '#0f766e', order: 8 },
};

/** A punch as Team Status reads it: a check-out with the note "Break" starts a break, the next check-in ends it. */
export interface TeamPunch { at: number; direction: 'in' | 'out' | 'unknown'; note?: string | null }

export interface TeamStatusInput {
  /** Instant now (epoch ms) and the local minutes after midnight in the organization's time zone. */
  now: number;
  nowMinutes: number;
  dayType: 'working' | 'weekly_off' | 'holiday';
  holidayName?: string | null;
  /** Approved leave today: the whole day or one half. */
  leave: 'full' | 'first_half' | 'second_half' | null;
  leaveTypeName?: string | null;
  /** Approved work from home covering today. */
  wfh: boolean;
  /** Today's shift, when the person has one. */
  shift: { startMinutes: number; endMinutes: number; graceLateMinutes: number; halfDayMinutes: number } | null;
  punches: TeamPunch[];
  /** The person is not employed today (before joining, after leaving): never listed as absent. */
  employed?: boolean;
}

export interface TeamStatusResult {
  status: TeamStatus;
  /** One line under the name: "Since 9:52 AM", "Late by 12 min, not checked in", "Casual Leave (first half)". */
  detail: string;
  /** The first check-in today (epoch ms). */
  checkedInAt: number | null;
  /** When the current state started (check-in, break, check-out). */
  since: number | null;
  /** Checked in after the shift start and the grace period. */
  late: boolean;
  lateMinutes: number;
  /** The check-out for the day (epoch ms), once checked out (not a break). */
  checkedOutAt: number | null;
  /** Checked out before the shift ended: by how many minutes (0 when not early). */
  earlyOutMinutes: number;
  /** Breaks today: how many, minutes in all (a running break counts up to now), and when the current one started. */
  breaks: number;
  breakMinutes: number;
  breakStartedAt: number | null;
  /** Approved leave for half the day today. */
  halfDay: boolean;
}

export const BREAK_PUNCH_NOTE = 'Break';

const hm = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm} min`;
};

/** A person's status now, from today's facts. Pure: the same facts always give the same status. */
export function teamMemberStatus(i: TeamStatusInput): TeamStatusResult {
  const punches = [...i.punches].sort((a, b) => a.at - b.at);
  // Pair the punches: known directions are respected, unknown ones alternate.
  let open = false;
  let lastOutIsBreak = false;
  let firstIn: number | null = null;
  let since: number | null = null;
  let lastOut: number | null = null;
  let breaks = 0;
  let breakMs = 0;
  for (const p of punches) {
    const dir = p.direction === 'unknown' ? (open ? 'out' : 'in') : p.direction;
    if (dir === 'in') {
      if (!open) {
        if (lastOutIsBreak && lastOut !== null) breakMs += p.at - lastOut;
        since = p.at;
      }
      open = true;
      lastOutIsBreak = false;
      firstIn ??= p.at;
    } else {
      if (open) since = p.at;
      open = false;
      lastOut = p.at;
      lastOutIsBreak = (p.note ?? '').trim().toLowerCase() === BREAK_PUNCH_NOTE.toLowerCase();
      if (lastOutIsBreak) breaks++;
    }
  }
  const onBreak = firstIn !== null && !open && lastOutIsBreak;
  if (onBreak && lastOut !== null) breakMs += Math.max(0, i.now - lastOut);
  const shift = i.shift;
  const lateBy = (at: number | null) => {
    if (!shift || at === null) return 0;
    const atMinutes = i.nowMinutes - Math.round((i.now - at) / 60_000);
    return Math.max(0, atMinutes - (shift.startMinutes + shift.graceLateMinutes));
  };
  const late = lateBy(firstIn);
  const halfDay = i.leave === 'first_half' || i.leave === 'second_half';
  const checkedOutAt = firstIn !== null && !open && !lastOutIsBreak ? lastOut : null;
  let earlyOutMinutes = 0;
  if (checkedOutAt !== null && shift && !halfDay) {
    const outMinutes = i.nowMinutes - Math.round((i.now - checkedOutAt) / 60_000);
    const end = shift.endMinutes > shift.startMinutes ? shift.endMinutes : shift.endMinutes + 1440;
    earlyOutMinutes = Math.max(0, end - outMinutes);
  }
  const extra = { checkedOutAt, earlyOutMinutes, breaks, breakMinutes: Math.round(breakMs / 60_000), breakStartedAt: onBreak ? lastOut : null, halfDay };
  const base = { checkedInAt: firstIn, since, late: late > 0, lateMinutes: late, ...extra };
  if (firstIn !== null) {
    if (open) return { ...base, status: i.wfh ? 'wfh' : 'checked_in', detail: i.wfh ? 'Working from home, checked in' : late > 0 ? `Checked in, ${hm(late)} late` : 'Checked in' };
    if (lastOutIsBreak) return { ...base, status: 'on_break', detail: 'On a break' };
    return { ...base, status: 'checked_out', detail: earlyOutMinutes > 0 ? `Checked out ${hm(earlyOutMinutes)} early` : 'Checked out for the day' };
  }
  const none = { checkedInAt: null, since: null, late: false, lateMinutes: 0, ...extra };
  if (i.employed === false) return { ...none, status: 'day_off', detail: 'Not working today' };
  if (i.leave === 'full') return { ...none, status: 'on_leave', detail: i.leaveTypeName ? `${i.leaveTypeName}, full day` : 'On approved leave' };
  if (i.dayType === 'holiday') return { ...none, status: 'day_off', detail: i.holidayName ? `Holiday: ${i.holidayName}` : 'Holiday' };
  if (i.dayType === 'weekly_off') return { ...none, status: 'day_off', detail: 'Weekly off' };
  if (i.wfh) return { ...none, status: 'wfh', detail: 'Working from home, not checked in yet' };
  if (!shift) {
    if (i.leave) return { ...none, status: 'on_leave', detail: `${i.leaveTypeName ?? 'Leave'} (${i.leave === 'first_half' ? 'first half' : 'second half'})` };
    return { ...none, status: 'not_checked_in', detail: 'Not checked in yet' };
  }
  const length = shift.endMinutes > shift.startMinutes ? shift.endMinutes - shift.startMinutes : shift.endMinutes + 1440 - shift.startMinutes;
  const midpoint = shift.startMinutes + Math.round(length / 2);
  let start = shift.startMinutes;
  let needed = shift.halfDayMinutes;
  if (i.leave) {
    // Half-day leave: the leave half is leave; in the working half they are expected like anyone else.
    const half = i.leave === 'first_half' ? 'first half' : 'second half';
    const inLeaveHalf = i.leave === 'first_half' ? i.nowMinutes < midpoint : i.nowMinutes >= midpoint;
    if (inLeaveHalf) return { ...none, status: 'on_leave', detail: `${i.leaveTypeName ?? 'Leave'} (${half})` };
    if (i.leave === 'first_half') start = midpoint;
    needed = Math.min(needed, Math.round(length / 2));
  }
  const end = shift.startMinutes + length;
  const graceEnds = start + shift.graceLateMinutes;
  // Too late for even a half day: absent under the shift's own rule.
  const absentFrom = Math.max(graceEnds, end - needed);
  if (i.nowMinutes < start) return { ...none, status: 'not_checked_in', detail: `Shift starts at ${clock(start)}` };
  if (i.nowMinutes <= graceEnds) return { ...none, status: 'not_checked_in', detail: `Within the grace period (until ${clock(graceEnds)})` };
  if (i.nowMinutes < absentFrom) return { ...none, status: 'not_checked_in', detail: `Late by ${hm(i.nowMinutes - graceEnds)}, not checked in yet`, late: true, lateMinutes: i.nowMinutes - graceEnds };
  return { ...none, status: 'absent', detail: 'Absent: no check-in, too late for a half day' };
}

/** "9:30 AM" from minutes after midnight. */
export function clock(m: number): string {
  const x = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(x / 60);
  return `${((h + 11) % 12) + 1}:${String(x % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export type TeamCounts = Record<TeamStatus, number> & { total: number; available: number };

/** Counts for a group of people; "available" = checked in, on a break or working from home. */
export function teamCounts(statuses: TeamStatus[]): TeamCounts {
  const out = Object.fromEntries(TEAM_STATUSES.map((s) => [s, 0])) as Record<TeamStatus, number>;
  for (const s of statuses) out[s]++;
  return { ...out, total: statuses.length, available: out.checked_in + out.on_break + out.wfh };
}

export interface TeamMemberView {
  employeeId: string;
  name: string;
  initials: string;
  photoUrl: string | null;
  designation: string | null;
  /** Role tags (1 December 2026), shown next to the name. */
  roleTags?: import('./org-hierarchy').RoleTag[];
  department: string | null;
  departmentId: string | null;
  employeeCode: string | null;
  status: TeamStatus;
  detail: string;
  /** Only when the viewer may see times (HR, Super Workspace, or the person themselves). */
  checkedInAt: string | null;
  since: string | null;
  late: boolean;
  lateMinutes: number;
  /** Check-out for the day, and how early it was against the shift end. */
  checkedOutAt: string | null;
  earlyOutMinutes: number;
  /** Breaks today, minutes on break in all, and when the current break started. */
  breaks: number;
  breakMinutes: number;
  breakStartedAt: string | null;
  /** Approved leave today: half a day or the whole day, with its type (CL, PL ...). */
  halfDay: boolean;
  leave: { code: string; name: string; color: string | null } | null;
  workMode: 'office' | 'remote' | 'hybrid' | null;
  /** Their workspace level: Super, HR or Employee Workspace. */
  level: 'super' | 'hr' | 'employee';
  isMe: boolean;
}

/** What a group of people looks like today beyond the statuses: late, early out, half days, leave by type. */
export interface TeamHighlights {
  late: number;
  earlyOut: number;
  halfDay: number;
  onTime: number;
  leaveTypes: { code: string; name: string; color: string | null; count: number }[];
}

/** Highlights for a group of people. */
export function teamHighlights(members: Pick<TeamMemberView, 'late' | 'earlyOutMinutes' | 'halfDay' | 'leave' | 'checkedInAt' | 'status'>[]): TeamHighlights {
  const types = new Map<string, { code: string; name: string; color: string | null; count: number }>();
  let late = 0, earlyOut = 0, halfDay = 0, onTime = 0;
  for (const m of members) {
    if (m.late) late++;
    if (m.earlyOutMinutes > 0) earlyOut++;
    if (m.halfDay) halfDay++;
    if (m.checkedInAt && !m.late) onTime++;
    if (m.leave) {
      const t = types.get(m.leave.code) ?? { ...m.leave, count: 0 };
      t.count++;
      types.set(m.leave.code, t);
    }
  }
  return { late, earlyOut, halfDay, onTime, leaveTypes: [...types.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)) };
}

/** The mood of a person's day, shown as an emoji: on time, late, early out, on a break, at home, away. */
export type TeamMood = 'great' | 'late' | 'early_out' | 'break' | 'home' | 'leave' | 'waiting' | 'absent' | 'done' | 'off';
export const TEAM_MOOD: Record<TeamMood, { emoji: string; label: string }> = {
  great: { emoji: '😄', label: 'On time' },
  late: { emoji: '😟', label: 'Came in late' },
  early_out: { emoji: '😕', label: 'Left early' },
  break: { emoji: '☕', label: 'On a break' },
  home: { emoji: '🏡', label: 'Working from home' },
  leave: { emoji: '🌴', label: 'On leave' },
  waiting: { emoji: '⏳', label: 'Not in yet' },
  absent: { emoji: '😶', label: 'Absent' },
  done: { emoji: '👋', label: 'Done for the day' },
  off: { emoji: '🛋️', label: 'Day off' },
};
export function teamMood(m: Pick<TeamMemberView, 'status' | 'late' | 'earlyOutMinutes'>): TeamMood {
  switch (m.status) {
    case 'checked_in': return m.late ? 'late' : 'great';
    case 'wfh': return 'home';
    case 'on_break': return 'break';
    case 'on_leave': return 'leave';
    case 'not_checked_in': return m.late ? 'late' : 'waiting';
    case 'absent': return 'absent';
    case 'checked_out': return m.earlyOutMinutes > 0 ? 'early_out' : m.late ? 'late' : 'done';
    default: return 'off';
  }
}

export interface TeamDepartmentView {
  id: string | null;
  name: string;
  head: string | null;
  counts: TeamCounts;
  highlights: TeamHighlights;
  /** Share of the department available now (0-100). */
  availablePercent: number;
  /** A few faces for the card (the first people by status). */
  faces: { name: string; initials: string; photoUrl: string | null; status: TeamStatus }[];
}

/** Super Workspace, Workspaces view: people by the workspace level they are in. */
export const TEAM_GROUPS = ['all', 'hr', 'employee'] as const;
export type TeamGroup = (typeof TEAM_GROUPS)[number];

export interface TeamStatusView {
  scope: 'department' | 'organization';
  date: string;
  timeZone: string;
  serverTime: string;
  /** Whole-organization (or own department) counts. */
  counts: TeamCounts;
  highlights: TeamHighlights;
  departments: TeamDepartmentView[];
  /** Super Workspace: which people the view covers (everyone, HR Workspaces or Employee Workspaces), with counts. */
  group: TeamGroup;
  groups: { key: TeamGroup; total: number; available: number }[] | null;
  /** HR in My Day: only their own department, like an Employee Workspace. */
  ownDepartmentOnly: boolean;
  viewerLevel: 'super' | 'hr' | 'employee';
  /** People of the chosen department (employee: their own; HR/Super: when a department is opened or searched). */
  members: TeamMemberView[];
  /** The department being shown, when one is. */
  department: TeamDepartmentView | null;
  /** Whether check-in times are shown (always, since 30 November 2026: colleagues see when each other checked in). */
  showsTimes: boolean;
}
