/**
 * My Salary and automated payslips (Kunal's spec, 1 December 2026).
 *
 * One calculation engine for every place a salary is shown: My Salary (Employee, HR and Super Workspace), Salary
 * Management, the monthly salary cycle, the payslip PDF and the payslip email. Every one of them reads a statement made
 * by `computeSalaryMonth`, so the numbers can never differ between screens.
 *
 * Inputs come from records SampCrew already keeps, never typed in again:
 *  - the salary breakup entered on Add Employee (employee_compensations, effective-dated revisions);
 *  - approved leave (paid or unpaid by the leave type's own "paid" switch) and attendance days (present, work from
 *    home, office + home, absent, half day, weekly off, holiday);
 *  - the company's salary policy (this file's `SalaryPolicy`), saved by the Super Workspace with an effective date.
 *    Every statutory rate, ceiling and threshold is a policy value, never a constant in the calculation.
 *
 * Arithmetic is exact: money in paise and days in hundredths, both as BigInt (money.ts). Rounding is explicit.
 *
 * How a month is worked out (every step is written into the statement's explanation):
 *  1. Fixed monthly pay (gross) = the fixed earnings of the breakup. Variable pay (Internet, KRA, bonus) is paid only
 *     when the policy says monthly, else when HR adds the month's amount.
 *  2. Daily salary = fixed monthly pay / the payroll divisor (calendar days, 30, working days or a custom number).
 *  3. Deductible days = approved unpaid leave (a half day counts as the policy's half-day value) + unapproved absence
 *     on working days (when the policy deducts it) + days before joining or after leaving. Paid leave, weekly offs and
 *     holidays are never deducted; a day is counted once even when attendance and leave both describe it.
 *  4. Each unpaid-day deduction = daily salary x days, rounded as the policy says.
 *  5. PF: the policy's percentages of the earned PF wages (the basis components after unpaid days), capped at the wage
 *     ceiling when the policy restricts it. Employer PF is a company cost; it is taken from the salary only when the
 *     policy says the CTC includes it (the company's own slip does).
 *  6. ESI: applies while the contracted ESI wages are at or below the threshold; contributions on earned wages,
 *     rounded up to the next rupee.
 *  7. Professional tax by the work state's slabs, then the company's own rules (insurance, loans...), the person's own
 *     exceptions and the month's adjustments.
 *  8. Net pay = gross earnings - total deductions. Employer contributions are listed apart and never deducted twice.
 */
import { z } from 'zod';
import { applyRate, divRound, formatMoney, fromMinor, max, min, type Minor, sum, toMinor, toWhole } from './money';

// Vocabulary ----------------------------------------------------------------------------------------------------------

export const SALARY_DIVISORS = ['calendar_days', 'fixed_30', 'working_days', 'custom'] as const;
export type SalaryDivisor = (typeof SALARY_DIVISORS)[number];
export const SALARY_DIVISOR_LABEL: Record<SalaryDivisor, string> = {
  calendar_days: 'Calendar days of the month', fixed_30: 'Fixed 30 days', working_days: 'Working days of the month', custom: 'Custom number of days',
};

/** Who is paid on which day: from the employee's status and employment type, or set on their salary profile. */
export const PAY_CATEGORIES = ['permanent', 'probation', 'contract', 'intern', 'other'] as const;
export type PayCategory = (typeof PAY_CATEGORIES)[number];
export const PAY_CATEGORY_LABEL: Record<PayCategory, string> = { permanent: 'Permanent', probation: 'Probation', contract: 'Contract', intern: 'Intern', other: 'Other' };

/** Review stages a month's salary goes through before it is final. The Super Workspace picks which ones apply. */
export const SALARY_STAGES = ['hr_review', 'accounts_review', 'approval'] as const;
export type SalaryStage = (typeof SALARY_STAGES)[number];
export const SALARY_STAGE_LABEL: Record<SalaryStage, string> = { hr_review: 'HR review', accounts_review: 'Accounts review', approval: 'Authorised approval' };

export const SALARY_CYCLE_STATUSES = ['calculated', 'hr_review', 'accounts_review', 'approval', 'finalised', 'payment_processing', 'paid'] as const;
export type SalaryCycleStatus = (typeof SALARY_CYCLE_STATUSES)[number];
export const SALARY_CYCLE_STATUS_LABEL: Record<SalaryCycleStatus, string> = {
  calculated: 'Calculation completed', hr_review: 'HR review', accounts_review: 'Accounts review', approval: 'Waiting for approval',
  finalised: 'Payroll finalised', payment_processing: 'Payment processing', paid: 'Payment completed',
};

export const SALARY_PAYMENT_STATUSES = ['pending', 'processing', 'paid', 'on_hold'] as const;
export type SalaryPaymentStatus = (typeof SALARY_PAYMENT_STATUSES)[number];
export const SALARY_PAYMENT_STATUS_LABEL: Record<SalaryPaymentStatus, string> = { pending: 'Not paid yet', processing: 'Payment processing', paid: 'Paid', on_hold: 'On hold' };

export const PAYSLIP_EMAIL_STATUSES = ['not_sent', 'sending', 'sent', 'failed', 'skipped'] as const;
export type PayslipEmailStatus = (typeof PAYSLIP_EMAIL_STATUSES)[number];
export const PAYSLIP_EMAIL_STATUS_LABEL: Record<PayslipEmailStatus, string> = { not_sent: 'Not sent', sending: 'Sending', sent: 'Sent', failed: 'Failed', skipped: 'Not sent (email not set up)' };

/** Breakup keys whose typed amount is replaced by the policy's calculation (Add Employee keeps them as an estimate). */
export const STATUTORY_BREAKUP_KEYS = ['employee_pf', 'employer_pf', 'esi', 'employer_esi', 'professional_tax'] as const;
/** The basis key that means "all fixed earnings" in a rule or ESI basis. */
export const GROSS_BASIS = 'gross';

/**
 * HR Workspace switches for Salary Management (Settings > Workspace Permissions, category "Salary Management").
 * Viewing and running the month are on by default; changing the policy is the Super Workspace's unless it allows it.
 */
export const SALARY_PERMISSIONS = [
  { key: 'salary.view', label: 'View salary structure', description: "See the salary structures and monthly salaries of the people this HR Workspace looks after.", default: true },
  { key: 'salary.components_add', label: 'Add salary components', description: 'Add earnings, deductions and employer contributions to the salary policy.', default: false },
  { key: 'salary.components_edit', label: 'Edit salary components', description: 'Change, switch off or remove the salary policy components.', default: false },
  { key: 'salary.pf', label: 'Configure PF', description: 'Change the PF percentages, basis, wage ceiling and applicability.', default: false },
  { key: 'salary.esi', label: 'Configure ESI', description: 'Change the ESI percentages, basis, threshold and applicability.', default: false },
  { key: 'salary.other_deductions', label: 'Configure other deductions', description: 'Professional tax, the payroll divisor, half days, payment dates and the review stages.', default: false },
  { key: 'salary.edit_employee', label: 'Edit employee salary', description: "Revise a person's salary breakup and their salary profile (PF, ESI, payment date, exceptions).", default: true },
  { key: 'salary.approve_revisions', label: 'Approve salary revisions', description: 'Apply salary revisions with an effective date.', default: false },
  { key: 'salary.process', label: 'Process monthly payroll', description: 'Generate and recalculate the monthly salary, add adjustments, record payments.', default: true },
  { key: 'salary.review', label: 'Review payroll calculations', description: 'Complete the HR review and Accounts review stages.', default: true },
  { key: 'salary.approve', label: 'Approve payroll', description: 'Give the authorised approval that finalises the month.', default: false },
  { key: 'salary.payslips', label: 'Generate payslips', description: 'Open and download every payslip in scope.', default: true },
  { key: 'salary.email', label: 'Send payslips through email', description: 'Send, resend and test payslip emails. Editing the email template stays with the Super Workspace unless "Configure other deductions" is on too.', default: true },
  { key: 'salary.reports', label: 'View payroll reports', description: 'Month-wise salary reports by employee and department.', default: true },
  { key: 'salary.export', label: 'Export salary reports', description: 'Download salary reports as Excel or PDF.', default: true },
] as const;
export type SalaryPermissionKey = (typeof SALARY_PERMISSIONS)[number]['key'];

// Policy --------------------------------------------------------------------------------------------------------------

