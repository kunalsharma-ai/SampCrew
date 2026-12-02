import { z } from 'zod';

/**
 * Delete centre and Recently deleted (1 December 2026, Kunal).
 *
 * "Super Workspace can delete each and everything, one by one or all at once, after typing their password. HR Workspace
 * can delete only when the Super Workspace gives them the permission."
 *
 * - Delete centre (/settings/delete-centre): every kind of record of the workspace (contracts RECORD_DELETE_KINDS),
 *   with how many there are. Open a kind to search it, tick records one by one or all of them, and delete the ticked
 *   ones, or every record of the kind, with one password. Each record goes with what only exists because of it, and is
 *   refused (with the reason) where the law or another record needs it.
 * - Employee fields: clear one value (a phone number, a bank account, the address) on one employee, or the same field
 *   on many employees or everyone, with one password. Fields SampCrew needs to work (name, employee code, joining date)
 *   cannot be cleared.
 * - Recently deleted (/settings/recently-deleted): every password-confirmed delete, anywhere in SampCrew, is kept for
 *   DELETE_RESTORE_DAYS days with what it removed and changed, and can be restored in one click. Super Workspace sees
 *   every delete of the company and can delete one for good; HR Workspace people see and restore their own deletes.
 *   After the window the copy and the files are removed for good, automatically.
 * - HR Workspace: the same pages, only for the delete areas the Super Workspace switched on for their HR Workspace
 *   (Settings > Workspace Permissions or Admin Control Centre > Delete permissions), and only for the records of their
 *   HR Workspace.
 */

/** How long a delete can be restored (the database layer's RESTORE_WINDOW_DAYS, @crew/db recycle.ts). */
export const DELETE_RESTORE_DAYS = 30;

/** At most this many records in one bulk delete (select all included). */
export const BULK_DELETE_MAX = 5000;

export const deleteCentreListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type DeleteCentreListQuery = z.infer<typeof deleteCentreListQuery>;

export const bulkDeleteInput = z.object({
  kind: z.string().min(1).max(60),
  /** The ticked records. */
  ids: z.array(z.string().min(1).max(120)).min(1).max(BULK_DELETE_MAX).optional(),
  /** Every record of the kind the person can delete (optionally only those matching `q`). */
  all: z.literal(true).optional(),
  q: z.string().trim().max(100).optional(),
}).strict().refine((v) => !!v.ids?.length !== !!v.all, { message: 'Send the ticked ids, or all: true' });
export type BulkDeleteInput = z.infer<typeof bulkDeleteInput>;

export interface BulkDeleteResult {
  kind: string;
  asked: number;
  deleted: number;
  failed: { id: string; name: string | null; message: string }[];
  /** The Recently deleted batch that can restore it (null when nothing was deleted). */
  batchId: string | null;
}

export interface DeleteCentreKind {
  kind: string;
  area: string;
  areaLabel: string;
  label: string;
  alsoDeletes: string | null;
  count: number;
}

export interface DeleteCentreItem {
  id: string;
  name: string;
  detail: string | null;
  createdAt: string | null;
}

// ------------------------------------------------------------------------------------------------- employee fields

export type EmployeeFieldStore = 'employee' | 'profile' | 'sensitive' | 'custom';

export interface EmployeeClearableField {
  key: string;
  label: string;
  group: string;
  /** Where the value lives: the employee record, the profile, the encrypted bank and identity details. */
  store: Exclude<EmployeeFieldStore, 'custom'>;
  /** The stored columns cleared together. */
  columns: readonly string[];
  /** Bank and identity numbers: shown masked, cleared like any other. */
  sensitive?: boolean;
  /** A file goes with it (the profile photo). */
  file?: boolean;
}

const f = (key: string, label: string, group: string, store: EmployeeClearableField['store'], columns: string[], extra: Partial<EmployeeClearableField> = {}): EmployeeClearableField => ({ key, label, group, store, columns, ...extra });

