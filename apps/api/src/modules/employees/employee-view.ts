import { ACCESS_LEVEL_LABEL } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import { levelRoles } from '../members/access';
import { roleTagsFor } from '../org-hierarchy/role-tags';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

export interface EmployeeRow {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  displayName: string;
  workEmail: string | null;
  status: string;
  dateOfJoining: string;
  probationEndDate: string | null;
  confirmationDate: string | null;
  lastWorkingDay: string | null;
  legalEntityId: string | null;
  departmentId: string | null;
  locationId: string | null;
  designationId: string | null;
  managerEmployeeId: string | null;
  grade: string | null;
  employmentType: string;
  membershipId: string | null;
  [key: string]: unknown;
}

/** "Preferred or first name, last name", as the directory shows a person. */
export function displayName(e: { preferred_name?: string | null; first_name: string; last_name?: string | null }): string {
  return `${e.preferred_name ?? e.first_name} ${e.last_name ?? ''}`.trim();
}

/** "First name, last name" as on official records (issue #89: HR lists show the legal name, not the preferred one). */
export function legalName(e: { first_name: string; last_name?: string | null }): string {
  return `${e.first_name} ${e.last_name ?? ''}`.trim();
}

const uniq = (ids: unknown[]) => [...new Set(ids.filter((x): x is string => typeof x === 'string'))];

/** Values of one field of rows in a table, by id, for the given ids. */
export async function fieldById(tx: TenantTx, table: string, ids: unknown[], field = 'name'): Promise<Map<string, string>> {
  const list = uniq(ids);
  if (!list.length) return new Map();
  const rows = await tx.collection(table).find({ id: { $in: list } }, { projection: { [field]: 1 } });
  return new Map(rows.map((r) => [r.id as string, r[field] as string]));
}

/** Employees by id: their display name and login, for showing who did something or who someone reports to. */
export async function employeeNames(tx: TenantTx, ids: unknown[]): Promise<Map<string, { name: string; membershipId: string | null; doc: Doc }>> {
  const list = uniq(ids);
  if (!list.length) return new Map();
  const rows = await tx.collection('employees').find({ id: { $in: list } });
  return new Map(rows.map((e) => [e.id as string, { name: displayName(e as never), membershipId: (e.membership_id as string | null) ?? null, doc: e }]));
}

/**
 * Employee documents as the API shows them (the PostgreSQL EMPLOYEE_COLUMNS view): placement names, the manager's
 * name and the login status, loaded in one batch per referenced table.
 */
