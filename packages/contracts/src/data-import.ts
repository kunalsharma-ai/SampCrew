import { z } from 'zod';
import { CUSTOM_FIELD_TYPES } from './custom-fields';
import { BLOOD_GROUPS, MARITAL_STATUSES } from './profile';
import { CANDIDATE_SOURCES } from './schemas/recruitment';
import { EMPLOYMENT_TYPES, GENDERS } from './schemas/people';
import { VALUE_LISTS } from './master-data';

/**
 * Data import: Upload (Excel or CSV) > Map columns > Validate > Preview > Import > Report. Each kind of record has an
 * adapter in the API that writes through the same service as the record's own form, so an imported employee,
 * candidate or client is an ordinary SampCrew record from the first second. Rows are committed one at a time, each in
 * its own transaction (the record, its custom fields and its links together, or nothing), so a failed row never leaves
 * half a record behind and a stopped import can carry on where it stopped.
 */

export const IMPORT_TYPES = ['employees', 'candidates', 'clients', 'contacts', 'departments', 'job_titles', 'master_values'] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];

export interface ImportTypeInfo {
  key: ImportType;
  label: string;
  description: string;
  /** The permission the person needs on top of imports:run (checked again on every row by the record's service). */
  permission: string;
  /** The module the workspace must have. */
  feature: string | null;
  /** Kind of record for custom fields, when the record has them. */
  customFieldEntity: 'employee' | 'candidate' | 'client' | null;
  /** Which fields find an existing record, in the order offered. */
  matchFields: string[];
  /** Fields whose value must be unique, so "create a new record" is refused when they match. */
  uniqueFields: string[];
}

export const IMPORT_TYPE_INFO: Record<ImportType, ImportTypeInfo> = {
  employees: { key: 'employees', label: 'Employees', description: 'People already working here, with their job details, profile, leave balances and assets.', permission: 'employees:create', feature: null, customFieldEntity: 'employee', matchFields: ['employeeCode', 'workEmail', 'personalEmail', 'phone'], uniqueFields: ['employeeCode', 'workEmail'] },
  candidates: { key: 'candidates', label: 'Candidates', description: 'Candidates from another ATS or a spreadsheet, optionally added to an open job.', permission: 'candidates:manage', feature: 'recruitment', customFieldEntity: 'candidate', matchFields: ['email', 'phone'], uniqueFields: ['email'] },
  clients: { key: 'clients', label: 'Clients', description: 'Client companies for staffing bids, with their main contact.', permission: 'bids:manage', feature: 'staffing_bids', customFieldEntity: 'client', matchFields: ['name'], uniqueFields: ['name'] },
  contacts: { key: 'contacts', label: 'Contacts', description: 'People at your clients: each contact is linked to a client by its name.', permission: 'bids:manage', feature: 'staffing_bids', customFieldEntity: null, matchFields: ['email', 'phone'], uniqueFields: ['email'] },
  departments: { key: 'departments', label: 'Departments', description: 'Your department structure, with codes and parent departments.', permission: 'org:manage', feature: null, customFieldEntity: null, matchFields: ['name', 'code'], uniqueFields: ['code'] },
  job_titles: { key: 'job_titles', label: 'Job titles', description: 'Designations with their seniority level and function.', permission: 'masterdata:manage', feature: null, customFieldEntity: null, matchFields: ['name'], uniqueFields: ['name'] },
  master_values: { key: 'master_values', label: 'Other lists', description: 'Job roles, skills, education, industries, seniority levels or candidate sources.', permission: 'masterdata:manage', feature: null, customFieldEntity: null, matchFields: ['label'], uniqueFields: ['label'] },
};

export const IMPORT_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const IMPORT_JOB_MAX_ROWS = 20_000;
export const IMPORT_JOB_MAX_COLUMNS = 200;

export type ImportFieldKind = 'text' | 'email' | 'phone' | 'date' | 'number' | 'choice' | 'list' | 'bool' | 'url';

export interface ImportField {
  key: string;
  label: string;
  group: string;
  kind: ImportFieldKind;
  required?: boolean;
  /** Allowed values (a choice); matched without regard to case, spaces or punctuation. */
  choices?: readonly string[];
  /** Other names the column often has in other systems. */
  synonyms?: readonly string[];
  example?: string;
  help?: string;
  /** A custom field: its definition id. */
  customFieldId?: string;
  /** Master data list whose values it takes ("Other" values are added to the list). */
  masterList?: string;
}

const P = 'Personal';
const E = 'Employment';
const A = 'Address';
const C = 'Emergency contact';