const PCT = /^\d{1,3}(\.\d{1,4})?$/;
const MONEY_TEXT = /^\d{1,11}(\.\d{1,2})?$/;
const pct = z.string().trim().regex(PCT, 'Use a percentage such as 12 or 0.75').refine((v) => Number(v) <= 100, 'At most 100%');
const moneyText = z.union([z.string(), z.number()]).transform((v) => String(v).trim().replace(/,/g, '')).pipe(z.string().regex(MONEY_TEXT, 'Use an amount such as 15000 or 15000.50'));
const dayOfMonth = z.number().int().min(1).max(31);
const ruleKey = z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/, 'Use lowercase letters, digits and _');

export const ptSlabInput = z.object({ upTo: moneyText.nullable(), amount: moneyText, februaryAmount: moneyText.nullable().default(null) }).strict();

export const SALARY_RULE_TYPES = ['earning', 'deduction', 'employer'] as const;
export type SalaryRuleType = (typeof SALARY_RULE_TYPES)[number];
export const SALARY_RULE_TYPE_LABEL: Record<SalaryRuleType, string> = { earning: 'Earning', deduction: 'Deduction', employer: 'Employer contribution' };
export const SALARY_RULE_CALCS = ['fixed', 'percent'] as const;
export const TAX_TREATMENTS = ['taxable', 'exempt', 'not_applicable'] as const;
export const TAX_TREATMENT_LABEL: Record<(typeof TAX_TREATMENTS)[number], string> = { taxable: 'Taxable', exempt: 'Tax exempt', not_applicable: 'Not applicable' };

/** A company-wide component the Super Workspace adds on top of the Add Employee breakup (insurance, a meal card...). */
export const salaryRuleInput = z.object({
  key: ruleKey,
  label: z.string().trim().min(2).max(60),
  type: z.enum(SALARY_RULE_TYPES),
  calc: z.enum(SALARY_RULE_CALCS),
  /** An amount a month (fixed) or a percentage of the basis (percent). */
  value: z.string().trim().max(20),
  /** For a percentage: component keys of the breakup, or 'gross' for all fixed earnings. */
  basis: z.array(z.string().trim().max(42)).max(20).default([GROSS_BASIS]),
  /** Who it applies to; empty for everyone. */
  categories: z.array(z.enum(PAY_CATEGORIES)).max(5).default([]),
  /** Applies only while the fixed monthly pay is at or below this amount (an eligibility condition), or always. */
  maxGross: moneyText.nullable().default(null),
  monthlyCap: moneyText.nullable().default(null),
  /** A fixed amount is reduced for unpaid days. */
  prorate: z.boolean().default(false),
  taxTreatment: z.enum(TAX_TREATMENTS).default('not_applicable'),
  effectiveFrom: z.iso.date().nullable().default(null),
  description: z.string().trim().max(200).nullable().default(null),
  enabled: z.boolean().default(true),
}).strict().superRefine((r, ctx) => {
  if (r.calc === 'fixed' && !MONEY_TEXT.test(r.value)) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Use an amount such as 500' });
  if (r.calc === 'percent' && (!PCT.test(r.value) || Number(r.value) > 100)) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Use a percentage from 0 to 100' });
  if (r.calc === 'percent' && !r.basis.length) ctx.addIssue({ code: 'custom', path: ['basis'], message: 'Choose what the percentage is of' });
});
export type SalaryRule = z.infer<typeof salaryRuleInput>;

export const salaryPolicyInput = z.object({
  /** The first day this version applies. Earlier months keep the version they were calculated with. */
  effectiveFrom: z.iso.date(),
  divisor: z.object({ method: z.enum(SALARY_DIVISORS), customDays: z.number().int().min(20).max(31).nullable().default(null) }).strict()
    .refine((d) => d.method !== 'custom' || d.customDays !== null, { message: 'Give the custom number of days', path: ['customDays'] }),
  /** What one half day of unpaid leave or absence counts as, in days (usually 0.5). */
  halfDayValue: z.string().trim().regex(/^(0(\.\d{1,2})?|1(\.0{1,2})?)$/, 'Use a value from 0 to 1, such as 0.5').default('0.5'),
  attendance: z.object({
    /** A working day with no attendance and no approved leave is deducted like unpaid leave. */
    deductUnapprovedAbsence: z.boolean().default(true),
    /** A half day worked (attendance) without approved leave for the other half is deducted as a half day. */
    deductAttendanceHalfDays: z.boolean().default(true),
  }).strict(),
  /** Variable pay (Internet, KRA, bonus): every month as in the breakup, or only when HR adds the month's amount. */
  variablePay: z.enum(['monthly', 'on_approval']).default('on_approval'),
  pf: z.object({
    enabled: z.boolean(),
    /** Who has PF when their salary profile says "as the policy says": people whose breakup has a PF line, everyone, or nobody. */
    applicability: z.enum(['from_breakup', 'everyone', 'nobody']),
    basis: z.array(z.string().trim().max(42)).min(1).max(20),
    employeePercent: pct,
    employerPercent: pct,
    wageCeiling: moneyText,
    restrictToCeiling: z.boolean(),
    /** The CTC includes employer PF, so it is taken from the salary (the company's October 2026 slip does this). */
    employerFromSalary: z.boolean(),
    allowVoluntary: z.boolean().default(false),
  }).strict(),
  esi: z.object({
    enabled: z.boolean(),
    applicability: z.enum(['by_threshold', 'from_breakup', 'nobody']),
    /** Component keys; empty or 'gross' means all fixed earnings. */
    basis: z.array(z.string().trim().max(42)).max(20).default([GROSS_BASIS]),
    employeePercent: pct,
    employerPercent: pct,
    wageThreshold: moneyText,
    employerFromSalary: z.boolean().default(false),
  }).strict(),
  pt: z.object({
    enabled: z.boolean(),
    /** Used when the work location has no state. */
    defaultState: z.string().trim().max(60).nullable().default(null),
    states: z.record(z.string().trim().min(2).max(60), z.array(ptSlabInput).min(1).max(12)),
  }).strict(),
  rules: z.array(salaryRuleInput).max(40).refine((l) => new Set(l.map((r) => r.key)).size === l.length, 'Each component key once'),
  payDates: z.object({
    permanent: dayOfMonth, probation: dayOfMonth, contract: dayOfMonth, intern: dayOfMonth, other: dayOfMonth,
    /** Department id -> day, when a department is paid on its own day. */
    departments: z.record(z.string().uuid(), dayOfMonth).default({}),
  }).strict(),
  cycle: z.object({
    /** The day of the month the previous month's salary is calculated (1 = on the 1st). */
    generateOnDay: z.number().int().min(1).max(28).default(1),
    stages: z.array(z.enum(SALARY_STAGES)).max(3).default(['hr_review', 'accounts_review', 'approval'])
      .refine((l) => new Set(l).size === l.length, 'Each stage once'),
    /** Email every payslip as soon as the month is finalised. */
    autoSendPayslips: z.boolean().default(true),
    /** Days before the payment date the "salary is on its way" reminder goes. 0 for none. */
    reminderDaysBefore: z.number().int().min(0).max(10).default(2),
  }).strict(),
  rounding: z.enum(['rupee', 'paise']).default('rupee'),
  note: z.string().trim().max(500).nullable().default(null),
}).strict();
export type SalaryPolicyInput = z.input<typeof salaryPolicyInput>;
export type SalaryPolicy = z.infer<typeof salaryPolicyInput>;

/**
 * The starting policy: the company's slip (October 2026) and its Annexure A. PF 12% + 12% of Basic with a 15,000
 * ceiling, employer PF inside the CTC; ESI 0.75% / 3.25% up to 21,000 a month; professional tax off (Delhi has none);
 * salary on the 7th for permanent staff and the 15th for probation. All are editable; none is treated as current law.
 */
