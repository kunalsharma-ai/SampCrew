import {
  extraSettings, fieldValueProblem, tidySpaces, type FieldRole, type ResolvedFieldSettings,
  extraValuesProblems, formDefinition, formSettingsInput, isEmptyValue, liveExtras, resolveEmployeeForm, resolveForm,
  type ExtraField, type FormKey, type FormSettingsInput, type ResolvedFormField,
} from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import { requestContext } from '../../platform/context/request-context';
import { workLevelOf } from '../../platform/entitlements/entitlements.service';
import { Errors } from '../../platform/http/errors';
import { employeeFormOf } from './employee-form';

/**
 * Reading forms as they were set up in Form management, for the services that check what a form sends (1 December
 * 2026). Kept apart from the Form management controller so any service can import it without an import loop.
 */

export const storeKey = (key: FormKey) => `form:${key}`;

export interface Stored { fields: FormSettingsInput['fields']; extras: ExtraField[]; updatedAt: Date | null; updatedBy: string | null }

/** A form's stored rules (defaults: every field shown, optional unless the form says otherwise). Add Employee is read from its own settings. */
export async function storedRules(tx: TenantTx, key: FormKey): Promise<Stored> {
  if (key === 'add_employee') {
    const s = await employeeFormOf(tx);
    return { fields: s.fields as FormSettingsInput['fields'], extras: [], updatedAt: s.updatedAt, updatedBy: s.updatedBy };
  }
  const row = await tx.collection('form_settings').findOne({ form_key: storeKey(key) });
  const parsed = formSettingsInput.safeParse(row?.settings ?? { fields: {} });
  return {
    fields: parsed.success ? parsed.data.fields : {}, extras: parsed.success ? parsed.data.extras : [],
    updatedAt: (row?.updated_at as Date | undefined) ?? null, updatedBy: (row?.updated_by_membership_id as string | undefined) ?? null,
  };
}

export const resolvedOf = (key: FormKey, s: Stored): ResolvedFormField[] => {
  const form = formDefinition(key)!;
  if (key !== 'add_employee') return resolveForm(form, s.fields);
  const core = new Map(form.builtIn.map((f) => [f.key, f]));
  return resolveEmployeeForm({ fields: s.fields as never }).map((r) => ({
    key: r.key, builtInLabel: r.builtInLabel, label: r.label, section: r.step, core: core.get(r.key)?.core ?? null, locked: r.locked, visible: r.visible, deleted: r.deleted,
    required: r.required, hint: r.hint, info: r.info, placeholder: r.placeholder, builtInPlaceholder: null, fallback: r.fallback, order: r.order, settings: r.settings,
  }));
};

/** A form's built-in fields as they were set up, for the services that check what is submitted. */
export async function formRulesOf(tx: TenantTx, key: FormKey): Promise<ResolvedFormField[]> {
  return resolvedOf(key, await storedRules(tx, key));
}

/** The fields added to a form without a record type of its own, as they show on the form now. */
export async function formExtrasOf(tx: TenantTx, key: FormKey): Promise<ExtraField[]> {
  return liveExtras((await storedRules(tx, key)).extras);
}

/** Built-in employee fields whose "unique across employees" rule is checked against the employee records. */
const EMPLOYEE_UNIQUE_COLUMNS: Record<string, { collection: string; column: string; idColumn: string }> = {
  workEmail: { collection: 'employees', column: 'work_email', idColumn: 'id' },
  employeeCode: { collection: 'employees', column: 'employee_code', idColumn: 'id' },
  officePhone: { collection: 'employees', column: 'office_phone', idColumn: 'id' },
};
const EMPLOYEE_FORMS = new Set<FormKey>(['add_employee', 'employee_profile', 'employee_employment']);
const escapeRx = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'string' ? tidySpaces(v).toLowerCase() : JSON.stringify(v));

/** The level of the person sending a form: the Super Workspace may always view and edit every field. */
export async function formRoleOf(tx: TenantTx): Promise<FieldRole | 'super'> {
  const actor = requestContext.get()?.actor;
  if (!actor || actor.kind !== 'user') return 'super';
  const level = await workLevelOf(tx, actor.membershipId);
  return level === 'super' ? 'super' : level === 'hr' ? 'hr' : 'employee';
}

/** Whether another record already has this value (the "unique across employees" rule). */
async function valueTaken(tx: TenantTx, key: FormKey, field: string, value: string, recordId: string | null | undefined): Promise<boolean> {
  const rx = { $regex: `^\\s*${escapeRx(value.trim()).replace(/\s+/g, '\\s+')}\\s*$`, $options: 'i' };
  const col = EMPLOYEE_FORMS.has(key) ? EMPLOYEE_UNIQUE_COLUMNS[field] : undefined;
  if (col) return tx.collection(col.collection).exists({ [col.column]: rx, ...(recordId ? { [col.idColumn]: { $ne: recordId } } : {}) });
  return tx.collection('form_values').exists({ form_key: key, [`values.${field}`]: rx, ...(recordId ? { record_id: { $ne: recordId } } : {}) });
}

