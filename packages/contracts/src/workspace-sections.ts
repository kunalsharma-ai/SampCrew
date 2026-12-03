import { z } from 'zod';
import { EMPLOYEE_FORM_FIELD_KEYS } from './feedback-89';

/**
 * Employee Workspace sections (30 November 2026, Kunal's spec "Super Workspace: UX and permission management").
 *
 * Every page an employee uses for their own work, grouped the way the menu groups them. The Super Workspace decides
 * which sections every Employee Workspace gets by default (the predefined set) and can add or remove one section for
 * one person. HR Workspaces cannot give a section beyond the predefined set: a new employee always starts with the
 * predefined set, and only the Super Workspace changes it.
 *
 * - `basic`: always on and never removed (Dashboard, Requests, approvals, notifications and the person's own account
 *   settings): an Employee Workspace cannot work without them.
 * - `parts`: the FEATURE_PARTS pages behind the section. When a section is off for a person, these parts are taken out
 *   of their entitlements, so the API refuses the pages' routes and the apps hide them. A section without parts
 *   (Documents, My onboarding documents) is hidden by the apps and its page shows "not given to you".
 * - `hrefs`: the web pages of the section; the first one is where the section opens.
 *
 * My Day (an HR Workspace person's own day) shows exactly the person's sections: the same set as an Employee Workspace.
 */
export const EMPLOYEE_SECTION_GROUPS = ['Dashboard', 'Communication', 'Settings', 'Work', 'Employee services', 'Engagement'] as const;
export type EmployeeSectionGroup = (typeof EMPLOYEE_SECTION_GROUPS)[number];

export interface EmployeeSection {
  key: string;
  label: string;
  group: EmployeeSectionGroup;
  hrefs: readonly string[];
  parts: readonly string[];
  basic?: boolean;
  /** One line on what the person can do there. */
  hint: string;
}

