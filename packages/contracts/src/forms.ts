import { z } from 'zod';
import { CUSTOM_FIELD_ENTITY_LABEL, type CustomFieldDefinition, type CustomFieldEntity } from './custom-fields';
import { EMPLOYEE_FORM_FIELDS, formFieldRule, sortByOrder, type FormFieldRule } from './feedback-89';
import { REQUEST_FORM_PROFILES, type RequestFormKey } from './request-forms';
import { EXTRA_KEY } from './form-extras';
import { builtInFieldType, fieldPermissions, fieldExtraRules, fieldValidation, fieldValueProblem, resolveFieldSettings, settingsProblem, type FieldType, type ResolvedFieldSettings } from './field-settings';

/**
 * Form management (issue #91, rebuilt 1 December 2026 for full control): one place to set up every form in SampCrew.
 *
 * Every field of every form can be renamed, hidden, deleted (and brought back), moved up or down, made required or
 * optional, and given its own help line, placeholder and "i" text. New fields can be added to every form. The only
 * fields that cannot be hidden or deleted are the few SampCrew itself needs to work (`core`): each one says why on
 * the page, and can still be renamed, moved and explained.
 *
 * The Super Workspace manages forms, and hands Form management to any HR Workspace with the "Manage Form management"
 * switch (FORMS_SWITCH). HR Workspaces and Employee Workspaces fill the forms in exactly as set up here.
 *
 * The Add Employee form keeps its own stored settings (with the work email domains); every other form is stored as
 * `form:<key>` in form_settings. Added fields are the custom_fields of the form's record type where it has one
 * (`entity`), otherwise the form's own `extras` with their values in form_values.
 */

/** The Workspace Permissions switch that hands Form management (every form) to an HR Workspace. */
export const FORMS_SWITCH = 'settings.forms';

export const FORM_KEYS = [
  'add_employee', 'employee_profile', 'employee_employment', 'asset', 'bgv_case', 'candidate', 'client',
  'leave_request', 'request_wfh', 'request_leave_pl', 'request_leave_cl', 'request_leave_sl', 'request_leave_half_day', 'request_leave_other',
  'request_early_leave', 'request_late_coming', 'request_attendance_regularization', 'request_comp_off', 'request_on_duty', 'request_shift_change', 'request_other',
  'expense_claim', 'helpdesk_case', 'goal',
] as const;
export type FormKey = (typeof FORM_KEYS)[number];

/** Who fills a form in. */
export type FormLevel = 'super' | 'hr' | 'employee';
export const FORM_LEVEL_LABEL: Record<FormLevel, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };

/** The groups of the form list. */
export const FORM_AREAS = ['people', 'requests', 'leave', 'assets', 'recruitment', 'performance', 'helpdesk', 'expenses'] as const;
export type FormArea = (typeof FORM_AREAS)[number];
export const FORM_AREA_LABEL: Record<FormArea, string> = {
  people: 'Employees', requests: 'Requests', leave: 'Leave', assets: 'Assets and verification', recruitment: 'Recruitment and staffing',
  performance: 'Performance', helpdesk: 'Helpdesk', expenses: 'Expenses',
};

export interface BuiltInFormField {
  key: string;
  label: string;
  /** The group the field sits in on the form (a wizard step or a card). */
  section: string;
  /**
   * SampCrew needs this field to work, in plain words. It stays on the form and required, but can be renamed, moved
   * and explained. Kept to the very few fields without which the record cannot exist.
   */
  core?: string;
  /** What the form uses when the field is hidden, deleted or left empty. */
  fallback?: string;
  /** Required until the Super Workspace says otherwise. */
  defaultRequired?: boolean;
  /** The built-in example text, shown on Form management. */
  placeholder?: string;
}

export interface FormDefinition {
  key: FormKey;
  label: string;
  /** Where people meet this form, in plain words. */
  where: string;
  /** Who fills it in. */
  usedBy: string;
  levels: readonly FormLevel[];
  area: FormArea;
  /** The record type whose custom fields are this form's added fields; without one, the form's own extras. */
  entity?: CustomFieldEntity;
  builtIn: readonly BuiltInFormField[];
}

