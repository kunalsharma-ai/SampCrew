import {
  extraValuesProblems, formDefinition, formSettingsInput, isEmptyValue, liveExtras, resolveEmployeeForm, resolveForm,
  type ExtraField, type FormKey, type FormSettingsInput, type ResolvedFormField,
} from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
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
    required: r.required, hint: r.hint, info: r.info, placeholder: r.placeholder, builtInPlaceholder: null, fallback: r.fallback, order: r.order,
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

/**
 * Refuses values a form's rules do not accept: a required field left empty (only the keys given are checked, the
 * fields the form sends), and the form's added fields (required ones, values of the right kind).
 */
export async function checkFormRules(tx: TenantTx, key: FormKey, values: Record<string, unknown>, keys: readonly string[], opts: { extras?: Record<string, unknown> | null; paths?: Record<string, string> } = {}) {
  const s = await storedRules(tx, key);
  const problems = resolvedOf(key, s)
    .filter((f) => f.required && keys.includes(f.key))
    .filter((f) => isEmptyValue(values[f.key]))
    .map((f) => ({ path: opts.paths?.[f.key] ?? f.key, message: `${f.label} is required` }));
  if (opts.extras !== undefined) problems.push(...extraValuesProblems(s.extras, opts.extras));
  if (problems.length) throw Errors.validation(problems);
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
  const extras = (await storedRules(tx, key)).extras.filter((f) => !f.deleted);
  for (const r of rows) {
    const v = (r.values ?? {}) as Record<string, string>;
    const list = extras.filter((f) => !isEmptyValue(v[f.key])).map((f) => ({ key: f.key, label: f.label, value: f.type === 'yes_no' ? (v[f.key] === 'yes' ? 'Yes' : 'No') : String(v[f.key]) }));
    if (list.length) out.set(r.record_id as string, list);
  }
  return out;
}

