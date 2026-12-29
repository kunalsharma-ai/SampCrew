import { z } from 'zod';

/**
 * Leave credit, carry forward, Super Workspace approval of HR leave types and unpaid leave (3 December 2026, Kunal,
 * items 8, 9, 10, 11 and 17 of his list).
 *
 * - Credit: a leave type can add days to everyone who can use it every month, every quarter or once a year. Each
 *   credit is an adjustment line in the person's ledger, keyed per period, so it is never posted twice.
 * - Carry forward: part of what is left of last year's quantity (a percentage, optionally capped) moves to the new
 *   year, for people on probation too or not, as HR chooses.
 * - A leave type an HR Workspace creates waits for the Super Workspace, which approves it or puts it on hold.
 * - Leave applied for while it is not allowed on probation, or with no quantity assigned, counts as unpaid leave.
 */

export const LEAVE_CREDIT_FREQUENCIES = ['monthly', 'quarterly', 'yearly'] as const;
export type LeaveCreditFrequency = (typeof LEAVE_CREDIT_FREQUENCIES)[number];
export const LEAVE_CREDIT_FREQUENCY_LABELS: Record<LeaveCreditFrequency, string> = { monthly: 'Every month', quarterly: 'Every quarter', yearly: 'Every year' };
/** The most days one credit may give, per frequency. */
export const LEAVE_CREDIT_MAX: Record<LeaveCreditFrequency, number> = { monthly: 31, quarterly: 92, yearly: 366 };

const creditDaysText = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Use a number of days with up to 2 decimals, such as 1.5').refine((v) => Number(v) > 0, 'Must be more than 0');
/** Days per credit: empty or null switches the credit off. */
export const leaveCreditDays = z.union([z.literal(''), z.null(), z.number(), z.string()])
  .transform((v) => (v === '' || v === null ? null : String(v).trim()))
  .pipe(z.union([z.null(), creditDaysText]));
export const leaveCreditFrequency = z.union([z.enum(LEAVE_CREDIT_FREQUENCIES), z.null(), z.literal('')]).transform((v) => (v === '' ? null : v));

/** Checks a frequency and days pair, returning the problem in plain words (null when fine). */
export function creditProblem(frequency: LeaveCreditFrequency | null | undefined, days: string | null | undefined): string | null {
  if (!days) return null;
  if (!frequency) return 'Choose how often the days are credited: every month, quarter or year';
  const max = LEAVE_CREDIT_MAX[frequency];
  if (Number(days) > max) return `Use at most ${max} days ${frequency === 'monthly' ? 'a month' : frequency === 'quarterly' ? 'a quarter' : 'a year'}`;
  return null;
}

/** The period a date falls in: 2026-12 (monthly), 2026-Q4 (quarterly) or 2026 (yearly). */
export function creditPeriod(frequency: LeaveCreditFrequency, date: string): string {
  const year = date.slice(0, 4);
  if (frequency === 'monthly') return date.slice(0, 7);
  if (frequency === 'quarterly') return `${year}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
  return year;
}

/** The ledger key of a credit, unique per person, type and period (the monthly key is the one used since issue #83). */
export function creditKey(frequency: LeaveCreditFrequency, period: string): string {
  return frequency === 'monthly' ? `MONTH${period}` : frequency === 'quarterly' ? `QTR${period}` : `YEAR${period}`;
}

/** First and last day of the period a date falls in. */
export function creditPeriodBounds(frequency: LeaveCreditFrequency, date: string): { start: string; end: string; months: number } {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const first = frequency === 'monthly' ? m : frequency === 'quarterly' ? Math.floor((m - 1) / 3) * 3 + 1 : 1;
  const months = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const last = first + months - 1;
  const lastDay = new Date(Date.UTC(y, last, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { start: `${y}-${pad(first)}-01`, end: `${y}-${pad(last)}-${pad(lastDay)}`, months };
}

/**
 * Days one person gets for a period. Someone who joins after a quarter or year has started gets the share of the
 * months left, counting the month they join, to the nearest half day. A monthly credit is always whole.
 */
export function creditFor(frequency: LeaveCreditFrequency, days: string, joinedOn: string, periodDate: string): string {
  const total = Number(days);
  const { start, months } = creditPeriodBounds(frequency, periodDate);
  if (frequency === 'monthly' || joinedOn <= start) return total.toFixed(2);
  const startMonth = Number(start.slice(5, 7));
  const joinMonth = Number(joinedOn.slice(5, 7));
  const left = months - (joinMonth - startMonth);
  return (Math.round(((total * left) / months) * 2) / 2).toFixed(2);
}

/** What a credit says in a sentence: "1.5 days every month". */
export function creditLabel(frequency: LeaveCreditFrequency | null | undefined, days: string | null | undefined): string | null {
  if (!frequency || !days) return null;
  const n = Number(days);
  const d = `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} day${n === 1 ? '' : 's'}`;
  return `${d} ${frequency === 'monthly' ? 'every month' : frequency === 'quarterly' ? 'every quarter' : 'every year'}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Carry forward