const FIRST_NAME_CORE = 'SampCrew shows this name everywhere: lists, approvals, payslips and emails. A person cannot be added without it.';

/** The built-in fields of an employee's profile (HR's Edit details and the person's own profile). */
export const EMPLOYEE_PROFILE_FIELDS = [
  { key: 'firstName', label: 'First name', section: 'Personal details', core: FIRST_NAME_CORE },
  { key: 'lastName', label: 'Last name', section: 'Personal details' },
  { key: 'preferredName', label: 'Preferred name', section: 'Personal details' },
  { key: 'workEmail', label: 'Work email', section: 'Personal details' },
  { key: 'personalEmail', label: 'Personal email', section: 'Personal details' },
  { key: 'phone', label: 'Phone', section: 'Personal details' },
  { key: 'dateOfBirth', label: 'Date of birth', section: 'Personal details' },
  { key: 'gender', label: 'Gender', section: 'Personal details' },
  // Job and reporting, changed by HR and the Super Workspace straight from the profile (1 December 2026).
  { key: 'designationId', label: 'Designation', section: 'Job and reporting' },
  { key: 'departmentId', label: 'Department', section: 'Job and reporting' },
  { key: 'managerEmployeeId', label: 'Reporting manager', section: 'Job and reporting' },
  { key: 'hrManagerEmployeeId', label: 'HR manager', section: 'Job and reporting' },
  { key: 'locationId', label: 'Office location', section: 'Job and reporting' },
  { key: 'employmentType', label: 'Employment type', section: 'Job and reporting' },
  { key: 'grade', label: 'Grade', section: 'Job and reporting' },
  { key: 'officePhone', label: 'Office phone', section: 'Job and reporting' },
] as const satisfies readonly BuiltInFormField[];

/**
 * Edit employment details (issue #161, 10 December 2026): the Edit button on the Employment section of an employee
 * page, in the Super Workspace and HR Workspaces. Every field here is one the dialog shows and saves; a field turned
 * off (hidden or deleted) is not offered for editing, and the API refuses it. Placement fields (designation,
 * department, reports to, office, company) are saved as a job change from today, so the job history stays right;
 * the rest are corrected in place. The reason is always asked, for the audit trail.
 */
export const EMPLOYMENT_EDIT_FIELDS = [
  { key: 'designationId', label: 'Designation', section: 'Job and reporting' },
  { key: 'departmentId', label: 'Department', section: 'Job and reporting' },
  { key: 'managerEmployeeId', label: 'Reports to', section: 'Job and reporting' },
  { key: 'hrManagerEmployeeId', label: 'HR manager', section: 'Job and reporting' },
  { key: 'locationId', label: 'Office location', section: 'Job and reporting' },
  { key: 'legalEntityId', label: 'Company (legal entity)', section: 'Job and reporting', fallback: 'Shown only when there is more than one' },
  { key: 'employmentType', label: 'Employment type', section: 'Employment' },
  { key: 'grade', label: 'Grade', section: 'Employment' },
  { key: 'employeeCode', label: 'Employee ID', section: 'Employment' },
  { key: 'dateOfJoining', label: 'Date of joining', section: 'Employment' },
  // No "Probation ends" (Kunal, 10 December 2026): the person is on probation until Confirmed on, then permanent.
  { key: 'confirmationDate', label: 'Confirmed on', section: 'Employment' },
  { key: 'reason', label: 'Reason', section: 'Reason', core: 'The audit trail keeps why employment details changed, so a change cannot be saved without it.' },
] as const satisfies readonly BuiltInFormField[];
/** The keys of Edit employment details, in the API's field names. */
export type EmploymentEditField = (typeof EMPLOYMENT_EDIT_FIELDS)[number]['key'];

/** The built-in fields of a leave request besides the leave type and dates, which are the request itself. */
export const LEAVE_REQUEST_FIELDS = [
  { key: 'reason', label: 'Reason', section: 'Request' },
] as const satisfies readonly BuiltInFormField[];

