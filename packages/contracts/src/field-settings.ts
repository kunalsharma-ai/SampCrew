import { z } from 'zod';

/**
 * Field settings for every field of every form in Form management (issues #167 and #173 item 6, 16 December 2026):
 * a field type with its options, a default value, validation (pattern, message, lengths), extra rules (unique, trim,
 * lock after first save), who may view and edit it (Employee Workspace, HR Workspace), and a fixed field key.
 *
 * Add-on only: every property is optional and missing means "as before" (text, no default, no validation, no rules,
 * everyone may view and edit), so forms saved earlier work unchanged without a data migration. Each form keeps its own
 * settings (Kunal, 16 December 2026: the same field on two forms is set up on each form).
 */

export const FIELD_TYPES = ['text', 'textarea', 'number', 'email', 'phone', 'date', 'dropdown', 'checkbox'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: 'Single line text', textarea: 'Multi-line text', number: 'Number', email: 'Email', phone: 'Phone', date: 'Date', dropdown: 'Dropdown', checkbox: 'Checkbox',
};
/** The short badge shown next to a field's name. */
export const FIELD_TYPE_BADGE: Record<FieldType, string> = {
  text: 'Text', textarea: 'Long text', number: 'Number', email: 'Email', phone: 'Phone', date: 'Date', dropdown: 'Dropdown', checkbox: 'Checkbox',
};

/** The longest pattern that can be saved, and the longest value a pattern is run on. */
export const MAX_PATTERN_LENGTH = 200;
export const MAX_CHECKED_VALUE_LENGTH = 1000;

/** Ready-made patterns: clicking one fills in the pattern and its message, which can then be edited. */
export const VALIDATION_PRESETS = [
  { key: 'email', label: 'Email', pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$', message: 'Enter a valid email address, such as name@company.com.' },
  { key: 'phone_in', label: 'Phone (IN)', pattern: '^(\\+91[\\s-]?)?[6-9]\\d{9}$', message: 'Enter a 10-digit Indian mobile number, optionally starting with +91.' },
  { key: 'pincode', label: 'Pincode', pattern: '^[1-9][0-9]{5}$', message: 'Enter a 6-digit PIN code.' },
  { key: 'pan', label: 'PAN', pattern: '^[A-Z]{5}[0-9]{4}[A-Z]$', message: 'Enter a valid PAN, such as ABCDE1234F.' },
  { key: 'letters', label: 'Only letters', pattern: "^[A-Za-z][A-Za-z\\s'.-]*$", message: 'Use letters only (spaces, hyphens and apostrophes are fine).' },
] as const;

/**
 * Why a pattern cannot be saved, or null. It must compile, be at most MAX_PATTERN_LENGTH characters, and must not
 * repeat a group that itself repeats (such as (a+)+ or (\w*)*) or a repeated group of alternatives, which can take
 * exponential time on some inputs (catastrophic backtracking, "ReDoS"). Back-references are refused for the same reason.
 */
export function patternProblem(pattern: string | null | undefined): string | null {
  if (!pattern) return null;
  if (pattern.length > MAX_PATTERN_LENGTH) return `Use at most ${MAX_PATTERN_LENGTH} characters in a pattern.`;
  try {
    new RegExp(pattern);
  } catch {
    return 'Invalid regex: the pattern cannot be read.';
  }
  if (/\\[1-9]|\\k</.test(pattern)) return 'Back-references (such as \\1) are not allowed, because they can make checks very slow.';
  // Group contents, innermost first; a quantified group whose content is itself quantified or has alternatives.
  const src = pattern.replace(/\\./g, '_').replace(/\[[^\]]*\]/g, '_');
  const stack: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '(') stack.push(i);
    else if (c === ')' && stack.length) {
      const start = stack.pop()!;
      const inner = src.slice(start + 1, i).replace(/^\?(?::|=|!|<=|<!|<[A-Za-z]\w*>)/, '');
      const after = src.slice(i + 1, i + 2);
      const quantified = after === '+' || after === '*' || (after === '{' && /^\{\d*,\d*\}|^\{\d{2,}\}/.test(src.slice(i + 1)));
      if (quantified && (/[+*]|\{\d*,/.test(inner) || inner.includes('|'))) return 'This pattern repeats a group that repeats itself (such as (a+)+), which can make checks very slow. Simplify it.';
    }
  }
  return null;
}

const choice = z.string().trim().min(1).max(80);