export const DEFAULT_SALARY_POLICY: SalaryPolicy = {
  effectiveFrom: '2026-01-01',
  divisor: { method: 'calendar_days', customDays: null },
  halfDayValue: '0.5',
  attendance: { deductUnapprovedAbsence: true, deductAttendanceHalfDays: true },
  variablePay: 'on_approval',
  pf: { enabled: true, applicability: 'from_breakup', basis: ['basic'], employeePercent: '12', employerPercent: '12', wageCeiling: '15000', restrictToCeiling: true, employerFromSalary: true, allowVoluntary: false },
  esi: { enabled: true, applicability: 'by_threshold', basis: [GROSS_BASIS], employeePercent: '0.75', employerPercent: '3.25', wageThreshold: '21000', employerFromSalary: false },
  pt: {
    enabled: false,
    defaultState: null,
    states: {
      Maharashtra: [{ upTo: '7500', amount: '0', februaryAmount: null }, { upTo: '10000', amount: '175', februaryAmount: null }, { upTo: null, amount: '200', februaryAmount: '300' }],
      Karnataka: [{ upTo: '24999.99', amount: '0', februaryAmount: null }, { upTo: null, amount: '200', februaryAmount: null }],
    },
  },
  rules: [
    { key: 'health_insurance', label: 'Health Insurance', type: 'deduction', calc: 'fixed', value: '0', basis: [GROSS_BASIS], categories: [], maxGross: null, monthlyCap: null, prorate: false, taxTreatment: 'not_applicable', effectiveFrom: null, description: 'Employee share of the group health insurance premium.', enabled: false },
  ],
  payDates: { permanent: 7, probation: 15, contract: 7, intern: 15, other: 7, departments: {} },
  cycle: { generateOnDay: 1, stages: ['hr_review', 'accounts_review', 'approval'], autoSendPayslips: true, reminderDaysBefore: 2 },
  rounding: 'rupee',
  note: null,
};

/** Why a policy cannot be saved, beyond its shape: bases must name components that exist. */
export function salaryPolicyError(p: SalaryPolicy, componentKeys: readonly string[]): string | null {
  const known = new Set([...componentKeys, GROSS_BASIS]);
  const unknown = (keys: readonly string[]) => keys.filter((k) => !known.has(k));
  const pf = unknown(p.pf.basis);
  if (p.pf.enabled && pf.length) return `PF basis: ${pf.join(', ')} is not a salary component`;
  const esi = unknown(p.esi.basis);
  if (p.esi.enabled && esi.length) return `ESI basis: ${esi.join(', ')} is not a salary component`;
  for (const r of p.rules) {
    const u = r.calc === 'percent' ? unknown(r.basis) : [];
    if (r.enabled && u.length) return `${r.label}: ${u.join(', ')} is not a salary component`;
    if ((STATUTORY_BREAKUP_KEYS as readonly string[]).includes(r.key)) return `${r.label}: the key ${r.key} is kept for PF, ESI and professional tax`;
  }
  if (p.pt.enabled && p.pt.defaultState && !p.pt.states[p.pt.defaultState]) return `Professional tax: add slabs for ${p.pt.defaultState} or choose another default state`;
  for (const [state, slabs] of Object.entries(p.pt.states)) {
    if (slabs[slabs.length - 1]!.upTo !== null) return `Professional tax, ${state}: the last slab must have no upper limit`;
  }
  return null;
}

// A person's salary profile -----------------------------------------------------------------------------------------------

export const salaryExceptionInput = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(2).max(60),
  type: z.enum(['earning', 'deduction']),
  amount: moneyText,
  fromMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  toMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().default(null),
  note: z.string().trim().max(200).nullable().default(null),
}).strict().refine((x) => !x.toMonth || x.toMonth >= x.fromMonth, { message: 'The last month is before the first', path: ['toMonth'] });
export type SalaryException = z.infer<typeof salaryExceptionInput>;

const tri = z.enum(['auto', 'yes', 'no']);
export const salaryProfileInput = z.object({
  pf: tri.default('auto'),
  esi: tri.default('auto'),
  pt: tri.default('auto'),
  ptState: z.string().trim().max(60).nullable().default(null),
  vpfPercent: pct.nullable().default(null),
  category: z.enum(PAY_CATEGORIES).nullable().default(null),
  payDay: dayOfMonth.nullable().default(null),
  uan: z.string().trim().max(20).nullable().default(null),
  esiNumber: z.string().trim().max(20).nullable().default(null),
  exceptions: z.array(salaryExceptionInput).max(20).default([]),
  reason: z.string().trim().min(3, 'Say why (kept in the audit trail)').max(300),
}).strict();
export type SalaryProfileInput = z.input<typeof salaryProfileInput>;
export type SalaryProfile = Omit<z.infer<typeof salaryProfileInput>, 'reason'>;
export const DEFAULT_SALARY_PROFILE: SalaryProfile = { pf: 'auto', esi: 'auto', pt: 'auto', ptState: null, vpfPercent: null, category: null, payDay: null, uan: null, esiNumber: null, exceptions: [] };

export const salaryAdjustmentInput = z.object({
  employeeId: z.uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  kind: z.enum(['earning', 'deduction']),
  label: z.string().trim().min(2).max(60),
  amount: moneyText.refine((v) => toMinor(v) > 0n, 'More than zero'),
  reason: z.string().trim().min(3).max(300),
}).strict();
export type SalaryAdjustmentInput = z.infer<typeof salaryAdjustmentInput>;

export const salaryPaymentInput = z.object({
  statementIds: z.array(z.uuid()).min(1).max(2000),
  status: z.enum(['processing', 'paid', 'on_hold']),
  reference: z.string().trim().max(80).nullable().default(null),
  paidOn: z.iso.date().nullable().default(null),
  note: z.string().trim().max(300).nullable().default(null),
}).strict().refine((v) => v.status !== 'paid' || v.paidOn !== null, { message: 'Give the date it was paid', path: ['paidOn'] });
export type SalaryPaymentInput = z.infer<typeof salaryPaymentInput>;

