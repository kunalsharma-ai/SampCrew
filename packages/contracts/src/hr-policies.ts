import { z } from 'zod';

/**
 * HR Policies & Compliance (1 December 2026, Kunal's spec).
 *
 * One central policy database owned by the Super Workspace. A policy is a set of clauses; every clause is controlled
 * on its own (mandatory or optional, shown or hidden, who it applies to, from when, whether it is acknowledged).
 * Publishing freezes the policy's content as a numbered version (1.0, 2.0 ...); HR Workspace and Employee Workspace
 * people read the latest published version that applies to them, tick the policies they have read (or Select all),
 * confirm one declaration and submit. Every acknowledgment is a separate, immutable record of one person, one policy
 * and one version, with the server time, IP address and device (subject to the privacy settings) and the time the
 * policy was open. A revision asks for a fresh acknowledgment only when its changes need one; older acknowledgments
 * stay in the history.
 *
 * Acknowledgment is not consent. Ticking a policy records that it was presented and read or made available; it never
 * waives a statutory right and is never read as agreement. Disagreeing is a separate path (Raise a concern), which
 * never marks a policy accepted. Acknowledging is never evidence of good or poor performance either: appraisals only
 * use observations a manager or HR records, with evidence, which the employee can answer.
 */

/** HR Workspace may create and edit policies (send them for review; only the Super Workspace publishes). Off by default. */
export const POLICIES_SWITCH = 'admin.policies';
/** HR Workspace sees compliance dashboards and reports for the people it looks after (handed over by the Super Workspace). */
export const POLICY_REPORTS_SWITCH = 'policies.reports';
/** HR Workspace answers concerns and clarification requests from the people it looks after (handed over). */
export const POLICY_CONCERNS_SWITCH = 'policies.concerns';

export const POLICY_CATEGORIES = ['monetary', 'non_monetary', 'statutory', 'department', 'operational'] as const;
export type PolicyCategory = (typeof POLICY_CATEGORIES)[number];
export const POLICY_CATEGORY_INFO: Record<PolicyCategory, { label: string; short: string; description: string; icon: string; tone: string }> = {
  monetary: { label: 'Monetary policies', short: 'Monetary', description: 'Salary, deductions, statutory contributions, benefits and other money matters', icon: 'indian-rupee', tone: 'emerald' },
  non_monetary: { label: 'Non-monetary policies', short: 'Non-monetary', description: 'Conduct, attendance, behaviour, security, culture and performance', icon: 'heart-handshake', tone: 'violet' },
  statutory: { label: 'Statutory & legal compliance', short: 'Statutory', description: 'Obligations under applicable labour and other laws', icon: 'scale', tone: 'amber' },
  department: { label: 'Department-specific policies', short: 'Department', description: 'Rules for one department or function', icon: 'building-2', tone: 'sky' },
  operational: { label: 'Management & operational policies', short: 'Operational', description: 'How the company runs day to day', icon: 'settings-2', tone: 'rose' },
};

export const POLICY_SUBJECTS = [
  'salary', 'attendance', 'leave', 'conduct', 'benefits', 'statutory', 'security', 'it', 'communication', 'performance', 'safety', 'travel', 'exit', 'learning', 'other',
] as const;
export type PolicySubject = (typeof POLICY_SUBJECTS)[number];
export const POLICY_SUBJECT_LABEL: Record<PolicySubject, string> = {
  salary: 'Salary & pay', attendance: 'Attendance & time', leave: 'Leave', conduct: 'Conduct & behaviour', benefits: 'Benefits', statutory: 'Statutory',
  security: 'Data & security', it: 'IT & assets', communication: 'Communication', performance: 'Performance', safety: 'Health & safety', travel: 'Travel & expenses',
  exit: 'Exit & settlement', learning: 'Training & learning', other: 'Other',
};

export const POLICY_STATUSES = ['draft', 'published', 'archived'] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];
/** Review before publishing: an HR Workspace editor sends a draft for review; the Super Workspace approves and publishes. */
export const POLICY_REVIEW_STATES = ['none', 'in_review', 'approved', 'changes_requested'] as const;
export type PolicyReviewState = (typeof POLICY_REVIEW_STATES)[number];
export const POLICY_PRIORITIES = ['mandatory', 'optional'] as const;
export type PolicyPriority = (typeof POLICY_PRIORITIES)[number];
export const POLICY_LEVELS = ['super', 'hr', 'employee'] as const;
export type PolicyLevel = (typeof POLICY_LEVELS)[number];
export const POLICY_LEVEL_LABEL: Record<PolicyLevel, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };

/**
 * Where a person stands with one policy:
 * - accepted: they acknowledged the current version (or a version the later revisions did not ask to re-acknowledge);
 * - pending: not acknowledged yet;
 * - reack_required: they acknowledged an older version, and a revision asked for a fresh acknowledgment;
 * - disputed: they raised a concern that is still open (the policy is never marked accepted by it);
 * - expired: the acknowledgment deadline passed without an acknowledgment;
 * - not_required: the policy is for information only.
 */
export const POLICY_ACK_STATUSES = ['accepted', 'pending', 'reack_required', 'disputed', 'expired', 'not_required'] as const;
export type PolicyAckStatus = (typeof POLICY_ACK_STATUSES)[number];
export const POLICY_ACK_STATUS_INFO: Record<PolicyAckStatus, { label: string; tone: string }> = {
  accepted: { label: 'Acknowledged', tone: 'emerald' },
  pending: { label: 'Pending', tone: 'amber' },
  reack_required: { label: 'Re-acknowledgment required', tone: 'sky' },
  disputed: { label: 'Concern raised', tone: 'rose' },
  expired: { label: 'Expired (deadline passed)', tone: 'red' },
  not_required: { label: 'For information', tone: 'slate' },
};
/** Statuses that still need the person to act. */
export const OPEN_ACK_STATUSES: readonly PolicyAckStatus[] = ['pending', 'reack_required', 'expired'];

export const POLICY_CONCERN_KINDS = ['disagree', 'clarification', 'question'] as const;
export type PolicyConcernKind = (typeof POLICY_CONCERN_KINDS)[number];
export const POLICY_CONCERN_KIND_LABEL: Record<PolicyConcernKind, string> = {
  disagree: 'I disagree with this', clarification: 'I need clarification', question: 'I have a question',
};
export const POLICY_CONCERN_STATUSES = ['open', 'answered', 'closed'] as const;
export type PolicyConcernStatus = (typeof POLICY_CONCERN_STATUSES)[number];

/**
 * Appraisal parameters a policy can be mapped to (Part 1, section 8). The mapping only says which policy an
 * observation is about; the rating comes from the observation's evidence, never from an acknowledgment.
 */
export const POLICY_APPRAISAL_PARAMETERS = [
  { key: 'punctuality', label: 'Punctuality and attendance' },
  { key: 'professional_behaviour', label: 'Professional behaviour' },
  { key: 'communication', label: 'Communication skills' },
  { key: 'data_security', label: 'Data security and responsibility' },
  { key: 'discipline', label: 'Discipline and accountability' },
  { key: 'teamwork', label: 'Teamwork' },
  { key: 'productivity', label: 'Productivity and target achievement' },
  { key: 'reporting', label: 'Reporting accuracy and timeliness' },
  { key: 'professionalism', label: 'Professionalism and ethics' },
  { key: 'safety', label: 'Safety and care' },
] as const;
export type PolicyAppraisalParameter = (typeof POLICY_APPRAISAL_PARAMETERS)[number]['key'];
export const POLICY_APPRAISAL_PARAMETER_KEYS = POLICY_APPRAISAL_PARAMETERS.map((p) => p.key) as unknown as readonly [PolicyAppraisalParameter, ...PolicyAppraisalParameter[]];
export const appraisalParameterLabel = (key: string) => POLICY_APPRAISAL_PARAMETERS.find((p) => p.key === key)?.label ?? key;
/** Compliance rating on an observation: 1 (serious concern) to 5 (exemplary). */
export const POLICY_COMPLIANCE_RATINGS = [
  { value: 1, label: 'Serious concern' }, { value: 2, label: 'Needs improvement' }, { value: 3, label: 'Meets expectations' }, { value: 4, label: 'Good' }, { value: 5, label: 'Exemplary' },
] as const;

/**
 * Salary areas a monetary policy touches (link to Salary Management and My Salary). Publishing a revision of a policy
 * with salary areas opens a salary review for those areas; it never changes anyone's pay by itself.
 */