/** The request types that have a form of their own, with the form key. */
export const REQUEST_FORM_OF: Partial<Record<RequestFormKey, FormKey>> = {
  wfh: 'request_wfh', leave_pl: 'request_leave_pl', leave_cl: 'request_leave_cl', leave_sl: 'request_leave_sl', leave_half_day: 'request_leave_half_day',
  leave_other: 'request_leave_other', early_leave: 'request_early_leave', late_coming: 'request_late_coming',
  attendance_regularization: 'request_attendance_regularization', comp_off: 'request_comp_off', on_duty: 'request_on_duty', shift_change: 'request_shift_change', other: 'request_other',
};

/** What makes some request fields part of the request itself. */
const REQUEST_CORE: Record<string, string> = {
  half: 'SampCrew works out the half day from it, so a half-day leave cannot be sent without it.',
  correction: 'It tells SampCrew which check-in or check-out to fix when the request is approved.',
  extraHours: 'The comp-off is worked out from the extra hours, so the request cannot be sent without them.',
};

/** A request type's form fields: the reason (asked on every request), then the type's own fields. */
function requestFields(key: RequestFormKey): BuiltInFormField[] {
  const profile = REQUEST_FORM_PROFILES[key];
  const own: BuiltInFormField[] = profile.fields.map((f) => ({
    key: f.key, label: f.label, section: 'Request details',
    ...(REQUEST_CORE[f.key] ? { core: REQUEST_CORE[f.key] } : {}),
    ...(f.required && !REQUEST_CORE[f.key] ? { defaultRequired: true } : {}),
    ...(f.placeholder ? { placeholder: f.placeholder } : {}),
  }));
  const reason: BuiltInFormField = { key: 'reason', label: key === 'wfh' ? 'Reason for WFH' : 'Reason', section: 'Request details', defaultRequired: true, fallback: 'No reason given' };
  return [reason, ...own];
}

const requestForm = (rk: RequestFormKey, area: FormArea): FormDefinition => ({
  key: REQUEST_FORM_OF[rk]!, label: REQUEST_FORM_PROFILES[rk].title, area, levels: ['employee', 'hr'], usedBy: 'Employee Workspace and HR Workspace (for themselves)',
  where: `Requests > New request. ${REQUEST_FORM_PROFILES[rk].intro} The dates, approvers and CC are always asked.`,
  builtIn: requestFields(rk),
});