export interface FormCheckOptions {
  extras?: Record<string, unknown> | null;
  paths?: Record<string, string>;
  /** The values already on the record (editing), for "Lock after first save" and read-only fields sent back unchanged. */
  before?: Record<string, unknown> | null;
  /** The record being edited, left out of the "unique" check. */
  recordId?: string | null;
  /** The added-field values already on the record. */
  extrasBefore?: Record<string, unknown> | null;
}

/**
 * Refuses values a form's rules do not accept: a required field left empty (only the keys given are checked, the
 * fields the form sends), and the form's added fields (required ones, values of the right kind). Since 16 December
 * 2026 (issues #167, #173 item 6) also each field's own settings, whatever the browser did: Trim (the value is tidied
 * in place before it is saved), type and validation, Unique, Lock after first save (only the Super Workspace changes a
 * saved value), and the Employee / HR Edit permission (a read-only field may only come back unchanged).
 */
export async function checkFormRules(tx: TenantTx, key: FormKey, values: Record<string, unknown>, keys: readonly string[], opts: FormCheckOptions = {}) {
  const s = await storedRules(tx, key);
  const resolved = resolvedOf(key, s);
  const path = (k: string) => opts.paths?.[k] ?? k;
  const problems = resolved
    .filter((f) => f.required && keys.includes(f.key))
    .filter((f) => isEmptyValue(values[f.key]))
    .map((f) => ({ path: path(f.key), message: `${f.label} is required` }));
  if (opts.extras !== undefined) problems.push(...extraValuesProblems(s.extras, opts.extras));
  if (problems.length) throw Errors.validation(problems);
  await checkFieldSettings(tx, key, values, keys, opts, s);
}

/** Only each field's own settings (no Required check): for forms whose required fields are checked elsewhere (Add Employee, imports). */
export async function checkFieldSettings(tx: TenantTx, key: FormKey, values: Record<string, unknown>, keys: readonly string[], opts: FormCheckOptions = {}, stored?: Stored) {
  const s = stored ?? await storedRules(tx, key);
  const resolved = resolvedOf(key, s);
  const path = (k: string) => opts.paths?.[k] ?? k;
  const problems: { path: string; message: string }[] = [];
  const fields: { key: string; label: string; settings: ResolvedFieldSettings; bag: Record<string, unknown>; before: Record<string, unknown> | null | undefined; path: string }[] = [
    ...resolved.filter((f) => keys.includes(f.key) && Object.hasOwn(values, f.key)).map((f) => ({ key: f.key, label: f.label, settings: f.settings, bag: values, before: opts.before, path: path(f.key) })),
    ...(opts.extras ? liveExtras(s.extras).filter((f) => Object.hasOwn(opts.extras!, f.key)).map((f) => ({ key: f.key, label: f.label, settings: extraSettings(f), bag: opts.extras!, before: opts.extrasBefore, path: `formExtras.${f.key}` })) : []),
  ];
  const special = fields.some((f) => f.settings.rules.trim || f.settings.rules.unique || f.settings.rules.lockAfterFirstSave || !f.settings.permissions.employee.edit || !f.settings.permissions.hr.edit);
  const role = special ? await formRoleOf(tx) : 'super';
  for (const f of fields) {
    if (f.settings.rules.trim && typeof f.bag[f.key] === 'string') f.bag[f.key] = tidySpaces(f.bag[f.key] as string);
    const value = f.bag[f.key];
    const had = f.before ? f.before[f.key] : undefined;
    const changed = f.before ? norm(value) !== norm(had) : !isEmptyValue(value);
    if (role !== 'super' && changed && !f.settings.permissions[role].edit) {
      throw Errors.forbiddenCode('field_read_only', `${f.label} is read-only for the ${role === 'hr' ? 'HR' : 'Employee'} Workspace (Form management), so it cannot be changed here.`);
    }
    if (role !== 'super' && f.settings.rules.lockAfterFirstSave && f.before && !isEmptyValue(had) && changed) {
      throw Errors.forbiddenCode('field_locked', `${f.label} is locked after it was first saved; only the Super Workspace can change it.`);
    }
    if (isEmptyValue(value)) continue;
    const bad = fieldValueProblem(f.settings, value, f.label);
    if (bad) problems.push({ path: f.path, message: bad });
    else if (f.settings.rules.unique && changed && typeof value !== 'object' && await valueTaken(tx, key, f.key, String(value), opts.recordId)) {
      problems.push({ path: f.path, message: `${f.label} "${String(value).trim()}" is already used by someone else; it must be unique.` });
    }
  }
  if (problems.length) throw Errors.validation(problems);
}