export const POLICY_SALARY_AREAS = [
  { key: 'structure', label: 'Salary structure (Basic, HRA, allowances, CTC)' },
  { key: 'payment', label: 'Pay dates and payslips' },
  { key: 'attendance_pay', label: 'Paid and unpaid days' },
  { key: 'deductions', label: 'Authorised deductions' },
  { key: 'lwp', label: 'Leave without pay' },
  { key: 'overtime', label: 'Overtime pay' },
  { key: 'pf', label: 'Provident Fund' },
  { key: 'esi', label: 'Employee State Insurance' },
  { key: 'pt', label: 'Professional tax' },
  { key: 'tds', label: 'Income tax (TDS)' },
  { key: 'gratuity', label: 'Gratuity' },
  { key: 'bonus', label: 'Statutory bonus' },
  { key: 'incentives', label: 'Incentives and commission' },
  { key: 'increments', label: 'Increments and revisions' },
  { key: 'reimbursements', label: 'Reimbursements and allowances' },
  { key: 'encashment', label: 'Leave encashment' },
  { key: 'advances', label: 'Advances and loans' },
  { key: 'settlement', label: 'Notice pay and full and final settlement' },
  { key: 'benefits', label: 'Medical and other benefits' },
] as const;
export type PolicySalaryArea = (typeof POLICY_SALARY_AREAS)[number]['key'];
export const POLICY_SALARY_AREA_KEYS = POLICY_SALARY_AREAS.map((p) => p.key) as unknown as readonly [PolicySalaryArea, ...PolicySalaryArea[]];
export const salaryAreaLabel = (key: string) => POLICY_SALARY_AREAS.find((p) => p.key === key)?.label ?? key;

/** Indian states and union territories, for state-specific policy configuration. 'IN' means every state. */
export const INDIAN_STATES = [
  ['IN', 'All of India'], ['AN', 'Andaman and Nicobar Islands'], ['AP', 'Andhra Pradesh'], ['AR', 'Arunachal Pradesh'], ['AS', 'Assam'], ['BR', 'Bihar'],
  ['CH', 'Chandigarh'], ['CG', 'Chhattisgarh'], ['DH', 'Dadra and Nagar Haveli and Daman and Diu'], ['DL', 'Delhi'], ['GA', 'Goa'], ['GJ', 'Gujarat'],
  ['HR', 'Haryana'], ['HP', 'Himachal Pradesh'], ['JK', 'Jammu and Kashmir'], ['JH', 'Jharkhand'], ['KA', 'Karnataka'], ['KL', 'Kerala'], ['LA', 'Ladakh'],
  ['LD', 'Lakshadweep'], ['MP', 'Madhya Pradesh'], ['MH', 'Maharashtra'], ['MN', 'Manipur'], ['ML', 'Meghalaya'], ['MZ', 'Mizoram'], ['NL', 'Nagaland'],
  ['OD', 'Odisha'], ['PY', 'Puducherry'], ['PB', 'Punjab'], ['RJ', 'Rajasthan'], ['SK', 'Sikkim'], ['TN', 'Tamil Nadu'], ['TS', 'Telangana'], ['TR', 'Tripura'],
  ['UP', 'Uttar Pradesh'], ['UK', 'Uttarakhand'], ['WB', 'West Bengal'],
] as const;
export const INDIAN_STATE_CODES = INDIAN_STATES.map((s) => s[0]) as unknown as readonly [string, ...string[]];
export const stateLabel = (code: string) => INDIAN_STATES.find((s) => s[0] === code)?.[1] ?? code;
export const ESTABLISHMENT_TYPES = ['any', 'office', 'factory', 'shop', 'it_services', 'plantation', 'construction', 'other'] as const;
export type EstablishmentType = (typeof ESTABLISHMENT_TYPES)[number];
export const ESTABLISHMENT_LABEL: Record<EstablishmentType, string> = {
  any: 'Any establishment', office: 'Office / commercial', factory: 'Factory', shop: 'Shop or establishment', it_services: 'IT / ITeS', plantation: 'Plantation', construction: 'Construction', other: 'Other',
};

// ---------------------------------------------------------------------------------------------------------------------
// Who a policy (or clause) applies to

const ids = z.array(z.uuid()).max(500).default([]);
export const policyAudience = z.object({
  /** The workspace levels it applies to (Applicable workspace). */
  levels: z.array(z.enum(POLICY_LEVELS)).min(1).max(3).default(['hr', 'employee']),
  /** Everyone at those levels. When false, only the people matched by the lists below (any of them). */
  all: z.boolean().default(true),
  hrWorkspaceIds: ids,
  departmentIds: ids,
  designationIds: ids,
  employeeIds: ids,
}).strict();
export type PolicyAudience = z.infer<typeof policyAudience>;
export const DEFAULT_AUDIENCE: PolicyAudience = { levels: ['hr', 'employee'], all: true, hrWorkspaceIds: [], departmentIds: [], designationIds: [], employeeIds: [] };

