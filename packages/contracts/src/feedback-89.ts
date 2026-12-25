import { z } from 'zod';
import { builtInFieldType, fieldSettingsShape, resolveFieldSettings, type ResolvedFieldSettings } from './field-settings';

/**
 * Issue #89 (feedback of 26 November 2026, "Issues Identified in HR Admin and Employee Roles 3"): shared rules for
 * the automatic sign-out time, the company work email domain and the Add Employee form fields.
 */

// Automatic sign-out (point 4) ---------------------------------------------------------------------------------------

/** Minutes of inactivity after which everyone is signed out; 0 is off. Only the Super Workspace changes it. */
export const SESSION_IDLE_CHOICES = [0, 15, 30, 60, 120, 240, 480, 720] as const;
export const sessionPolicyInput = z.object({
  idleMinutes: z.number().int().refine((v) => (SESSION_IDLE_CHOICES as readonly number[]).includes(v), 'Choose one of the listed times'),
});
export type SessionPolicyInput = z.infer<typeof sessionPolicyInput>;
export function idleLabel(minutes: number | null | undefined): string {
  if (!minutes) return 'Never (stay signed in)';
  if (minutes < 60) return `After ${minutes} minutes of inactivity`;
  const h = minutes / 60;
  return `After ${h} ${h === 1 ? 'hour' : 'hours'} of inactivity`;
}

// Add Employee form: work email domain and field configuration (points 15, 17, 18) --------------------------------

