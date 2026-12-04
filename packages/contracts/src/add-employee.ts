import { z } from 'zod';
import { WEEKDAY_SHORT } from './attendance-calendar';

/**
 * Add Employee redesign (1 December 2026, Kunal's spec): one clear form in seven sections, the same fields for one
 * person (Add Employee) and for many (Import Employees), a salary breakup in Compensation, the onboarding documents
 * ticked straight from the library, flexible working timings, and an email invitation with a welcome email that
 * carries the sign-in name (the work email), a temporary password and the documents HR asked for.
 *
 * Everything here is shared by the web form, the import and the API, so a value accepted in one place is accepted in
 * every other.
 */

// Sections ------------------------------------------------------------------------------------------------------------

export const HIRE_SECTIONS = ['Personal details', 'Employment', 'Department & reporting', 'Compensation', 'Documentation', 'Attendance & access', 'Review'] as const;
export type HireSection = (typeof HIRE_SECTIONS)[number];
/** The sections a field (built-in or custom) can sit in: every section but Review. */
export const HIRE_FIELD_SECTIONS = HIRE_SECTIONS.slice(0, 6) as unknown as readonly Exclude<HireSection, 'Review'>[];

/** A custom field's section as stored (null or unknown: Personal details, where custom fields always were). */
export function hireSectionOf(section: string | null | undefined): Exclude<HireSection, 'Review'> {
  const s = (section ?? '').trim().toLowerCase();
  return HIRE_FIELD_SECTIONS.find((x) => x.toLowerCase() === s) ?? 'Personal details';
}

// Gender --------------------------------------------------------------------------------------------------------------

/** The gender choices on the form: Male, Female, Other, and Prefer not to say (stored values never change). */
export const HIRE_GENDER_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'non_binary', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
] as const;

// Money ---------------------------------------------------------------------------------------------------------------

/** An amount as typed: digits with up to two decimals, commas allowed ("45,000.50"). */
export const MONEY_TEXT = /^\d{1,10}(\.\d{1,2})?$/;
const cleanMoney = (v: string) => v.replace(/[,\s]/g, '');
/** An amount in minor units (paise, cents), so totals never pick up floating point errors. */
export function toMinor(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0;
  const s = cleanMoney(String(v));
  if (!MONEY_TEXT.test(s)) return 0;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}
export const fromMinor = (n: number): string => `${Math.trunc(n / 100)}.${String(Math.abs(n % 100)).padStart(2, '0')}`;

/** 125000.5 as "1,25,000.50" in India, "125,000.50" elsewhere (the currency's usual grouping). */
export function formatMoney(minor: number, currency = 'INR'): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const n = minor / 100;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
}

export const CURRENCY_SYMBOL: Record<string, string> = { INR: '₹', USD: '$', GBP: '£', EUR: '€', AED: 'AED ', SAR: 'SAR ', QAR: 'QAR ', SGD: 'S$', AUD: 'A$' };
export const moneyLabel = (minor: number, currency = 'INR') => `${CURRENCY_SYMBOL[currency] ?? `${currency} `}${formatMoney(minor, currency)}`;

// Compensation components -------------------------------------------------------------------------------------------------

/**
 * How a salary component counts:
 *  - earning   fixed monthly pay (Basic, HRA, Special, Internet...): part of the gross;
 *  - variable  pay that depends on results (KRA / performance pay, bonus): part of the CTC, not the fixed gross;
 *  - benefit   what the employer pays on top (employer PF, insurance): part of the CTC only;
 *  - deduction taken from the fixed pay (Provident Fund, ESI): lowers the in-hand salary.
 */
export const COMPENSATION_KINDS = ['earning', 'variable', 'benefit', 'deduction'] as const;
export type CompensationKind = (typeof COMPENSATION_KINDS)[number];
export const COMPENSATION_KIND_LABEL: Record<CompensationKind, string> = {
  earning: 'Fixed pay', variable: 'Variable pay', benefit: 'Employer cost', deduction: 'Deductions',
};
export const COMPENSATION_KIND_HELP: Record<CompensationKind, string> = {
  earning: 'Paid every month. Adds up to the total fixed cost to company.',
  variable: 'Paid on results (Internet Allowance, KRA, bonus) where it applies. Counted in the CTC, not in the fixed pay.',
  benefit: 'Paid by the company on top of the salary. Counted in the CTC only.',
  deduction: 'Taken from the fixed pay (Provident Fund, ESI). Lowers the in-hand salary.',
};

/**
 * How a component's amount is worked out when HR suggests a breakup from the fixed pay (Kunal, 1 December 2026: every
 * rule is the company's to set, none is fixed):
 *  - amount   typed for each person (Transport, Internet...);
 *  - percent  a percentage of the total fixed pay ('fixed') or of another component (HRA 40% of Basic);
 *  - balance  what is left of the fixed pay after the other fixed components (Special Allowance).
 */
export const COMPENSATION_CALCS = ['amount', 'percent', 'balance'] as const;
export type CompensationCalc = (typeof COMPENSATION_CALCS)[number];
export const COMPENSATION_CALC_LABEL: Record<CompensationCalc, string> = {
  amount: 'Amount typed for each person', percent: 'Percentage', balance: 'Balancing figure (rest of the fixed pay)',
};
/** "Of" for a percentage: the total fixed pay, or another component's key. */
export const FIXED_PAY = 'fixed';

export interface CompensationComponent {
  key: string;
  label: string;
  kind: CompensationKind;
  description: string | null;
  /** How the amount is worked out (amount typed when not set). */
  calc?: CompensationCalc;
  /** For a percentage: how much, 0 to 100. */
  percent?: number | null;
  /** For a percentage: of the total fixed pay ('fixed') or of another component (its key). */
  percentOf?: string | null;
  /** A note shown on the annexure instead of the worked-out rule, such as "As per company policy". */
  calculatedAs?: string | null;
  /** Shown on Add Employee and in imports. A component switched off stays on the records that hold it. */
  enabled: boolean;
}