export const EMPLOYEE_SECTIONS = [
  // Dashboard
  { key: 'dashboard', label: 'Dashboard', group: 'Dashboard', hrefs: ['/', '/my-day'], parts: [], basic: true, hint: 'Their own day at a glance' },
  { key: 'profile', label: 'My profile', group: 'Dashboard', hrefs: ['/profile'], parts: [], basic: true, hint: 'Their own employee record' },
  // Everyone sees the company tree (1 December 2026, Kunal): who leads the company, each department and its managers.
  { key: 'hierarchy', label: 'Organization Hierarchy', group: 'Dashboard', hrefs: ['/organization-hierarchy'], parts: [], basic: true, hint: 'Who leads the company, its departments and their people' },
  // HR Policies (1 December 2026, Kunal): every workspace reads and acknowledges the policies that apply to it.
  { key: 'policies', label: 'HR Policies', group: 'Dashboard', hrefs: ['/hr-policies'], parts: [], basic: true, hint: 'Read the company policies that apply to them and acknowledge them' },
  { key: 'attendance', label: 'Attendance and Team Status', group: 'Dashboard', hrefs: ['/attendance', '/team-status'], parts: ['attendance_basic.mine'], hint: 'Check in and out, their own attendance, who in their department is in' },
  { key: 'requests', label: 'Requests', group: 'Dashboard', hrefs: ['/requests', '/requests/new', '/requests/mine'], parts: [], basic: true, hint: 'Raise and track requests' },
  { key: 'leave', label: 'Leave management and holidays', group: 'Dashboard', hrefs: ['/leave', '/leave/apply', '/holidays'], parts: ['leave.requests'], hint: 'Leave totals, balances, history and holidays' },
  { key: 'approvals', label: 'My approvals', group: 'Dashboard', hrefs: ['/requests/approvals', '/approvals'], parts: [], basic: true, hint: 'Approve what is waiting for them' },
  // Communication
  // Email (3 December 2026): the shared and personal email accounts given to them in Communication Settings. Always in
  // the menu; what they may do in each account is set per account, and with none the page says so.
  { key: 'email', label: 'Email', group: 'Communication', hrefs: ['/mail'], parts: [], basic: true, hint: 'The email accounts given to them, with the actions their access allows' },
  { key: 'chat', label: 'SampCrew Chat', group: 'Communication', hrefs: ['/communication', '/helpdesk'], parts: ['helpdesk.communication'], hint: 'Chat, emails from HR and Ask HR' },
  // Settings (the person's own)
  { key: 'notification_settings', label: 'Notification settings', group: 'Settings', hrefs: ['/settings/notifications'], parts: [], basic: true, hint: 'Which alerts they get' },
  { key: 'appearance', label: 'Appearance', group: 'Settings', hrefs: ['/settings/appearance'], parts: [], basic: true, hint: 'Theme and layout' },
  { key: 'signature', label: 'Email signature', group: 'Settings', hrefs: ['/settings/signature'], parts: ['email_signatures.mine'], hint: 'Their own email signature' },
  { key: 'security', label: 'Security', group: 'Settings', hrefs: ['/settings/security', '/settings'], parts: [], basic: true, hint: 'Password and two-step sign-in' },
  { key: 'activity', label: 'Activity log', group: 'Settings', hrefs: ['/activity'], parts: [], basic: true, hint: 'Their sign-ins and what they did' },
  // Work
  { key: 'tasks', label: 'My tasks', group: 'Work', hrefs: ['/tasks'], parts: ['core_hr.tasks'], hint: 'Tasks given to them' },
  { key: 'announcements', label: 'Announcements', group: 'Work', hrefs: ['/announcements'], parts: ['announcements.read'], hint: 'Company news' },
  { key: 'notifications', label: 'Notifications', group: 'Work', hrefs: ['/notifications'], parts: [], basic: true, hint: 'Everything sent to them' },
  { key: 'help', label: 'Help & Support', group: 'Work', hrefs: ['/help'], parts: ['core_hr.help_centre', 'core_hr.help_queries'], hint: 'Guides and raising a query' },
  { key: 'documents', label: 'Documents', group: 'Work', hrefs: ['/documents'], parts: [], hint: 'Documents shared with them' },
  // Employee services (My work)
  // My Salary and My Payslips (1 December 2026): a person's own salary, at every level, always on (the plan's payroll module still decides).
  { key: 'salary', label: 'My Salary & My Payslips', group: 'Employee services', hrefs: ['/salary', '/salary/payslips'], parts: [], basic: true, hint: 'Their own salary, deductions and payslips' },
  { key: 'payslips', label: 'Payslips', group: 'Employee services', hrefs: ['/payslips'], parts: ['payroll.payslips'], hint: 'Their payslips' },
  { key: 'expenses', label: 'Expenses', group: 'Employee services', hrefs: ['/expenses'], parts: ['expenses.claims'], hint: 'Claim expenses' },
  { key: 'appraisal', label: 'Appraisal', group: 'Employee services', hrefs: ['/appraisal'], parts: ['performance.my_appraisal'], hint: 'Their appraisal' },
  { key: 'goals', label: 'Goals', group: 'Employee services', hrefs: ['/goals'], parts: ['performance.goals'], hint: 'Their goals' },
  { key: 'reviews', label: 'Performance & reviews', group: 'Employee services', hrefs: ['/reviews'], parts: ['performance.reviews'], hint: 'Reviews and feedback' },
  { key: 'learning', label: 'My learning', group: 'Employee services', hrefs: ['/learning'], parts: ['learning.mine'], hint: 'Courses given to them' },
  { key: 'assets', label: 'My assets', group: 'Employee services', hrefs: ['/assets/mine'], parts: ['asset_management.mine'], hint: 'Laptops and other assets they hold' },
  { key: 'onboarding_documents', label: 'My onboarding documents', group: 'Employee services', hrefs: ['/onboarding-documents/mine'], parts: [], hint: 'Joining documents to upload' },
  { key: 'interviews', label: 'My interviews', group: 'Employee services', hrefs: ['/recruitment/interviews'], parts: ['recruitment.interviews'], hint: 'Interviews they sit on and their scorecards' },
  // Engagement
  { key: 'recognition', label: 'Engagement & relationship', group: 'Engagement', hrefs: ['/recognition'], parts: ['engagement.recognition'], hint: 'Recognition wall' },
  { key: 'organization', label: 'Organization', group: 'Engagement', hrefs: ['/organization'], parts: ['core_hr.structure'], hint: 'Company structure' },
  { key: 'surveys', label: 'Surveys', group: 'Engagement', hrefs: ['/surveys'], parts: ['engagement.surveys'], hint: 'Answer surveys' },
] as const satisfies readonly EmployeeSection[];

export type EmployeeSectionKey = (typeof EMPLOYEE_SECTIONS)[number]['key'];
export const EMPLOYEE_SECTION_KEYS = EMPLOYEE_SECTIONS.map((s) => s.key) as unknown as readonly [EmployeeSectionKey, ...EmployeeSectionKey[]];
const BY_KEY = new Map<string, EmployeeSection>((EMPLOYEE_SECTIONS as readonly EmployeeSection[]).map((s) => [s.key, s]));
export const employeeSection = (key: string): EmployeeSection | undefined => BY_KEY.get(key);
/** Sections that are always on (cannot be removed or left out of the predefined set). */
export const BASIC_SECTION_KEYS: readonly string[] = (EMPLOYEE_SECTIONS as readonly EmployeeSection[]).filter((s) => s.basic).map((s) => s.key);
/** Sections the Super Workspace can add or remove. */
export const GRANTABLE_SECTIONS: readonly EmployeeSection[] = (EMPLOYEE_SECTIONS as readonly EmployeeSection[]).filter((s) => !s.basic);