/** The facts about a person that decide which policies and clauses they see. */
export interface PolicyViewer {
  level: PolicyLevel;
  employeeId: string | null;
  departmentId: string | null;
  designationId: string | null;
  hrWorkspaceId: string | null;
}

/** Whether an audience covers a person. A missing audience covers everyone. */
export function audienceMatches(a: PolicyAudience | null | undefined, v: PolicyViewer): boolean {
  if (!a) return true;
  if (!a.levels.includes(v.level)) return false;
  if (a.all) return true;
  const has = (list: readonly string[] | undefined, x: string | null) => Boolean(x && list?.includes(x));
  return has(a.employeeIds, v.employeeId) || has(a.departmentIds, v.departmentId) || has(a.designationIds, v.designationId) || has(a.hrWorkspaceIds, v.hrWorkspaceId);
}

/** One line on who an audience covers, for cards and reports. */
export function describeAudience(a: PolicyAudience, names?: { departments?: Map<string, string>; designations?: Map<string, string>; hrWorkspaces?: Map<string, string> }): string {
  const lv = a.levels.map((l) => POLICY_LEVEL_LABEL[l]).join(', ');
  if (a.all) return `Everyone in ${lv}`;
  const parts: string[] = [];
  const named = (list: string[], map: Map<string, string> | undefined, word: string) => {
    if (!list.length) return;
    const shown = list.slice(0, 3).map((id) => map?.get(id)).filter(Boolean) as string[];
    parts.push(shown.length === list.length ? shown.join(', ') : `${list.length} ${word}${list.length === 1 ? '' : 's'}`);
  };
  named(a.hrWorkspaceIds, names?.hrWorkspaces, 'HR Workspace');
  named(a.departmentIds, names?.departments, 'department');
  named(a.designationIds, names?.designations, 'designation');
  if (a.employeeIds.length) parts.push(`${a.employeeIds.length} ${a.employeeIds.length === 1 ? 'person' : 'people'}`);
  return `${parts.join(' · ') || 'Nobody yet'} (${lv})`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Inputs

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const text = (max: number) => z.string().trim().max(max);

export const policyClauseInput = z.object({
  /** An existing clause keeps its id (and Clause ID); a new one has none. */
  id: z.uuid().optional(),
  title: text(160).min(2, 'Give the clause a title'),
  body: text(8000).min(2, 'Write what the clause says'),
  mandatory: z.boolean().default(true),
  visible: z.boolean().default(true),
  ackRequired: z.boolean().default(true),
  effectiveFrom: day.nullable().default(null),
  /** null: the clause follows the policy's audience. */
  audience: policyAudience.nullable().default(null),
}).strict();
export type PolicyClauseInput = z.infer<typeof policyClauseInput>;

export const policyInput = z.object({
  title: text(160).min(3, 'Give the policy a title'),
  category: z.enum(POLICY_CATEGORIES),
  subject: z.enum(POLICY_SUBJECTS).default('other'),
  description: text(6000).default(''),
  effectiveFrom: day.nullable().default(null),
  reviewOn: day.nullable().default(null),
  expiresOn: day.nullable().default(null),
  priority: z.enum(POLICY_PRIORITIES).default('mandatory'),
  /** Show or hide the whole policy in HR and Employee Workspaces (takes effect at once). */
  visible: z.boolean().default(true),
  ackRequired: z.boolean().default(true),
  ackDeadline: day.nullable().default(null),
  audience: policyAudience.default(DEFAULT_AUDIENCE),
  clauses: z.array(policyClauseInput).max(120).default([]),
  appraisalParameters: z.array(z.enum(POLICY_APPRAISAL_PARAMETER_KEYS)).max(10).default([]),
  salaryAreas: z.array(z.enum(POLICY_SALARY_AREA_KEYS)).max(30).default([]),
  /** State-specific configuration: the states it applies in ('IN' = all of India) and the establishment type. */
  stateCodes: z.array(z.enum(INDIAN_STATE_CODES)).max(40).default(['IN']),
  establishment: z.enum(ESTABLISHMENT_TYPES).default('any'),
  legalReference: text(600).nullable().default(null),
  /** The template it started from (Policy Templates). */
  templateKey: text(80).nullable().default(null),
  /** The edit revision this form was opened at (refused with 409 when someone saved in between). */
  rev: z.number().int().min(0).optional(),
}).strict().superRefine((p, ctx) => {
  if (p.expiresOn && p.effectiveFrom && p.expiresOn < p.effectiveFrom) ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'The expiry date is before the effective date' });
  if (p.reviewOn && p.effectiveFrom && p.reviewOn < p.effectiveFrom) ctx.addIssue({ code: 'custom', path: ['reviewOn'], message: 'The review date is before the effective date' });
});
export type PolicyInput = z.infer<typeof policyInput>;