/**
 * The salary breakup SampCrew starts with, as on the company's Annexure A (Compensation Breakup, 1 December 2026):
 * fixed pay (Basic 50% of fixed pay, HRA 40% of Basic, Transport, Special Allowance as the balancing figure), variable
 * pay (Internet Allowance, KRA) and deductions (Provident Fund, ESI). The Super Workspace renames, adds, orders and
 * switches them off.
 */
export const DEFAULT_COMPENSATION_COMPONENTS: readonly CompensationComponent[] = [
  { key: 'basic', label: 'Basic Pay', kind: 'earning', calc: 'percent', percent: 50, percentOf: FIXED_PAY, description: 'The base salary. PF and gratuity are worked out on it.', enabled: true },
  { key: 'hra', label: 'House Rental Allowance', kind: 'earning', calc: 'percent', percent: 40, percentOf: 'basic', description: 'Towards rent. Partly tax-free for people who pay rent.', enabled: true },
  { key: 'transport', label: 'Transport Allowance', kind: 'earning', calc: 'amount', description: 'Towards travel to work.', enabled: true },
  { key: 'special', label: 'Special Allowance', kind: 'earning', calc: 'balance', description: 'The balance of the fixed pay after the other components.', enabled: true },
  { key: 'internet', label: 'Internet Allowance', kind: 'variable', calc: 'amount', calculatedAs: 'Where applicable', description: 'Towards internet and phone bills for work.', enabled: true },
  { key: 'kra', label: 'KRA', kind: 'variable', calc: 'amount', calculatedAs: 'Where applicable', description: 'Paid on the Key Result Areas agreed for the role.', enabled: true },
  { key: 'bonus', label: 'Annual Bonus', kind: 'variable', calc: 'amount', description: 'A yearly bonus, written here as a monthly amount.', enabled: false },
  { key: 'employer_pf', label: 'Employer PF Contribution', kind: 'benefit', calc: 'amount', description: "The company's share of provident fund.", enabled: false },
  { key: 'employee_pf', label: 'Provident Fund', kind: 'deduction', calc: 'amount', description: 'Provident fund taken from the salary.', enabled: true },
  { key: 'esi', label: 'ESI', kind: 'deduction', calc: 'amount', description: "Employees' State Insurance, where it applies.", enabled: true },
  { key: 'professional_tax', label: 'Professional Tax', kind: 'deduction', calc: 'amount', description: 'State professional tax, where it applies.', enabled: false },
];

/** How a component is worked out, in words for the annexure: "50% of Fixed Pay", "40% of Basic Pay", "Balancing figure". */
export function componentRuleLabel(c: Pick<CompensationComponent, 'calc' | 'percent' | 'percentOf' | 'calculatedAs'>, components: readonly Pick<CompensationComponent, 'key' | 'label'>[]): string | null {
  if (c.calculatedAs) return c.calculatedAs;
  if (c.calc === 'balance') return 'Balancing figure';
  if (c.calc === 'percent' && c.percent != null) {
    const of = !c.percentOf || c.percentOf === FIXED_PAY ? 'Fixed Pay' : components.find((x) => x.key === c.percentOf)?.label ?? c.percentOf;
    return `${c.percent}% of ${of}`;
  }
  return null;
}

/** Why these components' rules cannot be saved, or null: percentages need a base that exists, no loops, one balance. */
export function compensationRulesError(components: readonly CompensationComponent[]): string | null {
  const byKey = new Map(components.map((c) => [c.key, c]));
  const balances = components.filter((c) => c.calc === 'balance');
  if (balances.length > 1) return `Only one component can be the balancing figure (${balances.map((c) => c.label).join(', ')})`;
  if (balances[0] && balances[0].kind !== 'earning') return `${balances[0].label}: the balancing figure must be fixed pay`;
  for (const c of components) {
    if (c.calc !== 'percent') continue;
    if (c.percent == null || !(c.percent >= 0 && c.percent <= 100)) return `${c.label}: give a percentage from 0 to 100`;
    const of = c.percentOf ?? FIXED_PAY;
    if (of === c.key) return `${c.label} cannot be a percentage of itself`;
    if (of !== FIXED_PAY && !byKey.has(of)) return `${c.label}: the component it is a percentage of was removed`;
    // Follow the chain: a loop (A of B, B of A) can never be worked out.
    const seen = new Set([c.key]);
    let cur = byKey.get(of);
    while (cur && cur.calc === 'percent' && (cur.percentOf ?? FIXED_PAY) !== FIXED_PAY) {
      if (seen.has(cur.key)) return `${c.label}: the percentages go round in a loop`;
      seen.add(cur.key);
      cur = byKey.get(cur.percentOf!);
    }
    if (cur && seen.has(cur.key)) return `${c.label}: the percentages go round in a loop`;
  }
  return null;
}

const componentKey = z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/, 'Use lowercase letters, digits and _ (start with a letter)');
export const compensationComponentInput = z.object({
  key: componentKey,
  label: z.string().trim().min(2, 'Give the component a name').max(60),
  kind: z.enum(COMPENSATION_KINDS),
  description: z.string().trim().max(200).nullable().default(null),
  calc: z.enum(COMPENSATION_CALCS).default('amount'),
  percent: z.number().min(0).max(100).nullable().default(null),
  percentOf: z.string().trim().max(42).nullable().default(null),
  calculatedAs: z.string().trim().max(80).nullable().default(null),
  enabled: z.boolean().default(true),
}).strict();