/**
 * Hides values a person may not view (issue #173 item 6): for each field of the form whose View is off for the
 * reader's level, the value under that key is removed from the object (the Super Workspace sees everything).
 */
export async function hideUnviewable<T extends Record<string, unknown>>(tx: TenantTx, key: FormKey, record: T, map: Record<string, string | string[]> = {}): Promise<T> {
  const resolved = resolvedOf(key, await storedRules(tx, key));
  const hidden = resolved.filter((f) => !f.settings.permissions.employee.view || !f.settings.permissions.hr.view);
  if (!hidden.length) return record;
  const role = await formRoleOf(tx);
  if (role === 'super') return record;
  for (const f of hidden) if (!f.settings.permissions[role].view) {
    for (const p of [map[f.key] ?? f.key].flat()) {
      const at = p.split('.');
      let o: Record<string, unknown> | undefined = record;
      for (const part of at.slice(0, -1)) o = (o?.[part] ?? undefined) as Record<string, unknown> | undefined;
      if (o && Object.hasOwn(o, at.at(-1)!)) o[at.at(-1)!] = null;
    }
  }
  return record;
}

/** The keys of a form's fields the reader may not view (the Super Workspace: none). */
export async function unviewableKeys(tx: TenantTx, key: FormKey): Promise<Set<string>> {
  const s = await storedRules(tx, key);
  const all = [...resolvedOf(key, s).map((f) => ({ key: f.key, p: f.settings.permissions })), ...s.extras.map((f) => ({ key: f.key, p: extraSettings(f).permissions }))];
  const off = all.filter((f) => !f.p.employee.view || !f.p.hr.view);
  if (!off.length) return new Set();
  const role = await formRoleOf(tx);
  return role === 'super' ? new Set() : new Set(off.filter((f) => !f.p[role].view).map((f) => f.key));
}

/** Keeps the values typed into a form's added fields with the record they belong to. */
export async function saveFormExtras(tx: TenantTx, key: FormKey, recordId: string, values: Record<string, unknown> | null | undefined) {
  const extras = await formExtrasOf(tx, key);
  const keep = Object.fromEntries(extras.filter((f) => values && !isEmptyValue(values[f.key])).map((f) => [f.key, typeof values![f.key] === 'boolean' ? (values![f.key] ? 'yes' : 'no') : String(values![f.key]).trim()]));
  const before = await tx.collection('form_values').findOne({ form_key: key, record_id: recordId });
  if (!Object.keys(keep).length && !before) return;
  if (before) {
    // A field sent empty is cleared (editing a record); a field not sent keeps its earlier value.
    const next: Record<string, string> = { ...((before.values ?? {}) as Record<string, string>), ...keep };
    for (const f of extras) if (values && Object.hasOwn(values, f.key) && isEmptyValue(values[f.key])) delete next[f.key];
    await tx.collection('form_values').updateOne({ id: before.id }, { $set: { values: next } });
  }
  else await tx.collection('form_values').insert({ form_key: key, record_id: recordId, values: keep });
}

/** The added-field values stored for one record (null when it has none). */
export async function formValuesOf(tx: TenantTx, key: FormKey | undefined, recordId: string): Promise<Record<string, string> | null> {
  if (!key) return null;
  const row = await tx.collection('form_values').findOne({ form_key: key, record_id: recordId });
  return (row?.values as Record<string, string> | undefined) ?? null;
}

/** The added-field values of some records, as label and value, in the form's order (deleted fields left out). */
export async function formExtrasFor(tx: TenantTx, key: FormKey, recordIds: readonly string[]): Promise<Map<string, { key: string; label: string; value: string }[]>> {
  const out = new Map<string, { key: string; label: string; value: string }[]>();
  if (!recordIds.length) return out;
  const rows = await tx.collection('form_values').find({ form_key: key, record_id: { $in: [...recordIds] } });
  if (!rows.length) return out;
  const hidden = await unviewableKeys(tx, key);
  const extras = (await storedRules(tx, key)).extras.filter((f) => !f.deleted && !hidden.has(f.key));
  for (const r of rows) {
    const v = (r.values ?? {}) as Record<string, string>;
    const list = extras.filter((f) => !isEmptyValue(v[f.key])).map((f) => ({ key: f.key, label: f.label, value: f.type === 'yes_no' ? (v[f.key] === 'yes' ? 'Yes' : 'No') : String(v[f.key]) }));
    if (list.length) out.set(r.record_id as string, list);
  }
  return out;
}

