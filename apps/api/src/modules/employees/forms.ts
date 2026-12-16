import { Body, Controller, Delete, Get, Injectable, Param, Put } from '@nestjs/common';
import {
  CENTRAL_GROUP, employeeFormSettingsInput, FORM_KEYS, FORM_OF_ENTITY, formDefinition, formFieldRule, formManagerInput, formRulesError, FORMS, FORMS_SWITCH, extrasSettingsError,
  formSettingsInput, liveExtras, type FormKey, type FormManagersView, type FormSettingsInput, type FormSummary, type FormView,
} from '@crew/contracts';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { isSuperWorkspace } from '../communication/identity';
import { workLevelOf } from '../../platform/entitlements/entitlements.service';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { WorkspacePermissionsService } from '../workspace-permissions/workspace-permissions.service';
import { EmployeeFormService, employeeFormOf, mayManageForms } from './employee-form';
import { resolvedOf, storedRules, storeKey } from './form-rules';

export { checkFormRules, formExtrasFor, formExtrasOf, formRulesOf, formValuesOf, saveFormExtras } from './form-rules';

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
      // The "i" text of custom fields is kept once per record type (employee fields: with the Employee profile form).
      const cf = form.entity ? (FORM_OF_ENTITY[form.entity] === key ? s.fields : (await storedRules(tx, FORM_OF_ENTITY[form.entity])).fields) : {};
      return {
        form,
        resolved: resolvedOf(key, s),
        // Archived fields only for those who manage forms, who can bring them back.
        customFields: (canChange ? customFields : customFields.filter((f) => !f.archivedAt)).map((f) => ({ ...f, info: cf[`cf_${f.key}`]?.info ?? null })),
        extras: canChange ? s.extras : liveExtras(s.extras),
        ...(extra ? { workEmailDomains: extra.workEmailDomains, enforceWorkEmailDomain: extra.enforceWorkEmailDomain } : {}),
        updatedAt: s.updatedAt ? s.updatedAt.toISOString() : null,
        updatedBy: by,
        canChange,
        viewerLevel: await workLevelOf(tx, requestContext.tenantActor().membershipId),
      };
    });
  }

  async save(key: FormKey, body: unknown): Promise<FormView> {
    const form = formDefinition(key);
    if (!form) throw Errors.notFound('Form');
    if (key === 'add_employee') {
      const parsed = employeeFormSettingsInput.safeParse(body);
      if (!parsed.success) throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      await this.employeeForm.save(parsed.data);
      return this.get(key);
    }
    const parsed = formSettingsInput.safeParse(body);
    if (!parsed.success) throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const input = parsed.data;
    const bad = formRulesError(form, input.fields);
    if (bad) throw Errors.validation([{ path: 'fields', message: bad }]);
    const badExtra = extrasSettingsError(input.extras);
    if (badExtra) throw Errors.validation([{ path: 'extras', message: badExtra }]);
    if (form.entity && input.extras.length) throw Errors.validation([{ path: 'extras', message: 'Add fields to this form under Added fields: they are kept with each record' }]);
    const taken = new Set(form.builtIn.map((f) => f.key));
    for (const x of input.extras) if (taken.has(x.key)) throw Errors.validation([{ path: 'extras', message: `${x.label}: the form already has a field ${x.key}` }]);
    // Custom fields' "i" text saved with this form is kept (it is changed one field at a time).
    const prev = await this.db.tenant((tx) => storedRules(tx, key));
    const cfKept = Object.fromEntries(Object.entries(prev.fields).filter(([k]) => k.startsWith('cf_') && !(k in input.fields)));
    await this.store(key, { ...input, fields: { ...cfKept, ...input.fields } }, form.entity === 'employee');
    return this.get(key);
  }

  /**
   * Deletes one field from a form (1 December 2026, Delete centre): a built-in field or a field added to the form is
   * marked deleted (it can be brought back under "Deleted fields"); a custom field of the form's record type is
   * archived (its values stay until it is deleted for good in the Delete centre). Asks for the password like every
   * delete, and Recently deleted can restore it.
   */
  async deleteField(key: FormKey, field: string): Promise<FormView> {
    const form = formDefinition(key);
    if (!form) throw Errors.notFound('Form');
    const view = await this.get(key);
    if (!view.canChange) throw Errors.forbidden('Only the Super Workspace sets up forms, or an HR Workspace it handed Form management to');
    const builtIn = view.resolved.find((f) => f.key === field);
    if (builtIn) {
      if (builtIn.core) throw Errors.conflict('cannot_delete', `${builtIn.label} stays on the form: ${builtIn.core}`);
      if (builtIn.deleted) throw Errors.notFound('Field');
      const stored = await this.db.tenant((tx) => storedRules(tx, key));
      const fields = { ...stored.fields, [field]: formFieldRuleDefaults({ ...(stored.fields[field] ?? {}), visible: builtIn.visible, deleted: true, required: false }) };
      if (key === 'add_employee') return this.save(key, { workEmailDomains: view.workEmailDomains ?? [], enforceWorkEmailDomain: view.enforceWorkEmailDomain ?? false, fields });
      return this.save(key, { fields, extras: stored.extras });
    }
    const extra = view.extras.find((x) => x.key === field && !x.deleted);
    if (extra) {
      const stored = await this.db.tenant((tx) => storedRules(tx, key));
      return this.save(key, { fields: stored.fields, extras: stored.extras.map((x) => (x.key === field ? { ...x, deleted: true, required: false } : x)) });
    }
    const custom = view.customFields.find((c) => c.key === field && !c.archivedAt);
    if (custom && form.entity) {
      await this.db.tenant(async (tx) => {
        await tx.collection('custom_fields').updateOne({ entity: form.entity, key: field }, { $set: { archived_at: new Date(), updated_by_membership_id: requestContext.tenantActor().membershipId } });
        await this.audit.record(tx, { action: 'form.field_deleted', resourceType: 'custom_fields', resourceId: custom.id, metadata: { form: key, field } });
      });
      return this.get(key);
    }
    throw Errors.notFound('Field');
  }

  /** The "i" text of one custom field (kept with the form its record type's custom fields belong to). */
  async saveCustomInfo(key: FormKey, fieldKey: string, info: string | null): Promise<FormView> {
    const form = formDefinition(key);
    if (!form?.entity) throw Errors.notFound('Form');
    const home = FORM_OF_ENTITY[form.entity];
    await this.db.tenant(async (tx) => {
      if (!(await mayManageForms(tx, { employeeForms: form.entity === 'employee' }))) throw Errors.forbidden('Only the Super Workspace sets up forms, or an HR Workspace it handed Form management to');
      if (!(await tx.collection('custom_fields').exists({ entity: form.entity, key: fieldKey }))) throw Errors.notFound('Field');
      const row = await tx.collection('form_settings').findOne({ form_key: storeKey(home) });
      const prev = formSettingsInput.safeParse(row?.settings ?? { fields: {} });
      const next: FormSettingsInput = prev.success ? prev.data : { fields: {}, extras: [] };
      const was = next.fields[`cf_${fieldKey}`]?.info ?? null;
      next.fields[`cf_${fieldKey}`] = formFieldRuleDefaults({ info });
      const me = requestContext.tenantActor().membershipId;
      await tx.collection('form_settings').upsert(
        { form_key: storeKey(home) },
        { form_key: storeKey(home), settings: next, updated_by_membership_id: me },
        { $set: { settings: next, updated_by_membership_id: me }, $inc: { version: 1 } },
      );
      await this.audit.record(tx, { action: 'form.changed', resourceType: 'form_settings', resourceId: storeKey(home), changes: { [`info.${fieldKey}`]: { from: was, to: info } } });
    });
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
      const next: FormSettingsInput = { fields: input.fields, extras: [...input.extras, ...gone] };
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
const infoInput = z.object({ info: z.string().trim().max(500).nullable() }).strict();
const formFieldRuleDefaults = (over: Partial<FormSettingsInput['fields'][string]>) => formFieldRule.parse(over);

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

  @Put(':key/custom-info/:field')
  @Doc({ summary: 'The text of the "i" button of one custom field', body: infoInput })
  saveCustomInfo(@Param('key', new ZodPipe(keyParam)) key: FormKey, @Param('field', new ZodPipe(z.string().regex(/^[a-z][a-z0-9_]{1,40}$/))) field: string, @Body(new ZodPipe(infoInput)) body: z.infer<typeof infoInput>) {
    return this.forms.saveCustomInfo(key, field, body.info || null);
  }

  @Delete(':key/fields/:field')
  @Doc({ summary: 'Delete one field from a form (password; Bring back under Deleted fields, or restore from Recently deleted)' })
  deleteField(@Param('key', new ZodPipe(keyParam)) key: FormKey, @Param('field', new ZodPipe(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,48}$/))) field: string) {
    return this.forms.deleteField(key, field);
  }

  @Put(':key')
  @Doc({ summary: "Set up a form's fields (Super Workspace, or an HR Workspace it handed Form management to)", body: formSettingsInput })
  save(@Param('key', new ZodPipe(keyParam)) key: FormKey, @Body() body: unknown) {
    return this.forms.save(key, body);
  }
}