/**
 * The predefined Employee Workspace set SampCrew starts with (Kunal's list): every section. A company's Super Workspace
 * can change its own predefined set (Workspaces > Employee basics); this is what "Reset to SampCrew defaults" restores.
 */
export const SAMPCREW_EMPLOYEE_DEFAULTS: readonly EmployeeSectionKey[] = EMPLOYEE_SECTION_KEYS;

/** A company's predefined set as stored (null = SampCrew's), with the basics always in. */
export function employeeDefaults(stored: readonly string[] | null | undefined): string[] {
  const base = stored ?? SAMPCREW_EMPLOYEE_DEFAULTS;
  return EMPLOYEE_SECTION_KEYS.filter((k) => BASIC_SECTION_KEYS.includes(k) || base.includes(k));
}

/** One person's sections: the predefined set, plus what the Super Workspace added, minus what it removed. */
export function effectiveSections(defaults: readonly string[], added: readonly string[] = [], removed: readonly string[] = []): string[] {
  const on = new Set([...defaults, ...added]);
  for (const k of removed) if (!BASIC_SECTION_KEYS.includes(k)) on.delete(k);
  return EMPLOYEE_SECTION_KEYS.filter((k) => on.has(k));
}

/** The pages (FEATURE_PARTS keys) a person does not get because their section is off. */
export function partsOffFor(sections: readonly string[]): string[] {
  const on = new Set(sections);
  // A part shared by an on section stays on.
  const keep = new Set(GRANTABLE_SECTIONS.filter((s) => on.has(s.key)).flatMap((s) => s.parts));
  return [...new Set(GRANTABLE_SECTIONS.filter((s) => !on.has(s.key)).flatMap((s) => s.parts))].filter((p) => !keep.has(p)).sort();
}

/** The web pages of the sections that are off (for the apps to hide sections that have no part of their own). */
export function hrefsOffFor(sections: readonly string[]): string[] {
  const on = new Set(sections);
  return GRANTABLE_SECTIONS.filter((s) => !on.has(s.key)).flatMap((s) => [...s.hrefs]);
}