export const compensationSettingsInput = z.object({
  /** The currency amounts are written in (three letters). */
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a three-letter currency such as INR').default('INR'),
  components: z.array(compensationComponentInput).min(1).max(30)
    .refine((l) => new Set(l.map((c) => c.key)).size === l.length, 'Each component key once')
    .refine((l) => new Set(l.map((c) => c.label.toLowerCase())).size === l.length, 'Each component name once')
    .refine((l) => l.some((c) => c.enabled && c.kind === 'earning'), 'Keep at least one fixed earning switched on')
    .superRefine((l, ctx) => { const e = compensationRulesError(l); if (e) ctx.addIssue({ code: 'custom', message: e }); }),
  /** When salary is usually credited: from this day of the month to that one (the default on Add Employee). */
  payDayFrom: z.number().int().min(1).max(31).default(1),
  payDayTo: z.number().int().min(1).max(31).default(7),
}).strict().refine((v) => v.payDayTo >= v.payDayFrom, { message: 'The last pay day is before the first', path: ['payDayTo'] });
export type CompensationSettingsInput = z.infer<typeof compensationSettingsInput>;

export interface CompensationSettings extends CompensationSettingsInput {
  updatedAt: string | null;
  updatedBy: string | null;
  canChange: boolean;
}

export const DEFAULT_COMPENSATION_SETTINGS: CompensationSettingsInput = { currency: 'INR', components: DEFAULT_COMPENSATION_COMPONENTS.map((c) => ({ ...c, calc: c.calc ?? 'amount', percent: c.percent ?? null, percentOf: c.percentOf ?? null, calculatedAs: c.calculatedAs ?? null })), payDayFrom: 1, payDayTo: 7 };

/** A label from a component name: "Internet Allowance" -> internet_allowance. */
export function componentKeyFromLabel(label: string): string {
  const k = label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return /^[a-z]/.test(k) ? k : `c_${k}`.slice(0, 40);
}

// An employee's compensation ------------------------------------------------------------------------------------------

const amount = z.union([z.string(), z.number()]).transform((v) => cleanMoney(String(v))).pipe(z.string().regex(MONEY_TEXT, 'Enter an amount such as 25000 or 25000.50'));

export const compensationLineInput = z.object({
  key: componentKey,
  label: z.string().trim().min(1).max(60),
  kind: z.enum(COMPENSATION_KINDS),
  /** The amount each month. */
  monthly: amount,
}).strict();
export type CompensationLineInput = z.infer<typeof compensationLineInput>;

export const salaryBreakupInput = z.object({
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  lines: z.array(compensationLineInput).min(1, 'Enter at least one salary component').max(30)
    .refine((l) => new Set(l.map((x) => x.key)).size === l.length, 'Each component once'),
  /** The first day this salary applies (the joining date for a new joiner). */
  effectiveFrom: z.iso.date('Choose the date the salary starts'),
  /** Salary is credited between these days of each month. */
  payDayFrom: z.number().int().min(1).max(31),
  payDayTo: z.number().int().min(1).max(31),
  note: z.string().trim().max(500).nullable().optional(),
}).strict()
  .refine((v) => v.payDayTo >= v.payDayFrom, { message: 'The last pay day is before the first', path: ['payDayTo'] })
  .refine((v) => v.lines.some((l) => l.kind === 'earning' && toMinor(l.monthly) > 0), { message: 'Enter at least one fixed earning, such as Basic Pay', path: ['lines'] });
export type SalaryBreakupInput = z.infer<typeof salaryBreakupInput>;

export interface CompensationTotals {
  fixedMonthly: number;
  variableMonthly: number;
  benefitsMonthly: number;
  deductionsMonthly: number;
  /** Fixed earnings each month. */
  grossMonthly: number;
  grossAnnual: number;
  /** Gross less deductions. */
  takeHomeMonthly: number;
  /** In-hand salary a year: the fixed pay less the deductions. */
  takeHomeAnnual: number;
  /** Fixed + variable + benefits. */
  ctcMonthly: number;
  ctcAnnual: number;
}

/** The totals of a breakup, in minor units. */
export function compensationTotals(lines: readonly { kind: CompensationKind; monthly: string | number }[]): CompensationTotals {
  const sum = (k: CompensationKind) => lines.filter((l) => l.kind === k).reduce((n, l) => n + toMinor(l.monthly), 0);
  const fixed = sum('earning');
  const variable = sum('variable');
  const benefits = sum('benefit');
  const deductions = sum('deduction');
  const ctc = fixed + variable + benefits;
  return {
    fixedMonthly: fixed, variableMonthly: variable, benefitsMonthly: benefits, deductionsMonthly: deductions,
    grossMonthly: fixed, grossAnnual: fixed * 12, takeHomeMonthly: Math.max(0, fixed - deductions), takeHomeAnnual: Math.max(0, fixed - deductions) * 12, ctcMonthly: ctc, ctcAnnual: ctc * 12,
  };
}

