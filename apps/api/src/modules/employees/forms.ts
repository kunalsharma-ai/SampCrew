import { Body, Controller, Get, Injectable, Param, Put } from '@nestjs/common';
import {
  CENTRAL_GROUP, employeeFormSettingsInput, extraValuesProblems, FORM_KEYS, FORMS, FORMS_SWITCH, formDefinition, formManagerInput, formRulesError, formSettingsInput,
  isEmptyValue, liveExtras, resolveEmployeeForm, resolveForm,
  type ExtraField, type FormKey, type FormManagersView, type FormSettingsInput, type FormSummary, type FormView, type ResolvedFormField,
} from '@crew/contracts';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { isSuperWorkspace } from '../communication/identity';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { WorkspacePermissionsService } from '../workspace-permissions/workspace-permissions.service';
import { EmployeeFormService, employeeFormOf, mayManageForms } from './employee-form';

const storeKey = (key: FormKey) => `form:${key}`;

interface Stored { fields: FormSettingsInput['fields']; extras: ExtraField[]; updatedAt: Date | null; updatedBy: string | null }

/** A form's stored rules (defaults: every field shown, optional unless the form says otherwise). Add Employee is read from its own settings. */
async function storedRules(tx: TenantTx, key: FormKey): Promise<Stored> {
  const extraRow = key === 'add_employee' ? await tx.collection('form_settings').findOne({ form_key: storeKey(key) }) : null;
  if (key === 'add_employee') {
    const s = await employeeFormOf(tx);
    // Add Employee keeps its built-in rules with the work email domains; the "i" text of its custom fields sits in form:add_employee.
    const own = formSettingsInput.safeParse(extraRow?.settings ?? { fields: {} });
    return { fields: { ...(own.success ? own.data.fields : {}), ...(s.fields as FormSettingsInput['fields']) }, extras: [], updatedAt: s.updatedAt, updatedBy: s.updatedBy };
  }
  const row = await tx.collection('form_settings').findOne({ form_key: storeKey(key) });
  const parsed = formSettingsInput.safeParse(row?.settings ?? { fields: {} });
  return {
    fields: parsed.success ? parsed.data.fields : {}, extras: parsed.success ? parsed.data.extras : [],
    updatedAt: (row?.updated_at as Date | undefined) ?? null, updatedBy: (row?.updated_by_membership_id as string | undefined) ?? null,
  };
}