/** The section a web page belongs to (longest match), if any. */
export function sectionForPath(path: string): EmployeeSection | undefined {
  const p = path.split('?')[0] ?? '/';
  let best: EmployeeSection | undefined;
  let size = -1;
  for (const s of EMPLOYEE_SECTIONS as readonly EmployeeSection[]) {
    for (const h of s.hrefs) {
      const hit = h === '/' ? p === '/' : p === h || p.startsWith(`${h}/`);
      if (hit && h.length > size) { best = s; size = h.length; }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------------------------------------------

/** Where a section comes from for one person. */
export type SectionSource = 'basic' | 'default' | 'added' | 'removed' | 'off';

export interface SectionChange { by: string | null; at: string | null }

export interface PersonSectionState {
  key: string;
  label: string;
  group: EmployeeSectionGroup;
  hint: string;
  on: boolean;
  source: SectionSource;
  /** Who last added or removed it for this person, and when (null for the predefined set). */
  changed: SectionChange | null;
  /** Switched off above the Super Workspace (the plan or the Console), so it cannot work even when given. */
  unavailable: boolean;
}

export interface LoginInfo {
  email: string | null;
  status: 'active' | 'invited' | 'suspended' | 'deactivated' | 'none';
  lastLoginAt: string | null;
  mfaEnabled: boolean;
  createdAt: string | null;
}

export interface WorkspaceControlOverview {
  company: { name: string };
  hrWorkspaces: { total: number; active: number; disabled: number };
  employeeWorkspaces: { total: number; active: number; disabled: number; pendingLogins: number };
  features: { available: number; assigned: number };
  overrides: { added: number; removed: number };
  defaults: { sections: number; total: number; customised: boolean };
  recent: WorkspaceChangeRow[];
}

export interface WorkspaceChangeRow { id: string; at: string; by: string | null; target: string; targetType: 'company' | 'hr_workspace' | 'member'; targetId: string; summary: string }

export interface HrWorkspaceCard {
  id: string;
  name: string;
  code: string | null;
  status: string;
  members: number;
  features: number;
  admins: { membershipId: string; name: string | null }[];
  createdAt: string | null;
}

export interface FeatureBadge {
  key: string;
  name: string;
  group: string;
  /** default: given when the HR Workspace was set up; added: given later by the Super Workspace; off: not given. */
  state: 'default' | 'added' | 'off' | 'locked';
  changed: SectionChange | null;
}

export interface HrWorkspaceControlDetail extends Omit<HrWorkspaceCard, 'admins' | 'features'> {
  featureCount: number;
  description: string;
  version: number;
  admins: ({ membershipId: string; name: string | null } & { login: LoginInfo })[];
  features: FeatureBadge[];
  employees: EmployeeWorkspaceRow[];
  fieldRules: FieldRulesView;
}

export interface EmployeeWorkspaceRow {
  employeeId: string;
  membershipId: string | null;
  name: string;
  code: string;
  hrWorkspaceId: string | null;
  hrWorkspaceName: string | null;
  status: string;
  login: LoginInfo['status'];
  defaults: number;
  added: number;
  removed: number;
}

export interface EmployeeWorkspaceDetail extends EmployeeWorkspaceRow {
  email: string | null;
  department: string | null;
  designation: string | null;
  login: LoginInfo['status'];
  loginInfo: LoginInfo;
  sections: PersonSectionState[];
  version: number;
}

export const employeeWorkspacesQuery = z.object({
  q: z.string().trim().max(120).optional(),
  hrWorkspaceId: z.union([z.uuid(), z.literal('central')]).optional(),
  /** Only people with sections added or removed for them. */
  overridden: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const personSectionsInput = z.object({
  /** Sections to give this person beyond the predefined set (or back, after removing). */
  add: z.array(z.enum(EMPLOYEE_SECTION_KEYS)).max(40).default([]),
  /** Sections to take away from this person (basics cannot be removed). */
  remove: z.array(z.enum(EMPLOYEE_SECTION_KEYS)).max(40).default([]),
  version: z.number().int().min(0),
}).strict().refine((v) => !v.add.some((k) => v.remove.includes(k)), { message: 'A section cannot be added and removed at once', path: ['add'] })
  .refine((v) => !v.remove.some((k) => BASIC_SECTION_KEYS.includes(k)), { message: 'Dashboard, Requests, approvals, notifications and account settings stay with everyone', path: ['remove'] });
export type PersonSectionsInput = z.infer<typeof personSectionsInput>;

export const employeeDefaultsInput = z.object({
  /** The predefined set; null resets to SampCrew's. */
  sections: z.array(z.enum(EMPLOYEE_SECTION_KEYS)).max(40).nullable(),
}).strict();
export type EmployeeDefaultsInput = z.infer<typeof employeeDefaultsInput>;

export interface EmployeeDefaultsView {
  sections: string[];
  customised: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  catalogue: { key: string; label: string; group: EmployeeSectionGroup; hint: string; basic: boolean; on: boolean; unavailable: boolean }[];
}

// Field management ------------------------------------------------------------------------------------------------

/**
 * How one Add Employee field works in one place: shown (optional), required, hidden, or locked. A locked field is
 * shown but only the Super Workspace fills it: an HR Workspace cannot set or change it.
 */
export const FIELD_STATES = ['optional', 'required', 'hidden', 'locked'] as const;
export type FieldState = (typeof FIELD_STATES)[number];

/** Where field rules apply: every HR Workspace (the company form) or one HR Workspace. */
export const fieldRulesInput = z.object({
  fields: z.partialRecord(z.enum(EMPLOYEE_FORM_FIELD_KEYS), z.enum(FIELD_STATES).nullable()),
}).strict().refine((v) => v.fields.firstName == null || v.fields.firstName === 'required', { message: 'The first name stays on the form and required', path: ['fields', 'firstName'] });
export type FieldRulesInput = z.infer<typeof fieldRulesInput>;

export interface FieldRuleRow {
  key: string;
  label: string;
  step: string;
  /** What the company form says (every HR Workspace). */
  company: FieldState;
  /** This HR Workspace's own rule, or null when it follows the company form. */
  own: FieldState | null;
  /** What applies here. */
  effective: FieldState;
  fixed: boolean;
}

export interface FieldRulesView { scope: 'all' | string; rows: FieldRuleRow[]; updatedAt: string | null; updatedBy: string | null }

/** The company form's rule for a field as a field state (locked comes from the Super Workspace's lock list). */
export function companyFieldState(rule: { visible: boolean; required: boolean }, locked: boolean): FieldState {
  if (locked) return 'locked';
  if (!rule.visible) return 'hidden';
  return rule.required ? 'required' : 'optional';
}

/**
 * The field rules that apply to one HR Workspace's Add Employee form: its own rule where it has one, else the company
 * form's. `canFillLocked` is the Super Workspace: a locked field is filled by it only.
 */
export function workspaceFieldRules(company: Record<string, FieldState>, own: Partial<Record<string, FieldState | null>> | null | undefined): Record<string, FieldState> {
  const out: Record<string, FieldState> = { ...company };
  for (const [k, v] of Object.entries(own ?? {})) if (v && k !== 'firstName') out[k] = v;
  return out;
}