export const EMPLOYEE_IMPORT_FIELDS: ImportField[] = [
  { key: 'employeeCode', label: 'Employee ID', group: E, kind: 'text', synonyms: ['emp id', 'employee code', 'emp code', 'emp no', 'employee number', 'staff id', 'staff number', 'personnel number', 'id'], example: 'FR-0142', help: 'Left empty, the next number in your series is given.' },
  { key: 'fullName', label: 'Full name', group: P, kind: 'text', synonyms: ['name', 'employee name', 'emp name', 'staff name'], example: 'Asha Verma', help: 'Used for the first and last name when those columns are not in the file.' },
  { key: 'firstName', label: 'First name', group: P, kind: 'text', synonyms: ['given name', 'employee first name', 'fname', 'first'], example: 'Asha' },
  { key: 'lastName', label: 'Last name', group: P, kind: 'text', synonyms: ['surname', 'family name', 'lname', 'last'], example: 'Verma' },
  { key: 'preferredName', label: 'Preferred name', group: P, kind: 'text', synonyms: ['nickname', 'known as', 'display name'], example: 'Ash' },
  { key: 'workEmail', label: 'Work email', group: E, kind: 'email', synonyms: ['email', 'email id', 'email address', 'official email', 'office email', 'company email', 'mail'], example: 'asha.verma@company.example' },
  { key: 'personalEmail', label: 'Personal email', group: P, kind: 'email', synonyms: ['private email', 'personal mail', 'home email', 'alternate email'], example: 'asha.verma@gmail.example' },
  { key: 'phone', label: 'Personal phone number', group: P, kind: 'phone', synonyms: ['phone', 'phone number', 'mobile', 'mobile number', 'mobile no', 'contact number', 'contact no', 'cell', 'cell phone', 'telephone', 'phone no', 'personal phone', 'personal mobile', 'personal phone number'], example: '+91 98201 23456' },
  { key: 'officePhone', label: 'Office phone number', group: E, kind: 'phone', synonyms: ['office phone', 'work phone', 'office number', 'office mobile', 'official phone', 'official mobile', 'landline', 'desk phone', 'extension'], example: '+91 124 456 7890', help: 'Optional. Must differ from the personal phone number.' },
  { key: 'dateOfBirth', label: 'Date of birth', group: P, kind: 'date', synonyms: ['dob', 'birth date', 'birthday', 'birthdate'], example: '21/07/1994' },
  { key: 'gender', label: 'Gender', group: P, kind: 'choice', choices: GENDERS, synonyms: ['sex'], example: 'female' },
  { key: 'nationality', label: 'Nationality', group: P, kind: 'text', synonyms: ['citizenship'], example: 'Indian' },
  { key: 'maritalStatus', label: 'Marital status', group: P, kind: 'choice', choices: MARITAL_STATUSES, synonyms: ['marital'], example: 'married' },
  { key: 'bloodGroup', label: 'Blood group', group: P, kind: 'choice', choices: BLOOD_GROUPS, synonyms: ['blood type'], example: 'B+' },
  { key: 'addressLine1', label: 'Address', group: A, kind: 'text', synonyms: ['address line 1', 'street', 'current address', 'residential address', 'address 1'], example: 'Flat 302, Palm Residency' },
  { key: 'addressLine2', label: 'Address line 2', group: A, kind: 'text', synonyms: ['address 2', 'locality', 'area'], example: 'Sector 45' },
  { key: 'city', label: 'City', group: A, kind: 'text', synonyms: ['town'], example: 'Gurugram' },
  { key: 'state', label: 'State', group: A, kind: 'text', synonyms: ['province', 'region', 'county'], example: 'Haryana' },
  { key: 'postalCode', label: 'Postal code', group: A, kind: 'text', synonyms: ['pin', 'pincode', 'pin code', 'zip', 'zip code', 'postcode'], example: '122003' },
  { key: 'country', label: 'Country', group: A, kind: 'text', example: 'India' },
  { key: 'emergencyName', label: 'Emergency contact name', group: C, kind: 'text', synonyms: ['emergency contact', 'emergency name', 'next of kin'], example: 'Rohit Verma' },
  { key: 'emergencyRelationship', label: 'Emergency contact relationship', group: C, kind: 'text', synonyms: ['relationship', 'emergency relation'], example: 'Brother' },
  { key: 'emergencyPhone', label: 'Emergency contact phone', group: C, kind: 'phone', synonyms: ['emergency phone', 'emergency number', 'emergency mobile'], example: '+91 98100 65432' },
  { key: 'department', label: 'Department', group: E, kind: 'text', masterList: 'department', synonyms: ['dept', 'division', 'function', 'team'], example: 'Human Resources', help: 'A department that is not in SampCrew yet is added.' },
  { key: 'designation', label: 'Job title', group: E, kind: 'text', masterList: 'job_title', synonyms: ['designation', 'title', 'position', 'role', 'job role', 'job title'], example: 'HR Executive', help: 'A title that does not exist yet is added to your job titles.' },
  { key: 'location', label: 'Work location', group: E, kind: 'text', masterList: 'location', synonyms: ['location', 'office', 'branch', 'work location', 'base location', 'site'], example: 'Gurugram', help: 'A location that is not in SampCrew yet is added (complete its address later in Organization > Locations).' },
  { key: 'legalEntity', label: 'Legal entity', group: E, kind: 'text', synonyms: ['company', 'entity', 'employer', 'company name'], help: 'Left empty, the legal entity of their work location, otherwise your main one.' },
  { key: 'dateOfJoining', label: 'Date of joining', group: E, kind: 'date', synonyms: ['joining date', 'doj', 'date joined', 'start date', 'hire date', 'original date of joining', 'joined on'], example: '05/04/2021' },
  { key: 'confirmationDate', label: 'Confirmation date', group: E, kind: 'date', synonyms: ['date of confirmation', 'confirmed on'], example: '05/10/2021' },
  { key: 'managerCode', label: 'Reporting manager employee ID', group: E, kind: 'text', synonyms: ['manager id', 'manager code', 'manager employee id', 'supervisor id', 'reporting manager id', 'reporting manager code'], example: 'FR-0007', help: 'Their manager may be in SampCrew already or in the same file.' },
  { key: 'managerName', label: 'Reporting manager', group: E, kind: 'text', synonyms: ['reporting manager', 'reporting manager name', 'reports to', 'manager', 'manager name', 'line manager', 'supervisor', 'reporting to'], example: 'Priya Nair', help: 'Their name as you write it. Matched to someone in SampCrew or in this file when the name is theirs; otherwise kept as written.' },
  { key: 'hrManagerName', label: 'HR manager', group: E, kind: 'text', synonyms: ['hr manager', 'hr manager name', 'hr', 'hr spoc', 'hr poc', 'hr business partner', 'hrbp', 'hr contact'], example: 'Meera Iyer', help: 'Their name as you write it. Matched to someone in SampCrew when the name is theirs; otherwise kept as written.' },
  { key: 'roleTags', label: 'Special tag / designation', group: E, kind: 'list', synonyms: ['tag', 'tags', 'special tag', 'special tags', 'special designation', 'leadership tag', 'leadership tags', 'role tag', 'role tags', 'leadership designation', 'title tag', 'management tag', 'position tag'], example: 'Founder; Managing Director', help: 'Up to 3 tags such as Founder, CEO, Managing Director or Director, separated by ; or ,. They show next to the name everywhere and place the person in the Organization Hierarchy.' },
  { key: 'probationMonths', label: 'Probation (months)', group: E, kind: 'number', synonyms: ['probation', 'probation period', 'probation months'], example: '6', help: 'Whole months, 0 to 24. Left empty, 6 months.' },
  { key: 'employmentType', label: 'Employment type', group: E, kind: 'choice', choices: EMPLOYMENT_TYPES, synonyms: ['employee type', 'type of employment', 'contract type', 'worker type'], example: 'full_time' },
  { key: 'grade', label: 'Grade', group: E, kind: 'text', synonyms: ['band', 'level', 'employee grade', 'job grade'], example: 'G4' },
  { key: 'salaryEffectiveFrom', label: 'Salary effective from', group: 'Compensation', kind: 'date', synonyms: ['salary effective date', 'salary start date', 'ctc effective from', 'effective from', 'salary from'], example: '05/04/2021', help: 'Left empty, the joining date. Used when the file has salary components.' },
  { key: 'highestQualification', label: 'Highest qualification', group: 'Education and skills', kind: 'text', masterList: 'education', synonyms: ['qualification', 'education', 'highest education', 'degree'], example: 'MBA' },
  { key: 'skills', label: 'Skills', group: 'Education and skills', kind: 'list', masterList: 'skill', synonyms: ['skill set', 'key skills', 'competencies'], example: 'Recruitment; Payroll', help: 'Separate several with ; or ,' },
  { key: 'pan', label: 'PAN', group: 'Identity and bank', kind: 'text', synonyms: ['pan', 'pan number', 'pan no', 'pan card', 'pan card number', 'permanent account number', 'tax id'], example: 'ABCDE1234F', help: 'Stored encrypted. Ten characters such as ABCDE1234F.' },
  { key: 'aadhaar', label: 'Aadhaar number', group: 'Identity and bank', kind: 'text', synonyms: ['aadhaar', 'aadhar', 'aadhaar number', 'aadhar number', 'aadhaar no', 'aadhar no', 'aadhaar card', 'aadhar card', 'aadhaar card number', 'aadhar card number', 'uid', 'uidai'], example: '123412341234', help: 'Stored encrypted. 12 digits.' },
  { key: 'bankAccountNumber', label: 'Bank account number', group: 'Identity and bank', kind: 'text', synonyms: ['bank account', 'account number', 'account no', 'bank account no', 'bank a/c', 'a/c no', 'a/c number', 'acc no', 'salary account', 'salary account number'], example: '50100123456789', help: 'Stored encrypted.' },
  { key: 'ifsc', label: 'IFSC', group: 'Identity and bank', kind: 'text', synonyms: ['ifsc', 'ifsc code', 'ifsc no', 'bank ifsc', 'sort code', 'routing number', 'swift'], example: 'HDFC0000123' },
  { key: 'bankName', label: 'Bank name', group: 'Identity and bank', kind: 'text', synonyms: ['bank', 'bank name', 'name of bank'], example: 'HDFC Bank', help: 'Left empty, the first four letters of the IFSC.' },
  { key: 'accountHolderName', label: 'Account holder name', group: 'Identity and bank', kind: 'text', synonyms: ['account holder', 'account holder name', 'name as per bank', 'beneficiary name'], example: 'Asha Verma', help: 'Left empty, the employee’s name.' },
  { key: 'bankBranch', label: 'Bank branch', group: 'Identity and bank', kind: 'text', synonyms: ['branch', 'bank branch', 'branch name'], example: 'Sector 14, Gurugram' },
  { key: 'assetCodes', label: 'Assets held', group: 'Assets', kind: 'list', synonyms: ['assets', 'asset codes', 'asset id', 'laptop'], example: 'LAP-0042; ID-0142', help: 'Asset codes separated by ;' },
];