export async function employeeViews(tx: TenantTx, docs: Doc[]): Promise<EmployeeRow[]> {
  if (!docs.length) return [];
  const [entities, departments, locations, designations, managers, logins] = await Promise.all([
    fieldById(tx, 'legal_entities', docs.map((e) => e.current_legal_entity_id)),
    fieldById(tx, 'departments', docs.map((e) => e.current_department_id)),
    fieldById(tx, 'locations', docs.map((e) => e.current_location_id)),
    fieldById(tx, 'designations', docs.map((e) => e.current_designation_id)),
    employeeNames(tx, [...docs.map((e) => e.current_manager_employee_id), ...docs.map((e) => e.hr_manager_employee_id)]),
    fieldById(tx, 'memberships', docs.map((e) => e.membership_id), 'status'),
  ]);
  const [spaces, levels] = await Promise.all([fieldById(tx, 'hr_workspaces', docs.map((e) => e.hr_workspace_id)), accessLevels(tx, docs.map((e) => e.membership_id))]);
  // Leadership tags from the one central source (given tags and those from the hierarchy).
  const tags = await roleTagsFor(tx, [...docs.map((e) => e.id), ...docs.map((e) => e.current_manager_employee_id), ...docs.map((e) => e.hr_manager_employee_id)]);
  return docs.map((e) => ({
    id: e.id,
    employeeCode: e.employee_code,
    firstName: e.first_name,
    lastName: e.last_name,
    preferredName: e.preferred_name ?? null,
    displayName: displayName(e as never),
    legalName: legalName(e as never),
    workEmail: e.work_email ?? null,
    personalEmail: e.personal_email ?? null,
    phone: e.phone ?? null,
    dateOfBirth: e.date_of_birth ?? null,
    gender: e.gender ?? null,
    dateOfJoining: e.date_of_joining,
    probationEndDate: e.probation_end_date ?? null,
    confirmationDate: e.confirmation_date ?? null,
    /** HR already said to go ahead with this Confirmed on date (confirmation reminders, 10 December 2026). */
    confirmationApproved: Boolean(e.confirmation_date && e.confirmation_decision?.for === e.confirmation_date),
    joinedAs: e.joined_as ?? 'new_joiner',
    employmentType: e.employment_type,
    status: e.status,
    resignationDate: e.resignation_date ?? null,
    lastWorkingDay: e.last_working_day ?? null,
    exitType: e.exit_type ?? null,
    exitReason: e.exit_reason ?? null,
    legalEntityId: e.current_legal_entity_id ?? null,
    legalEntityName: entities.get(e.current_legal_entity_id) ?? null,
    departmentId: e.current_department_id ?? null,
    departmentName: departments.get(e.current_department_id) ?? null,
    locationId: e.current_location_id ?? null,
    locationName: locations.get(e.current_location_id) ?? null,
    designationId: e.current_designation_id ?? null,
    designationName: designations.get(e.current_designation_id) ?? null,
    managerEmployeeId: e.current_manager_employee_id ?? null,
    // A reporting manager typed by name who is not in SampCrew (yet) is kept as typed (Add Employee, 1 December 2026).
    managerName: managers.get(e.current_manager_employee_id)?.name ?? e.manager_name ?? null,
    hrManagerEmployeeId: e.hr_manager_employee_id ?? null,
    hrManagerName: managers.get(e.hr_manager_employee_id)?.name ?? e.hr_manager_name ?? null,
    // Role tags (1 December 2026): shown next to the person's name, their reporting manager's and their HR manager's.
    roleTags: tags.get(e.id) ?? [],
    managerRoleTags: tags.get(e.current_manager_employee_id) ?? [],
    hrManagerRoleTags: tags.get(e.hr_manager_employee_id) ?? [],
    officePhone: e.office_phone ?? null,
    workArrangement: e.work_arrangement ?? null,
    invitedAt: e.invited_at ? new Date(e.invited_at).toISOString() : null,
    grade: e.current_grade ?? null,
    membershipId: e.membership_id ?? null,
    loginStatus: logins.get(e.membership_id) ?? null,
    createdAt: e.created_at,
    photoUpdatedAt: e.photo_updated_at ?? null,
    defaultShiftId: e.default_shift_id ?? null,
    // The HR Workspace the person belongs to (null: the company's central group) and their workspace access.
    hrWorkspaceId: e.hr_workspace_id ?? null,
    hrWorkspaceName: spaces.get(e.hr_workspace_id) ?? null,
    accessLevel: e.membership_id ? (levels.get(e.membership_id) ?? 'employee') : null,
    accessLabel: e.membership_id ? ACCESS_LEVEL_LABEL[`${levels.get(e.membership_id) ?? 'employee'}_workspace` as keyof typeof ACCESS_LEVEL_LABEL] : null,
  }));
}

/** Each login's highest workspace access level: super, hr or employee (designations never count). */
export async function accessLevels(tx: TenantTx, membershipIds: unknown[]): Promise<Map<string, 'super' | 'hr' | 'employee'>> {
  const list = uniq(membershipIds);
  if (!list.length) return new Map();
  const ids = await levelRoles(tx);
  const superId = ids.get('super_workspace');
  const hrId = ids.get('hr_workspace');
  const rows = await tx.collection('role_assignments').find({ membership_id: { $in: list }, role_id: { $in: [superId, hrId].filter(Boolean) } }, { projection: { membership_id: 1, role_id: 1 } });
  const out = new Map<string, 'super' | 'hr' | 'employee'>(list.map((m) => [m, 'employee']));
  for (const r of rows) if (r.role_id === hrId && out.get(r.membership_id) !== 'super') out.set(r.membership_id, 'hr');
  for (const r of rows) if (r.role_id === superId) out.set(r.membership_id, 'super');
  return out;
}

/**
 * Copies the employment record in effect on `on` into each employee's current placement, and keeps their login's
 * membership in step (the employees_apply_current function and employees_sync_membership trigger in PostgreSQL).
 * Idempotent: run after every job change and daily, so future-dated changes take effect on their date.
 */