/** A company email domain such as acme.com or mail.acme.co.in (no @, no scheme). */
export const EMAIL_DOMAIN = /^(?=.{3,190}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
export const emailDomainOf = (email: string | null | undefined) => (email ?? '').trim().toLowerCase().split('@')[1] ?? '';

/**
 * The built-in fields of the Add Employee form that the Super Workspace configures. Issue #91: no field is compulsory
 * by default and every field can be hidden or made optional, except the first name (`locked`): a person's record
 * cannot exist without a name. When the joining date or the legal entity is hidden or left empty, the form uses
 * today and the company's first legal entity (`fallback`), so an employee can still be created.
 */
export const EMPLOYEE_FORM_FIELDS = [
  { key: 'firstName', label: 'First name', step: 'Personal details', locked: true },
  // Issue #208 (25 December 2026): optional by default, since some people have a single name; the Super Workspace can
  // still make it required in Form management.
  { key: 'lastName', label: 'Last name', step: 'Personal details' },
  { key: 'preferredName', label: 'Preferred name', step: 'Personal details' },
  { key: 'dateOfBirth', label: 'Date of birth', step: 'Personal details' },
  { key: 'gender', label: 'Gender', step: 'Personal details' },
  { key: 'phone', label: 'Personal phone number', step: 'Personal details', defaultRequired: true },
  { key: 'officePhone', label: 'Office phone number', step: 'Personal details' },
  { key: 'workEmail', label: 'Work email', step: 'Personal details', defaultRequired: true },
  { key: 'personalEmail', label: 'Personal email', step: 'Personal details', defaultRequired: true },
  { key: 'country', label: 'Country', step: 'Personal details' },
  { key: 'state', label: 'State', step: 'Personal details' },
  { key: 'city', label: 'City', step: 'Personal details' },
  // 10 December 2026 (Kunal): the PIN / postal code, checked against the country and the state.
  { key: 'postalCode', label: 'PIN / postal code', step: 'Personal details' },
  { key: 'address', label: 'Full address', step: 'Personal details' },
  // Issue #147 (4 December 2026, Kunal): off Add Employee unless Form management shows it; a person joins today and HR
  // changes the date on the profile.
  { key: 'dateOfJoining', label: 'Joining date', step: 'Employment', fallback: 'Today', defaultHidden: true },
  { key: 'legalEntityId', label: 'Legal entity', step: 'Employment', fallback: 'The first legal entity' },
  { key: 'designationId', label: 'Designation', step: 'Employment' },
  { key: 'employmentType', label: 'Employment type', step: 'Employment', fallback: 'Full time' },
  { key: 'probationMonths', label: 'Probation period', step: 'Employment', fallback: '6 months' },
  { key: 'employeeCode', label: 'Employee ID / code', step: 'Employment', fallback: 'The next ID in your series' },
  { key: 'grade', label: 'Grade', step: 'Employment' },
  { key: 'departmentId', label: 'Department', step: 'Department & reporting' },
  { key: 'locationId', label: 'Location', step: 'Department & reporting' },
  { key: 'managerEmployeeId', label: 'Reporting manager', step: 'Department & reporting' },
  { key: 'hrManager', label: 'HR manager', step: 'Department & reporting' },
  { key: 'compensation', label: 'Salary breakup', step: 'Compensation' },
] as const satisfies readonly { key: string; label: string; step: string; locked?: boolean; noHide?: boolean; fallback?: string; defaultRequired?: boolean; defaultHidden?: boolean }[];
export type EmployeeFormFieldKey = (typeof EMPLOYEE_FORM_FIELDS)[number]['key'];
export const EMPLOYEE_FORM_FIELD_KEYS = EMPLOYEE_FORM_FIELDS.map((f) => f.key) as [EmployeeFormFieldKey, ...EmployeeFormFieldKey[]];

const fieldRule = z.object({
  visible: z.boolean().default(true),
  required: z.boolean().default(false),
  /** The label HR sees instead of the built-in one; null keeps the built-in label. */
  label: z.string().trim().max(60).nullable().default(null),
  /** A line of help under the field. */
  hint: z.string().trim().max(200).nullable().default(null),
  /** The example text inside an empty field (issue #91); null keeps the built-in one. */
  placeholder: z.string().trim().max(80).nullable().default(null),
  /**
   * Full form control (1 December 2026, Kunal): the field is deleted from the form. It disappears from the form and
   * from the list of fields; values already saved are kept, and the field can be brought back from "Deleted fields".
   */
  deleted: z.boolean().default(false),
  /** The text of the field's "i" button; null keeps SampCrew's own help text. */
  info: z.string().trim().max(500).nullable().default(null),
  /** The field's place on the form (0 first); null keeps the built-in order. */
  order: z.number().int().min(0).max(999).nullable().default(null),
  // Issues #167 / #173 item 6 (16 December 2026): type, options, default, validation, extra rules and who may view
  // and edit, all optional (missing: as before).
  ...fieldSettingsShape,
});
export { fieldRule as formFieldRule };
export type FormFieldRule = z.infer<typeof fieldRule>;

export const employeeFormSettingsInput = z.object({
  /** The company's work email domains; the first one is the placeholder on Add Employee. */
  workEmailDomains: z.array(z.string().trim().toLowerCase().regex(EMAIL_DOMAIN, 'Use a domain such as acme.com, without @ or https://')).max(10).default([])
    .refine((d) => new Set(d).size === d.length, 'Each domain once'),
  /** Refuse work emails outside these domains (otherwise they are only suggested). */
  enforceWorkEmailDomain: z.boolean().default(false),
  fields: z.partialRecord(z.enum(EMPLOYEE_FORM_FIELD_KEYS), fieldRule).default({}),
}).refine((v) => !v.enforceWorkEmailDomain || v.workEmailDomains.length > 0, { message: 'Add at least one domain before requiring it', path: ['enforceWorkEmailDomain'] })
  .refine((v) => Object.entries(v.fields).every(([k, r]) => {
    const f = EMPLOYEE_FORM_FIELDS.find((x) => x.key === k) as { locked?: boolean; noHide?: boolean } | undefined;
    return !r || ((!f?.locked || (r.visible && r.required && !r.deleted)) && (!f?.noHide || (r.visible && !r.deleted)) && ((r.visible && !r.deleted) || !r.required));
  }), { message: 'SampCrew needs the first name on every employee, and a hidden or deleted field cannot be required', path: ['fields'] });
export type EmployeeFormSettingsInput = z.infer<typeof employeeFormSettingsInput>;

export interface EmployeeFormSettings extends EmployeeFormSettingsInput {
  /** Every built-in field with its rule as it applies now (defaults filled in). */
  resolved: { key: EmployeeFormFieldKey; label: string; builtInLabel: string; step: string; locked: boolean; noHide: boolean; visible: boolean; required: boolean; hint: string | null; placeholder: string | null; fallback: string | null; deleted: boolean; info: string | null; order: number; settings: ResolvedFieldSettings }[];
  updatedAt: string | null;
  updatedBy: string | null;
  canChange: boolean;
  /**
   * The Super Workspace's field rules for each place (30 November 2026): 'all' for every HR Workspace (the company
   * form with its locks), and an HR Workspace's id for one with rules of its own. Values: optional, required, hidden,
   * locked (filled by the Super Workspace only).
   */
  workspaceRules?: Record<string, Record<string, 'optional' | 'required' | 'hidden' | 'locked'>>;
}

export const DEFAULT_EMPLOYEE_FORM: EmployeeFormSettingsInput = { workEmailDomains: [], enforceWorkEmailDomain: false, fields: {} };

/** Each built-in field's rule with the defaults filled in; locked fields are always shown and required. */
export function resolveEmployeeForm(s: Pick<EmployeeFormSettingsInput, 'fields'>, opts: { defaults?: boolean } = {}): EmployeeFormSettings['resolved'] {
  const defaults = opts.defaults ?? true;
  return sortByOrder(EMPLOYEE_FORM_FIELDS.map((f, i) => {
    const locked = 'locked' in f && f.locked === true;
    const noHide = 'noHide' in f && f.noHide === true;
    const r = s.fields[f.key];
    const deleted = !locked && !noHide && r?.deleted === true;
    const hiddenByDefault = 'defaultHidden' in f && f.defaultHidden === true;
    const visible = locked || noHide || (!deleted && (r?.visible ?? !hiddenByDefault));
    const fallback = 'fallback' in f ? f.fallback : null;
    // Since 1 December 2026 the Add Employee form asks for the personal phone and both emails by default (Kunal's spec;
    // the last name too until issue #208); the Super Workspace can still make them optional. Imports and recruitment hires do not apply
    // these defaults (defaults: false): only rules the Super Workspace saved.
    const byDefault = defaults && 'defaultRequired' in f && f.defaultRequired === true;
    return {
      key: f.key, builtInLabel: f.label, label: r?.label || f.label, step: f.step, locked, noHide, visible, required: locked || (visible && (r?.required ?? byDefault)),
      hint: r?.hint ?? null, placeholder: r?.placeholder ?? null, fallback, deleted, info: r?.info ?? null, order: r?.order ?? i,
      settings: resolveFieldSettings(f.key, r, builtInFieldType(f.key)),
    };
  }));
}

/** Fields in the order the Super Workspace chose (stable: equal places keep the built-in order). */
export function sortByOrder<T extends { order: number }>(list: T[]): T[] {
  return list.map((x, i) => ({ x, i })).sort((a, b) => a.x.order - b.x.order || a.i - b.i).map(({ x }) => x);
}

/** Why this work email is not accepted, or null. */
export function workEmailDomainError(email: string | null | undefined, s: Pick<EmployeeFormSettingsInput, 'workEmailDomains' | 'enforceWorkEmailDomain'>): string | null {
  if (!email || !s.enforceWorkEmailDomain || !s.workEmailDomains.length) return null;
  const d = emailDomainOf(email);
  return s.workEmailDomains.includes(d) ? null : `Use a company address ending in ${s.workEmailDomains.map((x) => `@${x}`).join(' or ')}`;
}

/** The required fields left empty, by key, with the message to show. */
export function missingEmployeeFields(values: Record<string, unknown>, s: Pick<EmployeeFormSettingsInput, 'fields'>, opts: { designationTyped?: boolean; defaults?: boolean } = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of resolveEmployeeForm(s, { defaults: opts.defaults })) {
    if (!f.required || f.locked) continue;
    const v = values[f.key];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) out[f.key] = `${f.label} is required`;
  }
  if (opts.designationTyped) delete out.designationId;
  return out;
}