/**
 * The columns of the employee import template (issue #134, 3 December 2026): personal and contact details, then bank
 * and identification, in this order. Everything else (job, department, salary, leave, skills, education...) is added
 * later on each profile; a file that still has those columns is imported as before, they are just not in the template.
 */
export const EMPLOYEE_TEMPLATE_KEYS = [
  'employeeCode', 'firstName', 'lastName', 'preferredName', 'workEmail', 'personalEmail', 'phone', 'officePhone', 'dateOfBirth', 'gender', 'nationality',
  'maritalStatus', 'bloodGroup', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'country', 'emergencyName', 'emergencyRelationship', 'emergencyPhone',
  'pan', 'aadhaar', 'bankAccountNumber', 'ifsc', 'bankName', 'accountHolderName', 'bankBranch',
] as const;

/**
 * The fields the employee template has: EMPLOYEE_TEMPLATE_KEYS, then any field SampCrew cannot add a person without,
 * so a filled-in template always imports. Since issue #147 the date of joining is not one: a person imported without it
 * joins on the import day, and HR changes it on the profile (a Date of joining column is still read when a file has one).
 */
export function employeeTemplateFields(fields: readonly ImportField[]): ImportField[] {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const listed = EMPLOYEE_TEMPLATE_KEYS.map((k) => byKey.get(k)).filter((f): f is ImportField => Boolean(f));
  const keys = new Set<string>(EMPLOYEE_TEMPLATE_KEYS);
  return [...listed, ...fields.filter((f) => f.required && !keys.has(f.key))];
}