/** Each line's share of the CTC, rounded to a whole percent (deductions: share of the gross). */
export function compensationShare(line: { kind: CompensationKind; monthly: string | number }, totals: CompensationTotals): number {
  const base = line.kind === 'deduction' ? totals.grossMonthly : totals.ctcMonthly;
  return base ? Math.round((toMinor(line.monthly) / base) * 100) : 0;
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** "On the 1st of each month" or "Between the 1st and 7th of each month". */
export function payWindowLabel(from: number, to: number): string {
  return from === to ? `On the ${ordinal(from)} of each month` : `Between the ${ordinal(from)} and ${ordinal(to)} of each month`;
}

/** The breakup HR fills in on Add Employee: every switched-on component, empty, in order. */
export function blankBreakup(components: readonly CompensationComponent[]): CompensationLineInput[] {
  return components.filter((c) => c.enabled).map((c) => ({ key: c.key, label: c.label, kind: c.kind, monthly: '' }));
}

/**
 * A suggested breakup from the monthly fixed pay, by each component's rule (the company's own, see
 * COMPENSATION_CALCS): percentages of the fixed pay or of another component, amounts kept as typed, and the balancing
 * figure taking what is left of the fixed pay. One-off components without a rule keep their amount. HR can change
 * every amount afterwards.
 */
export function suggestBreakup(lines: readonly CompensationLineInput[], fixedMonthly: string, components: readonly CompensationComponent[] = DEFAULT_COMPENSATION_COMPONENTS): CompensationLineInput[] {
  const fixed = toMinor(fixedMonthly);
  if (!fixed) return [...lines];
  const out = lines.map((l) => ({ ...l }));
  const rule = new Map(components.map((c) => [c.key, c]));
  const amount = new Map<string, number>();
  for (const l of out) if ((rule.get(l.key)?.calc ?? 'amount') === 'amount') amount.set(l.key, toMinor(l.monthly));
  // Percentages, in as many passes as the chain needs (HRA waits for Basic).
  const pending = out.filter((l) => rule.get(l.key)?.calc === 'percent');
  for (let pass = 0; pending.length && pass <= components.length; pass++) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const c = rule.get(pending[i]!.key)!;
      const of = c.percentOf ?? FIXED_PAY;
      const base = of === FIXED_PAY ? fixed : amount.get(of);
      if (base === undefined) { if (!out.some((l) => l.key === of)) { amount.set(c.key, 0); pending.splice(i, 1); } continue; }
      amount.set(c.key, Math.round((base * (c.percent ?? 0)) / 100));
      pending.splice(i, 1);
    }
  }
  const balance = out.find((l) => rule.get(l.key)?.calc === 'balance');
  if (balance) {
    const others = out.filter((l) => l.kind === 'earning' && l.key !== balance.key).reduce((n, l) => n + (amount.get(l.key) ?? toMinor(l.monthly)), 0);
    amount.set(balance.key, Math.max(0, fixed - others));
  }
  for (const l of out) {
    const c = rule.get(l.key);
    if (c && c.calc && c.calc !== 'amount' && amount.has(l.key)) l.monthly = fromMinor(amount.get(l.key)!).replace(/\.00$/, '');
  }
  return out;
}

// Names of managers ---------------------------------------------------------------------------------------------------

export interface PersonOption { id: string; name: string; code: string | null; email: string | null }

/** A name compared without case, dots, extra spaces or titles (Mr, Ms, Dr). */
export function personNameKey(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\b(mr|mrs|ms|miss|dr|shri|smt)\b\.?/g, ' ').replace(/[^a-z0-9@.]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * The person a typed manager name means: an exact name, "Name (CODE)", an employee code or an email. A name two people
 * share is not decided here (ambiguous); a name nobody has is kept as typed (the person may not be in SampCrew yet).
 */
export function matchPersonByName(typed: string, people: readonly PersonOption[]): { person: PersonOption | null; ambiguous: PersonOption[] } {
  const raw = typed.trim();
  if (!raw) return { person: null, ambiguous: [] };
  const coded = /^(.*)\(([^)]+)\)\s*$/.exec(raw);
  const code = (coded?.[2] ?? raw).trim().toLowerCase();
  const byCode = people.filter((p) => p.code && p.code.toLowerCase() === code);
  if (byCode.length === 1) return { person: byCode[0]!, ambiguous: [] };
  const mail = raw.toLowerCase();
  const byMail = people.filter((p) => p.email && p.email.toLowerCase() === mail);
  if (byMail.length === 1) return { person: byMail[0]!, ambiguous: [] };
  const key = personNameKey(coded?.[1] ?? raw);
  const byName = people.filter((p) => personNameKey(p.name) === key);
  if (byName.length === 1) return { person: byName[0]!, ambiguous: [] };
  return { person: null, ambiguous: byName };
}

// Working timing ------------------------------------------------------------------------------------------------------

/** Where the person works: at the office, from home, or some days each. */
export const WORK_ARRANGEMENTS = ['office', 'remote', 'hybrid'] as const;
export type WorkArrangement = (typeof WORK_ARRANGEMENTS)[number];
export const WORK_ARRANGEMENT_LABEL: Record<WorkArrangement, string> = { office: 'Office', remote: 'Remote (work from home)', hybrid: 'Hybrid' };


/**
 * The working days and arrangement chosen for one person at hire. Left out, the person follows their location's
 * weekly offs and works at the office. Saved as work schedule entries for that person (weekly offs on the days they do
 * not work, work from home on their home days), so attendance, leave and every calendar follow it.
 */
export const hireScheduleInput = z.object({
  arrangement: z.enum(WORK_ARRANGEMENTS).default('office'),
  /** 0 Sunday to 6 Saturday. Empty: the location's weekly offs apply. */
  workingDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  /** Hybrid: the working days worked from home. */
  homeDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
}).strict()
  .refine((v) => new Set(v.workingDays).size === v.workingDays.length && new Set(v.homeDays).size === v.homeDays.length, { message: 'A day is chosen twice', path: ['workingDays'] })
  .refine((v) => v.homeDays.every((d) => !v.workingDays.length || v.workingDays.includes(d)), { message: 'Home days must be working days', path: ['homeDays'] })
  .refine((v) => v.arrangement !== 'hybrid' || v.homeDays.length > 0, { message: 'Choose the days they work from home', path: ['homeDays'] })
  .refine((v) => v.arrangement !== 'hybrid' || !v.workingDays.length || v.homeDays.length < v.workingDays.length, { message: 'A hybrid week has at least one office day', path: ['homeDays'] });
export type HireScheduleInput = z.infer<typeof hireScheduleInput>;

/**
 * The schedule entries a hire's working days make, from the joining date: weekly offs on the days they do not work,
 * special working days on the days they work that the company (or their HR Workspace) gives off every week, and work
 * from home days. `companyOff` is the weekdays the company gives off every week (3 December 2026: before, a Saturday
 * picked as a working day stayed a weekly off when the company had Saturdays off).
 */
