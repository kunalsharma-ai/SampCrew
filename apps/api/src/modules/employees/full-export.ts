import { type CompensationComponent, EMPLOYEE_IMPORT_FIELDS, fieldValueText, normaliseRoleTags } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import { compensationSettingsOf } from './compensation.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * Everything stored about people, one row each (2 December 2026, Kunal: "export should give all the information, the
 * salary and everything I entered"). The columns are the Import employees template's own headings, in the same
 * order, then the salary components, then the company's custom employee fields, then the record's status columns.
 * So a full export opens in the importer again with every column matched.
 *
 * Bank and ID numbers are filled only for people whose sensitive details the caller may see, and salaries only when
 * the caller sees salaries (HR who add employees, or payroll); otherwise those cells stay empty.
 */
export async function fullExportTable(
  tx: TenantTx,
  ids: string[],
  opts: { sensitiveIds: Set<string>; seesPay: boolean; dec: (v: string | null | undefined) => string | null; fieldVisible: (d: Doc) => boolean },
): Promise<{ headers: string[]; rows: (string | number | null)[][] }> {
  const people: Doc[] = [];
  for (let i = 0; i < ids.length; i += 2000) people.push(...(await tx.collection('employees').find({ id: { $in: ids.slice(i, i + 2000) } })));
  const order = new Map(ids.map((id, i) => [id, i]));
  people.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const byIds = async (table: string, list: unknown[]) => {
    const want = [...new Set(list.filter(Boolean))] as string[];
    return new Map(want.length ? (await tx.collection(table).find({ id: { $in: want } })).map((r) => [r.id as string, r]) : []);
  };
  const [departments, designations, locations, entities] = await Promise.all([
    byIds('departments', people.map((p) => p.current_department_id)),
    byIds('designations', people.map((p) => p.current_designation_id)),
    byIds('locations', people.map((p) => p.current_location_id)),
    byIds('legal_entities', people.map((p) => p.current_legal_entity_id)),
  ]);
  const managers = await byIds('employees', people.flatMap((p) => [p.current_manager_employee_id, p.hr_manager_employee_id]));
  const nameOf = (e: Doc | undefined) => (e ? [e.first_name, e.last_name].filter(Boolean).join(' ') : '');
  const inIds = { employee_id: { $in: ids } };
  const profiles = new Map((await tx.collection('employee_profiles').find(inIds)).map((p) => [p.employee_id as string, p]));
  const sensitive = opts.sensitiveIds.size
    ? new Map((await tx.collection('employee_sensitive').find({ employee_id: { $in: [...opts.sensitiveIds] } })).map((s) => [s.employee_id as string, s]))
    : new Map<string, Doc>();
  // The salary in force today: the latest breakup that has started.
  const today = new Date().toISOString().slice(0, 10);
  const pay = new Map<string, Doc>();
  if (opts.seesPay) {
    for (const c of await tx.collection('employee_compensations').find({ ...inIds, effective_from: { $lte: today } }, { sort: { effective_from: 1, created_at: 1 } })) pay.set(c.employee_id as string, c);
  }
  const salary = await compensationSettingsOf(tx);
  const components: Pick<CompensationComponent, 'key' | 'label'>[] = [...salary.components];
  // A component someone is paid that the company has since removed still gets a column.
  for (const c of pay.values()) for (const l of (c.lines ?? []) as Doc[]) if (!components.some((x) => x.key === l.key)) components.push({ key: l.key, label: l.label });
  const custom = (await tx.collection('custom_fields').find({ entity: 'employee' }, { sort: { position: 1, created_at: 1 } })).filter((d) => d.type !== 'file' && opts.fieldVisible(d));
  const values = new Map<string, Map<string, unknown>>();
  if (custom.length) {
    for (const v of await tx.collection('custom_field_values').find({ entity: 'employee', record_id: { $in: ids }, field_id: { $in: custom.map((d) => d.id) } })) {
      if (!values.has(v.record_id)) values.set(v.record_id, new Map());
      values.get(v.record_id)!.set(v.field_id, v.value);
    }
  }
  const assets = new Map<string, string[]>();
  const held = await tx.collection('asset_assignments').find({ employee_id: { $in: ids }, status: 'active' }, { projection: { asset_id: 1, employee_id: 1 } });
  const codes = await byIds('assets', held.map((h) => h.asset_id));
  for (const h of held) {
    const code = codes.get(h.asset_id)?.asset_code as string | undefined;
    if (code) assets.set(h.employee_id, [...(assets.get(h.employee_id) ?? []), code]);
  }
  // Customised field rules may have dropped an import column; the template columns stay the full list.
  const template = EMPLOYEE_IMPORT_FIELDS.filter((f) => f.key !== 'fullName' && f.key !== 'salaryEffectiveFrom');
  const headers = [
    ...template.map((f) => f.label),
    ...components.map((c) => `${c.label} (monthly)`), 'Salary effective from', 'Salary currency', 'Gross salary (monthly)', 'CTC (yearly)',
    ...custom.map((d) => d.label as string),
    'Status', 'Last working day', 'Exit reason',
  ];
  const months = (from?: string | null, to?: string | null) => {
    if (!from || !to) return null;
    const [a, b] = [new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`)];
    return Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth());
  };
  const rows = people.map((e) => {
    const p = profiles.get(e.id) ?? {};
    const s = sensitive.get(e.id);
    const addr = (p.address?.current ?? {}) as Doc;
    const em = ((p.emergency?.contacts ?? []) as Doc[])[0] ?? {};
    const manager = managers.get(e.current_manager_employee_id);
    const c = pay.get(e.id);
    const line = (key: string) => ((c?.lines ?? []) as Doc[]).find((l) => l.key === key)?.monthly ?? null;
    const v: Record<string, string | number | null> = {
      employeeCode: e.employee_code, firstName: e.first_name, lastName: e.last_name ?? '', preferredName: e.preferred_name ?? null,
      workEmail: e.work_email ?? null, personalEmail: e.personal_email ?? null, phone: e.phone ?? null, officePhone: e.office_phone ?? null,
      dateOfBirth: e.date_of_birth ?? null, gender: e.gender ?? null, nationality: p.nationality ?? null, maritalStatus: p.marital_status ?? null, bloodGroup: p.blood_group ?? null,
      addressLine1: addr.line1 ?? null, addressLine2: addr.line2 ?? null, city: addr.city ?? null, state: addr.state ?? null, postalCode: addr.postalCode ?? null, country: addr.country ?? null,
      emergencyName: em.name ?? null, emergencyRelationship: em.relationship ?? null, emergencyPhone: em.phone ?? null,
      department: departments.get(e.current_department_id)?.name ?? null, designation: designations.get(e.current_designation_id)?.name ?? null,
      location: locations.get(e.current_location_id)?.name ?? null, legalEntity: entities.get(e.current_legal_entity_id)?.name ?? null,
      dateOfJoining: e.date_of_joining ?? null, confirmationDate: e.confirmation_date ?? null,
      managerCode: manager?.employee_code ?? null, managerName: manager ? nameOf(manager) : (e.manager_name ?? null),
      hrManagerName: e.hr_manager_employee_id ? nameOf(managers.get(e.hr_manager_employee_id)) : (e.hr_manager_name ?? null),
      roleTags: normaliseRoleTags(e.role_tags).map((t) => t.label).join('; ') || null,
      probationMonths: months(e.date_of_joining, e.probation_end_date), employmentType: e.employment_type ?? null, grade: e.current_grade ?? null,
      highestQualification: p.education?.highestQualification ?? null, skills: ((p.skills?.skills ?? []) as string[]).join('; ') || null,
      pan: s ? opts.dec(s.tax_id_enc) : null, aadhaar: s ? opts.dec(s.national_id_enc) : null,
      bankAccountNumber: s ? opts.dec(s.bank_account_enc) : null, ifsc: s ? opts.dec(s.bank_routing_enc) : null,
      bankName: s?.bank_name ?? null, accountHolderName: s?.account_holder_name ?? null, bankBranch: s?.bank_branch ?? null,
      assetCodes: (assets.get(e.id) ?? []).join('; ') || null,
    };
    const minor = (n: unknown) => (typeof n === 'number' ? (n / 100).toFixed(2) : null);
    return [
      ...template.map((f) => v[f.key] ?? null),
      ...components.map((x) => line(x.key)), c?.effective_from ?? null, c?.currency ?? null, minor(c?.gross_monthly_minor), minor(c?.ctc_annual_minor),
      ...custom.map((d) => {
        const raw = values.get(e.id)?.get(d.id);
        return raw === undefined || raw === null ? null : fieldValueText({ type: d.type, options: d.options ?? [], config: d.config ?? {} } as never, raw);
      }),
      e.status ?? null, e.last_working_day ?? null, e.exit_reason ?? null,
    ];
  });
  return { headers, rows };
}