export const FORMS: readonly FormDefinition[] = [
  {
    key: 'add_employee', label: 'Add Employee', entity: 'employee', area: 'people', levels: ['super', 'hr'], usedBy: 'HR Workspace and Super Workspace',
    where: 'The Add Employee form, and employee imports for the work email rule.',
    builtIn: EMPLOYEE_FORM_FIELDS.map((f) => ({
      key: f.key, label: f.label, section: f.step,
      ...('locked' in f && f.locked ? { core: FIRST_NAME_CORE } : {}),
      ...('fallback' in f ? { fallback: f.fallback } : {}),
      ...('defaultRequired' in f && f.defaultRequired ? { defaultRequired: true } : {}),
    })),
  },
  {
    key: 'employee_profile', label: 'Employee profile', entity: 'employee', area: 'people', levels: ['hr', 'employee'], usedBy: 'HR Workspace, and the person on their own profile',
    where: 'Edit details on an employee page, the full profile and My profile. Custom employee fields show on Add Employee too.',
    builtIn: EMPLOYEE_PROFILE_FIELDS,
  },
  {
    key: 'employee_employment', label: 'Edit employment details', area: 'people', levels: ['super', 'hr'], usedBy: 'Super Workspace and HR Workspace',
    where: 'Edit on the Employment section of an employee page. A field turned off here cannot be changed there. Fields added here are kept with each person.',
    builtIn: EMPLOYMENT_EDIT_FIELDS,
  },
  requestForm('wfh', 'requests'),
  requestForm('early_leave', 'requests'),
  requestForm('late_coming', 'requests'),
  requestForm('attendance_regularization', 'requests'),
  requestForm('comp_off', 'requests'),
  requestForm('on_duty', 'requests'),
  requestForm('shift_change', 'requests'),
  requestForm('other', 'requests'),
  requestForm('leave_pl', 'leave'),
  requestForm('leave_cl', 'leave'),
  requestForm('leave_sl', 'leave'),
  requestForm('leave_half_day', 'leave'),
  requestForm('leave_other', 'leave'),
  {
    key: 'leave_request', label: 'Leave request (Leave page)', entity: 'leave_request', area: 'leave', levels: ['employee', 'hr'], usedBy: 'Employee Workspace, and HR applying for someone',
    where: 'Apply for leave and Change leave request on the Leave page. The leave type and dates are always asked.',
    builtIn: LEAVE_REQUEST_FIELDS,
  },
  {
    key: 'asset', label: 'Asset', entity: 'asset', area: 'assets', levels: ['hr', 'super'], usedBy: 'HR Workspace', where: 'Assets > Add asset and Edit asset.',
    builtIn: [
      { key: 'name', label: 'Asset name', section: 'Asset', core: 'Assets are found, assigned and returned by their name.' },
      { key: 'categoryId', label: 'Category', section: 'Asset', core: 'The category decides the asset ID series and where the asset is listed.' },
      { key: 'assetCode', label: 'Asset ID', section: 'Asset', fallback: 'The next ID in the category series' },
      { key: 'serialNumber', label: 'Serial number', section: 'Asset' },
      { key: 'brand', label: 'Brand', section: 'Asset' },
      { key: 'model', label: 'Model', section: 'Asset' },
      { key: 'purchaseDate', label: 'Purchase date', section: 'Purchase' },
      { key: 'purchasePrice', label: 'Purchase price', section: 'Purchase' },
      { key: 'vendor', label: 'Vendor', section: 'Purchase' },
      { key: 'warrantyExpiry', label: 'Warranty until', section: 'Purchase' },
      { key: 'condition', label: 'Condition', section: 'Asset', fallback: 'New' },
      { key: 'location', label: 'Location', section: 'Asset' },
      { key: 'description', label: 'Description', section: 'Notes' },
      { key: 'remarks', label: 'Remarks', section: 'Notes' },
    ],
  },
  { key: 'bgv_case', label: CUSTOM_FIELD_ENTITY_LABEL.bgv_case, entity: 'bgv_case', area: 'assets', levels: ['hr'], usedBy: 'HR Workspace and verification agencies', where: 'Each background verification case.', builtIn: [] },
  { key: 'candidate', label: CUSTOM_FIELD_ENTITY_LABEL.candidate, entity: 'candidate', area: 'recruitment', levels: ['hr'], usedBy: 'HR Workspace (recruiters)', where: 'Each candidate in Recruitment and the Candidate CRM.', builtIn: [] },
  { key: 'client', label: CUSTOM_FIELD_ENTITY_LABEL.client, entity: 'client', area: 'recruitment', levels: ['hr'], usedBy: 'HR Workspace (staffing)', where: 'Each client on Staffing bids.', builtIn: [] },
  {
    key: 'expense_claim', label: 'Expense claim', area: 'expenses', levels: ['employee', 'hr'], usedBy: 'Employee Workspace and HR Workspace', where: 'Expenses > New claim.',
    builtIn: [
      { key: 'categoryId', label: 'Category', section: 'Claim', core: 'The category sets the claim limit, whether a receipt is needed and who approves it.' },
      { key: 'spentOn', label: 'Date spent', section: 'Claim', core: 'Claims are checked against the payroll month of this date.' },
      { key: 'amount', label: 'Amount', section: 'Claim', core: 'The amount is what is paid back.' },
      { key: 'description', label: 'What was it for', section: 'Claim', defaultRequired: true, placeholder: 'Cab to the client site', fallback: 'The category name' },
      { key: 'receipt', label: 'Receipt', section: 'Claim' },
    ],
  },
  {
    key: 'helpdesk_case', label: 'Helpdesk question', area: 'helpdesk', levels: ['employee', 'hr'], usedBy: 'Employee Workspace, and HR logging a question for someone',
    where: 'Helpdesk > Ask HR, and Log a case in the HR queue.',
    builtIn: [
      { key: 'categoryId', label: 'What is it about?', section: 'Question', core: 'The category decides who handles the question and how fast.' },
      { key: 'subject', label: 'Subject', section: 'Question', core: 'The subject is how the question is listed and found.' },
      { key: 'description', label: 'Your question', section: 'Question', defaultRequired: true, fallback: 'The subject' },
      { key: 'priority', label: 'How urgent is it?', section: 'Question', fallback: 'Normal' },
    ],
  },
  {
    key: 'goal', label: 'Goal', area: 'performance', levels: ['employee', 'hr'], usedBy: 'Employee Workspace, and managers and HR setting goals for people', where: 'Goals > New goal and Edit goal.',
    builtIn: [
      { key: 'title', label: 'Goal', section: 'Goal', core: 'The goal itself: what is tracked and reviewed.' },
      { key: 'description', label: 'Why it matters', section: 'Goal' },
      { key: 'periodStart', label: 'From', section: 'Period', core: 'Progress and reviews are counted over the goal\'s period.' },
      { key: 'periodEnd', label: 'To', section: 'Period', core: 'Progress and reviews are counted over the goal\'s period.' },
      { key: 'weight', label: 'Weight (%)', section: 'Goal', fallback: 'Goals count equally' },
      { key: 'parentGoalId', label: 'Supports', section: 'Goal' },
    ],
  },
];