export async function applyCurrentPlacement(tx: TenantTx, on: string, employeeIds?: string[]): Promise<number> {
  const records = await tx.collection('employment_records').find(
    { effective_from: { $lte: on }, $or: [{ effective_to: null }, { effective_to: { $gte: on } }], ...(employeeIds ? { employee_id: { $in: employeeIds } } : {}) },
    { sort: { effective_from: -1 } },
  );
  const due = new Map<string, Doc>();
  for (const r of records) if (!due.has(r.employee_id)) due.set(r.employee_id, r);
  if (!due.size) return 0;
  const employees = await tx.collection('employees').find({ id: { $in: [...due.keys()] } });
  let n = 0;
  for (const e of employees) {
    const r = due.get(e.id)!;
    const next = {
      current_legal_entity_id: r.legal_entity_id ?? null,
      current_department_id: r.department_id ?? null,
      current_location_id: r.location_id ?? null,
      current_designation_id: r.designation_id ?? null,
      current_manager_employee_id: r.manager_employee_id ?? null,
      current_grade: r.grade ?? null,
      employment_type: r.employment_type,
    };
    if (Object.entries(next).every(([k, v]) => (e[k] ?? null) === v)) continue;
    await tx.collection('employees').updateOne({ id: e.id }, { $set: next });
    await syncMembership(tx, e.id);
    n++;
  }
  return n;
}

/**
 * An employee's login follows their placement: entity, department, location, manager (as a membership) and title.
 * People who report to this employee follow their manager's membership too.
 */
export async function syncMembership(tx: TenantTx, employeeId: string): Promise<void> {
  const e = await tx.collection('employees').findOne({ id: employeeId });
  if (!e?.membership_id) return;
  const manager = e.current_manager_employee_id ? await tx.collection('employees').findOne({ id: e.current_manager_employee_id }) : undefined;
  const designation = e.current_designation_id ? await tx.collection('designations').findOne({ id: e.current_designation_id }) : undefined;
  await tx.collection('memberships').updateOne(
    { id: e.membership_id },
    {
      $set: {
        legal_entity_id: e.current_legal_entity_id ?? null,
        department_id: e.current_department_id ?? null,
        location_id: e.current_location_id ?? null,
        manager_membership_id: manager?.membership_id ?? null,
        employee_id: e.id,
        ...(designation ? { title: designation.name } : {}),
      },
    },
  );
  const reports = await tx.collection('employees').find({ current_manager_employee_id: employeeId, membership_id: { $ne: null } }, { projection: { membership_id: 1 } });
  if (reports.length) await tx.collection('memberships').update({ id: { $in: reports.map((r) => r.membership_id) } }, { $set: { manager_membership_id: e.membership_id } });
}

/** True when making `managerId` the manager of `employeeId` would create a reporting loop (employees_no_manager_cycle). */
export async function managerCycle(tx: TenantTx, employeeId: string, managerId: string | null | undefined): Promise<boolean> {
  if (!managerId) return false;
  if (managerId === employeeId) return true;
  const managers = new Map(
    (await tx.collection('employees').find({ current_manager_employee_id: { $ne: null } }, { projection: { current_manager_employee_id: 1 } })).map((e) => [
      e.id as string,
      e.current_manager_employee_id as string,
    ]),
  );
  for (let at: string | undefined = managerId, depth = 0; at && depth < 100; at = managers.get(at), depth++) if (at === employeeId) return true;
  return false;
}

/**
 * How a member is named across the product: their employee record's display name when the login is linked to one,
 * else the login's full name (the SQL `coalesce(nullif(employee name, ''), users.full_name)`). Keyed by membership id.
 */
export async function memberNames(tx: TenantTx, membershipIds: unknown[]): Promise<Map<string, string | null>> {
  const ids = uniq(membershipIds);
  if (!ids.length) return new Map();
  const ms = await tx.collection('memberships').find({ id: { $in: ids } }, { projection: { user_id: 1, employee_id: 1 } });
  const emps = await employeeNames(tx, ms.map((m) => m.employee_id));
  const users = new Map((await (await tx.users()).find({ id: { $in: ms.map((m) => m.user_id) } }, { projection: { full_name: 1 } })).map((u) => [u.id as string, (u.full_name as string | null) ?? null]));
  return new Map(ms.map((m) => [m.id as string, emps.get(m.employee_id)?.name || users.get(m.user_id) || null]));
}