/** The pay category of a person: their salary profile's choice, else their status and employment type. */
export function payCategoryOf(e: { status?: string | null; employment_type?: string | null }, override?: PayCategory | null): PayCategory {
  if (override) return override;
  if (e.status === 'probation') return 'probation';
  if (e.employment_type === 'contract' || e.employment_type === 'temporary') return 'contract';
  if (e.employment_type === 'intern') return 'intern';
  if (!e.employment_type || e.employment_type === 'full_time' || e.employment_type === 'part_time') return 'permanent';
  return 'other';
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const monthDays = (month: string) => daysIn(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
export const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
export const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "November 2026" */
export const salaryMonthLabel = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
/** "7 December 2026" */
export const salaryDateLabel = (date: string) => `${Number(date.slice(8, 10))} ${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/**
 * The day a month's salary is paid: in the following month, on the person's own day, else their department's, else
 * their category's. A day past the month's end (31 in February) is the month's last day.
 */
export function salaryPayDate(month: string, policy: Pick<SalaryPolicy, 'payDates'>, who: { category: PayCategory; departmentId?: string | null; payDay?: number | null }): { date: string; day: number; source: 'employee' | 'department' | 'category' } {
  const pay = nextMonth(month);
  const dept = who.departmentId ? policy.payDates.departments[who.departmentId] : undefined;
  const source = who.payDay ? 'employee' : dept ? 'department' : 'category';
  const day = who.payDay ?? dept ?? policy.payDates[who.category];
  const d = Math.min(day, monthDays(pay));
  return { date: `${pay}-${String(d).padStart(2, '0')}`, day, source };
}

// The engine ----------------------------------------------------------------------------------------------------------

export type BreakupKind = 'earning' | 'variable' | 'benefit' | 'deduction';
export interface BreakupLine { key: string; label: string; kind: BreakupKind; monthly: string }

/** One salary breakup in force for part of the month (a revision mid-month makes two). Dates inside the month. */
export interface SalarySegment { from: string; to: string; calendarDays: number; workingDays: number; lines: BreakupLine[] }

/** Days of the month, from attendance, leave and the holiday calendar. Counts of whole and half days. */
export interface SalaryDaysInput {
  calendarDays: number;
  workingDays: number;
  weeklyOffs: number;
  holidays: number;
  /** Working days present (office), work from home, office + home; halves allowed (hundredths of a day). */
  presentH: number;
  wfhH: number;
  hybridH: number;
  /** Approved paid leave by type, in hundredths of a day. */
  paidLeave: { name: string; code: string | null; days: number }[];
  /** Approved unpaid leave: full days and half days (counted at the policy's half-day value). */
  unpaidLeaveFull: number;
  unpaidLeaveHalf: number;
  /** Half-day leave applications of any kind (for the summary). */
  halfDayLeaves: number;
  /** Working days with no attendance and no approved leave (full), and those with leave for one half only (half). */
  absentFull: number;
  absentHalf: number;
  /** Half days worked in attendance without approved leave for the other half. */
  attendanceHalfDays: number;
  /** Days with a missing punch: never deducted, flagged for review. */
  missingPunch: number;
  /** Days before joining or after the last working day: calendar days and working days. */
  notEmployedCalendar: number;
  notEmployedWorking: number;
  /** False when nobody recorded attendance for this person this month: only leave counts. */
  attendanceTracked: boolean;
  /** Days still to come (the month is not over): treated as paid. */
  daysAhead: number;
}

export interface SalaryEngineInput {
  month: string;
  currency: string;
  category: PayCategory;
  joining: string | null;
  exit: string | null;
  segments: SalarySegment[];
  days: SalaryDaysInput;
  policy: SalaryPolicy;
  profile: SalaryProfile;
  /** The work location's state, for professional tax. */
  state: string | null;
  adjustments: { kind: 'earning' | 'deduction'; label: string; amount: string; reason?: string | null }[];
}

export type StatementLineKind = 'earning' | 'deduction' | 'employer';
export interface StatementLine {
  key: string;
  label: string;
  kind: StatementLineKind;
  amount: string;
  /** How the amount was worked out, in plain words. */
  how: string;
  /** Where the figure came from: breakup, policy, attendance, leave, adjustment... */
  source: string;
  /** The contracted monthly amount, for earnings. */
  monthly?: string;
  /** For employer contributions the CTC already includes (taken from the salary): shown as a deduction and noted. */
  fromSalary?: boolean;
}

export interface SalaryStatement {
  month: string;
  monthLabel: string;
  currency: string;
  category: PayCategory;
  divisor: { method: SalaryDivisor; days: string; label: string };
  dailyRate: string;
  fixedGross: string;
  days: {
    calendar: number; working: number; weeklyOffs: number; holidays: number; present: string; wfh: string; hybrid: string;
    paidLeave: { name: string; code: string | null; days: string }[]; paidLeaveTotal: string; unpaidLeave: string; halfDayLeaves: number;
    unapprovedAbsence: string; attendanceHalfDays: number; notEmployed: number; missingPunch: number; deductible: string; paid: string; daysAhead: number;
    attendanceTracked: boolean;
  };
  earnings: StatementLine[];
  deductions: StatementLine[];
  employer: StatementLine[];
  totals: { gross: string; deductions: string; net: string; employer: string; costToCompany: string; leaveDeduction: string; pf: string; esi: string; other: string };
  statutory: { pf: { applies: boolean; why: string }; esi: { applies: boolean; why: string }; pt: { applies: boolean; why: string } };
  netInWords: string;
  steps: string[];
  warnings: string[];
}

const H = 100n; // hundredths of a day

const dayText = (h: bigint) => fromMinor(h).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
const halfValueH = (v: string) => toMinor(v); // "0.5" -> 50

/** Rounds to whole rupees (the policy's 'rupee') or keeps paise. */
const roundBy = (m: Minor, policy: Pick<SalaryPolicy, 'rounding'>, how: 'half_up' | 'up' = 'half_up') => (policy.rounding === 'rupee' ? toWhole(m, how) : m);

/** amount x days / divisor (days and divisor in hundredths), rounded to paise. */
const perDays = (amount: Minor, daysH: bigint, divisorH: bigint) => divRound(amount * daysH, divisorH);

/** The breakup line amounts in force for the month, weighted by the days each revision covers. */
function contracted(segments: SalarySegment[], useWorking: boolean): { lines: Map<string, { label: string; kind: BreakupKind; monthly: Minor }>; note: string | null } {
  const out = new Map<string, { label: string; kind: BreakupKind; monthly: Minor }>();
  if (segments.length === 1) {
    for (const l of segments[0]!.lines) out.set(l.key, { label: l.label, kind: l.kind, monthly: toMinor(l.monthly) });
    return { lines: out, note: null };
  }
  const weight = (s: SalarySegment) => BigInt(useWorking ? s.workingDays : s.calendarDays);
  const total = segments.reduce((n, s) => n + weight(s), 0n) || 1n;
  for (const s of segments) {
    for (const l of s.lines) {
      const prev = out.get(l.key);
      const part = divRound(toMinor(l.monthly) * weight(s), total);
      out.set(l.key, { label: l.label, kind: l.kind, monthly: (prev?.monthly ?? 0n) + part });
    }
  }
  const last = segments[segments.length - 1]!;
  return { lines: out, note: `The salary was revised on ${salaryDateLabel(last.from)}: each component is weighted by the ${useWorking ? 'working' : 'calendar'} days each salary was in force.` };
}

/**
 * One person's salary for one month. Pure: no database, no clock. Throws only on inputs that can never be valid
 * (a malformed amount); everything a person should look at is returned as a warning.
 */
export function computeSalaryMonth(i: SalaryEngineInput): SalaryStatement {
  const { policy: p } = i;
  const cur = i.currency;
  const fmt = (m: Minor) => formatMoney(m, cur);
  const steps: string[] = [];
  const warnings: string[] = [];
  if (!i.segments.length) throw new Error('A salary statement needs a salary breakup');

  // Divisor and daily salary --------------------------------------------------------------------------------------
  const useWorking = p.divisor.method === 'working_days';
  const divisorDays = p.divisor.method === 'calendar_days' ? i.days.calendarDays : p.divisor.method === 'fixed_30' ? 30 : useWorking ? i.days.workingDays : p.divisor.customDays ?? 30;
  if (divisorDays <= 0) throw new Error('This month has no working days, so a working-day divisor cannot be used');
  const D = BigInt(divisorDays) * H;
  const { lines: ctr, note: revisedNote } = contracted(i.segments, useWorking);
  const fixed = [...ctr.entries()].filter(([, l]) => l.kind === 'earning');
  const fixedGross = sum(fixed.map(([, l]) => l.monthly));
  const daily = divRound(fixedGross, BigInt(divisorDays));
  steps.push(`Fixed monthly pay ${fmt(fixedGross)} (the salary breakup from Add Employee).`);
  if (revisedNote) steps.push(revisedNote);
  steps.push(`Daily salary = ${fmt(fixedGross)} / ${divisorDays} (${SALARY_DIVISOR_LABEL[p.divisor.method].toLowerCase()}) = ${fmt(daily)}.`);

  // Deductible days ------------------------------------------------------------------------------------------------
  const half = halfValueH(p.halfDayValue);
  const unpaidH = BigInt(i.days.unpaidLeaveFull) * H + BigInt(i.days.unpaidLeaveHalf) * half;
  const absentH = p.attendance.deductUnapprovedAbsence && i.days.attendanceTracked ? BigInt(i.days.absentFull) * H + BigInt(i.days.absentHalf) * half : 0n;
  const halfDaysH = p.attendance.deductAttendanceHalfDays && i.days.attendanceTracked ? BigInt(i.days.attendanceHalfDays) * half : 0n;
  const notEmployed = useWorking ? i.days.notEmployedWorking : i.days.notEmployedCalendar;
  const notEmployedH = BigInt(notEmployed) * H;
  let deductibleH = unpaidH + absentH + halfDaysH + notEmployedH;
  if (deductibleH > D) {
    warnings.push(`Unpaid days (${dayText(deductibleH)}) are more than the divisor (${divisorDays}); capped at ${divisorDays}.`);
    deductibleH = D;
  }
  const paidH = D - deductibleH;

  // Earnings -------------------------------------------------------------------------------------------------------
  const earnings: StatementLine[] = [];
  for (const [key, l] of ctr) {
    if (l.kind === 'earning') {
      earnings.push({ key, label: l.label, kind: 'earning', amount: fromMinor(roundBy(l.monthly, p)), monthly: fromMinor(l.monthly), how: `${fmt(l.monthly)} a month, as per the salary structure`, source: 'Salary breakup (Add Employee)' });
    } else if (l.kind === 'variable') {
      const paid = p.variablePay === 'monthly';
      earnings.push({
        key, label: l.label, kind: 'earning', amount: paid ? fromMinor(roundBy(l.monthly, p)) : '0.00', monthly: fromMinor(l.monthly),
        how: paid ? `${fmt(l.monthly)} a month (variable pay, paid monthly by policy)` : `Variable pay up to ${fmt(l.monthly)} a month; paid when HR adds this month's amount`, source: 'Salary breakup (Add Employee)',
      });
    }
  }
  // Earned share of each fixed component after unpaid days, for PF, ESI and percentage rules.
  const earned = new Map<string, Minor>();
  for (const [key, l] of fixed) earned.set(key, l.monthly - perDays(l.monthly, deductibleH, D));
  const earnedFixedGross = sum([...earned.values()]);
  const basisOf = (keys: readonly string[], opts: { contracted?: boolean } = {}) => {
    if (!keys.length || keys.includes(GROSS_BASIS)) return opts.contracted ? fixedGross : earnedFixedGross;
    return sum(keys.map((k) => (opts.contracted ? ctr.get(k)?.monthly ?? 0n : earned.get(k) ?? 0n)));
  };
  const basisName = (keys: readonly string[]) => (!keys.length || keys.includes(GROSS_BASIS) ? 'fixed pay' : keys.map((k) => ctr.get(k)?.label ?? k).join(' + '));

  const month = i.month;
  const ruleApplies = (r: SalaryRule) =>
    r.enabled && (!r.effectiveFrom || r.effectiveFrom <= `${month}-${String(i.days.calendarDays).padStart(2, '0')}`) && (!r.categories.length || r.categories.includes(i.category)) && (!r.maxGross || fixedGross <= toMinor(r.maxGross));
  const ruleAmount = (r: SalaryRule): { amount: Minor; how: string } => {
    let amount: Minor;
    let how: string;
    if (r.calc === 'fixed') {
      const v = toMinor(r.value);
      amount = r.prorate ? v - perDays(v, deductibleH, D) : v;
      how = r.prorate && deductibleH ? `${fmt(v)} a month x ${dayText(paidH)} / ${divisorDays} paid days` : `${fmt(v)} a month`;
    } else {
      const base = basisOf(r.basis);
      amount = applyRate(base, r.value, { percent: true });
      how = `${r.value}% of ${basisName(r.basis)} ${fmt(base)}`;
    }
    if (r.monthlyCap && amount > toMinor(r.monthlyCap)) {
      amount = toMinor(r.monthlyCap);
      how += `, capped at ${fmt(amount)}`;
    }
    return { amount: roundBy(amount, p), how };
  };
  const employer: StatementLine[] = [];
  const deductions: StatementLine[] = [];
  for (const r of p.rules.filter((r) => r.type === 'earning' && ruleApplies(r))) {
    const a = ruleAmount(r);
    if (a.amount > 0n) earnings.push({ key: r.key, label: r.label, kind: 'earning', amount: fromMinor(a.amount), how: a.how, source: 'Salary policy (Super Workspace)' });
  }
  const inMonth = (x: { fromMonth: string; toMonth: string | null }) => x.fromMonth <= month && (!x.toMonth || x.toMonth >= month);
  for (const x of i.profile.exceptions.filter((x) => x.type === 'earning' && inMonth(x))) {
    earnings.push({ key: `exception_${x.id}`, label: x.label, kind: 'earning', amount: fromMinor(toMinor(x.amount)), how: x.note ?? 'Set on this person\'s salary profile', source: 'Salary profile' });
  }
  for (const [n, a] of i.adjustments.filter((a) => a.kind === 'earning').entries()) {
    earnings.push({ key: `adjustment_e${n + 1}`, label: a.label, kind: 'earning', amount: fromMinor(toMinor(a.amount)), how: a.reason ? `Added for this month: ${a.reason}` : 'Added for this month', source: 'Adjustment' });
  }
  const gross = sum(earnings.map((l) => toMinor(l.amount)));

  // Unpaid days -----------------------------------------------------------------------------------------------------
  let leaveDeduction = 0n;
  const unpaidLine = (key: string, label: string, h: bigint, what: string) => {
    if (!h) return;
    const amount = roundBy(perDays(fixedGross, h, D), p);
    leaveDeduction += amount;
    deductions.push({ key, label, kind: 'deduction', amount: fromMinor(amount), how: `${fmt(daily)} a day x ${dayText(h)} day(s) ${what}`, source: key === 'not_employed' ? 'Joining and exit dates' : key === 'lwp' ? 'Approved leave (unpaid types)' : 'Attendance' });
  };
  // The capped total is split in the same order the days were counted.
  let left = deductibleH;
  const take = (h: bigint) => {
    const t = min(h, left);
    left -= t;
    return t;
  };
  unpaidLine('not_employed', 'Days not employed', take(notEmployedH), i.joining && i.joining > `${month}-01` ? `before joining on ${salaryDateLabel(i.joining)}` : i.exit ? `after the last working day, ${salaryDateLabel(i.exit)}` : 'outside employment');
  unpaidLine('lwp', 'Leave Without Pay', take(unpaidH), `of approved unpaid leave${i.days.unpaidLeaveHalf ? ` (${i.days.unpaidLeaveHalf} half day(s) at ${p.halfDayValue} each)` : ''}`);
  unpaidLine('absence', 'Unapproved absence', take(absentH), 'absent on working days with no approved leave');
  unpaidLine('half_days', 'Half days (attendance)', take(halfDaysH), `worked as half days without leave (${i.days.attendanceHalfDays} x ${p.halfDayValue})`);
  if (deductibleH) steps.push(`Deductible days ${dayText(deductibleH)}: ${fmt(daily)} x ${dayText(deductibleH)} = ${fmt(sum(deductions.map((d) => toMinor(d.amount))))} deducted. Paid days ${dayText(paidH)} of ${divisorDays}.`);
  else steps.push(`No unpaid days: all ${divisorDays} days are paid.`);

  // Provident Fund ---------------------------------------------------------------------------------------------------
  const has = (key: string) => (ctr.get(key)?.monthly ?? 0n) > 0n;
  const pfApplies = p.pf.enabled && (i.profile.pf === 'yes' || (i.profile.pf === 'auto' && (p.pf.applicability === 'everyone' || (p.pf.applicability === 'from_breakup' && (has('employee_pf') || has('employer_pf'))))));
  const pfWhy = !p.pf.enabled ? 'PF is switched off in the salary policy.' : i.profile.pf === 'no' ? 'PF is switched off on this person\'s salary profile.' : i.profile.pf === 'yes' ? 'PF is switched on on this person\'s salary profile.'
    : pfApplies ? (p.pf.applicability === 'everyone' ? 'The policy applies PF to everyone.' : 'The salary breakup has Provident Fund.') : p.pf.applicability === 'nobody' ? 'The policy applies PF to nobody unless set on the profile.' : 'The salary breakup has no Provident Fund line.';
  let pfTotal = 0n;
  if (pfApplies) {
    const wages = basisOf(p.pf.basis);
    const ceiling = toMinor(p.pf.wageCeiling);
    const base = p.pf.restrictToCeiling ? min(wages, ceiling) : wages;
    const capped = p.pf.restrictToCeiling && wages > ceiling ? `, capped at the wage ceiling ${fmt(ceiling)}` : '';
    const ee = roundBy(applyRate(base, p.pf.employeePercent, { percent: true }), p);
    const er = roundBy(applyRate(base, p.pf.employerPercent, { percent: true }), p);
    const on = `${basisName(p.pf.basis)} ${fmt(wages)}${deductibleH ? ' (earned, after unpaid days)' : ''}${capped}`;
    deductions.push({ key: 'pf_employee', label: 'PF Employee Contribution', kind: 'deduction', amount: fromMinor(ee), how: `${p.pf.employeePercent}% of ${on}`, source: 'Salary policy: PF' });
    pfTotal += ee;
    if (p.pf.allowVoluntary && i.profile.vpfPercent && Number(i.profile.vpfPercent) > 0) {
      const v = roundBy(applyRate(wages, i.profile.vpfPercent, { percent: true }), p);
      deductions.push({ key: 'vpf', label: 'Voluntary PF', kind: 'deduction', amount: fromMinor(v), how: `${i.profile.vpfPercent}% of ${basisName(p.pf.basis)} ${fmt(wages)}, chosen by the employee`, source: 'Salary profile' });
      pfTotal += v;
    }
    const erLine: StatementLine = { key: 'pf_employer', label: 'PF Employer Contribution', kind: p.pf.employerFromSalary ? 'deduction' : 'employer', amount: fromMinor(er), how: `${p.pf.employerPercent}% of ${on}${p.pf.employerFromSalary ? '. Your CTC includes it, so it is taken from the salary once' : '. Paid by the company on top of your salary'}`, source: 'Salary policy: PF', fromSalary: p.pf.employerFromSalary };
    if (p.pf.employerFromSalary) {
      deductions.push(erLine);
      pfTotal += er;
    } else employer.push(erLine);
    steps.push(`PF on ${on}: employee ${fmt(ee)}, employer ${fmt(er)}${p.pf.employerFromSalary ? ' (inside the CTC, so deducted)' : ' (company cost)'}.`);
  }

  // ESI ---------------------------------------------------------------------------------------------------------------
  const esiWagesContracted = basisOf(p.esi.basis, { contracted: true });
  const threshold = toMinor(p.esi.wageThreshold);
  const esiAuto = p.esi.applicability === 'by_threshold' ? esiWagesContracted <= threshold : p.esi.applicability === 'from_breakup' ? has('esi') : false;
  const esiApplies = p.esi.enabled && (i.profile.esi === 'yes' || (i.profile.esi === 'auto' && esiAuto));
  const esiWhy = !p.esi.enabled ? 'ESI is switched off in the salary policy.' : i.profile.esi === 'no' ? 'ESI is switched off on this person\'s salary profile.' : i.profile.esi === 'yes' ? 'ESI is switched on on this person\'s salary profile.'
    : p.esi.applicability === 'by_threshold' ? (esiAuto ? `ESI wages ${fmt(esiWagesContracted)} are at or below ${fmt(threshold)}.` : `No ESI: ESI wages ${fmt(esiWagesContracted)} are above ${fmt(threshold)}.`)
      : p.esi.applicability === 'from_breakup' ? (esiAuto ? 'The salary breakup has ESI.' : 'The salary breakup has no ESI line.') : 'The policy applies ESI to nobody unless set on the profile.';
  let esiTotal = 0n;
  if (esiApplies) {
    const wages = basisOf(p.esi.basis);
    const ee = toWhole(applyRate(wages, p.esi.employeePercent, { percent: true, rounding: 'up' }), 'up');
    const er = toWhole(applyRate(wages, p.esi.employerPercent, { percent: true, rounding: 'up' }), 'up');
    deductions.push({ key: 'esi_employee', label: 'ESI Employee Contribution', kind: 'deduction', amount: fromMinor(ee), how: `${p.esi.employeePercent}% of ${basisName(p.esi.basis)} ${fmt(wages)}, rounded up to the next rupee`, source: 'Salary policy: ESI' });
    esiTotal += ee;
    const erLine: StatementLine = { key: 'esi_employer', label: 'ESI Employer Contribution', kind: p.esi.employerFromSalary ? 'deduction' : 'employer', amount: fromMinor(er), how: `${p.esi.employerPercent}% of ${basisName(p.esi.basis)} ${fmt(wages)}, rounded up${p.esi.employerFromSalary ? '. Your CTC includes it, so it is taken from the salary once' : '. Paid by the company'}`, source: 'Salary policy: ESI', fromSalary: p.esi.employerFromSalary };
    if (p.esi.employerFromSalary) {
      deductions.push(erLine);
      esiTotal += er;
    } else employer.push(erLine);
    steps.push(`ESI on ${fmt(wages)}: employee ${fmt(ee)}, employer ${fmt(er)}.`);
  } else if (p.esi.enabled) steps.push(esiWhy);

  // Professional tax -------------------------------------------------------------------------------------------------
  const ptState = i.profile.ptState ?? i.state ?? p.pt.defaultState;
  const ptOn = p.pt.enabled && i.profile.pt !== 'no';
  let ptWhy = !p.pt.enabled ? 'Professional tax is switched off in the salary policy.' : i.profile.pt === 'no' ? 'Professional tax is switched off on this person\'s salary profile.' : '';
  if (ptOn) {
    const slabs = ptState ? p.pt.states[ptState] : undefined;
    if (!slabs) {
      ptWhy = ptState ? `No professional tax slabs are set for ${ptState}.` : 'The work location has no state and the policy has no default state.';
      warnings.push(`Professional tax not deducted: ${ptWhy}`);
    } else {
      const slab = slabs.find((s) => s.upTo === null || earnedFixedGross <= toMinor(s.upTo))!;
      const feb = Number(month.slice(5, 7)) === 2 && slab.februaryAmount;
      const amount = toMinor(feb ? slab.februaryAmount! : slab.amount);
      ptWhy = `${ptState} slab for monthly pay ${fmt(earnedFixedGross)}${feb ? ' (February amount)' : ''}.`;
      if (amount > 0n) deductions.push({ key: 'professional_tax', label: 'Professional Tax', kind: 'deduction', amount: fromMinor(amount), how: ptWhy, source: 'Salary policy: professional tax' });
    }
  }

  // Other deductions and employer contributions -------------------------------------------------------------------
  for (const [key, l] of ctr) {
    if ((STATUTORY_BREAKUP_KEYS as readonly string[]).includes(key) || !l.monthly) continue;
    if (l.kind === 'deduction') deductions.push({ key, label: l.label, kind: 'deduction', amount: fromMinor(roundBy(l.monthly, p)), how: `${fmt(l.monthly)} a month, as per the salary structure`, source: 'Salary breakup (Add Employee)' });
    if (l.kind === 'benefit') employer.push({ key, label: l.label, kind: 'employer', amount: fromMinor(roundBy(l.monthly, p)), how: `${fmt(l.monthly)} a month, paid by the company`, source: 'Salary breakup (Add Employee)' });
  }
  for (const r of p.rules.filter((r) => r.type !== 'earning' && ruleApplies(r))) {
    const a = ruleAmount(r);
    if (a.amount <= 0n) continue;
    (r.type === 'deduction' ? deductions : employer).push({ key: r.key, label: r.label, kind: r.type, amount: fromMinor(a.amount), how: a.how, source: 'Salary policy (Super Workspace)' });
  }
  for (const x of i.profile.exceptions.filter((x) => x.type === 'deduction' && inMonth(x))) {
    deductions.push({ key: `exception_${x.id}`, label: x.label, kind: 'deduction', amount: fromMinor(toMinor(x.amount)), how: x.note ?? 'Set on this person\'s salary profile', source: 'Salary profile' });
  }
  for (const [n, a] of i.adjustments.filter((a) => a.kind === 'deduction').entries()) {
    deductions.push({ key: `adjustment_d${n + 1}`, label: a.label, kind: 'deduction', amount: fromMinor(toMinor(a.amount)), how: a.reason ? `Deducted this month: ${a.reason}` : 'Deducted this month', source: 'Adjustment' });
  }

  // Totals -----------------------------------------------------------------------------------------------------------
  const totalDeductions = sum(deductions.map((d) => toMinor(d.amount)));
  const net = gross - totalDeductions;
  const employerTotal = sum(employer.map((e) => toMinor(e.amount)));
  const other = totalDeductions - leaveDeduction - pfTotal - esiTotal;
  steps.push(`Net pay = gross ${fmt(gross)} - deductions ${fmt(totalDeductions)} = ${fmt(net)}.`);
  if (employerTotal) steps.push(`The company also pays ${fmt(employerTotal)} in employer contributions, on top of your net pay.`);
  if (net < 0n) warnings.push(`Deductions are more than the pay by ${fmt(-net)}. Hold this salary or change the adjustments.`);
  if (!i.days.attendanceTracked) warnings.push('No attendance was recorded this month: only approved leave counts towards unpaid days.');
  if (i.days.missingPunch) warnings.push(`${i.days.missingPunch} day(s) have a missing punch. They were not deducted; review them before the month is final.`);
  if (i.days.daysAhead) warnings.push(`The month is not over: ${i.days.daysAhead} day(s) still to come are counted as paid. This is an estimate until the month is calculated on the 1st.`);

  const paidLeaveTotal = i.days.paidLeave.reduce((n, l) => n + l.days, 0);
  const wordsCurrency = cur === 'INR' ? 'Rupees' : cur;
  return {
    month,
    monthLabel: salaryMonthLabel(month),
    currency: cur,
    category: i.category,
    divisor: { method: p.divisor.method, days: String(divisorDays), label: SALARY_DIVISOR_LABEL[p.divisor.method] },
    dailyRate: fromMinor(daily),
    fixedGross: fromMinor(fixedGross),
    days: {
      calendar: i.days.calendarDays, working: i.days.workingDays, weeklyOffs: i.days.weeklyOffs, holidays: i.days.holidays,
      present: dayText(BigInt(i.days.presentH)), wfh: dayText(BigInt(i.days.wfhH)), hybrid: dayText(BigInt(i.days.hybridH)),
      paidLeave: i.days.paidLeave.map((l) => ({ name: l.name, code: l.code, days: dayText(BigInt(l.days)) })), paidLeaveTotal: dayText(BigInt(paidLeaveTotal)),
      unpaidLeave: dayText(unpaidH), halfDayLeaves: i.days.halfDayLeaves, unapprovedAbsence: dayText(absentH), attendanceHalfDays: i.days.attendanceHalfDays,
      notEmployed, missingPunch: i.days.missingPunch, deductible: dayText(deductibleH), paid: dayText(paidH), daysAhead: i.days.daysAhead, attendanceTracked: i.days.attendanceTracked,
    },
    earnings,
    deductions,
    employer,
    totals: {
      gross: fromMinor(gross), deductions: fromMinor(totalDeductions), net: fromMinor(net), employer: fromMinor(employerTotal), costToCompany: fromMinor(gross + employerTotal),
      leaveDeduction: fromMinor(leaveDeduction), pf: fromMinor(pfTotal), esi: fromMinor(esiTotal), other: fromMinor(other),
    },
    statutory: { pf: { applies: pfApplies, why: pfWhy }, esi: { applies: esiApplies, why: esiWhy }, pt: { applies: deductions.some((d) => d.key === 'professional_tax'), why: ptWhy || 'Professional tax applies.' } },
    netInWords: amountInWords(max(net, 0n), wordsCurrency),
    steps,
    warnings,
  };
}