export const policyFromTemplateInput = z.object({
  templateKey: text(80).min(2),
  stateCodes: z.array(z.enum(INDIAN_STATE_CODES)).max(40).default(['IN']),
  establishment: z.enum(ESTABLISHMENT_TYPES).default('any'),
}).strict();
export type PolicyFromTemplateInput = z.infer<typeof policyFromTemplateInput>;

export const policyPublishInput = z.object({
  /** What changed, shown to people with the new version. */
  changeSummary: text(1000).default(''),
  /**
   * auto: ask for a fresh acknowledgment only when a clause people acknowledge was added or its words changed;
   * yes / no: the Super Workspace decides.
   */
  freshAck: z.enum(['auto', 'yes', 'no']).default('auto'),
  /** Tell the people it applies to (bell, and email where set up). */
  notify: z.boolean().default(true),
}).strict();
export type PolicyPublishInput = z.infer<typeof policyPublishInput>;

export const policyReviewInput = z.object({
  action: z.enum(['send', 'approve', 'request_changes']),
  note: text(1000).default(''),
}).strict();
export type PolicyReviewInput = z.infer<typeof policyReviewInput>;

/** Submit Acknowledgment: the ticked policies (each at the version shown) and the declaration. */
export const policyAckInput = z.object({
  items: z.array(z.object({ policyId: z.uuid(), version: z.number().int().min(1) }).strict()).min(1, 'Tick at least one policy').max(200),
  declaration: z.literal(true, { error: 'Confirm the declaration before submitting' }),
  /** Ticked with Select all (kept on the record). */
  selectAll: z.boolean().default(false),
}).strict();
export type PolicyAckInput = z.infer<typeof policyAckInput>;

export const policyConcernInput = z.object({
  policyId: z.uuid(),
  clauseId: z.uuid().nullable().default(null),
  kind: z.enum(POLICY_CONCERN_KINDS),
  message: text(3000).min(5, 'Tell HR what the concern is'),
}).strict();
export type PolicyConcernInput = z.infer<typeof policyConcernInput>;

export const policyConcernReplyInput = z.object({
  response: text(3000).min(2, 'Write a reply'),
  status: z.enum(['answered', 'closed']).default('answered'),
}).strict();
export type PolicyConcernReplyInput = z.infer<typeof policyConcernReplyInput>;

export const policyObservationInput = z.object({
  employeeId: z.uuid(),
  policyId: z.uuid(),
  parameter: z.enum(POLICY_APPRAISAL_PARAMETER_KEYS),
  period: text(40).default(''),
  rating: z.number().int().min(1).max(5).nullable().default(null),
  positives: text(3000).default(''),
  violations: text(3000).default(''),
  evidence: text(3000).default(''),
  recommendation: text(3000).default(''),
  managerRemarks: text(3000).default(''),
}).strict().refine((o) => o.positives || o.violations || o.evidence || o.managerRemarks, { message: 'Write what was observed (a positive observation, a violation, evidence or remarks)', path: ['positives'] })
  .refine((o) => o.rating === null || Boolean(o.evidence || o.positives || o.violations), { message: 'A rating needs the observed conduct or evidence behind it', path: ['evidence'] });
export type PolicyObservationInput = z.infer<typeof policyObservationInput>;

export const policyObservationCommentInput = z.object({ comment: text(3000).min(2, 'Write your comment') }).strict();