export const formDefinition = (key: string): FormDefinition | undefined => FORMS.find((f) => f.key === key);

/** Which form a record type's custom fields are managed under (employee fields: the Employee profile form). */
export const FORM_OF_ENTITY: Record<CustomFieldEntity, FormKey> = {
  employee: 'employee_profile', asset: 'asset', bgv_case: 'bgv_case', candidate: 'candidate', leave_request: 'leave_request', client: 'client',
};

// Added fields of forms without a record type of their own ("extras") ----------------------------------------------

export const EXTRA_FIELD_TYPES = ['short_text', 'long_text', 'number', 'date', 'dropdown', 'yes_no', 'email', 'phone', 'url'] as const;
export type ExtraFieldType = (typeof EXTRA_FIELD_TYPES)[number];
export const EXTRA_FIELD_TYPE_LABEL: Record<ExtraFieldType, string> = {
  short_text: 'Short text', long_text: 'Long text', number: 'Number', date: 'Date', dropdown: 'Dropdown', yes_no: 'Yes / No', email: 'Email', phone: 'Phone number', url: 'Web link',
};

export { EXTRA_KEY, formExtrasInput, type FormExtrasInput } from './form-extras';

/** A field the Super Workspace added to a form that has no record type of its own (requests, expenses, helpdesk, goals). */
export const extraFieldInput = z.object({
  key: z.string().regex(EXTRA_KEY, 'Keys start with x_ and use lower case letters, digits and _'),
  label: z.string().trim().min(1, 'Give the field a name').max(60),
  type: z.enum(EXTRA_FIELD_TYPES),
  /** Dropdown choices. */
  options: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  required: z.boolean().default(false),
  visible: z.boolean().default(true),
  deleted: z.boolean().default(false),
  hint: z.string().trim().max(200).nullable().default(null),
  info: z.string().trim().max(500).nullable().default(null),
  placeholder: z.string().trim().max(80).nullable().default(null),
  // Issues #167 / #173 item 6: default, validation, extra rules and permissions (optional; missing: as before).
  defaultValue: z.string().max(500).nullable().optional(),
  validation: fieldValidation.optional(),
  rules: fieldExtraRules.optional(),
  permissions: fieldPermissions.optional(),
}).strict().refine((f) => f.type !== 'dropdown' || f.options.length > 0, { message: 'Add at least one choice to a dropdown', path: ['options'] })
  .refine((f) => !f.options.length || new Set(f.options.map((o) => o.toLowerCase())).size === f.options.length, { message: 'Each choice once', path: ['options'] });
export type ExtraField = z.infer<typeof extraFieldInput>;

