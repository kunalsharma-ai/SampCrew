import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { loadWeeklyOffRules } from '../attendance/weekly-off-rules';
import {
  weeklyOffRuleFor,
  ACCESS_LEVEL_LABEL,
  dateOfBirthError,
  EDUCATION_LEVEL_LABELS,
  mask,
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  PROFILE_PHOTO_CHANGE,
  PROFILE_SECTION_LABELS,
  PROFILE_SECTION_SCHEMAS,
  PROFILE_SECTIONS,
  profileCompleteness,
  profileOutcomeLabel,
  type ProfileSection,
  type profileChangeInput,
  type profileDecisionInput,
  type profileDraftSubmitInput,
  SENSITIVE_SECTIONS,
  HIERARCHY_SWITCH,
  PROFESSIONAL_JOB_FIELDS,
  type ProfessionalEditInput,
} from '@crew/contracts';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { AuthzService } from '../../platform/authz/authz.service';
import { grantCovers, grantsFor, holdsForSelf, type Subject } from '../../platform/authz/policy';

/** What a person sees when the Super Workspace switched their own profile off (issue #173). */
const OWN_OFF = {
  view: 'Your own profile is switched off for Employee Workspaces (Workspace Permissions > Personal Dashboard and Profile > View own profile). Ask your HR team.',
  edit: 'Changing your own profile is switched off for Employee Workspaces (Workspace Permissions > Personal Dashboard and Profile > Edit own profile). Ask your HR team.',
};
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { sniffMatches, StorageService } from '../../platform/storage/storage.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { EMPLOYEE_FIELDS, employeeAttrs } from './employee-attrs';
import { accessLevels, displayName, fieldById } from './employee-view';
import { EmployeesService } from './employees.service';
import { checkFieldSettings, checkFormRules, hideUnviewable } from './form-rules';
import { mayManageArea } from '../workspace-control/hand-over';
import { roleTagsFor } from '../org-hierarchy/role-tags';
import { checkProfileAddress } from '../geo/geo-data';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** Where each Employee profile form field is in the profile view, for fields a level may not view (issue #173 item 6). */
const PROFILE_FIELD_PATHS: Record<string, string[]> = {
  lastName: ['sections.personal.lastName'], preferredName: ['sections.personal.preferredName', 'employee.preferredName'], personalEmail: ['sections.personal.personalEmail'],
  phone: ['sections.personal.phone'], dateOfBirth: ['sections.personal.dateOfBirth'], gender: ['sections.personal.gender'], workEmail: ['professional.workEmail'],
  designationId: ['professional.designation', 'professional.designationId'], departmentId: ['professional.department', 'professional.departmentId'],
  managerEmployeeId: ['professional.manager', 'professional.managerEmployeeId', 'professional.managerName'], hrManagerEmployeeId: ['professional.hrManager', 'professional.hrManagerEmployeeId'],
  locationId: ['professional.location', 'professional.locationId', 'professional.workOffices'], employmentType: ['professional.employmentType'], grade: ['professional.grade'], officePhone: ['professional.officePhone'],
};
/** A file shown with a change (an uploaded proof or certificate), opened and previewed through the documents module. */
type FileRef = { id: string; name: string; fileName: string | null; contentType: string | null };
/**
 * One change in a profile update, as HR reviews it: old against new (sensitive numbers masked), the files on each side,
 * and, once decided, whether it was approved or rejected and why.
 */
type Change = {
  id: string; section: string; field: string; label: string; old: string | null; new: string | null;
  kind?: 'text' | 'file' | 'photo'; oldFileId?: string | null; newFileId?: string | null; oldFile?: FileRef | null; newFile?: FileRef | null;
  decision?: 'approved' | 'rejected' | null; reason?: string | null;
};
type Decisions = Record<string, { decision: 'approve' | 'reject'; reason?: string | null }>;
type PendingPhoto = { key: string; contentType: string; size: number; previousKey?: string | null; removed?: boolean };

const OPEN = ['pending', 'info_requested'];
const DECIDED = ['approved', 'partly_approved', 'rejected'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
/** Sections (and the photo) in the order the profile shows them. */
const ORDER = ['photo', ...PROFILE_SECTIONS];
const sectionLabel = (k: string) => (k === 'photo' ? 'Photo' : PROFILE_SECTION_LABELS[k as ProfileSection] ?? k);
const ordered = (keys: Iterable<string>) => [...new Set(keys)].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y));
/** "Personal details, Address and Photo". */
const listLabel = (keys: string[]) => {
  const l = keys.map(sectionLabel);
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? 'Profile');
};

function attrsOf(e: Doc) {
  return employeeAttrs({ id: e.id, membershipId: e.membership_id ?? null, legalEntityId: e.current_legal_entity_id ?? null, departmentId: e.current_department_id ?? null, locationId: e.current_location_id ?? null });
}
function covers(s: Subject, permission: string, e: Doc) {
  const a = attrsOf(e);
  return grantsFor(s, permission).some((g) => grantCovers(s, g, a));
}

const PROFESSIONAL_LABEL: Record<string, string> = {
  designationId: 'designation', departmentId: 'department', managerEmployeeId: 'reporting manager', locationId: 'office location', legalEntityId: 'company',
  employmentType: 'employment type', grade: 'grade', hrManagerEmployeeId: 'HR manager', hrManagerName: 'HR manager', workEmail: 'work email', officePhone: 'office phone',
};