export function scheduleEntriesFor(s: HireScheduleInput, companyOff: readonly number[] = []): { dayType: 'weekly_off' | 'working' | 'wfh'; weekdays: number[] }[] {
  const out: { dayType: 'weekly_off' | 'working' | 'wfh'; weekdays: number[] }[] = [];
  if (s.workingDays.length) {
    const off = [0, 1, 2, 3, 4, 5, 6].filter((d) => !s.workingDays.includes(d));
    if (off.length) out.push({ dayType: 'weekly_off', weekdays: off });
    const extra = [...s.workingDays].filter((d) => companyOff.includes(d)).sort();
    if (extra.length) out.push({ dayType: 'working', weekdays: extra });
  }
  const working = s.workingDays.length ? s.workingDays : companyOff.length ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !companyOff.includes(d)) : [1, 2, 3, 4, 5];
  const home = s.arrangement === 'remote' ? working : s.arrangement === 'hybrid' ? s.homeDays : [];
  if (home.length) out.push({ dayType: 'wfh', weekdays: [...home].sort() });
  return out;
}

/** Saturday and Sunday, the days the hire form offers a weekly off (WO) switch for. */
export const WEEKEND_DAYS = [6, 0] as const;

/**
 * The working days after switching the weekly off (WO) of one day on or off. `companyOff`: the weekdays the company
 * gives off every week. Returns [] when the result is the company's own week again (the person then simply follows it).
 */
export function toggleWeeklyOff(workingDays: readonly number[], day: number, off: boolean, companyOff: readonly number[]): number[] {
  const company = [0, 1, 2, 3, 4, 5, 6].filter((d) => !companyOff.includes(d));
  const base = workingDays.length ? [...workingDays] : company;
  const next = (off ? base.filter((d) => d !== day) : [...new Set([...base, day])]).sort((a, b) => a - b);
  return next.length === company.length && next.every((d, i) => d === company[i]) ? [] : next;
}

/** "Mon to Fri", "Mon, Wed, Fri". */
export function weekdaysLabel(days: readonly number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (!d.length) return 'No days';
  const run = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  return run && d.length >= 3 ? `${WEEKDAY_SHORT[d[0]!]} to ${WEEKDAY_SHORT[d[d.length - 1]!]}` : d.map((x) => WEEKDAY_SHORT[x]).join(', ');
}

/** A flexible timing: people may start any time in the window and work the full day's hours from then. */
export function timingLabel(t: { startTime: string; endTime: string; flexMinutes?: number | null }): string {
  const flex = t.flexMinutes ?? 0;
  if (!flex) return `${t.startTime} to ${t.endTime}`;
  const [h, m] = t.startTime.split(':').map(Number) as [number, number];
  const latest = h * 60 + m + flex;
  const hh = String(Math.floor(latest / 60) % 24).padStart(2, '0');
  const mm = String(latest % 60).padStart(2, '0');
  return `Flexible: start ${t.startTime} to ${hh}:${mm}, full day's hours from then`;
}

// Invitation ------------------------------------------------------------------------------------------------------------

/** Where the welcome email goes: the work email, the personal email, or a separate copy to each. */
export const INVITE_DELIVERY = ['work', 'personal', 'both'] as const;
export type InviteDelivery = (typeof INVITE_DELIVERY)[number];
export const INVITE_DELIVERY_LABEL: Record<InviteDelivery, string> = { work: 'Work email', personal: 'Personal email', both: 'Both, separately' };

export const inviteInput = z.object({ deliverTo: z.enum(INVITE_DELIVERY).default('work') }).strict();
export type InviteInput = z.infer<typeof inviteInput>;

export const bulkInviteInput = z.object({
  employeeIds: z.array(z.uuid()).min(1, 'Choose at least one person').max(500),
  deliverTo: z.enum(INVITE_DELIVERY).default('work'),
  /** Onboarding documents (library item ids) to ask each person for, unless they were already asked. */
  documentItemIds: z.array(z.uuid()).max(60).default([]),
}).strict();
export type BulkInviteInput = z.infer<typeof bulkInviteInput>;

/** The addresses an invitation goes to, or why it cannot go. */
export function inviteRecipients(deliverTo: InviteDelivery, workEmail: string | null | undefined, personalEmail: string | null | undefined): { to: { kind: 'work' | 'personal'; email: string }[]; problem: string | null } {
  const to: { kind: 'work' | 'personal'; email: string }[] = [];
  if (!workEmail) return { to, problem: 'Add a work email first: it is their sign-in name' };
  if (deliverTo === 'work' || deliverTo === 'both') to.push({ kind: 'work', email: workEmail });
  if (deliverTo === 'personal' || deliverTo === 'both') {
    if (!personalEmail) return { to: [], problem: 'Add a personal email, or send the invitation to the work email' };
    to.push({ kind: 'personal', email: personalEmail });
  }
  return { to, problem: null };
}

export const INVITATION_STATUSES = ['sending', 'sent', 'not_sent', 'failed'] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];
export const INVITATION_STATUS_LABEL: Record<InvitationStatus, string> = { sending: 'Sending', sent: 'Sent', not_sent: 'Not sent (email is not set up)', failed: 'Failed' };

export interface InvitationView {
  id: string;
  deliverTo: InviteDelivery;
  emails: { kind: 'work' | 'personal'; email: string; status: InvitationStatus; error: string | null; sentAt: string | null }[];
  username: string;
  documents: string[];
  sentBy: string | null;
  createdAt: string;
}

export interface InviteResult {
  employeeId: string;
  name: string;
  invitation: InvitationView;
  /** The temporary password, returned once so HR can hand it over when email is not set up. */
  temporaryPassword: string;
  mailReady: boolean;
}

// Welcome email ---------------------------------------------------------------------------------------------------------