export const fieldOptions = z.object({
  /** Dropdown choices, in order. */
  choices: z.array(choice).max(100).optional(),
  multiple: z.boolean().optional(),
  /** Number limits. */
  min: z.number().finite().nullable().optional(),
  max: z.number().finite().nullable().optional(),
  allowDecimals: z.boolean().optional(),
  /** Date limits. */
  blockFuture: z.boolean().optional(),
  blockPast: z.boolean().optional(),
  /** Multi-line text. */
  rows: z.number().int().min(1).max(20).nullable().optional(),
  maxChars: z.number().int().min(1).max(10000).nullable().optional(),
}).strict();

export const fieldValidation = z.object({
  pattern: z.string().max(MAX_PATTERN_LENGTH).nullable().optional(),
  message: z.string().trim().max(200).nullable().optional(),
  minLength: z.number().int().min(0).max(10000).nullable().optional(),
  maxLength: z.number().int().min(1).max(10000).nullable().optional(),
}).strict();

export const fieldExtraRules = z.object({
  /** No two employees may have the same value (compared trimmed, and case-insensitively for text). */
  unique: z.boolean().optional(),
  /** Leading, trailing and repeated spaces are removed before the value is saved. */
  trim: z.boolean().optional(),
  /** Once a value is saved, only the Super Workspace changes it. */
  lockAfterFirstSave: z.boolean().optional(),
}).strict();

const access = z.object({ view: z.boolean(), edit: z.boolean() }).strict();
export const fieldPermissions = z.object({ employee: access.optional(), hr: access.optional() }).strict();

/** The new properties of a field, as stored on the field's rule (all optional). */
export const fieldSettingsShape = {
  type: z.enum(FIELD_TYPES).optional(),
  options: fieldOptions.optional(),
  defaultValue: z.string().max(500).nullable().optional(),
  validation: fieldValidation.optional(),
  rules: fieldExtraRules.optional(),
  permissions: fieldPermissions.optional(),
};
export const fieldSettings = z.object(fieldSettingsShape);
export type FieldSettingsInput = z.infer<typeof fieldSettings>;

export type FieldRole = 'employee' | 'hr';
export const FIELD_ROLE_LABEL: Record<FieldRole, string> = { employee: 'Employee', hr: 'HR' };

/** A field's settings with every default filled in. */
export interface ResolvedFieldSettings {
  /** The fixed internal key: never changes when the field is renamed (existing data, imports and reports keep working). */
  key: string;
  type: FieldType;
  options: { choices: string[]; multiple: boolean; min: number | null; max: number | null; allowDecimals: boolean; blockFuture: boolean; blockPast: boolean; rows: number | null; maxChars: number | null };
  defaultValue: string | null;
  validation: { pattern: string | null; message: string | null; minLength: number | null; maxLength: number | null };
  rules: { unique: boolean; trim: boolean; lockAfterFirstSave: boolean };
  permissions: Record<FieldRole, { view: boolean; edit: boolean }>;
}

/** The type a built-in field has before anyone changes it, from its identifier. */
export function builtInFieldType(id: string): FieldType {
  if (/email/i.test(id)) return 'email';
  if (/phone|mobile/i.test(id)) return 'phone';
  if (/^dateOf|Date$|^date|On$|^spentOn$|^warrantyExpiry$/.test(id)) return 'date';
  if (/^(description|address|remarks|reason|notes?)$/.test(id)) return 'textarea';
  if (/^(amount|weight|purchasePrice|probationMonths)$/.test(id)) return 'number';
  return 'text';
}

/** The internal key of a field from its identifier (workEmail -> work_email, x_project_code stays). */
export const fieldKeyOf = (id: string) => id.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9_]+/g, '_').toLowerCase();

export function resolveFieldSettings(id: string, s: FieldSettingsInput | null | undefined, defaultType: FieldType = 'text'): ResolvedFieldSettings {
  const o = s?.options ?? {};
  const v = s?.validation ?? {};
  const r = s?.rules ?? {};
  const perm = (role: FieldRole) => {
    const p = s?.permissions?.[role];
    const view = p?.view ?? true;
    return { view, edit: view && (p?.edit ?? true) };
  };
  return {
    key: fieldKeyOf(id),
    type: s?.type ?? defaultType,
    options: {
      choices: o.choices ?? [], multiple: o.multiple ?? false, min: o.min ?? null, max: o.max ?? null, allowDecimals: o.allowDecimals ?? true,
      blockFuture: o.blockFuture ?? false, blockPast: o.blockPast ?? false, rows: o.rows ?? null, maxChars: o.maxChars ?? null,
    },
    defaultValue: s?.defaultValue?.length ? s.defaultValue : null,
    validation: { pattern: v.pattern || null, message: v.message || null, minLength: v.minLength ?? null, maxLength: v.maxLength ?? null },
    rules: { unique: r.unique ?? false, trim: r.trim ?? false, lockAfterFirstSave: r.lockAfterFirstSave ?? false },
    permissions: { employee: perm('employee'), hr: perm('hr') },
  };
}