/** A field key made from its name, unique on the form. */
export function extraKeyFor(label: string, taken: readonly string[]): string {
  const base = `x_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'field'}`;
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base}_${i}`;
  return key;
}

/** The rules of a form other than Add Employee (which has its own settings, with the work email domains). */
export const formSettingsInput = z.object({
  /**
   * Built-in field rules by key. Keys starting with cf_ carry the "i" text of a custom field (cf_<custom field key>),
   * since custom fields keep their other settings on the field itself.
   */
  fields: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,48}$/), formFieldRule).default({}),
  /** Fields added to a form without a record type of its own, in their order on the form. */
  extras: z.array(extraFieldInput).max(40).default([])
    .refine((x) => new Set(x.map((f) => f.key)).size === x.length, 'Each added field needs its own key'),
}).strict();
export type FormSettingsInput = z.infer<typeof formSettingsInput>;

export interface ResolvedFormField {
  key: string;
  builtInLabel: string;
  label: string;
  section: string;
  /** Why SampCrew needs the field, for the few it cannot do without; null for every other field. */
  core: string | null;
  /** Same as core !== null (kept for older screens). */
  locked: boolean;
  visible: boolean;
  /** Deleted from the form (kept in "Deleted fields", can be brought back). */
  deleted: boolean;
  required: boolean;
  hint: string | null;
  /** The text of the field's "i" button set in Form management; null: SampCrew's own help. */
  info: string | null;
  placeholder: string | null;
  /** The built-in example text. */
  builtInPlaceholder: string | null;
  fallback: string | null;
  /** The field's place on the form. */
  order: number;
  /** Type, options, default, validation, extra rules, permissions and fixed key (issues #167, #173), defaults filled in. */
  settings: ResolvedFieldSettings;
}

/** Each built-in field's rule with defaults filled in, in the chosen order. Unknown keys are dropped. */
export function resolveForm(def: Pick<FormDefinition, 'builtIn'>, fields: Record<string, Partial<FormFieldRule> | undefined>, opts: { defaults?: boolean } = {}): ResolvedFormField[] {
  const defaults = opts.defaults ?? true;
  return sortByOrder(def.builtIn.map((f, i) => {
    const r = fields[f.key];
    const core = f.core ?? null;
    const deleted = !core && r?.deleted === true;
    const visible = !!core || (!deleted && (r?.visible ?? true));
    return {
      key: f.key, builtInLabel: f.label, label: r?.label || f.label, section: f.section, core, locked: !!core, visible, deleted,
      required: !!core || (visible && (r?.required ?? (defaults && f.defaultRequired === true))), hint: r?.hint ?? null, info: r?.info ?? null,
      placeholder: r?.placeholder ?? null, builtInPlaceholder: f.placeholder ?? null, fallback: f.fallback ?? null, order: r?.order ?? i,
      settings: resolveFieldSettings(f.key, r as never, builtInFieldType(f.key)),
    };
  }));
}

/** Why these rules cannot be saved for this form, or null. */
export function formRulesError(def: Pick<FormDefinition, 'builtIn'>, fields: Record<string, FormFieldRule | undefined>): string | null {
  for (const [k, r] of Object.entries(fields)) {
    if (k.startsWith('cf_')) continue;
    const f = def.builtIn.find((x) => x.key === k);
    if (!f) return `This form has no field ${k}`;
    if (!r) continue;
    if (f.core && (!r.visible || r.deleted || !r.required)) return `${f.label} stays on the form: ${f.core}`;
    if ((!r.visible || r.deleted) && r.required) return `${r.label || f.label} cannot be hidden or deleted and required`;
    const settings = settingsProblem(k, r, r.label || f.label, { locked: !!f.core, builtInType: builtInFieldType(k) });
    if (settings) return settings;
  }
  return null;
}

/** Why the settings of a form's added fields cannot be saved, or null. */
export function extrasSettingsError(extras: readonly ExtraField[]): string | null {
  for (const f of extras) {
    const p = settingsProblem(f.key, { validation: f.validation, rules: f.rules, permissions: f.permissions, defaultValue: f.defaultValue, type: EXTRA_TO_FIELD_TYPE[f.type], options: f.type === 'dropdown' ? { choices: f.options } : undefined }, f.label);
    if (p) return p;
  }
  return null;
}

/** The fields of a form left empty that its rules require, by key. */
export function missingFormFields(resolved: ResolvedFormField[], values: Record<string, unknown>, only?: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of resolved) {
    if (!f.required || (only && !only.includes(f.key))) continue;
    const v = values[f.key];
    if (isEmptyValue(v)) out[f.key] = `${f.label} is required`;
  }
  return out;
}

export const isEmptyValue = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);

/** The added fields that show on a form now, in order. */
export const liveExtras = (extras: readonly ExtraField[]) => extras.filter((f) => !f.deleted && f.visible);

/** Checks the values typed into a form's added fields: required ones filled in, each value of the right kind. */
export function extraValuesProblems(extras: readonly ExtraField[], values: Record<string, unknown> | null | undefined): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  const v = values ?? {};
  for (const f of liveExtras(extras)) {
    const x = v[f.key];
    if (isEmptyValue(x)) {
      if (f.required) out.push({ path: `formExtras.${f.key}`, message: `${f.label} is required` });
      continue;
    }
    const s = String(x).trim();
    if (f.type === 'number' && !Number.isFinite(Number(s))) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: enter a number` });
    else if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: choose a date` });
    else if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: enter an email address` });
    else if (f.type === 'url' && !/^https?:\/\/\S+$/i.test(s)) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: enter a link starting with https://` });
    else if (f.type === 'dropdown' && !f.options.includes(s)) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: choose one of the listed values` });
    else if (f.type === 'yes_no' && !['yes', 'no'].includes(s)) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: choose Yes or No` });
    else if (s.length > 2000) out.push({ path: `formExtras.${f.key}`, message: `${f.label}: at most 2000 characters` });
    else {
      const p = fieldValueProblem(extraSettings(f), s, f.label);
      if (p) out.push({ path: `formExtras.${f.key}`, message: p });
    }
  }
  return out;
}