/**
 * Column headings an employee file may still carry that SampCrew leaves out by itself (2 December 2026, Kunal): HR
 * Workspaces are a level of access, not a place people belong to, so an "HR Workspace" column is not imported.
 */
export const IGNORED_EMPLOYEE_HEADERS = ['hr workspace', 'hr workspaces', 'hr workspace name', 'assigned workspace', 'assigned hr workspace', 'workspace', 'hr team', 'hr group'];

export const CANDIDATE_IMPORT_FIELDS: ImportField[] = [
  { key: 'fullName', label: 'Full name', group: P, kind: 'text', synonyms: ['name', 'candidate name', 'applicant name'] },
  { key: 'firstName', label: 'First name', group: P, kind: 'text', synonyms: ['given name', 'fname'] },
  { key: 'lastName', label: 'Last name', group: P, kind: 'text', synonyms: ['surname', 'family name', 'lname'] },
  { key: 'email', label: 'Email', group: P, kind: 'email', required: true, synonyms: ['email id', 'email address', 'mail', 'candidate email'] },
  { key: 'phone', label: 'Phone number', group: P, kind: 'phone', synonyms: ['phone', 'mobile', 'mobile number', 'contact number', 'cell'] },
  { key: 'locationText', label: 'Location', group: P, kind: 'text', synonyms: ['city', 'current location', 'location'] },
  { key: 'currentTitle', label: 'Current job title', group: 'Experience', kind: 'text', masterList: 'job_title', synonyms: ['designation', 'title', 'current designation', 'current role', 'position'] },
  { key: 'currentCompany', label: 'Current company', group: 'Experience', kind: 'text', synonyms: ['company', 'employer', 'current employer', 'organisation', 'organization'] },
  { key: 'profileUrl', label: 'Profile link', group: 'Experience', kind: 'url', synonyms: ['linkedin', 'linkedin url', 'profile url', 'portfolio', 'resume link'] },
  { key: 'source', label: 'Source', group: 'Source', kind: 'text', masterList: 'candidate_source', synonyms: ['candidate source', 'channel', 'source of hire', 'how did you hear'], help: `A source from Master data (LinkedIn, Employee referral...) or one of: ${CANDIDATE_SOURCES.join(', ')}` },
  { key: 'tags', label: 'Tags', group: 'Source', kind: 'list', synonyms: ['labels', 'keywords', 'skills'], help: 'Separate several with ; or ,' },
  { key: 'requisition', label: 'Job (requisition code or title)', group: 'Source', kind: 'text', synonyms: ['job', 'job code', 'requisition', 'opening', 'applied for', 'position applied'] },
];

export const CLIENT_IMPORT_FIELDS: ImportField[] = [
  { key: 'name', label: 'Client name', group: 'Client', kind: 'text', required: true, synonyms: ['client', 'company', 'company name', 'account', 'account name', 'customer', 'organisation', 'organization'] },
  { key: 'legalName', label: 'Legal name', group: 'Client', kind: 'text', synonyms: ['registered name', 'legal entity'] },
  { key: 'industry', label: 'Industry', group: 'Client', kind: 'text', masterList: 'industry', synonyms: ['sector', 'vertical', 'domain'] },
  { key: 'contactName', label: 'Main contact name', group: 'Main contact', kind: 'text', synonyms: ['contact', 'contact person', 'poc', 'spoc'] },
  { key: 'contactEmail', label: 'Main contact email', group: 'Main contact', kind: 'email', synonyms: ['email', 'contact email', 'poc email'] },
  { key: 'contactPhone', label: 'Main contact phone', group: 'Main contact', kind: 'phone', synonyms: ['phone', 'contact phone', 'contact number', 'mobile'] },
  { key: 'address', label: 'Address', group: 'Client', kind: 'text', synonyms: ['billing address', 'office address'] },
  { key: 'currency', label: 'Currency', group: 'Client', kind: 'text', synonyms: ['billing currency'], help: 'Three letters, such as INR or USD. Left empty: INR.' },
  { key: 'notes', label: 'Notes', group: 'Client', kind: 'text', synonyms: ['remarks', 'comments', 'description'] },
];