/** Whether a field has any of the new settings set (for the editor: core fields are only saved when changed). */
export const hasFieldSettings = (s: FieldSettingsInput | null | undefined) =>
  !!s && (s.type !== undefined || s.options !== undefined || !!s.defaultValue || s.validation !== undefined || s.rules !== undefined || s.permissions !== undefined);

/** Spaces trimmed and runs of spaces made one (the Trim rule). */
export const tidySpaces = (v: string) => v.trim().replace(/\s{2,}/g, ' ');

/** A date as YYYY-MM-DD in the given time zone (today by default). */
const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * Why a filled-in value is not accepted by the field's settings, or null. Empty values are left to Required. The same
 * check runs in the browser (as people type) and on the server (before saving), so it cannot be bypassed.
 */
export function fieldValueProblem(s: ResolvedFieldSettings, raw: unknown, label: string, opts: { today?: string } = {}): string | null {
  if (raw === undefined || raw === null) return null;
  if (Array.isArray(raw)) {
    for (const x of raw) {
      const p = fieldValueProblem({ ...s, options: { ...s.options, multiple: false } }, x, label, opts);
      if (p) return p;
    }
    if (raw.length > 1 && s.type === 'dropdown' && !s.options.multiple) return `${label}: choose one value.`;
    return null;
  }
  if (typeof raw === 'boolean' || typeof raw === 'object') return null;
  const text = String(raw);
  const value = s.rules.trim ? tidySpaces(text) : text.trim();
  if (!value) return null;
  const custom = s.validation.message;
  const say = (fallback: string) => custom || `${label}: ${fallback}`;
  switch (s.type) {
    case 'number': {
      if (!/^-?\d+(\.\d+)?$/.test(value)) return say('enter a number.');
      const n = Number(value);
      if (!s.options.allowDecimals && !Number.isInteger(n)) return say('enter a whole number.');
      if (s.options.min !== null && n < s.options.min) return say(`enter ${s.options.min} or more.`);
      if (s.options.max !== null && n > s.options.max) return say(`enter ${s.options.max} or less.`);
      break;
    }
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return say('enter a valid email address.');
      break;
    case 'phone':
      if (!/^\+?[\d\s().-]{6,20}$/.test(value) || value.replace(/\D/g, '').length < 6) return say('enter a valid phone number.');
      break;
    case 'date': {
      if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(Date.parse(value.slice(0, 10)))) return say('choose a date.');
      const d = value.slice(0, 10);
      const today = opts.today ?? todayIso();
      if (s.options.blockFuture && d > today) return say('a date in the future is not allowed.');
      if (s.options.blockPast && d < today) return say('a date in the past is not allowed.');
      break;
    }
    case 'dropdown':
      if (s.options.choices.length && !s.options.choices.includes(value)) return say('choose one of the listed values.');
      break;
    case 'checkbox':
      if (!['true', 'false', 'yes', 'no', 'on', 'off', '1', '0'].includes(value.toLowerCase())) return say('tick or untick it.');
      break;
    case 'textarea':
      if (s.options.maxChars !== null && value.length > s.options.maxChars) return say(`use at most ${s.options.maxChars} characters.`);
      break;
    default:
      break;
  }
  if (s.validation.minLength !== null && value.length < s.validation.minLength) return say(`use at least ${s.validation.minLength} characters.`);
  if (s.validation.maxLength !== null && value.length > s.validation.maxLength) return say(`use at most ${s.validation.maxLength} characters.`);
  if (s.validation.pattern && !patternProblem(s.validation.pattern)) {
    if (value.length > MAX_CHECKED_VALUE_LENGTH) return say(`use at most ${MAX_CHECKED_VALUE_LENGTH} characters.`);
    if (!new RegExp(s.validation.pattern).test(value)) return custom || `${label}: the value is not in the expected format.`;
  }
  return null;
}