const resolvedOf = (key: FormKey, s: Stored): ResolvedFormField[] => {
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
  if (before) await tx.collection('form_values').updateOne({ id: before.id }, { $set: { values: { ...((before.values ?? {}) as Record<string, string>), ...keep } } });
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

/**
 * Form management (issue #91, full control since 1 December 2026): every form's fields, set up from one page by the
 * Super Workspace or an HR Workspace it handed Form management to. Built-in field rules and added fields are kept in
 * form_settings; custom fields of record types are the custom_fields managed through /custom-fields.
 */
@Injectable()
export class FormsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly fields: CustomFieldsService,
    private readonly employeeForm: EmployeeFormService,
    private readonly permissions: WorkspacePermissionsService,
  ) {}

  async list(): Promise<FormSummary[]> {
    const defs = await this.fields.definitions(undefined, false);
    return this.db.tenant(async (tx) => {
      const out: FormSummary[] = [];
      for (const f of FORMS) {
        const s = await storedRules(tx, f.key);
        const resolved = resolvedOf(f.key, s);
        const custom = f.entity ? defs.filter((d) => d.entity === f.entity) : [];
        const extras = s.extras;
        out.push({
          key: f.key, label: f.label, where: f.where, usedBy: f.usedBy, area: f.area, levels: f.levels, builtInFields: resolved.length,
          hiddenFields: resolved.filter((r) => !r.visible && !r.deleted).length + custom.filter((d) => !d.enabled).length + extras.filter((x) => !x.visible && !x.deleted).length,
          deletedFields: resolved.filter((r) => r.deleted).length + extras.filter((x) => x.deleted).length,
          requiredFields: resolved.filter((r) => r.required).length + custom.filter((d) => d.enabled && d.required).length + liveExtras(extras).filter((x) => x.required).length,
          customFields: custom.length + extras.filter((x) => !x.deleted).length,
          updatedAt: s.updatedAt ? s.updatedAt.toISOString() : null,
        });
      }
      return out;
    });
  }

  async get(key: FormKey): Promise<FormView> {
    const form = formDefinition(key);
    if (!form) throw Errors.notFound('Form');
    const customFields = form.entity ? await this.fields.definitions(form.entity, true) : [];
    return this.db.tenant(async (tx) => {
      const canChange = await mayManageForms(tx, { employeeForms: form.entity === 'employee' });
      const s = await storedRules(tx, key);
      const by = s.updatedBy ? (await membershipUserNames(tx, [s.updatedBy])).get(s.updatedBy) ?? null : null;
      const extra = key === 'add_employee' ? await employeeFormOf(tx) : null;
      return {
        form,
        resolved: resolvedOf(key, s),
        // Archived fields only for those who manage forms, who can bring them back.
        customFields: (canChange ? customFields : customFields.filter((f) => !f.archivedAt)).map((f) => ({ ...f, info: s.fields[`cf_${f.key}`]?.info ?? null })),
        extras: canChange ? s.extras : liveExtras(s.extras),
        ...(extra ? { workEmailDomains: extra.workEmailDomains, enforceWorkEmailDomain: extra.enforceWorkEmailDomain } : {}),
        updatedAt: s.updatedAt ? s.updatedAt.toISOString() : null,
        updatedBy: by,
        canChange,
      };
    });
  }

  async save(key: FormKey, body: unknown): Promise<FormView> {
    const form = formDefinition(key);
    if (!form) throw Errors.notFound('Form');
    if (key === 'add_employee') {
      // Built-in rules and domains go to the Add Employee settings; the "i" text of custom employee fields to form:add_employee.
      const raw = (body ?? {}) as { fields?: Record<string, unknown> };
      const own = Object.fromEntries(Object.entries(raw.fields ?? {}).filter(([k]) => !k.startsWith('cf_')));
      const cf = Object.fromEntries(Object.entries(raw.fields ?? {}).filter(([k]) => k.startsWith('cf_')));
      const parsed = employeeFormSettingsInput.safeParse({ ...raw, fields: own });
      if (!parsed.success) throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      await this.employeeForm.save(parsed.data);
      if (Object.keys(cf).length) {
        const parsedCf = formSettingsInput.safeParse({ fields: cf });
        if (!parsedCf.success) throw Errors.validation(parsedCf.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
        await this.store(key, parsedCf.data, true);
      }
      return this.get(key);
    }
    const parsed = formSettingsInput.safeParse(body);
    if (!parsed.success) throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const input = parsed.data;
    const bad = formRulesError(form, input.fields);
    if (bad) throw Errors.validation([{ path: 'fields', message: bad }]);
    if (form.entity && input.extras.length) throw Errors.validation([{ path: 'extras', message: 'Add fields to this form under Added fields: they are kept with each record' }]);
    const taken = new Set(form.builtIn.map((f) => f.key));
    for (const x of input.extras) if (taken.has(x.key)) throw Errors.validation([{ path: 'extras', message: `${x.label}: the form already has a field ${x.key}` }]);
    await this.store(key, input, form.entity === 'employee');
    return this.get(key);
  }

  private async store(key: FormKey, input: FormSettingsInput, employeeForms: boolean) {
    await this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      if (!(await mayManageForms(tx, { employeeForms }))) throw Errors.forbidden('Only the Super Workspace sets up forms, or an HR Workspace it handed Form management to');
      const row = await tx.collection('form_settings').findOne({ form_key: storeKey(key) });
      const prev = formSettingsInput.safeParse(row?.settings ?? { fields: {} });
      const before = prev.success ? prev.data : { fields: {}, extras: [] };
      // An extra that was removed from the list keeps its values: it is only ever marked deleted.
      const gone = before.extras.filter((x) => !input.extras.some((y) => y.key === x.key)).map((x) => ({ ...x, deleted: true }));
      const next: FormSettingsInput = key === 'add_employee' ? { fields: { ...before.fields, ...input.fields }, extras: [] } : { fields: input.fields, extras: [...input.extras, ...gone] };
      await tx.collection('form_settings').upsert(
        { form_key: storeKey(key) },
        { form_key: storeKey(key), settings: next, updated_by_membership_id: me },
        { $set: { settings: next, updated_by_membership_id: me }, $inc: { version: 1 } },
      );
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const k of new Set([...Object.keys(before.fields), ...Object.keys(next.fields)])) {
        const a = JSON.stringify(before.fields[k] ?? null);
        const b = JSON.stringify(next.fields[k] ?? null);
        if (a !== b) changes[`field.${k}`] = { from: JSON.parse(a), to: JSON.parse(b) };
      }
      for (const k of new Set([...before.extras.map((x) => x.key), ...next.extras.map((x) => x.key)])) {
        const a = JSON.stringify(before.extras.find((x) => x.key === k) ?? null);
        const b = JSON.stringify(next.extras.find((x) => x.key === k) ?? null);
        if (a !== b) changes[`added.${k}`] = { from: JSON.parse(a), to: JSON.parse(b) };
      }
      await this.audit.record(tx, { action: 'form.changed', resourceType: 'form_settings', resourceId: storeKey(key), changes });
    });
  }

  /** The HR Workspaces and whether each one manages forms. */
  managers(): Promise<FormManagersView> {
    return this.db.tenant(async (tx) => {
      const canChange = await isSuperWorkspace(tx, requestContext.tenantActor().membershipId);
      const ws = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { projection: { name: 1 }, sort: { name: 1 } });
      const saved = new Map((await tx.collection('level_permissions').find({ subject_type: 'hr_workspace' }, { projection: { subject_id: 1, permissions: 1 } }))
        .map((r) => [r.subject_id as string, (r.permissions as Record<string, boolean> | undefined)?.[FORMS_SWITCH] === true]));
      return {
        canChange,
        workspaces: [{ id: CENTRAL_GROUP, name: 'Central HR (all HR Workspaces)' }, ...ws.map((w) => ({ id: w.id as string, name: w.name as string }))]
          .map((w) => ({ ...w, on: saved.get(w.id) ?? false })),
      };
    });
  }

  /** Hands Form management to an HR Workspace or takes it back (Super Workspace only; the same switch as Workspace Permissions). */
  async setManager(input: z.infer<typeof formManagerInput>): Promise<FormManagersView> {
    await this.permissions.save({ level: 'hr', groupId: input.groupId, permissions: { [FORMS_SWITCH]: input.on } });
    return this.managers();
  }
}

const keyParam = z.enum(FORM_KEYS);

/** Form management: every form's fields, set up from one page and read by every form that shows them. */
@Controller('forms')
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get()
  @Doc({ summary: 'Every form that can be set up, with its field counts' })
  list() {
    return this.forms.list();
  }

  @Get('managers')
  @Doc({ summary: 'The HR Workspaces and whether each one manages forms' })
  managers() {
    return this.forms.managers();
  }

  @Put('managers')
  @Doc({ summary: 'Hand Form management to an HR Workspace, or take it back (Super Workspace only)', body: formManagerInput })
  setManager(@Body(new ZodPipe(formManagerInput)) body: z.infer<typeof formManagerInput>) {
    return this.forms.setManager(body);
  }

  @Get(':key')
  @Doc({ summary: "One form: its fields' rules, its added fields and its custom fields" })
  get(@Param('key', new ZodPipe(keyParam)) key: FormKey) {
    return this.forms.get(key);
  }

  @Put(':key')
  @Doc({ summary: "Set up a form's fields (Super Workspace, or an HR Workspace it handed Form management to)", body: formSettingsInput })
  save(@Param('key', new ZodPipe(keyParam)) key: FormKey, @Body() body: unknown) {
    return this.forms.save(key, body);
  }
}
