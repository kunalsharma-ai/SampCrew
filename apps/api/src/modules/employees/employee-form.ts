import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import {
  CENTRAL_GROUP, companyFieldState, FORMS_SWITCH, DEFAULT_EMPLOYEE_FORM, EMPLOYEE_FORM_SWITCH, EMPLOYEE_FORM_FIELDS, employeeFormSettingsInput, missingEmployeeFields, builtInFieldType, settingsProblem, resolveEmployeeForm, workEmailDomainError, workspaceFieldRules,
  type EmployeeFormSettings, type EmployeeFormSettingsInput, type FieldState,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { isSuperWorkspace } from '../communication/identity';

const FORM = 'employee_create';

/** The Add Employee form's configuration as stored (defaults filled in). */
export async function employeeFormOf(tx: TenantTx): Promise<EmployeeFormSettingsInput & { updatedAt: Date | null; updatedBy: string | null }> {
  const row = await tx.collection('form_settings').findOne({ form_key: FORM });
  const parsed = employeeFormSettingsInput.safeParse(row?.settings ?? DEFAULT_EMPLOYEE_FORM);
  return { ...(parsed.success ? parsed.data : DEFAULT_EMPLOYEE_FORM), updatedAt: (row?.updated_at as Date | undefined) ?? null, updatedBy: (row?.updated_by_membership_id as string | undefined) ?? null };
}

/** Where the Super Workspace keeps its field rules (Workspaces > Field management): locks for all, one HR Workspace's own. */
export const FIELD_RULES_ALL = 'workspace_fields:all';
export const fieldRulesKey = (hrWorkspaceId: string) => `workspace_fields:hr:${hrWorkspaceId}`;

/** Fields the Super Workspace locked for every HR Workspace. */
export async function fieldLocksOf(tx: TenantTx): Promise<Set<string>> {
  const row = await tx.collection('form_settings').findOne({ form_key: FIELD_RULES_ALL });
  return new Set(Object.entries(((row?.settings as { fields?: Record<string, string> } | undefined)?.fields ?? {})).filter(([, v]) => v === 'locked').map(([k]) => k));
}

/** The company form as field states (every HR Workspace). */
export async function companyFieldStates(tx: TenantTx, opts: { defaults?: boolean } = {}): Promise<Record<string, FieldState>> {
  const s = await employeeFormOf(tx);
  const locks = await fieldLocksOf(tx);
  return Object.fromEntries(resolveEmployeeForm(s, opts).map((r) => [r.key, companyFieldState(r, locks.has(r.key) && !r.locked)]));
}

/**
 * The values of a hire as the form's field keys see them (1 December 2026): the address parts, a manager typed by
 * name, a department typed in and the salary breakup count as filled in.
 */
export function hireFieldValues(v: Record<string, unknown>): Record<string, unknown> {
  const a = (v.address ?? {}) as Record<string, unknown>;
  return {
    ...v,
    country: a.country, state: a.state, city: a.city, postalCode: a.postalCode, address: a.line1,
    departmentId: v.departmentId || v.departmentName,
    managerEmployeeId: v.managerEmployeeId || v.managerName,
    hrManager: v.hrManagerEmployeeId || v.hrManagerName,
    compensation: v.compensation ? 'set' : undefined,
  };
}

/** One HR Workspace's own rules (null where it follows the company form). */
export async function ownFieldRulesOf(tx: TenantTx, hrWorkspaceId: string): Promise<Record<string, FieldState>> {
  const row = await tx.collection('form_settings').findOne({ form_key: fieldRulesKey(hrWorkspaceId) });
  return ((row?.settings as { fields?: Record<string, FieldState> } | undefined)?.fields ?? {});
}

/**
 * Refuses a new employee the Super Workspace's form rules do not accept (issue #89): a work email outside the company
 * domains when they are required, or a field it made required left empty. The same rules the form shows. Since
 * 30 November 2026 an HR Workspace can have its own rules (hidden, required, locked), and a locked field is filled by
 * the Super Workspace only.
 */
export async function checkEmployeeForm(tx: TenantTx, raw: Record<string, unknown>, place: { hrWorkspaceId: string | null; superWorkspace: boolean } = { hrWorkspaceId: null, superWorkspace: true }) {
  const values = hireFieldValues(raw);
  const base = await employeeFormOf(tx);
  // The default required fields (last name, personal phone, both emails) are the Add Employee form's own: imports and
  // recruitment hires follow only the rules the Super Workspace saved.
  const states = workspaceFieldRules(await companyFieldStates(tx, { defaults: raw.form === 'add_employee' }), place.hrWorkspaceId ? await ownFieldRulesOf(tx, place.hrWorkspaceId) : null);
  // A field deleted in Form management is off the form for every HR Workspace, whatever its own rules say.
  for (const r of resolveEmployeeForm(base)) if (r.deleted) states[r.key] = 'hidden';
  const fields: Record<string, string> = {};
  // A locked field is the Super Workspace's to fill: an HR Workspace leaves it empty.
  if (!place.superWorkspace) {
    for (const f of EMPLOYEE_FORM_FIELDS) {
      // The probation period always has a value (6 months unless changed), so it is never "filled" by HR.
      if (f.key === 'probationMonths') continue;
      const v = values[f.key];
      if (states[f.key] === 'locked' && v !== undefined && v !== null && v !== '') fields[f.key] = `Only the Super Workspace fills ${f.label.toLowerCase()}. Leave it empty.`;
    }
  }
  const s = {
    ...base,
    fields: Object.fromEntries(EMPLOYEE_FORM_FIELDS.map((f) => {
      const st = states[f.key] ?? 'optional';
      const rule = base.fields[f.key as keyof typeof base.fields];
      return [f.key, { ...(rule ?? { label: null, hint: null, placeholder: null }), visible: st !== 'hidden', required: st === 'required' || (st === 'locked' && place.superWorkspace && Boolean(rule?.required)) }];
    })) as EmployeeFormSettingsInput['fields'],
  };
  Object.assign(fields, missingEmployeeFields(values, s, { designationTyped: !!values.designationName }));
  const domain = workEmailDomainError(values.workEmail as string | undefined, s);
  if (domain) fields.workEmail = domain;
  if (Object.keys(fields).length) {
    throw Errors.validation(Object.entries(fields).map(([path, message]) => ({ path, message })));
  }
}

/** Whether the person is an HR Workspace admin whose HR Workspace has one of these Workspace Permissions switches on. */
export async function hasHrFormSwitch(tx: TenantTx, switches: readonly string[]): Promise<boolean> {
  const me = requestContext.tenantActor().membershipId;
  const roles = await tx.collection('role_assignments').find({ membership_id: me }, { projection: { role_id: 1, constraints: 1 } });
  if (!roles.length) return false;
  const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
  const mine = roles.filter((r) => hrRole && r.role_id === hrRole.id);
  if (!mine.length) return false;
  const groups = mine.some((r) => !((r.constraints?.hrWorkspaceIds ?? []) as string[]).length)
    ? [CENTRAL_GROUP]
    : [...new Set(mine.flatMap((r) => (r.constraints?.hrWorkspaceIds ?? []) as string[]))];
  // A switch never saved has its default: "Set up the Add Employee form" is on by default (Kunal, 1 December 2026),
  // "Manage Form management" is off until the Super Workspace hands it over.
  const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace', subject_id: { $in: groups } }, { projection: { subject_id: 1, permissions: 1 } });
  return groups.some((g) => {
    const p = saved.find((r) => r.subject_id === g)?.permissions as Record<string, boolean> | undefined;
    return switches.some((k) => (k === EMPLOYEE_FORM_SWITCH ? p?.[k] !== false : p?.[k] === true));
  });
}

/**
 * Who sets up forms (1 December 2026): the Super Workspace, and an HR Workspace admin whose HR Workspace the Super
 * Workspace handed Form management to ("Manage Form management", FORMS_SWITCH). Employee forms (Add Employee, the
 * profile and custom employee fields, salary components) also follow the narrower "Set up the Add Employee form".
 */
export async function mayManageForms(tx: TenantTx, opts: { employeeForms?: boolean } = {}): Promise<boolean> {
  const ctx = requestContext.get()?.actor;
  if (!ctx || ctx.kind !== 'user') return false;
  if (await isSuperWorkspace(tx, requestContext.tenantActor().membershipId)) return true;
  return hasHrFormSwitch(tx, opts.employeeForms ? [FORMS_SWITCH, EMPLOYEE_FORM_SWITCH] : [FORMS_SWITCH]);
}

/** Who sets up the Add Employee form (fields, rules, custom employee fields, salary components). */
export const mayConfigureEmployeeForm = (tx: TenantTx) => mayManageForms(tx, { employeeForms: true });

@Injectable()
export class EmployeeFormService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  get(): Promise<EmployeeFormSettings> {
    return this.db.tenant(async (tx) => {
      const s = await employeeFormOf(tx);
      const by = s.updatedBy ? (await membershipUserNames(tx, [s.updatedBy])).get(s.updatedBy) ?? null : null;
      return {
        workEmailDomains: s.workEmailDomains, enforceWorkEmailDomain: s.enforceWorkEmailDomain, fields: s.fields, resolved: resolveEmployeeForm(s),
        updatedAt: s.updatedAt ? s.updatedAt.toISOString() : null, updatedBy: by, canChange: await mayConfigureEmployeeForm(tx),
        workspaceRules: await this.workspaceRules(tx),
      };
    });
  }

  /** The field states each place's form uses: 'all' (the company form with its locks) and each active HR Workspace. */
  private async workspaceRules(tx: TenantTx): Promise<Record<string, Record<string, FieldState>>> {
    const company = await companyFieldStates(tx);
    const out: Record<string, Record<string, FieldState>> = { all: company };
    const rows = await tx.collection('form_settings').find({ form_key: { $regex: '^workspace_fields:hr:' } });
    for (const r of rows) {
      const id = (r.form_key as string).slice('workspace_fields:hr:'.length);
      out[id] = workspaceFieldRules(company, (r.settings as { fields?: Record<string, FieldState> } | undefined)?.fields);
    }
    return out;
  }

  async save(input: EmployeeFormSettingsInput) {
    for (const [k, r] of Object.entries(input.fields)) {
      const f = EMPLOYEE_FORM_FIELDS.find((x) => x.key === k) as { label: string; locked?: boolean } | undefined;
      const bad = r && f ? settingsProblem(k, r, r.label || f.label, { locked: !!f.locked, builtInType: builtInFieldType(k) }) : null;
      if (bad) throw Errors.validation([{ path: `fields.${k}`, message: bad }]);
    }
    await this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      if (!(await mayConfigureEmployeeForm(tx))) throw Errors.forbidden('Only the Super Workspace sets up forms, or an HR Workspace it handed Form management to');
      const before = await employeeFormOf(tx);
      await tx.collection('form_settings').upsert({ form_key: FORM }, { form_key: FORM, settings: input, updated_by_membership_id: me }, { $set: { settings: input, updated_by_membership_id: me }, $inc: { version: 1 } });
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      if (JSON.stringify(before.workEmailDomains) !== JSON.stringify(input.workEmailDomains)) changes.workEmailDomains = { from: before.workEmailDomains, to: input.workEmailDomains };
      if (before.enforceWorkEmailDomain !== input.enforceWorkEmailDomain) changes.enforceWorkEmailDomain = { from: before.enforceWorkEmailDomain, to: input.enforceWorkEmailDomain };
      for (const k of new Set([...Object.keys(before.fields), ...Object.keys(input.fields)])) {
        const a = JSON.stringify(before.fields[k as keyof typeof before.fields] ?? null);
        const b = JSON.stringify(input.fields[k as keyof typeof input.fields] ?? null);
        if (a !== b) changes[`field.${k}`] = { from: JSON.parse(a), to: JSON.parse(b) };
      }
      await this.audit.record(tx, { action: 'employee_form.changed', resourceType: 'form_settings', resourceId: FORM, changes });
    });
    return this.get();
  }
}

/** The Add Employee form's configuration (Super Workspace Admin): work email domains and each field's rule. */
@Controller('employee-form')
export class EmployeeFormController {
  constructor(private readonly form: EmployeeFormService) {}

  @Get()
  @Doc({ summary: 'The Add Employee form: company work email domains and which fields are shown, required, renamed' })
  get() {
    return this.form.get();
  }

  @Put()
  @Doc({ summary: 'Configure the Add Employee form (Super Workspace only)', body: employeeFormSettingsInput })
  save(@Body(new ZodPipe(employeeFormSettingsInput)) body: EmployeeFormSettingsInput) {
    return this.form.save(body);
  }
}