export const policySettingsInput = z.object({
  /** Record the IP address on each acknowledgment (privacy control). */
  captureIp: z.boolean().default(true),
  /** Record the device / browser on each acknowledgment. */
  captureDevice: z.boolean().default(true),
  /** Remind people this many days before an acknowledgment deadline (0: no reminder). */
  deadlineReminderDays: z.number().int().min(0).max(60).default(3),
  /** Remind the Super Workspace this many days before a policy's review date (0: no reminder). */
  reviewReminderDays: z.number().int().min(0).max(120).default(14),
  /** Also email the notices (where email is set up and the person allows it). */
  emailNotices: z.boolean().default(true),
  /** The final declaration people confirm before submitting. */
  declaration: text(600).min(20).default(DEFAULT_DECLARATION_TEXT()),
  rev: z.number().int().min(0).optional(),
}).strict();
export type PolicySettingsInput = z.infer<typeof policySettingsInput>;
function DEFAULT_DECLARATION_TEXT() {
  return 'I acknowledge that I have read and understood the applicable HR policies and will comply with their lawful requirements.';
}
export const DEFAULT_POLICY_DECLARATION = DEFAULT_DECLARATION_TEXT();
export const DEFAULT_POLICY_SETTINGS: Omit<PolicySettingsInput, 'rev'> = {
  captureIp: true, captureDevice: true, deadlineReminderDays: 3, reviewReminderDays: 14, emailNotices: true, declaration: DEFAULT_POLICY_DECLARATION,
};

export const policyReportQuery = z.object({
  hrWorkspaceId: z.string().max(40).optional(),
  level: z.enum(POLICY_LEVELS).optional(),
  departmentId: z.uuid().optional(),
  designationId: z.uuid().optional(),
  employeeId: z.uuid().optional(),
  policyId: z.uuid().optional(),
  category: z.enum(POLICY_CATEGORIES).optional(),
  policyStatus: z.enum(POLICY_STATUSES).optional(),
  status: z.enum(POLICY_ACK_STATUSES).optional(),
  /** Acknowledgment date range (YYYY-MM-DD, India time). */
  from: day.optional(),
  to: day.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  format: z.enum(['xlsx', 'pdf']).optional(),
});
export type PolicyReportQuery = z.infer<typeof policyReportQuery>;

// ---------------------------------------------------------------------------------------------------------------------
// Pure helpers

/** Policy ID: POL-0001. */
export const policyCode = (n: number) => `POL-${String(n).padStart(4, '0')}`;
/** Clause ID: POL-0001-C03 (kept when the clause is edited, never reused). */
export const clauseCode = (policy: string, n: number) => `${policy}-C${String(n).padStart(2, '0')}`;
/** Version label: 1.0, 2.0 ... */
export const versionLabel = (v: number) => `${v}.0`;

/** The clause content that decides whether a clause "changed" between versions. */
export interface ClauseSnapshot {
  id: string;
  code: string;
  title: string;
  body: string;
  mandatory: boolean;
  visible: boolean;
  ackRequired: boolean;
  effectiveFrom: string | null;
  audience: PolicyAudience | null;
  order: number;
}

export interface PolicySnapshot {
  title: string;
  category: PolicyCategory;
  subject: PolicySubject;
  description: string;
  legalReference: string | null;
  clauses: ClauseSnapshot[];
}

export interface ClauseDiff {
  added: string[];
  changed: string[];
  removed: string[];
  /** Only shown/hidden, made mandatory/optional or moved: the words people acknowledged are the same. */
  settingsOnly: string[];
}

/** What changed in the clauses from one version to the next (by clause id). */
export function diffClauses(prev: readonly ClauseSnapshot[] | null, next: readonly ClauseSnapshot[]): ClauseDiff {
  const before = new Map((prev ?? []).map((c) => [c.id, c]));
  const out: ClauseDiff = { added: [], changed: [], removed: [], settingsOnly: [] };
  for (const c of next) {
    const p = before.get(c.id);
    if (!p) out.added.push(c.id);
    else if (p.title.trim() !== c.title.trim() || p.body.trim() !== c.body.trim()) out.changed.push(c.id);
    else if (p.mandatory !== c.mandatory || p.visible !== c.visible || p.ackRequired !== c.ackRequired || p.effectiveFrom !== c.effectiveFrom || JSON.stringify(p.audience) !== JSON.stringify(c.audience) || p.order !== c.order) out.settingsOnly.push(c.id);
    before.delete(c.id);
  }
  out.removed = [...before.keys()];
  return out;
}

/**
 * Whether a new version needs a fresh acknowledgment (freshAck 'auto'): a clause people acknowledge was added, its
 * words changed, or a hidden clause that people acknowledge was shown; or the policy's own title or description changed.
 * A first version always does. Removing a clause, hiding one or changing only settings does not.
 */
export function needsFreshAck(prev: PolicySnapshot | null, next: PolicySnapshot): boolean {
  if (!prev) return true;
  if (prev.title.trim() !== next.title.trim() || prev.description.trim() !== next.description.trim()) return true;
  const d = diffClauses(prev.clauses, next.clauses);
  const byId = new Map(next.clauses.map((c) => [c.id, c]));
  const before = new Map(prev.clauses.map((c) => [c.id, c]));
  const counts = (id: string) => { const c = byId.get(id); return Boolean(c && c.visible && c.ackRequired); };
  if ([...d.added, ...d.changed].some(counts)) return true;
  return d.settingsOnly.some((id) => counts(id) && !(before.get(id)?.visible && before.get(id)?.ackRequired));
}