export const CONTACT_IMPORT_FIELDS: ImportField[] = [
  { key: 'client', label: 'Client name', group: 'Contact', kind: 'text', required: true, synonyms: ['client', 'company', 'company name', 'account', 'account name', 'organisation', 'organization'] },
  { key: 'fullName', label: 'Full name', group: 'Contact', kind: 'text', synonyms: ['name', 'contact name', 'contact'] },
  { key: 'firstName', label: 'First name', group: 'Contact', kind: 'text', synonyms: ['given name', 'fname'] },
  { key: 'lastName', label: 'Last name', group: 'Contact', kind: 'text', synonyms: ['surname', 'lname'] },
  { key: 'email', label: 'Email', group: 'Contact', kind: 'email', synonyms: ['email id', 'email address', 'mail'] },
  { key: 'phone', label: 'Phone number', group: 'Contact', kind: 'phone', synonyms: ['phone', 'mobile', 'contact number', 'cell'] },
  { key: 'jobTitle', label: 'Job title', group: 'Contact', kind: 'text', masterList: 'job_title', synonyms: ['designation', 'title', 'position', 'role'] },
  { key: 'isPrimary', label: 'Main contact', group: 'Contact', kind: 'bool', synonyms: ['primary', 'primary contact', 'main'] },
  { key: 'notes', label: 'Notes', group: 'Contact', kind: 'text', synonyms: ['remarks', 'comments'] },
];

export const DEPARTMENT_IMPORT_FIELDS: ImportField[] = [
  { key: 'name', label: 'Department name', group: 'Department', kind: 'text', required: true, synonyms: ['department', 'dept', 'name', 'department name'] },
  { key: 'code', label: 'Code', group: 'Department', kind: 'text', synonyms: ['department code', 'dept code', 'short name'] },
  { key: 'parent', label: 'Parent department', group: 'Department', kind: 'text', synonyms: ['parent', 'parent department', 'under', 'reports into'], help: 'The name or code of a department in SampCrew or in the same file.' },
  { key: 'legalEntity', label: 'Legal entity', group: 'Department', kind: 'text', synonyms: ['company', 'entity'] },
];

export const JOB_TITLE_IMPORT_FIELDS: ImportField[] = [
  { key: 'name', label: 'Job title', group: 'Job title', kind: 'text', required: true, synonyms: ['designation', 'title', 'name', 'job title', 'position'] },
  { key: 'code', label: 'Code', group: 'Job title', kind: 'text', synonyms: ['short code', 'designation code'] },
  { key: 'level', label: 'Seniority level (0 to 100)', group: 'Job title', kind: 'number', synonyms: ['level', 'seniority', 'grade level', 'rank'] },
  { key: 'category', label: 'Function', group: 'Job title', kind: 'text', synonyms: ['category', 'function', 'job family', 'group'] },
];

export const MASTER_VALUE_IMPORT_FIELDS: ImportField[] = [
  { key: 'label', label: 'Value', group: 'Value', kind: 'text', required: true, synonyms: ['name', 'value', 'label', 'title', 'skill', 'job role', 'role', 'industry', 'qualification', 'source'] },
  { key: 'category', label: 'Category', group: 'Value', kind: 'text', synonyms: ['group', 'type', 'family'] },
  { key: 'code', label: 'Code', group: 'Value', kind: 'text', synonyms: ['short code'] },
];

export const IMPORT_FIELDS: Record<ImportType, ImportField[]> = {
  employees: EMPLOYEE_IMPORT_FIELDS, candidates: CANDIDATE_IMPORT_FIELDS, clients: CLIENT_IMPORT_FIELDS, contacts: CONTACT_IMPORT_FIELDS,
  departments: DEPARTMENT_IMPORT_FIELDS, job_titles: JOB_TITLE_IMPORT_FIELDS, master_values: MASTER_VALUE_IMPORT_FIELDS,
};

// Template guide rows (3 December 2026, Kunal: "while downloading the template there should be a sample present for
// demo, to show the data type and format") ------------------------------------------------------------------------------

/** What a value of each kind looks like, as the template's format row shows it. */
export const IMPORT_KIND_FORMAT: Record<ImportFieldKind, string> = {
  text: 'Text', email: 'Email address (name@company.com)', phone: 'Phone number with country code (+91 98201 23456)', date: 'Date as DD/MM/YYYY (05/04/2021)',
  number: 'Number only (6 or 7.5)', choice: 'One of the allowed values', list: 'One or more values separated by ;', bool: 'Yes or No', url: 'Web address (https://...)',
};

const FORMAT_START = /^(Required|Optional) · /;

/** The format row's cell for a column: whether it is required, then the kind of value and its format. */
export function templateFormat(f: ImportField): string {
  let what = IMPORT_KIND_FORMAT[f.kind];
  if (f.key.startsWith(LEAVE_FIELD_PREFIX)) what = 'Number of days available today (12 or 7.5)';
  else if (f.key.startsWith(SALARY_FIELD_PREFIX)) what = 'Monthly amount, numbers only (25000)';
  else if (f.choices?.length && f.choices.length <= 8) what = `One of: ${f.choices.join(', ')}`;
  else if (f.masterList) what = 'Text (a new value is added to your list)';
  return `${f.required ? 'Required' : 'Optional'} · ${what}`;
}

/** The sample row's cell for a column: an example value in the right format. */
export function templateSample(f: ImportField): string {
  if (f.example) return f.example;
  if (f.key.startsWith(LEAVE_FIELD_PREFIX)) return '12';
  if (f.key.startsWith(SALARY_FIELD_PREFIX)) return '25000';
  if (f.choices?.length) return f.choices[0]!;
  return ({ text: 'Sample text', email: 'name@company.example', phone: '+91 98201 23456', date: '05/04/2021', number: '10', list: 'First; Second', bool: 'Yes', url: 'https://company.example' } as Record<ImportFieldKind, string>)[f.kind] ?? '';
}