// ---------------------------------------------------------------------------------------------------------------

/** The days carried: the share of what is left, rounded down to a half day, then capped. Never below zero. */
export function carryForwardDays(remaining: number, percent: number, maxDays: number | null): number {
  if (remaining <= 0 || percent <= 0) return 0;
  const share = Math.floor(((remaining * percent) / 100) * 2) / 2;
  return maxDays !== null && maxDays >= 0 ? Math.min(share, maxDays) : share;
}

export const carryForwardRunInput = z.object({
  /** The year the days go into (from the year before it). Default: this year. */
  toYear: z.number().int().min(2000).max(2200).optional(),
  /** Only this leave type (default: every type with a carry forward rule). */
  leaveTypeId: z.uuid().optional(),
  /** Show what would be carried without saving anything. */
  dryRun: z.boolean().default(false),
}).strict();
export type CarryForwardRunInput = z.infer<typeof carryForwardRunInput>;

// ---------------------------------------------------------------------------------------------------------------
// Super Workspace approval of leave types made by an HR Workspace
// ---------------------------------------------------------------------------------------------------------------

export const LEAVE_TYPE_APPROVAL_STATES = ['approved', 'pending', 'held'] as const;
export type LeaveTypeApprovalState = (typeof LEAVE_TYPE_APPROVAL_STATES)[number];
export const LEAVE_TYPE_APPROVAL_LABELS: Record<LeaveTypeApprovalState, string> = { approved: 'Approved', pending: 'Waiting for Super Workspace', held: 'On hold' };

export const leaveTypeDecisionInput = z.object({
  decision: z.enum(['approve', 'hold']),
  comment: z.string().trim().max(500).default(''),
}).strict().refine((v) => v.decision === 'approve' || v.comment.length >= 3, { message: 'Say why it is on hold, in at least 3 characters', path: ['comment'] });
export type LeaveTypeDecisionInput = z.infer<typeof leaveTypeDecisionInput>;

// ---------------------------------------------------------------------------------------------------------------
// Unpaid leave
// ---------------------------------------------------------------------------------------------------------------

export const LEAVE_UNPAID_REASONS = ['probation', 'not_assigned', 'lop'] as const;
export type LeaveUnpaidReason = (typeof LEAVE_UNPAID_REASONS)[number];
export const LEAVE_UNPAID_LABELS: Record<LeaveUnpaidReason, string> = {
  probation: 'Counts as unpaid leave: this leave type is not given during probation',
  not_assigned: 'Counts as unpaid leave: no quantity of this leave type is assigned',
  lop: 'Unpaid leave (loss of pay): no leave quota is needed',
};

// ---------------------------------------------------------------------------------------------------------------
// Unpaid leave (loss of pay): the common leave template (29 December 2026, Kunal)
// ---------------------------------------------------------------------------------------------------------------

/**
 * One leave type per company that anyone it is switched on for can apply for without any leave quota. Every day of
 * it is unpaid: it shows as LWP in attendance and comes off pay as loss of pay. Only the HR manager (HR Workspace)
 * or SAMPLEDGE Console switches it on, for the whole company or for one HR Workspace's people.
 */
export const LOP_TEMPLATE = {
  systemKey: 'lop',
  code: 'LOP',
  name: 'Unpaid Leave (Loss of Pay)',
  color: '#dc2626',
  description: 'Leave without pay. No leave quota is needed: every day taken is unpaid and is deducted from salary as loss of pay.',
} as const;

export const lopTemplateSwitchInput = z.object({
  enabled: z.boolean(),
  /** The HR Workspace whose people it is switched for; left out or null: the whole company. */
  hrWorkspaceId: z.string().uuid().nullable().optional(),
}).strict();
export type LopTemplateSwitchInput = z.infer<typeof lopTemplateSwitchInput>;

/** The common unpaid leave template as Leave Management and Console show it. */
export interface LopTemplateView {
  /** The leave type behind it; null until it is switched on the first time. */
  leaveTypeId: string | null;
  code: string;
  name: string;
  description: string;
  enabledForAll: boolean;
  hrWorkspaces: { id: string; name: string; enabled: boolean; canSwitch: boolean }[];
  /** Whether the caller may switch it for the whole company. */
  canSwitchAll: boolean;
  /** Whether the caller may switch it anywhere (HR manager or Console; the Super Workspace sees it read-only). */
  canSwitch: boolean;
  /** Days of it applied for this year: approved and waiting. */
  approvedDays: string;
  pendingDays: string;
  changedBy: { name: string | null; level: string | null; at: string | null };
}