/** The clauses of a version one person sees: visible, and the clause's own audience covers them. */
export function clausesFor(snapshot: PolicySnapshot, viewer: PolicyViewer): ClauseSnapshot[] {
  return snapshot.clauses.filter((c) => c.visible && audienceMatches(c.audience, viewer)).sort((a, b) => a.order - b.order);
}

/** India date (YYYY-MM-DD) of a moment. */
export const indiaDay = (d: Date = new Date()) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * Where a person stands with one policy, from the versions published, their acknowledgments and their concerns.
 * `baseline` is the latest version that asked for a fresh acknowledgment: an acknowledgment of that version or a
 * later one counts. An open concern shows as disputed and never as accepted, even after an earlier acknowledgment.
 */
export function policyAckStatus(input: {
  ackRequired: boolean;
  baseline: number;
  ackedVersions: readonly number[];
  openConcern: boolean;
  deadline: string | null;
  today: string;
}): PolicyAckStatus {
  if (!input.ackRequired) return 'not_required';
  if (input.openConcern) return 'disputed';
  const best = input.ackedVersions.length ? Math.max(...input.ackedVersions) : 0;
  if (best >= input.baseline) return 'accepted';
  if (input.deadline && input.deadline < input.today) return 'expired';
  return best > 0 ? 'reack_required' : 'pending';
}

/** Percentage of acknowledgments done (accepted of everything that needs one), rounded. */
export function compliancePercent(c: { accepted: number; pending: number; reack: number; disputed: number; expired: number }) {
  const total = c.accepted + c.pending + c.reack + c.disputed + c.expired;
  return total ? Math.round((c.accepted / total) * 100) : 100;
}

// ---------------------------------------------------------------------------------------------------------------------
// Views

export interface PolicyFileView { id: string; name: string; type: string; size: number; href: string }

export interface PolicyClauseView extends ClauseSnapshot {
  /** Added or reworded in this version compared with the version the person last acknowledged. */
  changedSinceMyAck?: boolean;
  /** Added or reworded in this version compared with the previous version. */
  changedInVersion?: boolean;
}

export interface MyPolicyCard {
  id: string;
  code: string;
  title: string;
  category: PolicyCategory;
  subject: PolicySubject;
  description: string;
  priority: PolicyPriority;
  version: number;
  versionId: string;
  publishedAt: string;
  effectiveFrom: string | null;
  expiresOn: string | null;
  ackRequired: boolean;
  ackDeadline: string | null;
  status: PolicyAckStatus;
  /** Version they last acknowledged, and when. */
  lastAck: { version: number; at: string } | null;
  clauseCount: number;
  changedClauses: number;
  changeSummary: string;
  legalReference: string | null;
  hasSalaryLink: boolean;
  files: number;
}

export interface MyPolicies {
  level: PolicyLevel;
  declaration: string;
  policies: MyPolicyCard[];
  counts: Record<PolicyAckStatus, number>;
  /** People who need to act on at least one policy. */
  pending: number;
  /** What the person may do besides acknowledging. */
  can: { manage: boolean; reports: boolean; concerns: boolean; observe: boolean };
}

export interface MyPolicyDetail extends MyPolicyCard {
  clauses: PolicyClauseView[];
  files: number;
  fileList: PolicyFileView[];
  history: { version: number; at: string; status: 'accepted'; clauseCodes: string[] }[];
  concerns: PolicyConcernView[];
  versions: { version: number; publishedAt: string; changeSummary: string; freshAck: boolean }[];
  /** A server-side "policy open" record: the screen pings it while open, so the time spent is measured by the server. */
  viewId: string;
  salaryAreas: string[];
  appraisalParameters: string[];
}

export interface PolicyConcernView {
  id: string;
  policyId: string;
  policyCode: string;
  policyTitle: string;
  version: number;
  clauseCode: string | null;
  kind: PolicyConcernKind;
  message: string;
  status: PolicyConcernStatus;
  response: string | null;
  respondedBy: string | null;
  respondedAt: string | null;
  createdAt: string;
  person: { employeeId: string | null; name: string; code: string | null; department: string | null } | null;
}