// Amount in words (Indian numbering) ---------------------------------------------------------------------------------------

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function upTo99(n: number): string {
  if (n < 20) return ONES[n]!;
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}
function upTo999(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? upTo99(r) : ''].filter(Boolean).join(' ');
}
/** Whole number in Indian words: 2640000 -> "Twenty Six Lakh Forty Thousand". */
export function indianNumberWords(n: bigint): string {
  if (n === 0n) return 'Zero';
  const parts: string[] = [];
  let rest = n;
  const crore = rest / 10000000n;
  rest %= 10000000n;
  if (crore) parts.push(`${indianNumberWords(crore)} Crore`);
  const lakh = Number(rest / 100000n);
  rest %= 100000n;
  if (lakh) parts.push(`${upTo99(lakh)} Lakh`);
  const thousand = Number(rest / 1000n);
  rest %= 1000n;
  if (thousand) parts.push(`${upTo99(thousand)} Thousand`);
  if (rest) parts.push(upTo999(Number(rest)));
  return parts.join(' ');
}
/** 2640000n paise -> "Twenty Six Thousand Four Hundred Only" (with paise when there are any). */
export function amountInWords(m: Minor, currencyWord = 'Rupees'): string {
  const whole = m / 100n;
  const paise = Number(m % 100n);
  const w = indianNumberWords(whole);
  void currencyWord;
  return paise ? `${w} and ${upTo99(paise)} Paise Only` : `${w} Only`;
}