/** Every value on an employee that can be cleared. Name, employee code, joining date, legal entity and status stay. */
export const EMPLOYEE_CLEARABLE_FIELDS: readonly EmployeeClearableField[] = [
  f('middle_name', 'Middle name', 'Personal details', 'employee', ['middle_name']),
  f('preferred_name', 'Preferred name', 'Personal details', 'employee', ['preferred_name']),
  f('date_of_birth', 'Date of birth', 'Personal details', 'employee', ['date_of_birth']),
  f('gender', 'Gender', 'Personal details', 'employee', ['gender']),
  f('personal_email', 'Personal email', 'Personal details', 'employee', ['personal_email']),
  f('phone', 'Mobile number', 'Personal details', 'employee', ['phone']),
  f('nationality', 'Nationality', 'Personal details', 'profile', ['nationality']),
  f('marital_status', 'Marital status', 'Personal details', 'profile', ['marital_status']),
  f('blood_group', 'Blood group', 'Personal details', 'profile', ['blood_group']),
  f('photo', 'Profile photo', 'Personal details', 'employee', ['photo_key', 'photo_content_type', 'photo_updated_at'], { file: true }),
  f('address', 'Address', 'Address and contacts', 'profile', ['address']),
  f('emergency', 'Emergency contacts', 'Address and contacts', 'profile', ['emergency']),
  f('education', 'Education', 'Background', 'profile', ['education']),
  f('employment', 'Previous employment', 'Background', 'profile', ['employment']),
  f('skills', 'Skills, languages and certifications', 'Background', 'profile', ['skills']),
  f('work_email', 'Work email', 'Job', 'employee', ['work_email']),
  f('office_phone', 'Office phone', 'Job', 'employee', ['office_phone']),
  f('department', 'Department', 'Job', 'employee', ['current_department_id']),
  f('designation', 'Designation', 'Job', 'employee', ['current_designation_id']),
  f('location', 'Office location', 'Job', 'employee', ['current_location_id']),
  f('grade', 'Grade', 'Job', 'employee', ['current_grade']),
  f('manager', 'Reporting manager', 'Job', 'employee', ['current_manager_employee_id', 'manager_name']),
  f('hr_manager', 'HR manager', 'Job', 'employee', ['hr_manager_employee_id', 'hr_manager_name']),
  f('work_arrangement', 'Work arrangement', 'Job', 'employee', ['work_arrangement']),
  f('default_shift', 'Default shift', 'Job', 'employee', ['default_shift_id']),
  f('probation_end_date', 'Probation end date', 'Job', 'employee', ['probation_end_date']),
  f('confirmation_date', 'Confirmation date', 'Job', 'employee', ['confirmation_date']),
  f('role_tags', 'Leadership tags', 'Job', 'employee', ['role_tags', 'role_tags_updated_at', 'role_tags_updated_by']),
  f('exit_details', 'Exit details (reason, type, dates)', 'Job', 'employee', ['exit_reason', 'exit_type', 'resignation_date', 'last_working_day']),
  f('bank', 'Bank details', 'Bank and identity', 'sensitive', ['account_holder_name', 'bank_name', 'bank_branch', 'account_type', 'bank_account_enc', 'bank_routing_enc'], { sensitive: true }),
  f('national_id', 'Aadhaar / national ID', 'Bank and identity', 'sensitive', ['national_id_enc'], { sensitive: true }),
  f('tax_id', 'PAN / tax ID', 'Bank and identity', 'sensitive', ['tax_id_enc'], { sensitive: true }),
  f('other_id', 'Other ID', 'Bank and identity', 'sensitive', ['other_id_type', 'other_id_enc'], { sensitive: true }),
];

export const EMPLOYEE_CLEARABLE_FIELD: Record<string, EmployeeClearableField> = Object.fromEntries(EMPLOYEE_CLEARABLE_FIELDS.map((x) => [x.key, x]));

/** Fields that stay, with why (shown in the Delete centre). */
export const EMPLOYEE_KEPT_FIELDS: readonly { label: string; why: string }[] = [
  { label: 'First and last name', why: 'SampCrew shows the name everywhere. Change it instead, or delete the employee.' },
  { label: 'Employee code', why: 'Every record of the employee is filed under it.' },
  { label: 'Date of joining', why: 'Leave, attendance and payroll are worked out from it.' },
  { label: 'Legal entity and status', why: 'Payroll and access need them. Change them instead, or delete the employee.' },
];

/** A custom field value is named `custom:<field key>`. */
export const customFieldKey = (key: string) => `custom:${key}`;

export const clearEmployeeFieldsInput = z.object({
  fields: z.array(z.string().min(1).max(80)).min(1).max(100),
  employeeIds: z.array(z.uuid()).min(1).max(BULK_DELETE_MAX).optional(),
  /** The fields on every employee the person can reach. */
  all: z.literal(true).optional(),
}).strict().refine((v) => !!v.employeeIds?.length !== !!v.all, { message: 'Choose the employees, or all: true' });
export type ClearEmployeeFieldsInput = z.infer<typeof clearEmployeeFieldsInput>;

export interface ClearEmployeeFieldsResult {
  employees: number;
  cleared: number;
  failed: { id: string; name: string | null; message: string }[];
  batchId: string | null;
}

export interface EmployeeFieldsView {
  employee: { id: string; name: string; code: string };
  fields: { key: string; label: string; group: string; value: string | null; sensitive: boolean }[];
}

// ------------------------------------------------------------------------------------------------- recently deleted

export interface DeletedBatchView {
  id: string;
  label: string;
  area: string | null;
  areaLabel: string | null;
  kind: string | null;
  source: 'delete' | 'bulk' | 'fields';
  level: 'super' | 'hr' | 'employee' | null;
  deletedBy: string | null;
  deletedAt: string;
  expiresAt: string;
  status: 'in_bin' | 'restored' | 'purged';
  items: number;
  /** What went, by kind of record ("3 employee records, 40 leave balance entries"). */
  summary: { table: string; label: string; count: number }[];
  files: number;
  restoredAt: string | null;
  restoredBy: string | null;
  canRestore: boolean;
  canPurge: boolean;
}

export interface RestoreResult {
  restored: number;
  fieldsRestored: number;
  removedAgain: number;
  skipped: number;
}