export interface PolicyAdminRow {
  id: string;
  code: string;
  title: string;
  category: PolicyCategory;
  subject: PolicySubject;
  status: PolicyStatus;
  reviewState: PolicyReviewState;
  priority: PolicyPriority;
  visible: boolean;
  ackRequired: boolean;
  ackDeadline: string | null;
  effectiveFrom: string | null;
  reviewOn: string | null;
  expiresOn: string | null;
  version: number;
  unpublishedChanges: boolean;
  clauseCount: number;
  audience: string;
  templateKey: string | null;
  stats: { assigned: number; accepted: number; pending: number; reack: number; disputed: number; expired: number; percent: number };
  updatedAt: string;
  updatedBy: string | null;
}

export interface PolicyAdminDetail {
  id: string;
  code: string;
  status: PolicyStatus;
  reviewState: PolicyReviewState;
  reviewNote: string | null;
  version: number;
  unpublishedChanges: boolean;
  rev: number;
  input: PolicyInput;
  clauseCodes: Record<string, string>;
  files: PolicyFileView[];
  versions: { id: string; version: number; publishedAt: string; publishedBy: string | null; changeSummary: string; freshAck: boolean; added: number; changed: number; removed: number }[];
  /** Compared with the latest version: what publishing now would change. */
  pendingDiff: ClauseDiff | null;
  wouldAskFreshAck: boolean;
  canPublish: boolean;
  canEdit: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export interface PolicyTemplateView {
  key: string;
  title: string;
  category: PolicyCategory;
  subject: PolicySubject;
  description: string;
  legalReference: string | null;
  statutory: boolean;
  recommended: PolicyPriority;
  appliesTo: string;
  stateConfigurable: boolean;
  libraryUpdatedOn: string;
  clauses: { title: string; body: string; mandatory: boolean }[];
  salaryAreas: string[];
  appraisalParameters: string[];
  usedBy: { id: string; code: string; status: PolicyStatus } | null;
}

export interface PolicyDashboard {
  scope: 'company' | 'hr_workspaces';
  totals: { policies: number; published: number; drafts: number; archived: number; assignments: number; accepted: number; pending: number; reack: number; disputed: number; expired: number; percent: number; people: number; peopleDone: number; openConcerns: number; salaryReviews: number };
  byCategory: { category: PolicyCategory; policies: number; accepted: number; open: number; percent: number }[];
  byDepartment: { id: string | null; name: string; accepted: number; open: number; percent: number }[];
  byHrWorkspace: { id: string; name: string; accepted: number; open: number; percent: number }[];
  policies: PolicyAdminRow[];
  deadlines: { id: string; code: string; title: string; deadline: string; open: number }[];
  reviewsDue: { id: string; code: string; title: string; reviewOn: string }[];
  recent: { at: string; name: string; policy: string; version: number }[];
  trend: { day: string; count: number }[];
}

export interface PolicyRecordRow {
  employeeId: string | null;
  membershipId: string;
  code: string | null;
  name: string;
  level: PolicyLevel;
  hrWorkspace: string | null;
  department: string | null;
  designation: string | null;
  policyId: string;
  policyCode: string;
  policyTitle: string;
  category: PolicyCategory;
  version: number;
  status: PolicyAckStatus;
  ackVersion: number | null;
  ackAt: string | null;
  ip: string | null;
  device: string | null;
  seconds: number | null;
  deadline: string | null;
}

export interface PolicyAckRecordView {
  id: string;
  at: string;
  employeeId: string | null;
  code: string | null;
  name: string;
  level: PolicyLevel;
  hrWorkspace: string | null;
  department: string | null;
  policyCode: string;
  policyTitle: string;
  version: number;
  clauseCodes: string[];
  ip: string | null;
  device: string | null;
  seconds: number | null;
  selectAll: boolean;
  receipt: string;
}

export interface PolicyObservationView {
  id: string;
  employeeId: string;
  employeeName: string;
  policyId: string;
  policyCode: string;
  policyTitle: string;
  parameter: string;
  parameterLabel: string;
  period: string;
  rating: number | null;
  positives: string;
  violations: string;
  evidence: string;
  recommendation: string;
  managerRemarks: string;
  employeeComment: string | null;
  employeeCommentedAt: string | null;
  recordedBy: string | null;
  createdAt: string;
}

export interface PolicySalaryReviewView {
  id: string;
  policyId: string;
  policyCode: string;
  policyTitle: string;
  version: number;
  areas: string[];
  status: 'open' | 'reviewed';
  note: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}