// Payslip email template -----------------------------------------------------------------------------------------------

export const PAYSLIP_EMAIL_BLOCKS = ['summary', 'breakdown', 'attendance', 'earnings_deductions', 'message', 'contact'] as const;
export type PayslipEmailBlock = (typeof PAYSLIP_EMAIL_BLOCKS)[number];
export const PAYSLIP_EMAIL_BLOCK_LABEL: Record<PayslipEmailBlock, string> = {
  summary: 'Net pay and payment date', breakdown: 'Salary breakdown summary', attendance: 'Attendance and leave summary',
  earnings_deductions: 'Earnings and deductions table', message: 'Custom message', contact: 'HR / Accounts contact',
};

/** Placeholders the subject and text blocks may use. */
export const PAYSLIP_EMAIL_PLACEHOLDERS = ['first_name', 'full_name', 'employee_id', 'month', 'net_pay', 'pay_date', 'company_name', 'designation', 'department'] as const;

const color = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour such as #C00000');
export const payslipEmailTemplateInput = z.object({
  subject: z.string().trim().min(3).max(150),
  preheader: z.string().trim().max(150).default(''),
  heading: z.string().trim().min(2).max(100),
  greeting: z.string().trim().min(2).max(100),
  intro: z.string().trim().max(1000),
  message: z.string().trim().max(1500).default(''),
  closing: z.string().trim().max(300).default(''),
  footer: z.string().trim().max(500).default(''),
  accentColor: color,
  headerColor: color,
  showLogo: z.boolean().default(true),
  blocks: z.array(z.object({ key: z.enum(PAYSLIP_EMAIL_BLOCKS), enabled: z.boolean() }).strict()).length(PAYSLIP_EMAIL_BLOCKS.length)
    .refine((l) => new Set(l.map((b) => b.key)).size === l.length, 'Each block once'),
  attachPdf: z.boolean().default(true),
  senderName: z.string().trim().max(80).default(''),
  replyTo: z.string().trim().max(200).nullable().default(null),
  contactName: z.string().trim().max(80).default(''),
  contactEmail: z.string().trim().max(200).default(''),
  contactPhone: z.string().trim().max(40).default(''),
}).strict();
export type PayslipEmailTemplate = z.infer<typeof payslipEmailTemplateInput>;