const EXTRA_TO_FIELD_TYPE: Record<ExtraFieldType, FieldType> = { short_text: 'text', long_text: 'textarea', number: 'number', date: 'date', dropdown: 'dropdown', yes_no: 'checkbox', email: 'email', phone: 'phone', url: 'text' };

/** An added field's settings in the same shape as a built-in field's (its kind of answer is its type). */
export function extraSettings(f: ExtraField): ResolvedFieldSettings {
  return resolveFieldSettings(f.key, { type: EXTRA_TO_FIELD_TYPE[f.type], options: f.type === 'dropdown' ? { choices: f.options } : undefined, defaultValue: f.defaultValue, validation: f.validation, rules: f.rules, permissions: f.permissions });
}

/** A stored added-field value as people read it on the record. */
export function extraValueLabel(f: Pick<ExtraField, 'type'>, v: unknown): string {
  if (isEmptyValue(v)) return '';
  if (f.type === 'yes_no') return v === 'yes' || v === true ? 'Yes' : 'No';
  return String(v);
}

/** A form as the Form management page and the forms themselves read it. */
export interface FormView {
  form: FormDefinition;
  resolved: ResolvedFormField[];
  /** The custom fields of the form's record type (archived ones only for those who manage forms). */
  customFields: (CustomFieldDefinition & { valueCount?: number; info?: string | null })[];
  /** Forms without a record type: the fields added to the form (deleted ones only for those who manage forms). */
  extras: ExtraField[];
  /** Add Employee only: the company's work email domains and whether they are enforced. */
  workEmailDomains?: string[];
  enforceWorkEmailDomain?: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  /** The Super Workspace, or an HR Workspace it handed Form management to. */
  canChange: boolean;
  /** The level of the person reading the form, for the fields' view and edit permissions (issue #173). */
  viewerLevel?: 'super' | 'hr' | 'employee';
}

export interface FormSummary {
  key: FormKey;
  label: string;
  where: string;
  usedBy: string;
  area: FormArea;
  levels: readonly FormLevel[];
  builtInFields: number;
  hiddenFields: number;
  deletedFields: number;
  requiredFields: number;
  customFields: number;
  updatedAt: string | null;
}

/** The HR Workspaces and whether each one manages forms (the Super Workspace hands Form management over). */
export interface FormManagersView {
  canChange: boolean;
  workspaces: { id: string; name: string; on: boolean }[];
}

export const formManagerInput = z.object({ groupId: z.string().min(1).max(64), on: z.boolean() }).strict();