export interface WelcomeEmailData {
  company: string;
  firstName: string;
  fullName: string;
  /** The sign-in name: the work email. */
  username: string;
  temporaryPassword: string;
  loginUrl: string;
  joiningDate: string | null;
  designation: string | null;
  department: string | null;
  reportingManager: string | null;
  hrManager: { name: string; email: string | null } | null;
  documents: { name: string; description: string | null; mandatory: boolean }[];
  /** Who to write to with questions. */
  supportEmail: string | null;
  /** The company colour (hex); SampCrew teal when not set. */
  accent?: string | null;
  /** This copy goes to the personal email (the sign-in name is still the work email). */
  toPersonal?: boolean;
  /**
   * How they sign in (4 December 2026): with the temporary password in this email (the welcome email), or with the
   * password they already have (an offer letter sent to someone who already uses SampCrew).
   */
  signIn?: 'temporary' | 'existing';
  /** The offer letter attached to this email as a PDF (4 December 2026, Kunal). */
  offer?: WelcomeOffer | null;
  /** The company logo, attached to the email as an inline picture with this content id. */
  logoCid?: string | null;
}

export interface WelcomeOffer {
  code: string;
  title: string;
  fileName: string;
  designation: string | null;
  joiningDate: string | null;
  /** The last day to return the signed letter (YYYY-MM-DD). */
  acceptBy: string | null;
  /** A few words from HR. */
  note: string | null;
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const longDate = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${Number(d.slice(8, 10))} ${months[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
};
const nl2br = (v: string) => esc(v).replace(/\n/g, '<br>');
const safeColor = (c: string | null | undefined) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#0f766e');

export function welcomeEmailSubject(d: Pick<WelcomeEmailData, 'company' | 'firstName' | 'offer' | 'signIn'>): string {
  if (d.offer && d.signIn === 'existing') return `${d.firstName}, your offer letter from ${d.company}`;
  if (d.offer) return `Welcome to ${d.company}, ${d.firstName}! Your offer letter and portal sign-in`;
  return `Welcome to ${d.company}, ${d.firstName}! Your employee portal is ready`;
}

/** The steps from this email to a finished onboarding, as the email and the form show them. */
export function welcomeSteps(d: Pick<WelcomeEmailData, 'documents' | 'username' | 'offer' | 'signIn'>): { title: string; body: string }[] {
  const offer = d.offer
    ? [{ title: 'Read and accept your offer letter', body: `Open the attached PDF (${d.offer.fileName}), sign the acceptance${d.offer.acceptBy ? ` and return a signed copy by ${longDate(d.offer.acceptBy)}` : ' and return a signed copy'}: upload it in My onboarding documents or reply to this email.` }]
    : [];
  const signIn = d.signIn === 'existing'
    ? [{ title: 'Sign in to the employee portal', body: `Sign in with your username ${d.username} and your own password. Forgot it? Use Forgot password on the sign-in page.` }]
    : [
      { title: 'Sign in to the employee portal', body: `Open the portal and sign in with your username ${d.username} and the temporary password in this email.` },
      { title: 'Create your own password', body: 'You are asked to choose a new password straight away. Use at least 12 characters with a mix of letters, numbers and symbols. The temporary password stops working once you do.' },
    ];
  return [
    ...offer,
    ...signIn,
    { title: 'Complete your profile', body: 'Check your personal details, address and emergency contact, and add anything missing.' },
    d.documents.length
      ? { title: 'Upload your documents', body: `Open My onboarding documents and upload the ${d.documents.length} document${d.documents.length === 1 ? '' : 's'} listed below: clear, complete and readable copies.` }
      : { title: 'Upload your documents', body: 'If HR asks you for documents, they appear in My onboarding documents with what to upload.' },
    { title: 'HR reviews and approves', body: 'HR checks each document and approves it, or tells you what to change. You get a notification either way.' },
    { title: 'Onboarding complete', body: 'Once every required document is approved, your onboarding is complete. Welcome aboard!' },
  ];
}

/** The welcome email as designed HTML (tables and inline styles, so it looks the same in Outlook and Gmail). */
export function welcomeEmailHtml(d: WelcomeEmailData): string {
  const accent = safeColor(d.accent);
  const steps = welcomeSteps(d);
  const facts = [
    ['Joining date', longDate(d.joiningDate)], ['Designation', d.designation], ['Department', d.department],
    ['Reporting manager', d.reportingManager], ['HR manager', d.hrManager ? `${d.hrManager.name}${d.hrManager.email ? ` (${d.hrManager.email})` : ''}` : null],
  ].filter(([, v]) => v) as [string, string][];
  const font = "font-family:'Segoe UI',Arial,Helvetica,sans-serif";
  const existing = d.signIn === 'existing';
  const o = d.offer;
  const offerCard = o
    ? `<tr><td style="padding:24px 32px 0">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid ${accent}40;border-left:5px solid ${accent};border-radius:12px;background:${accent}0a"><tr>
      <td valign="top" style="width:56px;padding:18px 0 18px 18px"><div style="width:42px;height:42px;line-height:42px;border-radius:10px;background:${accent};color:#ffffff;text-align:center;font-size:20px">&#128196;</div></td>
      <td style="padding:16px 18px">
        <div style="${font};font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${accent}">Your offer letter is attached</div>
        <div style="${font};font-size:16px;font-weight:700;color:#0f172a;margin-top:4px">${esc(o.title)} &middot; ${esc(o.code)}</div>
        <div style="${font};font-size:14px;line-height:1.6;color:#334155;margin-top:6px">Please find your offer letter attached as a PDF (<b>${esc(o.fileName)}</b>).${o.joiningDate ? ` Your joining date is <b>${esc(longDate(o.joiningDate))}</b>.` : ''} Read it carefully, sign the acceptance page and return a signed copy${o.acceptBy ? ` by <b>${esc(longDate(o.acceptBy))}</b>` : ''}: upload it in <b>My onboarding documents</b>${existing ? '' : ' once you have signed in'}, or reply to this email.</div>
        ${o.note ? `<div style="${font};font-size:14px;line-height:1.6;color:#0f172a;background:#ffffff;border-radius:10px;padding:12px 14px;margin-top:12px;border:1px solid #e2e8f0">&ldquo;${nl2br(o.note)}&rdquo;</div>` : ''}
      </td></tr></table>
  </td></tr>`
    : '';
  const docs = d.documents.length
    ? `<tr><td style="padding:8px 32px 4px">
        <div style="${font};font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${accent}">Documents to upload</div>
        <div style="${font};font-size:14px;line-height:1.6;color:#475569;margin:6px 0 10px">HR has asked you for these. Upload them from <b>My onboarding documents</b> in the portal.</div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border:1px solid #e2e8f0;border-radius:10px">
          ${d.documents.map((x, i) => `<tr><td style="padding:10px 14px;${i ? 'border-top:1px solid #eef2f6;' : ''}${font};font-size:14px;color:#0f172a">
            <span style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:6px;background:${accent}14;color:${accent};font-size:12px;font-weight:700;margin-right:8px">${i + 1}</span>${esc(x.name)}
            ${x.mandatory ? `<span style="${font};font-size:11px;font-weight:600;color:#b45309;background:#fef3c7;border-radius:999px;padding:2px 8px;margin-left:6px">Required</span>` : `<span style="${font};font-size:11px;color:#64748b;background:#f1f5f9;border-radius:999px;padding:2px 8px;margin-left:6px">If applicable</span>`}
            ${x.description ? `<div style="${font};font-size:12px;color:#64748b;margin:3px 0 0 28px">${esc(x.description)}</div>` : ''}
          </td></tr>`).join('')}
        </table></td></tr>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(welcomeEmailSubject(d))}</title></head>
<body style="margin:0;padding:0;background:#eef2f6">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef2f6;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(15,23,42,.08)">
  <tr><td style="background:${accent};background-image:linear-gradient(135deg,${accent} 0%,#0b3b5c 100%);padding:36px 32px 30px;color:#ffffff">
    ${d.logoCid ? `<div style="margin-bottom:14px"><span style="display:inline-block;background:#ffffff;border-radius:10px;padding:8px 12px"><img src="cid:${esc(d.logoCid)}" alt="${esc(d.company)}" height="36" style="display:block;height:36px;max-width:200px;border:0"></span></div>` : ''}
    <div style="${font};font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;opacity:.85">${esc(d.company)}</div>
    <div style="${font};font-size:28px;line-height:1.25;font-weight:700;margin-top:10px">${d.offer && existing ? `Your offer letter is here, ${esc(d.firstName)}! &#127881;` : `Welcome aboard, ${esc(d.firstName)}! &#127881;`}</div>
    <div style="${font};font-size:15px;line-height:1.6;margin-top:10px;opacity:.95">${d.offer
      ? `We are delighted to offer you the position of <b>${esc(d.offer.designation ?? d.designation ?? 'our new team member')}</b> at ${esc(d.company)}. Your offer letter is attached to this email${existing ? '' : ', and your employee portal is ready'}: everything you need to get started is below.`
      : `We are delighted to have you join the ${esc(d.company)} family. Your employee portal is ready, and this email has everything you need to get started.`}</div>
    ${d.offer ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:16px"><tr>${[['&#128196;', 'Offer letter (PDF attached)'], ...(existing ? [] : [['&#128273;', 'Sign-in and password setup']]), ...(d.documents.length ? [['&#128206;', `${d.documents.length} document${d.documents.length === 1 ? '' : 's'} to share`]] : [])].map(([i, t]) => `<td style="padding:0 8px 0 0"><span style="display:inline-block;${font};font-size:12px;font-weight:600;color:#ffffff;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:5px 11px;white-space:nowrap">${i} ${t}</span></td>`).join('')}</tr></table>` : ''}
  </td></tr>
  ${offerCard}
  ${facts.length ? `<tr><td style="padding:24px 32px 4px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border-radius:12px">
    ${facts.map(([k, v]) => `<tr><td style="padding:9px 16px;width:42%;${font};font-size:13px;color:#64748b">${esc(k)}</td><td style="padding:9px 16px;${font};font-size:14px;font-weight:600;color:#0f172a">${esc(v)}</td></tr>`).join('')}
  </table></td></tr>` : ''}
  <tr><td style="padding:22px 32px 6px">
    <div style="${font};font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${accent}">Your sign-in details</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:10px;border:2px dashed ${accent}55;border-radius:12px">
      <tr><td style="padding:14px 18px 6px;${font};font-size:13px;color:#64748b">Portal</td><td style="padding:14px 18px 6px;${font};font-size:14px;font-weight:600"><a href="${esc(d.loginUrl)}" style="color:${accent};text-decoration:none">${esc(d.loginUrl)}</a></td></tr>
      <tr><td style="padding:6px 18px ${existing ? '14px' : '6px'};${font};font-size:13px;color:#64748b">Username</td><td style="padding:6px 18px ${existing ? '14px' : '6px'};${font};font-size:15px;font-weight:700;color:#0f172a">${esc(d.username)}</td></tr>
      ${existing ? '' : `<tr><td style="padding:6px 18px 14px;${font};font-size:13px;color:#64748b">Temporary password</td><td style="padding:6px 18px 14px"><span style="font-family:Consolas,'Courier New',monospace;font-size:16px;font-weight:700;letter-spacing:.06em;color:#0f172a;background:#f1f5f9;border-radius:8px;padding:6px 10px">${esc(d.temporaryPassword)}</span></td></tr>`}
    </table>
    <div style="${font};font-size:12px;line-height:1.6;color:#64748b;margin-top:8px">${existing
      ? `Your username is your work email address. Sign in with your own password; if you forgot it, choose <b>Forgot password</b> on the sign-in page.`
      : `Your username is your work email address${d.toPersonal ? ', even though this copy was sent to your personal email' : ''}. The temporary password works once: you will create your own password when you first sign in. Never share it with anyone.`}</div>
  </td></tr>
  <tr><td align="center" style="padding:18px 32px 8px">
    <a href="${esc(d.loginUrl)}" style="display:inline-block;background:${accent};color:#ffffff;${font};font-size:15px;font-weight:700;text-decoration:none;border-radius:10px;padding:14px 34px">Sign in to your portal &rarr;</a>
  </td></tr>
  <tr><td style="padding:22px 32px 4px">
    <div style="${font};font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${accent}">Your onboarding in ${steps.length} steps</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:12px">
      ${steps.map((s, i) => `<tr><td valign="top" style="width:40px;padding:0 0 14px"><div style="width:30px;height:30px;line-height:30px;border-radius:50%;background:${i === steps.length - 1 ? '#16a34a' : accent};color:#ffffff;text-align:center;${font};font-size:14px;font-weight:700">${i === steps.length - 1 ? '&#10003;' : i + 1}</div></td>
        <td valign="top" style="padding:3px 0 14px"><div style="${font};font-size:15px;font-weight:700;color:#0f172a">${esc(s.title)}</div><div style="${font};font-size:13px;line-height:1.6;color:#475569;margin-top:2px">${esc(s.body)}</div></td></tr>`).join('')}
    </table>
  </td></tr>
  ${docs}
  <tr><td style="padding:18px 32px 8px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${accent}0f;border-radius:12px"><tr><td style="padding:16px 18px;${font};font-size:14px;line-height:1.6;color:#0f172a">
      <b>Need help?</b> ${o ? 'Questions about your offer, or anything else? ' : ''}${d.hrManager ? `Your HR manager ${esc(d.hrManager.name)} is here for you${d.hrManager.email ? ` at <a href="mailto:${esc(d.hrManager.email)}" style="color:${accent}">${esc(d.hrManager.email)}</a>` : ''}.` : d.supportEmail ? `Write to HR at <a href="mailto:${esc(d.supportEmail)}" style="color:${accent}">${esc(d.supportEmail)}</a>.` : 'Reply to your HR team and they will help you.'} Once you are signed in, you can also ask questions from Help &amp; Support in the portal.
    </td></tr></table>
  </td></tr>
  <tr><td style="padding:22px 32px 30px;${font};font-size:14px;line-height:1.6;color:#0f172a">We look forward to working with you.<br><br>Warm regards,<br><b>The ${esc(d.company)} HR team</b></td></tr>
  <tr><td style="background:#f8fafc;padding:16px 32px;${font};font-size:11px;line-height:1.6;color:#94a3b8">This email was sent to ${esc(d.fullName)} by ${esc(d.company)} through SampCrew.${o ? ' The attached offer letter is confidential and meant for you only.' : ''} If you were not expecting it, please tell HR and do not sign in.</td></tr>
</table></td></tr></table></body></html>`;
}

/** The plain-text copy of the welcome email, for mail apps that do not show HTML. */
export function welcomeEmailText(d: WelcomeEmailData): string {
  const steps = welcomeSteps(d);
  return [
    d.offer && d.signIn === 'existing' ? `Your offer letter is here, ${d.firstName}!` : `Welcome aboard, ${d.firstName}!`,
    '',
    d.offer ? `We are delighted to offer you the position of ${d.offer.designation ?? d.designation ?? 'our new team member'} at ${d.company}. Your offer letter is attached.` : `We are delighted to have you join ${d.company}. Your employee portal is ready.`,
    '',
    ...(d.joiningDate ? [`Joining date: ${longDate(d.joiningDate)}`] : []),
    ...(d.designation ? [`Designation: ${d.designation}`] : []),
    ...(d.department ? [`Department: ${d.department}`] : []),
    ...(d.reportingManager ? [`Reporting manager: ${d.reportingManager}`] : []),
    ...(d.hrManager ? [`HR manager: ${d.hrManager.name}${d.hrManager.email ? ` (${d.hrManager.email})` : ''}`] : []),
    '',
    ...(d.offer ? [
      'YOUR OFFER LETTER IS ATTACHED',
      `${d.offer.title} (${d.offer.code}), attached as ${d.offer.fileName}.`,
      `Please sign the acceptance and return a signed copy${d.offer.acceptBy ? ` by ${longDate(d.offer.acceptBy)}` : ''}: upload it in My onboarding documents or reply to this email.`,
      ...(d.offer.note ? ['', d.offer.note] : []),
      '',
    ] : []),
    'YOUR SIGN-IN DETAILS',
    `Portal: ${d.loginUrl}`,
    `Username: ${d.username} (your work email)`,
    ...(d.signIn === 'existing'
      ? ['Sign in with your own password (Forgot password on the sign-in page if you need a new one).']
      : [`Temporary password: ${d.temporaryPassword}`, 'You will create your own password when you first sign in.']),
    '',
    'YOUR ONBOARDING',
    ...steps.map((s, i) => `${i + 1}. ${s.title}: ${s.body}`),
    ...(d.documents.length ? ['', 'DOCUMENTS TO UPLOAD', ...d.documents.map((x, i) => `${i + 1}. ${x.name}${x.mandatory ? ' (required)' : ' (if applicable)'}`)] : []),
    '',
    d.hrManager ? `Questions? Your HR manager ${d.hrManager.name}${d.hrManager.email ? ` at ${d.hrManager.email}` : ''} is here for you.` : d.supportEmail ? `Questions? Write to ${d.supportEmail}.` : 'Questions? Reply to your HR team.',
    '',
    `Warm regards,`,
    `The ${d.company} HR team`,
  ].join('\n');
}

// Field management ----------------------------------------------------------------------------------------------------

/** The Workspace Permissions switch that lets an HR Workspace set up the Add Employee form (Super Workspace decides). */
export const EMPLOYEE_FORM_SWITCH = 'employees.form';