/** The starting email, after the company's own slip: deep red header, net pay up front, the full working below. */
export const DEFAULT_PAYSLIP_EMAIL: PayslipEmailTemplate = {
  subject: 'Your salary slip for {{month}} | {{company_name}}',
  preheader: 'Net pay {{net_pay}}, paid on {{pay_date}}. Your payslip is attached.',
  heading: 'Your {{month}} salary slip is here',
  greeting: 'Dear {{first_name}},',
  intro: 'Thank you for your work in {{month}}. Your salary has been processed and your payslip is attached to this email as a PDF. Below is a summary of how it was calculated.',
  message: '',
  closing: 'If anything looks wrong, reply to this email or raise a query in SampCrew before the payment date and we will look into it.',
  footer: 'This is a system generated email from {{company_name}} payroll. Please keep your payslip safe; it is a confidential document.',
  accentColor: '#C00000',
  headerColor: '#8B0000',
  showLogo: true,
  blocks: PAYSLIP_EMAIL_BLOCKS.map((key) => ({ key, enabled: key !== 'message' })),
  attachPdf: true,
  senderName: '',
  replyTo: null,
  contactName: 'HR & Accounts',
  contactEmail: '',
  contactPhone: '',
};

export interface PayslipEmailData {
  companyName: string;
  logoUrl: string | null;
  firstName: string;
  fullName: string;
  employeeCode: string;
  designation: string | null;
  department: string | null;
  payDate: string;
  statement: SalaryStatement;
  /** Link to My Payslips in SampCrew. */
  link: string | null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const amountText = (v: string, cur: string) => formatMoney(toMinor(v), cur).replace(/^INR /, '₹').replace(/^(?!₹)([A-Z]{3}) /, '$1 ');

/** Fills {{placeholders}} with the person's values (plain text; HTML escaping happens where it is used). */
export function fillPayslipPlaceholders(text: string, d: PayslipEmailData): string {
  const v: Record<(typeof PAYSLIP_EMAIL_PLACEHOLDERS)[number], string> = {
    first_name: d.firstName, full_name: d.fullName, employee_id: d.employeeCode, month: d.statement.monthLabel, net_pay: amountText(d.statement.totals.net, d.statement.currency),
    pay_date: salaryDateLabel(d.payDate), company_name: d.companyName, designation: d.designation ?? '', department: d.department ?? '',
  };
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (all, k: string) => (k in v ? v[k as keyof typeof v] : all));
}