/** Field labels for the comparison HR sees. */
const LABELS: Record<string, string> = {
  firstName: 'First name', middleName: 'Middle name', lastName: 'Last name', preferredName: 'Preferred name', dateOfBirth: 'Date of birth', gender: 'Gender', personalEmail: 'Personal email',
  phone: 'Personal phone', nationality: 'Nationality', maritalStatus: 'Marital status', bloodGroup: 'Blood group',
  accountHolderName: 'Account holder name', bankName: 'Bank name', accountNumber: 'Account number', ifsc: 'IFSC', branchName: 'Branch', accountType: 'Account type',
  aadhaar: 'Aadhaar number', pan: 'PAN', otherIdType: 'Other ID type', otherIdNumber: 'Other ID number', identityDocumentId: 'Identity proof', addressProofDocumentId: 'Address proof',
  highestQualification: 'Highest qualification', totalExperienceMonths: 'Total experience (months)', skills: 'Skills', languages: 'Languages', certifications: 'Certifications',
};
/** Values that are masked whenever they are shown. */
const MASKED = new Set(['accountNumber', 'aadhaar', 'pan', 'otherIdNumber']);
/** Fields stored as keys (married, non_binary, savings) that read as words. */
const WORDED = new Set(['gender', 'maritalStatus', 'accountType']);
const worded = (v: unknown) => (typeof v === 'string' && v ? (['nre', 'nro'].includes(v) ? v.toUpperCase() : v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : v);
/** Fields whose value is an uploaded document. */
const FILE_FIELDS = new Set(['identityDocumentId', 'addressProofDocumentId']);
/** The list each list-shaped section keeps, compared entry by entry (contacts.0, records.2). */
const LIST_OF: Partial<Record<ProfileSection, string>> = { emergency: 'contacts', education: 'records', employment: 'records' };

const show = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (Array.isArray(v)) return v.length ? v.join(', ') : null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
};
/** Supporting files a section carries (address proof, cancelled cheque), compared and approved one by one. */
const PROOFS = 'proofDocumentIds';
const PROOF_LABEL: Partial<Record<ProfileSection, string>> = { address: 'Address proof', bank: 'Cancelled cheque / bank document' };
const proofsOf = (d: Doc | null | undefined): string[] => (Array.isArray(d?.[PROOFS]) ? (d![PROOFS] as string[]) : []);
/** Proof files merged slot by slot: an approved slot takes the new file, the others keep the file on record. */
const mergeProofs = (section: ProfileSection, current: Doc, next: Doc, approved: Set<string>): string[] => {
  const before = proofsOf(current);
  const after = proofsOf(next);
  const out: string[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const v = approved.has(`${section}.${PROOFS}.${i}`) ? after[i] : before[i];
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
};

const addressLine = (a: Doc | null | undefined) => (a ? [a.line1, a.line2, a.city, a.state, a.postalCode, a.country].filter((x) => x && String(x).trim()).join(', ') || null : null);

/** A field-by-field comparison of one section, old against new. Lists compare as whole entries. */
export function compare(section: ProfileSection, before: Doc, after: Doc): Change[] {
  const out: Change[] = [];
  const push = (field: string, label: string, o: unknown, n: unknown, opts: { masked?: boolean; oKey?: string | null; nKey?: string | null; oFile?: string | null; nFile?: string | null } = {}) => {
    const masked = opts.masked ?? MASKED.has(field);
    const os = show(o);
    const ns = show(n);
    if ((opts.oKey ?? os) === (opts.nKey ?? ns)) return;
    const file = opts.oFile !== undefined || opts.nFile !== undefined;
    out.push({ id: `${section}.${field}`, section, field, label, old: masked ? mask(os) : os, new: masked ? mask(ns) : ns, kind: file ? 'file' : 'text', ...(file ? { oldFileId: opts.oFile ?? null, newFileId: opts.nFile ?? null } : {}) });
  };
  /** One change per proof slot, so HR sees each file and can approve them separately. */
  const proofs = () => {
    const o = proofsOf(before);
    const n = proofsOf(after);
    const label = PROOF_LABEL[section] ?? 'Supporting document';
    for (let i = 0; i < Math.max(o.length, n.length); i++) {
      push(`${PROOFS}.${i}`, `${label} ${i + 1}`, o[i] ? 'File attached' : null, n[i] ? 'File attached' : null, { oKey: o[i] ?? null, nKey: n[i] ?? null, oFile: o[i] ?? null, nFile: n[i] ?? null });
    }
  };
  if (section === 'address') {
    push('current', 'Current address', addressLine(before.current), addressLine(after.current));
    const perm = (d: Doc) => (d.permanentSameAsCurrent ? 'Same as current address' : addressLine(d.permanent));
    push('permanent', 'Permanent address', before.current || before.permanent ? perm(before) : null, perm(after));
    proofs();
    return out;
  }
  if (section === 'emergency') {
    const line = (c: Doc) => `${c.name} (${c.relationship}), ${c.phone}${c.email ? `, ${c.email}` : ''}`;
    const n = Math.max(before.contacts?.length ?? 0, after.contacts?.length ?? 0);
    for (let i = 0; i < n; i++) push(`contacts.${i}`, `Emergency contact ${i + 1}`, before.contacts?.[i] ? line(before.contacts[i]) : null, after.contacts?.[i] ? line(after.contacts[i]) : null);
    return out;
  }
  if (section === 'education' || section === 'employment') {
    if (section === 'education') push('highestQualification', LABELS.highestQualification!, before.highestQualification, after.highestQualification);
    else push('totalExperienceMonths', LABELS.totalExperienceMonths!, before.totalExperienceMonths, after.totalExperienceMonths);
    const line = (r: Doc) => section === 'education'
      ? [EDUCATION_LEVEL_LABELS[r.level as keyof typeof EDUCATION_LEVEL_LABELS] ?? r.level, r.degree, r.institution, r.yearCompleted, r.percentage !== null && r.percentage !== undefined ? `${r.percentage}%` : null].filter(Boolean).join(' · ')
      : [r.company, r.designation, `${r.from} to ${r.to ?? 'present'}`, r.lastSalary ? `last salary ${r.lastSalary}` : null, r.reasonForLeaving ? `left: ${r.reasonForLeaving}` : null].filter(Boolean).join(' · ');
    const n = Math.max(before.records?.length ?? 0, after.records?.length ?? 0);
    for (let i = 0; i < n; i++) {
      const o = before.records?.[i] as Doc | undefined;
      const nw = after.records?.[i] as Doc | undefined;
      // A record also changes when only its certificate or letter was replaced.
      push(`records.${i}`, `${section === 'education' ? 'Education' : 'Employment'} ${i + 1}`, o ? line(o) : null, nw ? line(nw) : null, {
        oKey: o ? `${line(o)}|${o.documentId ?? ''}` : null, nKey: nw ? `${line(nw)}|${nw.documentId ?? ''}` : null,
        ...(o?.documentId || nw?.documentId ? { oFile: (o?.documentId as string | undefined) ?? null, nFile: (nw?.documentId as string | undefined) ?? null } : {}),
      });
    }
    return out;
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    if (k === PROOFS) continue;
    if (WORDED.has(k)) push(k, LABELS[k] ?? k, worded(before[k]), worded(after[k]));
    else if (FILE_FIELDS.has(k)) push(k, LABELS[k] ?? k, before[k] ? 'File attached' : null, after[k] ? 'File attached' : null, { oKey: before[k] ?? null, nKey: after[k] ?? null, oFile: before[k] ?? null, nFile: after[k] ?? null });
    else push(k, LABELS[k] ?? k, before[k], after[k]);
  }
  if (keys.has(PROOFS)) proofs();
  return out;
}

/**
 * The section as it will be written when HR approves only some of its changes: approved changes take the new value,
 * the others keep what is on record. List sections merge entry by entry.
 */
export function mergePartial(section: ProfileSection, current: Doc, next: Doc, approved: Set<string>): Doc {
  const ok = (field: string) => approved.has(`${section}.${field}`);
  if (section === 'address') {
    const out = { ...current };
    if (ok('current')) out.current = next.current;
    if (ok('permanent')) Object.assign(out, { permanent: next.permanent, permanentSameAsCurrent: next.permanentSameAsCurrent });
    out[PROOFS] = mergeProofs(section, current, next, approved);
    return out;
  }
  const listKey = LIST_OF[section];
  if (listKey) {
    const out: Doc = { ...current };
    for (const k of Object.keys(next)) if (k !== listKey && ok(k)) out[k] = next[k];
    const before = (current[listKey] ?? []) as Doc[];
    const after = (next[listKey] ?? []) as Doc[];
    const list: Doc[] = [];
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      const v = ok(`${listKey}.${i}`) ? after[i] : before[i];
      if (v) list.push(v);
    }
    out[listKey] = list;
    return out;
  }
  const out = { ...current };
  for (const k of Object.keys(next)) if (k !== PROOFS && ok(k)) out[k] = next[k];
  if (PROOFS in next || PROOFS in current) out[PROOFS] = mergeProofs(section, current, next, approved);
  return out;
}

/**
 * The complete employee profile and profile updates. Employees submit changes to their own profile as a profile
 * update (approval type profile_update) that HR approves before anything reaches the official record; HR with
 * employees:update changes other people's profiles directly. Bank and identity numbers are encrypted at rest, masked
 * in every profile view, and in a pending update they are kept encrypted until approval applies them.
 */