/** A validation rule that does not suit the chosen type (shown as a warning; saving is not blocked). */
export function settingsWarnings(s: ResolvedFieldSettings): string[] {
  const out: string[] = [];
  const hasText = s.validation.pattern || s.validation.minLength !== null || s.validation.maxLength !== null;
  if (hasText && (s.type === 'checkbox' || s.type === 'date' || s.type === 'dropdown')) out.push(`A pattern or length limit does not usually suit a ${FIELD_TYPE_LABEL[s.type]} field.`);
  if (s.type === 'number' && s.validation.pattern) out.push('Number fields already check for a number; a pattern also runs on the digits typed.');
  if (s.validation.minLength !== null && s.validation.maxLength !== null && s.validation.minLength > s.validation.maxLength) out.push('Min length is more than Max length, so nothing can pass.');
  return out;
}

/**
 * Why these settings cannot be saved, or null (checked by the API when a form is saved, and by the editor before it
 * sends them). `locked`: a field SampCrew needs, whose type cannot change and which must stay viewable and editable
 * by someone.
 */
export function settingsProblem(id: string, input: FieldSettingsInput | null | undefined, label: string, opts: { locked?: boolean; builtInType?: FieldType } = {}): string | null {
  if (!input) return null;
  const s = resolveFieldSettings(id, input, opts.builtInType);
  const pattern = patternProblem(s.validation.pattern);
  if (pattern) return `${label}: ${pattern}`;
  if (opts.locked && input.type !== undefined && input.type !== (opts.builtInType ?? 'text')) return `${label}: SampCrew needs this field, so its type cannot change.`;
  if (s.type === 'dropdown') {
    if (!s.options.choices.length) return `${label}: add at least one choice to the dropdown.`;
    if (new Set(s.options.choices.map((c) => c.toLowerCase())).size !== s.options.choices.length) return `${label}: each dropdown choice once.`;
  }
  if (s.type === 'number' && s.options.min !== null && s.options.max !== null && s.options.min > s.options.max) return `${label}: the minimum is more than the maximum.`;
  if (s.options.blockFuture && s.options.blockPast) return `${label}: blocking both past and future dates leaves only today; untick one.`;
  for (const role of ['employee', 'hr'] as const) {
    const p = input.permissions?.[role];
    if (p && p.edit && !p.view) return `${label}: ${FIELD_ROLE_LABEL[role]} can edit only a field they can view.`;
  }
  if (!s.permissions.employee.edit && !s.permissions.hr.edit) return `${label}: keep Edit for at least one of Employee and HR, so someone can still fill the field in.`;
  if (s.defaultValue) {
    const p = fieldValueProblem(s, s.type === 'dropdown' && s.options.multiple ? s.defaultValue.split(',').map((x) => x.trim()) : s.defaultValue, label);
    if (p) return `Default value: ${p}`;
  }
  return null;
}

/** The settings to store for a field: only what differs from the defaults (so old forms stay as they were). */
export function settingsInputOf(s: ResolvedFieldSettings, builtInType: FieldType = 'text'): FieldSettingsInput {
  const out: FieldSettingsInput = {};
  if (s.type !== builtInType) out.type = s.type;
  const o = s.options;
  const options: NonNullable<FieldSettingsInput['options']> = {};
  if (s.type === 'dropdown') { options.choices = o.choices; if (o.multiple) options.multiple = true; }
  if (s.type === 'number') { if (o.min !== null) options.min = o.min; if (o.max !== null) options.max = o.max; if (!o.allowDecimals) options.allowDecimals = false; }
  if (s.type === 'date') { if (o.blockFuture) options.blockFuture = true; if (o.blockPast) options.blockPast = true; }
  if (s.type === 'textarea') { if (o.rows !== null) options.rows = o.rows; if (o.maxChars !== null) options.maxChars = o.maxChars; }
  if (Object.keys(options).length) out.options = options;
  if (s.defaultValue) out.defaultValue = s.defaultValue;
  const v = s.validation;
  if (v.pattern || v.message || v.minLength !== null || v.maxLength !== null) out.validation = { pattern: v.pattern, message: v.message, minLength: v.minLength, maxLength: v.maxLength };
  if (s.rules.unique || s.rules.trim || s.rules.lockAfterFirstSave) out.rules = { ...s.rules };
  const p = s.permissions;
  if (!p.employee.view || !p.employee.edit || !p.hr.view || !p.hr.edit) out.permissions = { employee: { ...p.employee }, hr: { ...p.hr } };
  return out;
}