/** The payslip email: subject, an email-safe HTML body (tables and inline styles) and a plain-text body. */
export function renderPayslipEmail(t: PayslipEmailTemplate, d: PayslipEmailData): { subject: string; html: string; text: string } {
  const s = d.statement;
  const cur = s.currency;
  const fill = (x: string) => fillPayslipPlaceholders(x, d);
  const h = (x: string) => esc(fill(x)).replace(/\n/g, '<br>');
  const money = (v: string) => esc(amountText(v, cur));
  const on = (k: PayslipEmailBlock) => t.blocks.find((b) => b.key === k)?.enabled ?? false;
  const font = "font-family:'Segoe UI',Arial,Helvetica,sans-serif";
  const row = (label: string, value: string, opts: { bold?: boolean; color?: string } = {}) =>
    `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;color:#444;font-size:14px">${label}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #eee;font-size:14px;white-space:nowrap;padding-left:12px;${opts.bold ? 'font-weight:700;' : ''}color:${opts.color ?? '#111'}">${value}</td></tr>`;
  const card = (title: string, inner: string) =>
    `<tr><td style="padding:0 32px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f0d9d9;border-radius:12px;background:#fff"><tr><td style="padding:18px 20px 6px;${font};font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:${t.accentColor};font-weight:700">${esc(title)}</td></tr><tr><td style="padding:0 20px 14px;${font}">${inner}</td></tr></table></td></tr>`;
  const blocks: string[] = [];
  for (const b of t.blocks) {
    if (!b.enabled) continue;
    if (b.key === 'summary') {
      blocks.push(`<tr><td style="padding:0 32px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:14px;background:linear-gradient(135deg,${t.headerColor},${t.accentColor});background-color:${t.accentColor}"><tr><td style="padding:22px 24px;${font};color:#fff">
<div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.85">Net pay for ${esc(s.monthLabel)}</div>
<div style="font-size:34px;font-weight:800;margin:6px 0 2px">${money(s.totals.net)}</div>
<div style="font-size:13px;opacity:.9">${esc(s.netInWords)}</div>
</td><td align="right" style="padding:22px 24px;${font};color:#fff;white-space:nowrap"><div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.85">Payment date</div><div style="font-size:18px;font-weight:700;margin-top:6px">${esc(salaryDateLabel(d.payDate))}</div></td></tr></table></td></tr>`);
    } else if (b.key === 'breakdown') {
      blocks.push(card('How your salary was calculated', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${[
        row('Fixed monthly pay', money(s.fixedGross)),
        row(`Daily salary (${esc(s.divisor.label.toLowerCase())}, ${esc(s.divisor.days)} days)`, money(s.dailyRate)),
        row('Paid days', `${esc(s.days.paid)} of ${esc(s.divisor.days)}`),
        row('Gross earnings', money(s.totals.gross), { bold: true }),
        ...(toMinor(s.totals.leaveDeduction) ? [row('Leave and attendance deductions', `- ${money(s.totals.leaveDeduction)}`, { color: '#b00020' })] : []),
        ...(toMinor(s.totals.pf) ? [row('Provident Fund', `- ${money(s.totals.pf)}`, { color: '#b00020' })] : []),
        ...(toMinor(s.totals.esi) ? [row('ESI', `- ${money(s.totals.esi)}`, { color: '#b00020' })] : []),
        ...(toMinor(s.totals.other) ? [row('Other deductions', `- ${money(s.totals.other)}`, { color: '#b00020' })] : []),
        row('Total deductions', `- ${money(s.totals.deductions)}`, { bold: true, color: '#b00020' }),
        row('Net pay', money(s.totals.net), { bold: true, color: t.accentColor }),
      ].join('')}</table>`));
    } else if (b.key === 'attendance') {
      const cell = (label: string, value: string) => `<td align="center" style="padding:10px 6px;${font}"><div style="font-size:20px;font-weight:800;color:#111">${esc(value)}</div><div style="font-size:11px;color:#666;text-transform:uppercase;letter-spacing:.06em">${esc(label)}</div></td>`;
      const leaves = s.days.paidLeave.map((l) => `${l.name} ${l.days}`).join(', ');
      blocks.push(card('Attendance and leave', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cell('Working days', String(s.days.working))}${cell('Present', s.days.present)}${cell('Paid leave', s.days.paidLeaveTotal)}${cell('Unpaid days', s.days.deductible)}${cell('Paid days', s.days.paid)}</tr></table>
<div style="font-size:13px;color:#555;line-height:1.6;margin-top:6px">${esc(`Weekly offs ${s.days.weeklyOffs} · Holidays ${s.days.holidays} · Work from home ${s.days.wfh}${leaves ? ` · Paid leave: ${leaves}` : ''}${s.days.unpaidLeave !== '0' ? ` · Leave without pay ${s.days.unpaidLeave}` : ''}${s.days.unapprovedAbsence !== '0' ? ` · Unapproved absence ${s.days.unapprovedAbsence}` : ''}`)}</div>`));
    } else if (b.key === 'earnings_deductions') {
      const lines = (l: StatementLine[], sign: string, colorV: string) => l.map((x) => row(`${esc(x.label)}<div style="font-size:12px;color:#888">${esc(x.how)}</div>`, `${sign}${money(x.amount)}`, { color: colorV })).join('');
      blocks.push(card('Earnings', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines(s.earnings.filter((x) => toMinor(x.amount) > 0n), '', '#111')}${row('Gross earnings', money(s.totals.gross), { bold: true })}</table>`));
      blocks.push(card('Deductions', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines(s.deductions, '- ', '#b00020')}${row('Total deductions', `- ${money(s.totals.deductions)}`, { bold: true, color: '#b00020' })}</table>`));
      if (s.employer.length) blocks.push(card('Paid by the company (not deducted)', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines(s.employer, '', '#1b5e20')}</table>`));
    } else if (b.key === 'message' && t.message) {
      blocks.push(`<tr><td style="padding:0 32px 24px;${font};font-size:15px;line-height:1.6;color:#333"><div style="border-left:4px solid ${t.accentColor};background:#fff7f7;padding:14px 16px;border-radius:8px">${h(t.message)}</div></td></tr>`);
    } else if (b.key === 'contact' && (t.contactName || t.contactEmail || t.contactPhone)) {
      blocks.push(`<tr><td style="padding:0 32px 24px;${font};font-size:14px;color:#444">Questions about your salary? ${esc(fill(t.contactName))}${t.contactEmail ? ` · <a href="mailto:${esc(t.contactEmail)}" style="color:${t.accentColor}">${esc(t.contactEmail)}</a>` : ''}${t.contactPhone ? ` · ${esc(t.contactPhone)}` : ''}</td></tr>`);
    }
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(fill(t.subject))}</title></head>
<body style="margin:0;padding:0;background:#f4efef">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(fill(t.preheader))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efef"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#fffdfd;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(139,0,0,.12)">
<tr><td style="background:${t.headerColor};padding:26px 32px;${font};color:#fff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td>${t.showLogo && d.logoUrl ? `<img src="${esc(d.logoUrl)}" alt="${esc(d.companyName)}" height="40" style="display:block;max-height:40px;background:#fff;border-radius:6px;padding:4px">` : `<div style="font-size:18px;font-weight:800;letter-spacing:.02em">${esc(d.companyName)}</div>`}</td>
<td align="right" style="${font};font-size:12px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;opacity:.9">Salary slip<br><span style="font-size:14px;letter-spacing:0;text-transform:none">${esc(s.monthLabel)}</span></td></tr></table>
<div style="font-size:26px;font-weight:800;margin-top:18px;line-height:1.25">${h(t.heading)}</div></td></tr>
<tr><td style="padding:26px 32px 10px;${font};font-size:15px;line-height:1.65;color:#222"><p style="margin:0 0 12px;font-weight:600">${h(t.greeting)}</p><p style="margin:0">${h(t.intro)}</p></td></tr>
<tr><td style="padding:6px 32px 20px;${font};font-size:13px;color:#555">${esc(d.fullName)} · ${esc(d.employeeCode)}${d.designation ? ` · ${esc(d.designation)}` : ''}${d.department ? ` · ${esc(d.department)}` : ''}</td></tr>
${blocks.join('\n')}
${d.link ? `<tr><td align="center" style="padding:0 32px 26px"><a href="${esc(d.link)}" style="display:inline-block;background:${t.accentColor};color:#fff;text-decoration:none;font-weight:700;${font};font-size:15px;padding:13px 28px;border-radius:999px">View in My Payslips</a></td></tr>` : ''}
${t.closing ? `<tr><td style="padding:0 32px 22px;${font};font-size:14px;line-height:1.6;color:#444">${h(t.closing)}</td></tr>` : ''}
<tr><td style="padding:18px 32px;background:#faf3f3;${font};font-size:12px;line-height:1.6;color:#777">${h(t.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const tl = (l: StatementLine) => `  ${l.label}: ${amountText(l.amount, cur)} (${l.how})`;
  const text = [
    fill(t.greeting), '', fill(t.intro), '',
    `Net pay for ${s.monthLabel}: ${amountText(s.totals.net, cur)} (${s.netInWords})`,
    `Payment date: ${salaryDateLabel(d.payDate)}`,
    `Paid days: ${s.days.paid} of ${s.divisor.days} · Daily salary ${amountText(s.dailyRate, cur)}`, '',
    'Earnings', ...s.earnings.filter((x) => toMinor(x.amount) > 0n).map(tl), `  Gross: ${amountText(s.totals.gross, cur)}`, '',
    'Deductions', ...s.deductions.map(tl), `  Total deductions: ${amountText(s.totals.deductions, cur)}`, '',
    ...(s.employer.length ? ['Paid by the company (not deducted)', ...s.employer.map(tl), ''] : []),
    ...(t.message ? [fill(t.message), ''] : []),
    ...(d.link ? [`My Payslips: ${d.link}`, ''] : []),
    fill(t.closing), '', fill(t.footer),
  ].join('\n');
  return { subject: fill(t.subject), html, text };
}

/** "j***a@gmail.com": enough to recognise the address, not enough to read it off a screen. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!user || !domain) return email;
  return `${user[0]}${'*'.repeat(Math.max(1, Math.min(5, user.length - 2)))}${user.length > 1 ? user[user.length - 1] : ''}@${domain}`;
}