const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Whether a row of an uploaded file is the template's format row or its sample row, left in by the person: such
 * rows are left out of the import by themselves. `fields` has the field of each column (null when none). A format
 * row has its cells in the "Required · ..." / "Optional · ..." form; a sample row repeats the template's examples
 * (at least three cells, and most of what is filled in). A sample row the person typed over is their own data.
 */
export function templateRowKind(cells: string[], fields: (ImportField | null)[]): 'format' | 'sample' | null {
  const filled = cells.map((c, i) => ({ c: c ?? '', f: fields[i] ?? null })).filter((x) => x.c.trim() !== '');
  if (!filled.length) return null;
  if (filled.filter((x) => FORMAT_START.test(x.c.trim())).length * 2 >= filled.length) return 'format';
  const samples = filled.filter((x) => x.f && same(x.c, templateSample(x.f))).length;
  if (samples >= 3 && samples * 5 >= filled.length * 4) return 'sample';
  return null;
}

/** A column of the template that the uploaded file does not have (shown before the columns are matched). */
export interface MissingTemplateColumn { key: string; label: string; required: boolean; group: string }

/** The prefix of a custom field's key in a mapping ("cf:uan_number"), and of a leave balance column ("leave:CL"). */
export const CUSTOM_FIELD_PREFIX = 'cf:';
export const LEAVE_FIELD_PREFIX = 'leave:';
/** A salary component's monthly amount ("pay:basic"), from the company's salary components. */
export const SALARY_FIELD_PREFIX = 'pay:';

// Mapping suggestions --------------------------------------------------------------------------------------------------