// Leave by employment status and comp-off (leave items 2 and 5) ----------------------------------------------------

const leaveDays = z.union([z.number(), z.string()]).transform((v) => String(v).trim()).pipe(z.string().regex(/^\d{1,3}(\.5|\.0|\.00|\.50)?$/, 'Use whole or half days, such as 12 or 7.5'));

/**
 * A leave type's rule by employment status: whether people on probation get it, and the days credited automatically
 * on the day they become permanent (confirmed), optionally for the rest of the year only (prorated by month).
 */
export const leaveStatusRuleInput = z.object({
  probation: z.enum(['no_leave', 'allowed']),
  onConfirmationDays: leaveDays.nullable().default(null),
  prorate: z.boolean().default(false),
  /**
   * Carry forward (3 December 2026): the share of last year's unused quantity moved to the new year (0 or null: off),
   * at most carryForwardMaxDays (null: no cap), and whether people still on probation get it. Left out: unchanged.
   */
  carryForwardPercent: z.number().int().min(0).max(100).nullable().optional(),
  carryForwardMaxDays: leaveDays.nullable().optional(),
  carryForwardProbation: z.enum(['include', 'exclude']).optional(),
}).strict();
export type LeaveStatusRuleInput = z.infer<typeof leaveStatusRuleInput>;

/** The days credited on confirmation: all of them, or the months left in the year counting the confirmation month. */
export function confirmationCredit(days: string, confirmedOn: string, prorate: boolean): string {
  const total = Number(days);
  if (!prorate) return total.toFixed(2);
  const month = Number(confirmedOn.slice(5, 7));
  const share = (total * (13 - month)) / 12;
  return (Math.round(share * 2) / 2).toFixed(2); // to the nearest half day
}

/** An employee asks for compensatory off for working on a weekly off or a holiday. */
export const compOffRequestInput = z.object({
  workDate: z.iso.date(),
  days: z.enum(['1', '0.5']).default('1'),
  reason: z.string().trim().min(5, 'Say what you worked on, in at least 5 characters').max(500),
}).strict();
export type CompOffRequestInput = z.infer<typeof compOffRequestInput>;
export const compOffDecisionInput = z.object({ decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional() })
  .refine((v) => v.decision === 'approve' || (v.comment ?? '').length >= 3, { message: 'Give the reason for rejecting', path: ['comment'] });
/** How far back comp-off can be asked for. */
export const COMP_OFF_WINDOW_DAYS = 60;

/**
 * A day the person worked on a weekly off or a holiday and has not asked comp-off for yet (3 December 2026): the
 * dashboard offers to apply for it. Found from the attendance record of the day (an actual check-in), never guessed.
 */
export interface CompOffEligibleDay {
  workDate: string;
  dayKind: 'weekly_off' | 'holiday';
  /** The holiday's name, or the weekday ("Sunday") for a weekly off. */
  label: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  /** A full day of work gives a full comp-off day; less than that, half a day. */
  suggestedDays: '1' | '0.5';
}

/** The comp-off a day of work on a day off is worth: a full day for a full day's hours, else half a day. */
export function compOffSuggestion(workedMinutes: number, fullDayMinutes = 480): '1' | '0.5' {
  return workedMinutes >= fullDayMinutes ? '1' : '0.5';
}