@Injectable()
export class ProfileService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationService,
    private readonly approvals: ApprovalsService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly employees: EmployeesService,
  ) {}

  onModuleInit() {
    this.approvals.register('profile_update', {
      permission: 'profiles:review',
      configurePermission: 'profiles:review',
      defaultSteps: [{ type: 'role', role: 'hr_workspace' }],
      fallbackRole: 'hr_workspace',
      label: 'Profile update',
      link: (id) => `/profile/updates/${id}`,
      attributes: async (tx, id) => {
        const r = await tx.collection('profile_change_requests').findOne({ id });
        const e = r && (await tx.collection('employees').findOne({ id: r.employee_id }));
        if (!e) throw Errors.notFound('Profile update');
        return attrsOf(e);
      },
      // HR sees every change in the inbox (old against new), with a link to decide change by change.
      details: async (tx, id) => {
        const r = await tx.collection('profile_change_requests').findOne({ id });
        if (!r) return null;
        const changes = r.changes as Change[];
        return {
          section: listLabel(this.sectionsOf(r)), sections: this.sectionsOf(r).map(sectionLabel), total: changes.length, note: r.note ?? null,
          profileChanges: changes.slice(0, 40).map((c) => ({ id: c.id, sectionLabel: sectionLabel(c.section), label: c.label, old: c.old, new: c.new, kind: c.kind ?? 'text', oldFile: c.oldFile ?? null, newFile: c.newFile ?? null })),
          photo: r.photo && !r.photo.removed ? { requestId: r.id, hasOld: changes.some((c) => c.id === PROFILE_PHOTO_CHANGE && c.old) } : null,
          reviewLink: `/profile/updates/${r.id}`,
        };
      },
      // Proofs the employee attached (identity, address, education and employment records), openable from Approvals.
      // Only ids leave the update; each download is checked and audited by the documents module.
      documents: async (tx, id) => {
        const r = await tx.collection('profile_change_requests').findOne({ id });
        if (!r) return [];
        const seen = new Set<string>();
        return (r.changes as Change[]).flatMap((c) => [c.newFile, c.oldFile]).filter((f): f is FileRef => !!f && !seen.has(f.id) && !!seen.add(f.id))
          .map((f) => ({ name: f.name, href: `/files/${f.id}` }));
      },
      // A rejection always says why; the module tells the employee the outcome itself, change by change.
      rejectNeedsReason: true,
      quiet: true,
      onApproved: (tx, req) => this.decided(tx, req.resource_id, req.id, 'approved'),
      onRejected: (tx, req) => this.decided(tx, req.resource_id, req.id, 'rejected'),
    });
  }

  private enc(v: string | null | undefined) {
    return v ? encryptField(v, this.config.fieldKeys) : null;
  }
  private dec(v: string | null | undefined) {
    return v ? decryptField(v, this.config.fieldKeys) : null;
  }

  /** Every section in an update (version 1 rows hold one). */
  private sectionsOf(r: Doc): string[] {
    return (r.sections as string[] | undefined)?.length ? (r.sections as string[]) : r.section ? [r.section as string] : [];
  }

  /** The submitted data of every section in an update, decrypted. */
  private dataOf(r: Doc): Partial<Record<ProfileSection, Doc>> {
    if ((r.version ?? 1) < 2) {
      const d = r.new_data ?? (r.new_enc ? JSON.parse(this.dec(r.new_enc)!) : null);
      return d && r.section ? { [r.section as ProfileSection]: d } : {};
    }
    return { ...((r.new_data ?? {}) as Doc), ...(r.new_enc ? JSON.parse(this.dec(r.new_enc)!) : {}) };
  }

  /** Splits section data for storage: bank and identity encrypted, the rest as it is. */
  private stored(data: Partial<Record<ProfileSection, Doc>>) {
    const plain: Doc = {};
    const secret: Doc = {};
    for (const [k, v] of Object.entries(data)) (SENSITIVE_SECTIONS.includes(k as ProfileSection) ? secret : plain)[k] = v;
    return { new_data: Object.keys(plain).length ? plain : null, new_enc: Object.keys(secret).length ? this.enc(JSON.stringify(secret)) : null };
  }

  /** Fills in the file names and types of the documents changes point at, so HR can preview them. */
  private async withFiles(tx: TenantTx, changes: Change[]): Promise<Change[]> {
    const ids = [...new Set(changes.flatMap((c) => [c.oldFileId, c.newFileId]).filter((x): x is string => !!x))];
    if (!ids.length) return changes;
    const docs = new Map((await tx.collection('employee_documents').find({ id: { $in: ids } })).map((d) => [d.id as string, { id: d.id as string, name: `${d.title as string}${d.file_name ? ` (${d.file_name as string})` : ''}`, fileName: (d.file_name as string | null) ?? null, contentType: (d.content_type as string | null) ?? null }]));
    return changes.map((c) => {
      if (c.kind !== 'file') return c;
      const oldFile = c.oldFileId ? docs.get(c.oldFileId) ?? null : null;
      const newFile = c.newFileId ? docs.get(c.newFileId) ?? null : null;
      // A document field reads as the file's name; a record keeps its text and shows the file beside it.
      const named = FILE_FIELDS.has(c.field) || c.field.startsWith(`${PROOFS}.`);
      const { oldFileId: _o, newFileId: _n, ...rest } = c;
      return { ...rest, oldFile, newFile, ...(named ? { old: oldFile?.name ?? c.old, new: newFile?.name ?? c.new } : {}) };
    });
  }

  private async employee(tx: TenantTx, id: string) {
    const e = await tx.collection('employees').findOne({ id, erased_at: null });
    if (!e) throw Errors.notFound('Employee');
    return e;
  }

  /** The caller's own employee id, for /profile/me. */
  async myEmployeeId() {
    const s = await this.db.tenant((tx) => this.authz.subject(tx));
    if (!s.employeeId) throw Errors.notFound('Employee record');
    return s.employeeId;
  }

  /** The current values of a section, unmasked (only used inside the service). */
  private async current(tx: TenantTx, e: Doc, section: ProfileSection): Promise<Doc> {
    const p = (await tx.collection('employee_profiles').findOne({ employee_id: e.id })) ?? {};
    switch (section) {
      case 'personal':
        return {
          firstName: e.first_name, middleName: e.middle_name ?? null, lastName: e.last_name ?? '', preferredName: e.preferred_name ?? null, dateOfBirth: e.date_of_birth ?? null, gender: e.gender ?? null,
          personalEmail: e.personal_email ?? null, phone: e.phone ?? null, nationality: p.nationality ?? null, maritalStatus: p.marital_status ?? null, bloodGroup: p.blood_group ?? null,
        };
      case 'address': return p.address ? { ...p.address, [PROOFS]: proofsOf(p.address) } : { current: null, permanentSameAsCurrent: true, permanent: null, [PROOFS]: [] };
      case 'emergency': return p.emergency ?? { contacts: [] };
      case 'education': return p.education ?? { highestQualification: null, records: [] };
      case 'employment': return p.employment ?? { totalExperienceMonths: null, records: [] };
      case 'skills': return p.skills ?? { skills: [], languages: [], certifications: [] };
      case 'bank': {
        const s = (await tx.collection('employee_sensitive').findOne({ employee_id: e.id })) ?? {};
        return { accountHolderName: s.account_holder_name ?? null, bankName: s.bank_name ?? null, accountNumber: this.dec(s.bank_account_enc), ifsc: this.dec(s.bank_routing_enc), branchName: s.bank_branch ?? null, accountType: s.account_type ?? null, [PROOFS]: Array.isArray(p.bank_documents) ? p.bank_documents : [] };
      }
      case 'identity': {
        const s = (await tx.collection('employee_sensitive').findOne({ employee_id: e.id })) ?? {};
        const d = p.identity_documents ?? {};
        return { aadhaar: this.dec(s.national_id_enc), pan: this.dec(s.tax_id_enc), otherIdType: s.other_id_type ?? null, otherIdNumber: this.dec(s.other_id_enc), identityDocumentId: d.identityDocumentId ?? null, addressProofDocumentId: d.addressProofDocumentId ?? null };
      }
    }
  }

  /** Writes a section to the official record. */
  private async apply(tx: TenantTx, e: Doc, section: ProfileSection, data: Doc) {
    const by = requestContext.tenantActor().membershipId;
    const profile = async (set: Doc) => tx.collection('employee_profiles').upsert({ employee_id: e.id }, { employee_id: e.id, ...set, updated_by_membership_id: by }, { $set: { ...set, updated_by_membership_id: by } });
    const sensitive = async (set: Doc) => tx.collection('employee_sensitive').upsert({ employee_id: e.id }, { employee_id: e.id, ...set, updated_by: requestContext.tenantActor().userId, updated_at: new Date() }, { $set: { ...set, updated_by: requestContext.tenantActor().userId, updated_at: new Date() } });
    switch (section) {
      case 'personal': {
        if (data.dateOfBirth) {
          const bad = dateOfBirthError(data.dateOfBirth, e.date_of_joining);
          if (bad) throw Errors.validation([{ path: 'dateOfBirth', message: bad }]);
        }
        if (data.personalEmail && e.work_email && String(e.work_email).toLowerCase() === String(data.personalEmail).toLowerCase()) {
          throw Errors.validation([{ path: 'personalEmail', message: 'The personal email must differ from the work email' }]);
        }
        await tx.collection('employees').updateOne({ id: e.id }, { $set: { first_name: data.firstName, middle_name: data.middleName ?? null, last_name: data.lastName ?? '', preferred_name: data.preferredName, date_of_birth: data.dateOfBirth, gender: data.gender, personal_email: data.personalEmail, phone: data.phone } });
        await profile({ nationality: data.nationality, marital_status: data.maritalStatus, blood_group: data.bloodGroup });
        await this.outbox.publish(tx, requestContext.tenantActor().tenantId, 'employee.changed', { employeeId: e.id, fields: Object.keys(data) });
        return;
      }
      case 'bank':
        await sensitive({ account_holder_name: data.accountHolderName, bank_name: data.bankName, bank_branch: data.branchName, account_type: data.accountType, bank_account_enc: this.enc(data.accountNumber), bank_routing_enc: this.enc(String(data.ifsc).toUpperCase()) });
        await profile({ bank_documents: proofsOf(data) });
        return;
      case 'identity':
        await sensitive({ national_id_enc: this.enc(data.aadhaar), tax_id_enc: this.enc(data.pan), other_id_type: data.otherIdType, other_id_enc: this.enc(data.otherIdNumber) });
        await profile({ identity_documents: { identityDocumentId: data.identityDocumentId, addressProofDocumentId: data.addressProofDocumentId } });
        return;
      default:
        await profile({ [section]: data });
    }
  }

  private parse(section: ProfileSection, data: unknown) {
    const r = PROFILE_SECTION_SCHEMAS[section].safeParse(data);
    if (!r.success) throw Errors.validation(r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return section === 'address' ? checkProfileAddress(r.data as Doc) : (r.data as Doc);
  }

  /** Document ids a section points at must be this employee's documents. */
  private async checkDocuments(tx: TenantTx, e: Doc, data: Doc) {
    const ids = [data.identityDocumentId, data.addressProofDocumentId, ...((data.records ?? []) as Doc[]).map((r) => r.documentId), ...proofsOf(data)].filter(Boolean) as string[];
    if (!ids.length) return;
    const found = await tx.collection('employee_documents').count({ id: { $in: ids }, employee_id: e.id, archived_at: null });
    if (found !== new Set(ids).size) throw Errors.badRequest('unknown_document', 'A linked document is not one of this person\'s documents');
  }

  /** The whole profile, as the caller may see it. */
  async get(employeeId: string) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const e = await this.employee(tx, employeeId);
      const self = s.employeeId === e.id;
      if (!self) await this.authz.require('employees:read', attrsOf(e), tx);
      // Issue #173: "View own profile" and "View own bank, tax and ID details" switched off really take them away.
      else if (!holdsForSelf(s, 'employees:read')) throw Errors.forbiddenCode('own_profile_off', OWN_OFF.view);
      const seeSensitive = self ? holdsForSelf(s, 'employees:sensitive:read') : covers(s, 'employees:sensitive:read', e);
      const p = (await tx.collection('employee_profiles').findOne({ employee_id: e.id })) ?? {};
      const sens = (await tx.collection('employee_sensitive').findOne({ employee_id: e.id })) ?? {};

      // Professional details are HR-controlled and read only here.
      const [dept, desig, loc, entity, manager, shift, hrManager] = await Promise.all([
        fieldById(tx, 'departments', [e.current_department_id]),
        fieldById(tx, 'designations', [e.current_designation_id]),
        e.current_location_id ? tx.collection('locations').findOne({ id: e.current_location_id }) : null,
        e.current_legal_entity_id ? tx.collection('legal_entities').findOne({ id: e.current_legal_entity_id }) : null,
        e.current_manager_employee_id ? tx.collection('employees').findOne({ id: e.current_manager_employee_id }) : null,
        e.default_shift_id ? tx.collection('shift_templates').findOne({ id: e.default_shift_id }) : null,
        e.hr_manager_employee_id ? tx.collection('employees').findOne({ id: e.hr_manager_employee_id }) : null,
      ]);
      const [space, levels] = await Promise.all([fieldById(tx, 'hr_workspaces', [e.hr_workspace_id]), accessLevels(tx, [e.membership_id])]);
      const placeOf = (l: Doc) => ({ name: l.name as string, address: [l.address_line, l.city, l.region, l.postal_code, l.country_code].filter(Boolean).join(', ') || null });
      const assigned = ((await tx.collection('work_assignments').findOne({ employee_id: e.id }, { projection: { office_ids: 1 } }))?.office_ids ?? []) as string[];
      const officeIds = [...new Set([...(e.current_location_id ? [e.current_location_id as string] : []), ...assigned])];
      const officeRows = officeIds.length ? await tx.collection('locations').find({ id: { $in: officeIds }, archived_at: null }) : [];
      const workOffices = officeIds.map((id) => officeRows.find((r) => r.id === id)).filter((r): r is Doc => !!r).map(placeOf);
      const level = e.membership_id ? (levels.get(e.membership_id) ?? 'employee') : null;
      const calendars = await tx.collection('holiday_calendars').find({ $or: [...(e.current_location_id ? [{ location_id: e.current_location_id }] : []), ...(e.current_legal_entity_id ? [{ location_id: null, legal_entity_id: e.current_legal_entity_id }] : []), { is_default: true }] });
      const cal = calendars.find((c) => e.current_location_id && c.location_id === e.current_location_id) ?? calendars.find((c) => !c.location_id && c.legal_entity_id === e.current_legal_entity_id) ?? calendars.find((c) => c.is_default);
      const calOffs = ((cal?.weekly_offs as number[] | undefined) ?? [0, 6]).map(Number);
      // Weekly off settings (1 December 2026): weekdays off every week under the setting in force today.
      const offRule = weeklyOffRuleFor(await loadWeeklyOffRules(tx), e.hr_workspace_id ?? null, new Date().toISOString().slice(0, 10));
      const offs = offRule?.days ? offRule.days.filter((d) => !d.weeks.length).map((d) => d.weekday) : calOffs;
      const professional = {
        employeeCode: e.employee_code, designation: desig.get(e.current_designation_id) ?? null, department: dept.get(e.current_department_id) ?? null,
        manager: manager ? displayName(manager as never) : null, employmentType: e.employment_type, status: e.status, dateOfJoining: e.date_of_joining,
        confirmationDate: e.confirmation_date ?? null, probationEndDate: e.probation_end_date ?? null, workEmail: e.work_email ?? null, grade: e.current_grade ?? null,
        location: loc ? placeOf(loc) : (workOffices[0] ?? null),
        // Issue #174: the offices set for this person under Super Workspace › Office locations (who may work where).
        workOffices,
        company: entity ? { name: entity.legal_name ?? entity.name, address: entity.address ? (typeof entity.address === 'string' ? entity.address : addressLine(entity.address)) : null } : null,
        shift: shift ? { name: shift.name, start: shift.start_time, end: shift.end_time } : null,
        workingDays: DAYS.filter((_, i) => !offs.includes(i)),
        workspaceAccess: level ? ACCESS_LEVEL_LABEL[`${level}_workspace` as keyof typeof ACCESS_LEVEL_LABEL] : null,
        assignedWorkspace: space.get(e.hr_workspace_id) ?? 'Central group',
        // For the Edit form and the manager cards (1 December 2026): ids, the HR manager and everyone's role tags.
        designationId: e.current_designation_id ?? null, departmentId: e.current_department_id ?? null, locationId: e.current_location_id ?? null,
        legalEntityId: e.current_legal_entity_id ?? null, officePhone: e.office_phone ?? null,
        managerEmployeeId: e.current_manager_employee_id ?? null,
        managerName: manager ? displayName(manager as never) : (e.manager_name ?? null),
        managerDesignation: manager ? ((await fieldById(tx, 'designations', [manager.current_designation_id])).get(manager.current_designation_id) ?? null) : null,
        managerRoleTags: manager ? (await roleTagsFor(tx, [manager.id])).get(manager.id) ?? [] : [],
        managerPhotoUpdatedAt: manager?.photo_updated_at ?? null,
        hrManagerEmployeeId: e.hr_manager_employee_id ?? null,
        hrManager: hrManager ? displayName(hrManager as never) : (e.hr_manager_name ?? null),
        hrManagerDesignation: hrManager ? ((await fieldById(tx, 'designations', [hrManager.current_designation_id])).get(hrManager.current_designation_id) ?? null) : null,
        hrManagerRoleTags: hrManager ? (await roleTagsFor(tx, [hrManager.id])).get(hrManager.id) ?? [] : [],
        hrManagerPhotoUpdatedAt: hrManager?.photo_updated_at ?? null,
      };

      const identityDocs = p.identity_documents ?? {};
      const bankDocs: string[] = Array.isArray(p.bank_documents) ? p.bank_documents : [];
      const bank = sens.bank_account_enc || sens.bank_name || bankDocs.length ? {
        accountHolderName: sens.account_holder_name ?? null, bankName: sens.bank_name ?? null, branchName: sens.bank_branch ?? null, accountType: sens.account_type ?? null, proofDocumentIds: bankDocs,
        accountNumber: seeSensitive ? mask(this.dec(sens.bank_account_enc)) : null, ifsc: seeSensitive ? this.dec(sens.bank_routing_enc) : null,
      } : null;
      const identity = sens.national_id_enc || sens.tax_id_enc || sens.other_id_enc || identityDocs.identityDocumentId ? {
        aadhaar: seeSensitive ? mask(this.dec(sens.national_id_enc)) : null, pan: seeSensitive ? mask(this.dec(sens.tax_id_enc)) : null,
        otherIdType: sens.other_id_type ?? null, otherIdNumber: seeSensitive ? mask(this.dec(sens.other_id_enc)) : null,
        identityDocumentId: identityDocs.identityDocumentId ?? null, addressProofDocumentId: identityDocs.addressProofDocumentId ?? null,
      } : null;
      const sections = {
        personal: await this.current(tx, e, 'personal'),
        address: p.address ? { ...p.address, proofDocumentIds: proofsOf(p.address) } : null, emergency: p.emergency ?? null, education: p.education ?? null, employment: p.employment ?? null, skills: p.skills ?? null,
        bank: seeSensitive ? bank : bank ? { hidden: true } : null,
        identity: seeSensitive ? identity : identity ? { hidden: true } : null,
      };
      const filled = {
        personal: !!(e.date_of_birth && (e.phone || e.personal_email)),
        address: !!p.address?.current?.line1, emergency: !!p.emergency?.contacts?.length, education: !!p.education?.records?.length,
        employment: !!(p.employment?.records?.length || p.employment?.totalExperienceMonths === 0), skills: !!(p.skills?.skills?.length || p.skills?.languages?.length),
        bank: !!sens.bank_account_enc, identity: !!(sens.national_id_enc || sens.tax_id_enc),
      };
      // The latest open or recently decided update for each section, so the employee sees what is waiting, plus the
      // employee's draft (changes saved but not sent yet), the update waiting for HR and the last decided one.
      const reviewer = covers(s, 'profiles:review', e);
      const requests = self || reviewer
        ? await tx.collection('profile_change_requests').find({ employee_id: e.id, status: { $in: [...OPEN, ...DECIDED] } }, { sort: { created_at: -1 }, limit: 60 })
        : [];
      const updates: Partial<Record<string, Doc>> = {};
      for (const r of requests) {
        for (const sec of this.sectionsOf(r)) {
          if (updates[sec]) continue;
          const ch = (r.changes as Change[]).filter((c) => (c.section ?? r.section) === sec);
          const status = r.status !== 'partly_approved' ? r.status : ch.every((c) => c.decision === 'approved') ? 'approved' : ch.every((c) => c.decision === 'rejected') ? 'rejected' : 'partly_approved';
          updates[sec] = { id: r.id, status, createdAt: r.submitted_at ?? r.created_at, decidedAt: r.decided_at ?? null, remarks: r.remarks ?? null, changes: ch.map((c) => this.changeView(c, r)) };
        }
      }
      const open = requests.find((r) => OPEN.includes(r.status));
      const last = requests.find((r) => DECIDED.includes(r.status) && Date.now() - new Date(r.decided_at ?? r.created_at).getTime() < 30 * 864e5);
      const draft = self ? await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' }) : null;
      const pendingPhoto = (draft?.photo && !draft.photo.removed ? draft : open?.photo && !open.photo.removed ? open : null) as Doc | null;
      return hideUnviewable(tx, 'employee_profile', {
        roleTags: (await roleTagsFor(tx, [e.id])).get(e.id) ?? [],
        employee: {
          id: e.id, name: displayName(e as never), legalName: [e.first_name, e.middle_name, e.last_name].filter((x) => x && String(x).trim()).join(' '), preferredName: e.preferred_name ?? null, code: e.employee_code, photo: !!e.photo_key, photoUpdatedAt: e.photo_updated_at ?? null,
          // A new photo in the draft or waiting for HR: shown to the employee (and HR) with its status, not on the record yet.
          pendingPhoto: pendingPhoto ? { requestId: pendingPhoto.id as string, status: pendingPhoto.status as string } : null,
        },
        self, completeness: profileCompleteness(filled), filled, professional, sections, updates,
        draft: draft ? this.draftView(draft) : null,
        openUpdate: open ? await this.view(tx, open, s) : null,
        lastUpdate: last && (!open || new Date(last.created_at).getTime() > new Date(open.created_at).getTime()) ? await this.view(tx, last, s) : null,
        can: {
          // Issue #173: "Edit own profile" off hides every Update button on the person's own profile.
          submit: self && holdsForSelf(s, 'employees:update'),
          editDirect: !self && covers(s, 'employees:update', e),
          editSensitive: !self && covers(s, 'employees:update', e) && covers(s, 'employees:sensitive:read', e),
          seeSensitive,
          review: !self && reviewer,
          // Job and reporting details straight from the profile (1 December 2026): HR and the Super Workspace.
          editJob: !self && covers(s, 'employees:update', e) && covers(s, 'employees:lifecycle', e),
          editContact: !self && covers(s, 'employees:update', e),
          // Role tags: the Super Workspace, or an HR Workspace it handed the Organization Hierarchy to.
          editTags: covers(s, 'employees:update', e) && (await mayManageArea(tx, HIERARCHY_SWITCH)),
        },
      }, PROFILE_FIELD_PATHS);
    });
  }

  /** The caller's own employee record, for draft and submit (only the employee changes their profile this way). */
  private async me(tx: TenantTx, edit = false) {
    const s = await this.authz.subject(tx);
    if (!s.employeeId) throw Errors.notFound('Employee record');
    // Issue #173: "Edit own profile" switched off stops profile changes, not only the button.
    if (edit && !holdsForSelf(s, 'employees:update')) throw Errors.forbiddenCode('own_profile_edit_off', OWN_OFF.edit);
    return { s, e: await this.employee(tx, s.employeeId) };
  }

  /** A section's changes against the record, checked: the data is valid and its documents are the employee's own. */
  private async sectionChanges(tx: TenantTx, e: Doc, section: ProfileSection, raw: unknown) {
    const data = this.parse(section, raw);
    await this.checkDocuments(tx, e, data);
    return { data, changes: await this.withFiles(tx, compare(section, await this.current(tx, e, section), data)) };
  }

  /**
   * The employee submits new values for one section straight to HR (the phone app). It joins the update already waiting
   * for HR, if there is one, so HR still gets one request with everything. Nothing changes on the record until HR approves.
   */
  async submit(employeeId: string, input: z.infer<typeof profileChangeInput>) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const e = await this.employee(tx, employeeId);
      if (s.employeeId !== e.id) throw Errors.forbidden('Only the employee submits a profile update. HR changes the profile directly.');
      if (!holdsForSelf(s, 'employees:update')) throw Errors.forbiddenCode('own_profile_edit_off', OWN_OFF.edit);
      const { data, changes } = await this.sectionChanges(tx, e, input.section, input.data);
      if (!changes.length) throw Errors.badRequest('no_changes', 'Nothing has changed in this section');
      const id = await this.sendToHr(tx, e, { [input.section]: data }, changes, null, input.note?.trim() || null);
      return this.view(tx, (await tx.collection('profile_change_requests').findOne({ id }))!, s);
    });
  }

  /**
   * Sends changes to HR as one profile update. When an update is already open (waiting for HR, or sent back for more
   * information) the new changes join it: a section sent again replaces its earlier changes, the approval starts again
   * with everything in it, and HR is told once. Returns the update's id.
   */
  private async sendToHr(tx: TenantTx, e: Doc, data: Partial<Record<ProfileSection, Doc>>, changes: Change[], photo: PendingPhoto | null, note: string | null, draftId?: string) {
    const actor = requestContext.tenantActor();
    const newSections = ordered([...Object.keys(data), ...(photo ? ['photo'] : [])]);
    const open = await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: { $in: OPEN } }, { sort: { created_at: -1 } });
    let id: string;
    let all: Change[];
    let sections: string[];
    if (open) {
      if (open.approval_request_id) await this.approvals.cancel(tx, open.approval_request_id);
      const merged = { ...this.dataOf(open), ...data };
      all = [...(open.changes as Change[]).filter((c) => !newSections.includes(c.section ?? open.section)), ...changes];
      sections = ordered([...this.sectionsOf(open).filter((x) => x !== 'photo' || !photo), ...newSections].filter((x) => (x === 'photo' ? !!(photo ?? open.photo) : !!merged[x as ProfileSection])));
      const keepPhoto = photo ?? (open.photo as PendingPhoto | null) ?? null;
      await tx.collection('profile_change_requests').updateOne({ id: open.id }, {
        $set: { version: 2, ...this.stored(merged), changes: all, sections, section: sections.find((x) => x !== 'photo') ?? 'photo', photo: keepPhoto, status: 'pending', remarks: null, field_decisions: null, note: note ?? open.note ?? null, submitted_at: new Date() },
        $push: { history: { at: new Date(), by: actor.membershipId, action: open.status === 'info_requested' ? 'resubmitted' : 'updated', remarks: note } },
      });
      id = open.id as string;
      if (draftId) await tx.collection('profile_change_requests').delete({ id: draftId, status: 'draft' });
    } else {
      all = changes;
      sections = newSections;
      const row = { version: 2, ...this.stored(data), changes, sections, section: sections.find((x) => x !== 'photo') ?? 'photo', photo, status: 'pending', note, submitted_at: new Date(), field_decisions: null };
      if (draftId) {
        await tx.collection('profile_change_requests').updateOne({ id: draftId }, { $set: row, $push: { history: { at: new Date(), by: actor.membershipId, action: 'submitted', remarks: note } } });
        id = draftId;
      } else {
        id = (await tx.collection('profile_change_requests').insert({ employee_id: e.id, requested_by_membership_id: actor.membershipId, ...row, history: [{ at: new Date(), by: actor.membershipId, action: 'submitted', remarks: note }] })).id as string;
      }
    }
    const dept = (await fieldById(tx, 'departments', [e.current_department_id])).get(e.current_department_id);
    const summary = `${displayName(e as never)} (${e.employee_code}${dept ? `, ${dept}` : ''}): ${listLabel(sections)}, ${all.length} ${all.length === 1 ? 'change' : 'changes'}, submitted ${istToday()}`;
    const requestId = await this.approvals.start(tx, { resourceType: 'profile_update', resourceId: id, subjectEmployeeId: e.id, summary });
    await tx.collection('profile_change_requests').updateOne({ id }, { $set: { approval_request_id: requestId } });
    await this.audit.record(tx, { action: 'profile_update.submitted', resourceType: 'employee', resourceId: e.id, metadata: { requestId: id, sections, fields: all.map((c) => c.id) } });
    return id;
  }

  /** The employee's draft: changes saved section by section, sent to HR together with one Submit. */
  private draftView(r: Doc) {
    const changes = (r.changes as Change[]).map((c) => this.changeView(c, r));
    return { id: r.id as string, sections: this.sectionsOf(r), sectionLabels: this.sectionsOf(r).map(sectionLabel), changes, count: changes.length, photo: !!(r.photo && !r.photo.removed), updatedAt: r.updated_at ?? r.created_at };
  }

  private async draftRow(tx: TenantTx, e: Doc) {
    const actor = requestContext.tenantActor();
    return (await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' }))
      ?? (await tx.collection('profile_change_requests').insert({ employee_id: e.id, requested_by_membership_id: actor.membershipId, status: 'draft', version: 2, sections: [], changes: [], history: [] }));
  }

  /** Writes the draft back; a draft with nothing left in it is removed. */
  private async saveDraft(tx: TenantTx, draft: Doc, data: Partial<Record<ProfileSection, Doc>>, changes: Change[], photo: PendingPhoto | null) {
    const sections = ordered([...Object.keys(data), ...(photo ? ['photo'] : [])]);
    if (!sections.length) {
      await tx.collection('profile_change_requests').delete({ id: draft.id, status: 'draft' });
      return null;
    }
    await tx.collection('profile_change_requests').updateOne({ id: draft.id }, { $set: { ...this.stored(data), changes, sections, section: sections.find((x) => x !== 'photo') ?? 'photo', photo } });
    return this.draftView((await tx.collection('profile_change_requests').findOne({ id: draft.id }))!);
  }

  /** The employee keeps a section's new values in their draft. Nothing goes to HR until they press Submit. */
  async saveDraftSection(section: ProfileSection, raw: unknown) {
    return this.db.tenant(async (tx) => {
      const { e } = await this.me(tx, true);
      const { data, changes } = await this.sectionChanges(tx, e, section, raw);
      // Issues #167 / #173 item 6: the person's own details follow the Employee profile form's field settings too.
      if (section === 'personal' && data && typeof data === 'object') {
        const before = await this.current(tx, e, 'personal');
        await checkFieldSettings(tx, 'employee_profile', data as Doc, Object.keys(data as Doc), { before, recordId: e.id });
      }
      const draft = await this.draftRow(tx, e);
      const all = this.dataOf(draft);
      if (changes.length) all[section] = data;
      else if (!all[section]) throw Errors.badRequest('no_changes', 'Nothing has changed in this section');
      else delete all[section];
      const list = [...(draft.changes as Change[]).filter((c) => c.section !== section), ...changes].sort((x, y) => ORDER.indexOf(x.section) - ORDER.indexOf(y.section));
      return { draft: await this.saveDraft(tx, draft, all, list, (draft.photo as PendingPhoto | null) ?? null) };
    });
  }

  /** The employee takes a section out of their draft (the record is untouched). */
  async discardDraftSection(section: string) {
    let photoKey: string | null = null;
    const out = await this.db.tenant(async (tx) => {
      const { e } = await this.me(tx);
      const draft = await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' });
      if (!draft) return { draft: null };
      const all = this.dataOf(draft);
      delete all[section as ProfileSection];
      const photo = section === 'photo' ? null : ((draft.photo as PendingPhoto | null) ?? null);
      if (section === 'photo' && draft.photo?.key) photoKey = draft.photo.key as string;
      return { draft: await this.saveDraft(tx, draft, all, (draft.changes as Change[]).filter((c) => c.section !== section), photo) };
    });
    if (photoKey) await this.storage.remove(photoKey).catch(() => undefined);
    return out;
  }

  /** The employee throws the whole draft away. */
  async discardDraft() {
    const key = await this.db.tenant(async (tx) => {
      const { e } = await this.me(tx);
      const draft = await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' });
      if (!draft) return null;
      await tx.collection('profile_change_requests').delete({ id: draft.id, status: 'draft' });
      return (draft.photo?.key as string | undefined) ?? null;
    });
    if (key) await this.storage.remove(key).catch(() => undefined);
    return { draft: null };
  }

  /** A new photo goes into the draft: HR sees it beside the current one and it replaces the photo once approved. */
  async saveDraftPhoto(file: { mimetype: string; size: number; buffer: Buffer } | undefined) {
    if (!file) throw Errors.badRequest('file_required', 'Choose a photo');
    if (!(PHOTO_TYPES as readonly string[]).includes(file.mimetype)) throw Errors.badRequest('unsupported_type', 'Use a PNG, JPEG or WebP image');
    if (file.size <= 0 || file.size > PHOTO_MAX_BYTES) throw Errors.badRequest('file_too_large', 'Photos can be up to 5 MB');
    if (!sniffMatches(file.mimetype, file.buffer.subarray(0, 512))) throw Errors.badRequest('content_mismatch', 'The file is not the image type it claims to be');
    const key = this.storage.newKey(requestContext.tenantActor().tenantId);
    await this.storage.put(key, file.buffer, { upload: true });
    let old: string | null = null;
    const out = await this.db.tenant(async (tx) => {
      const { e } = await this.me(tx, true);
      const draft = await this.draftRow(tx, e);
      old = (draft.photo?.key as string | undefined) ?? null;
      const change: Change = { id: PROFILE_PHOTO_CHANGE, section: 'photo', field: 'photo', label: 'Profile photo', old: e.photo_key ? 'Current photo' : null, new: 'New photo', kind: 'photo' };
      const list = [change, ...(draft.changes as Change[]).filter((c) => c.section !== 'photo')];
      return { draft: await this.saveDraft(tx, draft, this.dataOf(draft), list, { key, contentType: file.mimetype, size: file.size }) };
    }).catch(async (err) => {
      await this.storage.remove(key).catch(() => undefined);
      throw err;
    });
    if (old) await this.storage.remove(old).catch(() => undefined);
    return out;
  }

  /**
   * The employee presses Submit: everything in the draft goes to HR as one request (joining the update already
   * waiting for HR, if any). Each section is checked against the record again, in case HR changed it meanwhile.
   */
  async submitDraft(input: z.infer<typeof profileDraftSubmitInput>) {
    return this.db.tenant(async (tx) => {
      const { s, e } = await this.me(tx, true);
      const draft = await tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' });
      if (!draft || !this.sectionsOf(draft).length) throw Errors.badRequest('no_changes', 'You have no changes to send. Update a section first.');
      const data: Partial<Record<ProfileSection, Doc>> = {};
      let changes: Change[] = [];
      for (const [section, d] of Object.entries(this.dataOf(draft)) as [ProfileSection, Doc][]) {
        const c = await this.sectionChanges(tx, e, section, d);
        if (!c.changes.length) continue;
        data[section] = c.data;
        changes = [...changes, ...c.changes];
      }
      const photo = draft.photo && !draft.photo.removed ? (draft.photo as PendingPhoto) : null;
      if (photo) changes = [{ id: PROFILE_PHOTO_CHANGE, section: 'photo', field: 'photo', label: 'Profile photo', old: e.photo_key ? 'Current photo' : null, new: 'New photo', kind: 'photo' }, ...changes];
      if (!changes.length) {
        await tx.collection('profile_change_requests').delete({ id: draft.id, status: 'draft' });
        throw Errors.badRequest('no_changes', 'Your profile already holds these details, so there is nothing to send.');
      }
      changes.sort((x, y) => ORDER.indexOf(x.section) - ORDER.indexOf(y.section));
      const id = await this.sendToHr(tx, e, data, changes, photo, input.note?.trim() || null, draft.id as string);
      return this.view(tx, (await tx.collection('profile_change_requests').findOne({ id }))!, s);
    });
  }

  /**
   * A data import writes profile sections inside the transaction that creates or updates the employee: each part is
   * merged with what the record already holds, checked by the section's own rules and written like an HR edit. Bank
   * and identity details are never imported. Returns the sections that changed.
   */
  async importSections(tx: TenantTx, employeeId: string, parts: Partial<Record<'personal' | 'address' | 'emergency' | 'education' | 'skills', Doc>>) {
    const written: string[] = [];
    for (const [section, patch] of Object.entries(parts) as [ProfileSection, Doc][]) {
      if (!patch) continue;
      const e = await this.employee(tx, employeeId);
      await this.authz.require('employees:update', attrsOf(e), tx);
      const before = await this.current(tx, e, section);
      const merged = section === 'address'
        ? { ...before, current: { ...(before.current ?? {}), ...(patch.current ?? {}) } }
        : section === 'emergency'
          ? { contacts: [...(patch.contacts ?? []), ...((before.contacts ?? []) as Doc[]).filter((c) => !(patch.contacts ?? []).some((p: Doc) => String(p.phone) === String(c.phone)))].slice(0, 3) }
          : section === 'skills'
            ? { ...before, skills: [...new Set([...((before.skills ?? []) as string[]), ...((patch.skills ?? []) as string[])])].slice(0, 40) }
            : { ...before, ...patch };
      const r = PROFILE_SECTION_SCHEMAS[section].safeParse(merged);
      if (!r.success) throw Errors.validation(r.error.issues.map((i) => ({ path: [section, ...i.path].join('.'), message: i.message })));
      const data = r.data as Doc;
      if (!compare(section, before, data).length) continue;
      await this.apply(tx, e, section, data);
      written.push(section);
    }
    if (written.length) await this.audit.record(tx, { action: 'profile.updated', resourceType: 'employee', resourceId: employeeId, metadata: { sections: written, via: 'import' } });
    return written;
  }

  /** HR changes a section of someone else's profile directly (audited, and the employee is told). */
  /**
   * HR or the Super Workspace changes someone's job and reporting details from their profile (1 December 2026). Job
   * fields go through the same job change as the Job & history tab (effective today unless a date is given, never
   * before the joining date), contact and HR manager fields through the same update as Edit details; both in one
   * transaction, so either everything is saved or nothing is. The person is told.
   */
  async editProfessional(employeeId: string, input: ProfessionalEditInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const e = await this.employee(tx, employeeId);
      if (s.employeeId === e.id) throw Errors.forbidden('Your job and reporting details are set by HR. Ask HR if anything is wrong.');
      const job: Record<string, unknown> = {};
      const plain: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input)) {
        if (v === undefined || k === 'effectiveFrom' || k === 'note') continue;
        if ((PROFESSIONAL_JOB_FIELDS as readonly string[]).includes(k)) job[k] = v;
        else plain[k] = v;
      }
      // Only what really changes: a form sends every field back.
      const was: Record<string, unknown> = {
        designationId: e.current_designation_id ?? null, departmentId: e.current_department_id ?? null, managerEmployeeId: e.current_manager_employee_id ?? null,
        locationId: e.current_location_id ?? null, legalEntityId: e.current_legal_entity_id ?? null, employmentType: e.employment_type, grade: e.current_grade ?? null,
        hrManagerEmployeeId: e.hr_manager_employee_id ?? null, hrManagerName: e.hr_manager_name ?? null, workEmail: e.work_email ?? null, officePhone: e.office_phone ?? null,
      };
      for (const bag of [job, plain]) for (const k of Object.keys(bag)) if ((bag[k] ?? null) === (was[k] ?? null)) delete bag[k];
      if (plain.hrManagerEmployeeId === undefined && plain.hrManagerName !== undefined && !plain.hrManagerName && was.hrManagerEmployeeId) delete plain.hrManagerName;
      if (!Object.keys(job).length && !Object.keys(plain).length) throw Errors.badRequest('no_change', 'Nothing changes with these values');
      // The Employee profile form as the Super Workspace set it up in Form management: a required field cannot be emptied.
      const values: Record<string, unknown> = { ...job, ...plain };
      if ('hrManagerName' in plain && !('hrManagerEmployeeId' in plain)) values.hrManagerEmployeeId = plain.hrManagerName;
      if (plain.hrManagerName) values.hrManagerEmployeeId = plain.hrManagerName;
      await checkFormRules(tx, 'employee_profile', values, Object.keys(values), { before: was, recordId: e.id });
      if (job.managerEmployeeId === e.id) throw Errors.validation([{ path: 'managerEmployeeId', message: 'Someone cannot report to themselves' }]);
      const todayIso = new Date().toISOString().slice(0, 10);
      const effectiveFrom = input.effectiveFrom ?? (e.date_of_joining > todayIso ? e.date_of_joining : todayIso);
      if (Object.keys(job).length) {
        const onlyManager = Object.keys(job).length === 1 && 'managerEmployeeId' in job;
        await this.employees.changeJobIn(tx, e.id, { ...job, effectiveFrom, reason: onlyManager ? 'manager_change' : 'correction', note: input.note ?? null } as never);
      }
      if (Object.keys(plain).length) await this.employees.updateIn(tx, e.id, plain as never);
      const changed = [...Object.keys(job), ...Object.keys(plain)];
      if (e.membership_id && e.membership_id !== actor.membershipId) {
        await this.notifications.notify(tx, {
          membershipIds: [e.membership_id],
          kind: 'profile.updated_by_hr',
          title: 'HR updated your job details',
          body: `${actor.label} changed: ${changed.map((k) => PROFESSIONAL_LABEL[k] ?? k).join(', ')}.`,
          link: '/profile?tab=professional',
        });
      }
      return { updated: changed, effectiveFrom: Object.keys(job).length ? effectiveFrom : null };
    });
  }

  async edit(employeeId: string, section: ProfileSection, raw: unknown) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const e = await this.employee(tx, employeeId);
      if (s.employeeId === e.id) throw Errors.forbidden('Submit a profile update for your own profile; HR approves it.');
      await this.authz.require('employees:update', attrsOf(e), tx);
      if (SENSITIVE_SECTIONS.includes(section)) await this.authz.require('employees:sensitive:read', attrsOf(e), tx);
      const data = this.parse(section, raw);
      await this.checkDocuments(tx, e, data);
      const changes = compare(section, await this.current(tx, e, section), data);
      if (!changes.length) return { updated: [] };
      await this.apply(tx, e, section, data);
      await this.audit.record(tx, { action: 'profile.updated', resourceType: 'employee', resourceId: e.id, metadata: { section, fields: changes.map((c) => c.field) } });
      if (e.membership_id && e.membership_id !== actor.membershipId) {
        await this.notifications.notify(tx, { membershipIds: [e.membership_id], kind: 'profile_update.changed_by_hr', title: `HR updated your ${PROFILE_SECTION_LABELS[section].toLowerCase()}`, body: changes.map((c) => c.label).join(', '), link: '/profile', email: SENSITIVE_SECTIONS.includes(section) });
      }
      return { updated: changes.map((c) => c.field) };
    });
  }

  /** A change as clients show it: the stored change plus its decision (older updates keep their own shape). */
  private changeView(c: Change, r: Doc) {
    const section = c.section ?? (r.section as string);
    return {
      id: c.id ?? `${section}.${c.field}`, section, sectionLabel: sectionLabel(section), field: c.field, label: c.label, old: c.old, new: c.new,
      kind: c.kind ?? 'text', oldFile: c.oldFile ?? null, newFile: c.newFile ?? null, decision: c.decision ?? null, reason: c.reason ?? null,
    };
  }

  private async view(tx: TenantTx, r: Doc, s: Subject) {
    const e = (await tx.collection('employees').findOne({ id: r.employee_id }))!;
    const dept = (await fieldById(tx, 'departments', [e.current_department_id])).get(e.current_department_id) ?? null;
    const names = await membershipUserNames(tx, [...((r.history ?? []) as Doc[]).map((h) => h.by), r.decided_by_membership_id]);
    const sections = this.sectionsOf(r);
    const changes = (r.changes as Change[]).map((c) => this.changeView(c, r));
    const approved = changes.filter((c) => c.decision === 'approved').length;
    const rejected = changes.filter((c) => c.decision === 'rejected').length;
    const photo = r.photo as PendingPhoto | null;
    return {
      id: r.id as string, section: (r.section ?? sections[0]) as string, sections, sectionLabels: sections.map(sectionLabel), sectionLabel: listLabel(sections), status: r.status as string,
      employee: { id: e.id, name: displayName(e as never), code: e.employee_code, department: dept, photoUpdatedAt: e.photo_updated_at ?? null, photo: !!e.photo_key },
      changes, counts: { total: changes.length, approved, rejected },
      outcome: DECIDED.includes(r.status) ? profileOutcomeLabel(approved || (r.status === 'approved' ? changes.length : 0), changes.length) : null,
      photo: photo ? { available: !photo.removed, oldAvailable: OPEN.includes(r.status) && !!e.photo_key } : null,
      note: r.note ?? null, remarks: r.remarks ?? null, createdAt: r.submitted_at ?? r.created_at, decidedAt: r.decided_at ?? null,
      decidedBy: r.decided_by_membership_id ? names.get(r.decided_by_membership_id) ?? null : null,
      history: ((r.history ?? []) as Doc[]).map((h) => ({ at: h.at, by: names.get(h.by) ?? null, action: h.action, remarks: h.remarks ?? null })),
      mine: s.employeeId === r.employee_id,
      canDecide: s.employeeId !== r.employee_id && r.status === 'pending' && covers(s, 'profiles:review', e),
    };
  }

  /** Profile updates HR can review (pending by default). Drafts are the employee's own and never listed. */
  async list(status: 'pending' | 'all') {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!grantsFor(s, 'profiles:review').length) throw Errors.forbidden('You cannot review profile updates');
      const scope = await this.authz.filter('profiles:review', EMPLOYEE_FIELDS, tx);
      const ids = (await tx.collection('employees').find(scope, { projection: { id: 1 } })).map((x) => x.id as string).filter((id) => id !== s.employeeId);
      const rows = await tx.collection('profile_change_requests').find({ employee_id: { $in: ids }, ...(status === 'pending' ? { status: { $in: OPEN } } : { status: { $nin: ['superseded', 'draft'] } }) }, { sort: { created_at: -1 }, limit: 200 });
      return Promise.all(rows.map((r) => this.view(tx, r, s)));
    });
  }

  /** The caller's own profile updates (their draft is part of the profile, not this list). */
  async mine() {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!s.employeeId) return [];
      const rows = await tx.collection('profile_change_requests').find({ employee_id: s.employeeId, status: { $nin: ['superseded', 'draft'] } }, { sort: { created_at: -1 }, limit: 50 });
      return Promise.all(rows.map((r) => this.view(tx, r, s)));
    });
  }

  private async load(tx: TenantTx, id: string) {
    const s = await this.authz.subject(tx);
    const r = await tx.collection('profile_change_requests').findOne({ id });
    if (!r || r.status === 'draft') throw Errors.notFound('Profile update');
    const e = (await tx.collection('employees').findOne({ id: r.employee_id }))!;
    if (s.employeeId !== r.employee_id && !covers(s, 'profiles:review', e)) throw Errors.notFound('Profile update');
    return { r, s, e };
  }

  async get1(id: string) {
    return this.db.tenant(async (tx) => {
      const { r, s } = await this.load(tx, id);
      const v = await this.view(tx, r, s);
      // Documents the update links, so HR can open and preview them while reviewing.
      const seen = new Set<string>();
      const documents = v.changes.flatMap((c) => [c.newFile, c.oldFile]).filter((f): f is FileRef => !!f && !seen.has(f.id) && !!seen.add(f.id))
        .map((f) => ({ id: f.id, title: f.name, fileName: f.fileName ?? f.name, contentType: f.contentType }));
      const trail = r.approval_request_id ? await this.approvals.trail(tx, r.approval_request_id) : [];
      return { ...v, documents, approvalTrail: trail, approvalId: (r.approval_request_id as string | null) ?? null };
    });
  }

  /**
   * What approving would write: for each section, the data with only the approved changes (the rest keep what is on
   * record), checked by the section's rules, so a decision that cannot be applied is refused before anything changes.
   */
  private async plan(tx: TenantTx, r: Doc, e: Doc, approved: Set<string>) {
    const data = this.dataOf(r);
    const out: { section: ProfileSection; data: Doc }[] = [];
    for (const section of this.sectionsOf(r).filter((x) => x !== 'photo') as ProfileSection[]) {
      const ids = (r.changes as Change[]).filter((c) => (c.section ?? r.section) === section).map((c) => c.id ?? `${section}.${c.field}`);
      const take = ids.filter((x) => approved.has(x));
      if (!take.length || !data[section]) continue;
      const next = take.length === ids.length ? data[section]! : mergePartial(section, await this.current(tx, e, section), data[section]!, new Set(take));
      const ok = PROFILE_SECTION_SCHEMAS[section].safeParse(next);
      if (!ok.success) {
        throw Errors.badRequest('partial_not_possible', `${PROFILE_SECTION_LABELS[section]}: these changes only work together (${ok.error.issues.map((i) => i.message).join('; ')}). Approve or reject them together.`);
      }
      out.push({ section, data: ok.data as Doc });
    }
    return out;
  }

  /**
   * HR decides: approve every change, reject every change (with a reason), approve some and reject others (each
   * rejected change with its own reason or the remarks), or ask for more information. Approve and reject go through
   * the approvals engine, so a longer approval chain still applies.
   */
  async decide(id: string, input: z.infer<typeof profileDecisionInput>) {
    const actor = requestContext.tenantActor();
    const step = await this.db.tenant(async (tx) => {
      const { r, s, e } = await this.load(tx, id);
      if (s.employeeId === r.employee_id || !covers(s, 'profiles:review', e)) throw Errors.forbidden('You cannot decide this profile update');
      if (r.status !== 'pending') throw Errors.conflict('invalid_state', 'This profile update is not waiting for a decision');
      const remarks = input.remarks?.trim() || null;
      if (input.decision === 'request_info') {
        if (r.approval_request_id) await this.approvals.cancel(tx, r.approval_request_id);
        await tx.collection('profile_change_requests').updateOne({ id }, { $set: { status: 'info_requested', remarks, decided_at: new Date(), decided_by_membership_id: actor.membershipId }, $push: { history: { at: new Date(), by: actor.membershipId, action: 'info_requested', remarks } } });
        await this.audit.record(tx, { action: 'profile_update.info_requested', resourceType: 'employee', resourceId: r.employee_id, metadata: { requestId: id } });
        if (e.membership_id) await this.notifications.notify(tx, { membershipIds: [e.membership_id], kind: 'profile_update.info_requested', title: 'HR needs more information for your profile changes', body: remarks!, link: '/profile', email: true });
        return null;
      }
      const ids = (r.changes as Change[]).map((c) => c.id ?? `${r.section}.${c.field}`);
      let decision: 'approve' | 'reject' = input.decision;
      let fields: Decisions | null = null;
      if (decision === 'approve' && input.fields) {
        const unknown = Object.keys(input.fields).filter((k) => !ids.includes(k));
        if (unknown.length) throw Errors.badRequest('unknown_change', 'A decision names a change that is not in this update');
        fields = Object.fromEntries(ids.map((k) => [k, { decision: input.fields![k]?.decision ?? 'approve', reason: input.fields![k]?.reason?.trim() || null }]));
        if (Object.values(fields).every((f) => f.decision === 'reject')) decision = 'reject';
      }
      const approved = new Set(decision === 'reject' ? [] : ids.filter((k) => fields?.[k]?.decision !== 'reject'));
      if (decision === 'approve') await this.plan(tx, r, e, approved);
      await tx.collection('profile_change_requests').updateOne({ id }, { $set: { field_decisions: fields } });
      const reasons = fields ? Object.entries(fields).filter(([, f]) => f.decision === 'reject' && f.reason).map(([k, f]) => `${(r.changes as Change[]).find((c) => (c.id ?? `${r.section}.${c.field}`) === k)?.label}: ${f.reason}`) : [];
      return { approvalId: r.approval_request_id as string, decision, comment: remarks ?? (decision === 'reject' ? reasons.join('; ') || null : null) };
    });
    if (step) {
      try {
        await this.approvals.decide(step.approvalId, step.decision, step.comment ?? undefined);
      } catch (err) {
        await this.db.tenant((tx) => tx.collection('profile_change_requests').updateOne({ id, status: 'pending' }, { $set: { field_decisions: null } }));
        throw err;
      }
      // Files no longer needed once the photo is decided: the replaced photo, or a rejected new one.
      const done = await this.db.tenant((tx) => tx.collection('profile_change_requests').findOne({ id }));
      const drop = done?.photo?.removed ? (done.photo.key as string) : (done?.photo?.previousKey as string | undefined);
      if (drop && DECIDED.includes(done!.status)) await this.storage.remove(drop).catch(() => undefined);
    }
    return this.get1(id);
  }

  /** The employee withdraws an update that is still open. */
  async cancel(id: string) {
    const actor = requestContext.tenantActor();
    let photoKey: string | null = null;
    const out = await this.db.tenant(async (tx) => {
      const { r, s } = await this.load(tx, id);
      if (s.employeeId !== r.employee_id) throw Errors.forbidden('Only the employee can withdraw their update');
      if (!OPEN.includes(r.status)) throw Errors.conflict('invalid_state', 'This update is already decided');
      if (r.approval_request_id) await this.approvals.cancel(tx, r.approval_request_id);
      if (r.photo?.key && !r.photo.removed) photoKey = r.photo.key as string;
      await tx.collection('profile_change_requests').updateOne({ id }, { $set: { status: 'cancelled', new_enc: null, ...(photoKey ? { 'photo.removed': true } : {}) }, $push: { history: { at: new Date(), by: actor.membershipId, action: 'cancelled', remarks: null } } });
      return this.view(tx, (await tx.collection('profile_change_requests').findOne({ id }))!, s);
    });
    if (photoKey) await this.storage.remove(photoKey).catch(() => undefined);
    return out;
  }

  /**
   * The photo in an update: the new one (to the employee and HR) or, while it waits, the one on record beside it.
   */
  async openPhoto(id: string, which: 'new' | 'old') {
    const row = await this.db.tenant(async (tx) => {
      const { r, e } = await this.load(tx, id);
      if (which === 'old') return e.photo_key && OPEN.includes(r.status) ? { key: e.photo_key as string, contentType: e.photo_content_type as string } : null;
      return r.photo?.key && !r.photo.removed ? { key: r.photo.key as string, contentType: r.photo.contentType as string } : null;
    });
    if (!row) throw Errors.notFound('Photo');
    const f = await this.storage.open(row.key).catch(() => { throw Errors.notFound('Photo'); });
    return { ...f, contentType: row.contentType };
  }

  /** The new photo in the employee's own draft, so they see what they are about to send. */
  async openDraftPhoto() {
    const row = await this.db.tenant(async (tx) => {
      const { e } = await this.me(tx);
      return tx.collection('profile_change_requests').findOne({ employee_id: e.id, status: 'draft' });
    });
    if (!row?.photo?.key || row.photo.removed) throw Errors.notFound('Photo');
    const f = await this.storage.open(row.photo.key).catch(() => { throw Errors.notFound('Photo'); });
    return { ...f, contentType: row.photo.contentType as string };
  }

  /**
   * Called by the approvals engine when the chain ends: approved changes are written to the official record (the rest
   * keep what is on record), each change is marked approved or rejected, and the employee is told the outcome.
   */
  private async decided(tx: TenantTx, id: string, approvalId: string, result: 'approved' | 'rejected') {
    const r = await tx.collection('profile_change_requests').findOne({ id });
    if (!r || r.status !== 'pending') return;
    const step = await tx.collection('approval_steps').findOne({ request_id: approvalId, status: result }, { sort: { seq: -1 } });
    const remarks = (step?.comment ?? null) as string | null;
    const by = requestContext.tenantActor().membershipId;
    const fields = (result === 'approved' ? r.field_decisions : null) as Decisions | null;
    const changes = (r.changes as Change[]).map((c) => {
      const cid = c.id ?? `${r.section}.${c.field}`;
      const no = result === 'rejected' || fields?.[cid]?.decision === 'reject';
      return { ...c, id: cid, section: c.section ?? r.section, decision: no ? 'rejected' : 'approved', reason: no ? (fields?.[cid]?.reason ?? remarks ?? null) : null } as Change;
    });
    const approved = new Set(changes.filter((c) => c.decision === 'approved').map((c) => c.id));
    const e = (await tx.collection('employees').findOne({ id: r.employee_id }))!;
    let photo = (r.photo as PendingPhoto | null) ?? null;
    if (approved.size) {
      for (const p of await this.plan(tx, r, e, approved)) await this.apply(tx, e, p.section, p.data);
      if (photo && approved.has(PROFILE_PHOTO_CHANGE)) {
        await tx.collection('employees').updateOne({ id: e.id }, { $set: { photo_key: photo.key, photo_content_type: photo.contentType, photo_updated_at: new Date() } });
        await this.audit.record(tx, { action: 'employee.photo_updated', resourceType: 'employee', resourceId: e.id, metadata: { contentType: photo.contentType, sizeBytes: photo.size, via: 'profile_update' } });
        photo = { ...photo, previousKey: (e.photo_key as string | null) ?? null };
      }
    }
    if (photo && !approved.has(PROFILE_PHOTO_CHANGE)) photo = { ...photo, removed: true };
    const status = approved.size === changes.length ? 'approved' : approved.size ? 'partly_approved' : 'rejected';
    // Once applied, the submitted numbers are not kept twice.
    await tx.collection('profile_change_requests').updateOne({ id }, {
      $set: { status, changes, photo, remarks, field_decisions: null, decided_at: new Date(), decided_by_membership_id: by, ...(status !== 'rejected' ? { new_enc: null } : {}) },
      $push: { history: { at: new Date(), by, action: status, remarks } },
    });
    await this.audit.record(tx, { action: `profile_update.${status}`, resourceType: 'employee', resourceId: r.employee_id, metadata: { requestId: id, sections: this.sectionsOf(r), approved: [...approved], rejected: changes.filter((c) => c.decision === 'rejected').map((c) => c.id), remarks } });
    if (e.membership_id) {
      const no = changes.filter((c) => c.decision === 'rejected');
      await this.notifications.notify(tx, {
        membershipIds: [e.membership_id],
        kind: `profile_update.${status}`,
        title: status === 'approved' ? 'HR approved your profile changes' : status === 'rejected' ? 'HR rejected your profile changes' : `HR approved ${approved.size} of ${changes.length} profile changes`,
        body: [approved.size ? `Approved: ${changes.filter((c) => c.decision === 'approved').map((c) => c.label).join(', ')}` : null, ...no.map((c) => `Rejected: ${c.label}${c.reason ? `, ${c.reason}` : ''}`)].filter(Boolean).join('\n'),
        link: `/profile/updates/${id}`,
        email: true,
        priority: status === 'approved' ? 'normal' : 'high',
        actorMembershipId: by,
        resource: { type: 'profile_update', id },
      });
    }
  }

  /** Sections in order, for clients. */
  sections() {
    return PROFILE_SECTIONS.map((key) => ({ key, label: PROFILE_SECTION_LABELS[key], sensitive: SENSITIVE_SECTIONS.includes(key) }));
  }
}