/** Header text compared without case, spaces, punctuation, a trailing "*" or words such as "the". */
export function headerNorm(h: string): string {
  return h.toLowerCase().replace(/\*+\s*$/, '').replace(/&/g, ' and ').replace(/\b(the|of|no\.?|number|num)\b/g, (w) => (w.startsWith('n') ? 'no' : '')).replace(/[^a-z0-9]+/g, '');
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity of two normalised headers, 0 to 1. */
export function headerSimilarity(a: string, b: string): number {
  const x = headerNorm(a);
  const y = headerNorm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x);
  const by = bigrams(y);
  let both = 0;
  for (const [g, n] of bx) both += Math.min(n, by.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}

export type MatchConfidence = 'exact' | 'likely' | 'none';

export interface MappingSuggestion {
  column: number;
  header: string;
  field: string | null;
  confidence: MatchConfidence;
  /** Other fields that fit nearly as well, best first. */
  alternatives: string[];
}

/**
 * Suggests a field for every column. An exact match (the field's name, key or a known synonym) is "exact"; a close
 * spelling is only "likely" and the screen asks the person to confirm it. Nothing below that is suggested, and no
 * field is suggested for two columns: the better match wins and the other column is left for the person.
 */
export function suggestMapping(headers: string[], fields: ImportField[]): MappingSuggestion[] {
  const names = (f: ImportField) => [f.label, f.key, ...(f.synonyms ?? [])];
  const scored = headers.map((header, column) => {
    const h = headerNorm(header);
    const scores = fields.map((f) => {
      const exact = h !== '' && names(f).some((n) => headerNorm(n) === h);
      const best = exact ? 1 : Math.max(...names(f).map((n) => headerSimilarity(header, n)));
      return { field: f.key, score: exact ? 2 : best };
    }).filter((s) => s.score >= 0.72).sort((a, b) => b.score - a.score);
    return { column, header, scores };
  });
  const taken = new Map<string, { column: number; score: number }>();
  // Best matches first, so a stronger column keeps a field a weaker one also wanted.
  const order = scored.flatMap((s) => s.scores.map((x) => ({ column: s.column, ...x }))).sort((a, b) => b.score - a.score);
  const chosen = new Map<number, { field: string; score: number }>();
  for (const o of order) {
    if (chosen.has(o.column) || taken.has(o.field)) continue;
    chosen.set(o.column, { field: o.field, score: o.score });
    taken.set(o.field, { column: o.column, score: o.score });
  }
  return scored.map((s) => {
    const c = chosen.get(s.column);
    return {
      column: s.column,
      header: s.header,
      field: c?.field ?? null,
      confidence: !c ? 'none' : c.score >= 2 ? 'exact' : 'likely',
      alternatives: s.scores.map((x) => x.field).filter((f) => f !== c?.field).slice(0, 3),
    };
  });
}

export const CUSTOM_FIELD_TYPE_FOR_SAMPLE = ['short_text', 'long_text', 'number', 'decimal', 'date', 'email', 'phone', 'url', 'yes_no', 'dropdown'] as const;

/** A sensible field type for a column nobody mapped, from its values: dates, numbers, emails, yes/no or a short list. */
export function guessFieldType(values: string[], parseDate: (v: string) => string | null): { type: (typeof CUSTOM_FIELD_TYPE_FOR_SAMPLE)[number]; options: string[] } {
  const v = values.map((x) => x.trim()).filter(Boolean);
  if (!v.length) return { type: 'short_text', options: [] };
  const all = (re: RegExp) => v.every((x) => re.test(x));
  if (v.every((x) => /^(yes|no|y|n|true|false)$/i.test(x))) return { type: 'yes_no', options: [] };
  if (all(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/)) return { type: 'email', options: [] };
  if (all(/^https?:\/\/\S+$/i)) return { type: 'url', options: [] };
  if (all(/^-?\d+$/) && v.some((x) => x.length > 6) && v.every((x) => x.replace(/^-/, '').length <= 15) && all(/^\+?\d{10,15}$/)) return { type: 'phone', options: [] };
  if (all(/^-?\d+$/)) return { type: 'number', options: [] };
  if (all(/^-?\d+(\.\d+)?$/)) return { type: 'decimal', options: [] };
  if (all(/[-/ ]/) && v.every((x) => parseDate(x) !== null)) return { type: 'date', options: [] };
  const distinct = [...new Set(v.map((x) => x.replace(/\s+/g, ' ')))];
  if (v.length >= 4 && distinct.length <= Math.min(12, Math.ceil(v.length / 2)) && distinct.every((x) => x.length <= 40)) return { type: 'dropdown', options: distinct.sort((a, b) => a.localeCompare(b)) };
  return { type: v.some((x) => x.length > 120) ? 'long_text' : 'short_text', options: [] };
}

// Jobs ---------------------------------------------------------------------------------------------------------------

export const IMPORT_JOB_STATUSES = ['mapping', 'validated', 'importing', 'completed', 'completed_with_errors', 'failed', 'cancelled', 'interrupted'] as const;
export type ImportJobStatus = (typeof IMPORT_JOB_STATUSES)[number];
export const IMPORT_JOB_STATUS_LABEL: Record<ImportJobStatus, string> = {
  mapping: 'Mapping columns', validated: 'Checked, ready to import', importing: 'Importing', completed: 'Completed', completed_with_errors: 'Completed with errors',
  failed: 'Failed', cancelled: 'Cancelled', interrupted: 'Stopped, can carry on',
};

export const IMPORT_ROW_STATUSES = ['pending', 'valid', 'warning', 'error', 'duplicate', 'imported', 'updated', 'skipped', 'failed'] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

export const DUPLICATE_STRATEGIES = ['skip', 'update', 'create', 'ask'] as const;
export type DuplicateStrategy = (typeof DUPLICATE_STRATEGIES)[number];
export const DUPLICATE_STRATEGY_LABEL: Record<DuplicateStrategy, string> = {
  skip: 'Skip it (keep what is in SampCrew)', update: 'Update the existing record', create: 'Create a new record anyway', ask: 'Let me decide for each one',
};
export const ROW_DECISIONS = ['skip', 'update', 'create'] as const;

export interface ImportIssue {
  /** The field it is about (or "row"). */
  field: string;
  /** The column as named in the file. */
  column: string | null;
  level: 'error' | 'warning';
  message: string;
  /** What to change in the file. */
  suggestion?: string;
}

export interface ImportSummary {
  total: number;
  valid: number;
  warnings: number;
  errors: number;
  duplicates: number;
  /** Rows that will make a new record. */
  new: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  /**
   * What the check found, in rows (Add Employee redesign, 1 December 2026): rows missing a mandatory field, with an
   * email, phone number or date that is not valid, and columns of the file that are not imported.
   */
  checks?: { missingMandatory: number; invalidEmail: number; invalidPhone: number; invalidDate: number; unrecognizedColumns: number };
}

export interface ImportOptions {
  duplicates: DuplicateStrategy;
  /** Fields that find an existing record, in order. */
  matchBy: string[];
  /**
   * No longer used (2 December 2026, Kunal): HR Workspaces are a level of access, not a place, so imported people are
   * never put in one and every HR and Super Workspace sees them. Kept so older jobs still read.
   */
  hrWorkspaceId?: string | null;
  /** Candidates: the importer confirms the workspace may hold these people's details. */
  lawfulBasisConfirmed?: boolean;
  /** Master values: which list. */
  list?: string;
  /** Add values missing from a master data list (job titles, departments are never created this way). */
  addMissingValues: boolean;
}

export interface ImportJobView {
  id: string;
  number: number;
  type: ImportType;
  status: ImportJobStatus;
  fileName: string;
  fileSize: number;
  headers: string[];
  sample: string[][];
  rowCount: number;
  mapping: { column: number; field: string | null }[];
  suggestions: MappingSuggestion[];
  options: ImportOptions;
  summary: ImportSummary;
  progress: { done: number; total: number };
  createdFields: { key: string; label: string; column: number }[];
  /** Columns SampCrew no longer uses and leaves out by itself (an HR Workspace column of an older template). */
  ignoredColumns?: number[];
  /**
   * Columns of the template the file does not have (3 December 2026, Kunal: "pop-up alert while uploading if any
   * column seems missing"): shown right after the upload, with the choice to check the sheet and upload it again.
   */
  missingColumns?: MissingTemplateColumn[];
  /** The template's format and sample rows the file still had, left out by themselves (row numbers in the file). */
  templateRowsSkipped?: number[];
  createdBy: string | null;
  hrWorkspace: string | null;
  createdAt: string;
  validatedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  /** Rows that match an existing record and still need a decision (duplicates: "let me decide"). */
  undecided: number;
  /** Other lists: which list the values go to. */
  list: string | null;
  /** The fields a column can be mapped to (in the job's detail only). */
  fields?: ImportField[];
  /** What the person may do next. */
  can: { map: boolean; validate: boolean; run: boolean; cancel: boolean; resume: boolean };
}

export interface ImportRowView {
  row: number;
  status: ImportRowStatus;
  cells: Record<string, string>;
  issues: ImportIssue[];
  match: { recordId: string; label: string; by: string; unique: boolean } | null;
  decision: (typeof ROW_DECISIONS)[number] | null;
  record: { id: string; label: string; href: string | null } | null;
}

export interface ImportTargetField extends ImportField {
  /** Shown in the mapping dropdown under this group. */
  group: string;
}

const uuid = z.uuid();
export const importStartQuery = z.object({ type: z.enum(IMPORT_TYPES), list: z.enum(VALUE_LISTS).optional() });
export const newImportFieldInput = z.object({
  column: z.number().int().min(0).max(IMPORT_JOB_MAX_COLUMNS),
  label: z.string().trim().min(1).max(120),
  type: z.enum(CUSTOM_FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(120)).max(200).default([]),
  /** Access levels that see it: Super Workspace and HR Workspace always; Employee Workspace when ticked. */
  visibleToEmployee: z.boolean().default(false),
  employeeEditable: z.boolean().default(false),
  searchable: z.boolean().default(false),
}).strict();
export const importMappingInput = z.object({
  mapping: z.array(z.object({ column: z.number().int().min(0).max(IMPORT_JOB_MAX_COLUMNS), field: z.string().max(80).nullable() }).strict()).max(IMPORT_JOB_MAX_COLUMNS),
  newFields: z.array(newImportFieldInput).max(50).default([]),
  options: z.object({
    duplicates: z.enum(DUPLICATE_STRATEGIES).default('skip'),
    matchBy: z.array(z.string().max(40)).min(1).max(5),
    hrWorkspaceId: uuid.nullable().optional(),
    lawfulBasisConfirmed: z.boolean().optional(),
    addMissingValues: z.boolean().default(true),
  }).strict(),
}).strict();
export type ImportMappingInput = z.infer<typeof importMappingInput>;
export const importDecisionsInput = z.object({
  decisions: z.array(z.object({ row: z.number().int().min(2), decision: z.enum(ROW_DECISIONS) }).strict()).min(1).max(IMPORT_JOB_MAX_ROWS),
}).strict();
export const importRowsQuery = z.object({
  status: z.enum(['all', 'problems', 'error', 'warning', 'duplicate', 'valid', 'imported', 'updated', 'skipped', 'failed']).default('all'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50),
});
export const importHistoryQuery = z.object({
  type: z.enum(IMPORT_TYPES).optional(),
  status: z.enum(IMPORT_JOB_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Yes/No in a sheet: yes, y, true, 1, ticked... */
export function sheetBool(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (['yes', 'y', 'true', '1', 'x', '✓', 'primary', 'main'].includes(s)) return true;
  if (['no', 'n', 'false', '0', '-'].includes(s)) return false;
  return null;
}

/** A list cell: "a; b, c" or one per line. */
export function sheetList(v: string): string[] {
  return [...new Set(v.split(/[;,\n|]+/).map((s) => s.trim()).filter(Boolean))];
}

/** A choice cell matched to an allowed value without regard to case, spaces, dashes or underscores. */
export function sheetChoice<T extends string>(v: string, choices: readonly T[], aliases: Record<string, T> = {}): T | null {
  const n = v.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!n) return null;
  const hit = choices.find((c) => c.toLowerCase().replace(/[\s_-]+/g, '') === n);
  if (hit) return hit;
  return aliases[n] ?? null;
}

export const CHOICE_ALIASES: Record<string, Record<string, string>> = {
  gender: { f: 'female', m: 'male', woman: 'female', man: 'male', nonbinary: 'non_binary', other: 'non_binary', notsaid: 'undisclosed', prefernottosay: 'undisclosed' },
  employmentType: { fulltime: 'full_time', permanent: 'full_time', regular: 'full_time', ft: 'full_time', parttime: 'part_time', pt: 'part_time', contractual: 'contract', contractor: 'contract', consultant: 'contract', internship: 'intern', trainee: 'intern', temp: 'temporary', casual: 'temporary' },
  maritalStatus: { unmarried: 'single', divorcee: 'divorced', widow: 'widowed', widower: 'widowed' },
};

// Bulk changes to employees -------------------------------------------------------------------------------------------

/** One change made to several employees at once. Each person is changed on their own, with the same checks as one by one. */
export const employeeBulkInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('department'), employeeIds: z.array(uuid).min(1).max(500), departmentId: uuid.nullable(), effectiveFrom: z.iso.date(), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal('job_title'), employeeIds: z.array(uuid).min(1).max(500), designationId: uuid, effectiveFrom: z.iso.date(), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal('location'), employeeIds: z.array(uuid).min(1).max(500), locationId: uuid.nullable(), effectiveFrom: z.iso.date(), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal('manager'), employeeIds: z.array(uuid).min(1).max(500), managerEmployeeId: uuid.nullable(), effectiveFrom: z.iso.date(), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal('custom_field'), employeeIds: z.array(uuid).min(1).max(500), key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/), value: z.unknown() }).strict(),
]);
export type EmployeeBulkInput = z.infer<typeof employeeBulkInput>;
export interface EmployeeBulkResult {
  done: number;
  failed: number;
  results: { employeeId: string; name: string | null; ok: boolean; message: string | null }[];
}
