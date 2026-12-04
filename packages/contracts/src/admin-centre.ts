import { z } from 'zod';
import { CENTRAL_GROUP } from './attendance-overview';
import { FORMS_SWITCH } from './forms';
import { HIERARCHY_SWITCH } from './org-hierarchy';
import { EMPLOYEE_FILTERS_SWITCH } from './employee-filters';
import { POLICIES_SWITCH, POLICY_CONCERNS_SWITCH, POLICY_REPORTS_SWITCH } from './hr-policies';
import { DELETE_AREA_LIST, deleteSwitchKey } from './delete-permissions';

/**
 * Admin Control Centre (1 December 2026, Kunal): the Super Workspace is the client's super admin, not a place where
 * someone checks in or raises a request. Its first page lists every area it controls for the HR Workspaces and the
 * Employee Workspaces, limited to the services the SampCrew Console switched on for the company, and says for each
 * area whether an HR Workspace may change it too.
 *
 * Handing an area to an HR Workspace is a Workspace Permissions switch (level_permissions), so the Control Centre and
 * Settings > Workspace Permissions always show the same thing. Three switches are new and start off (only the Super
 * Workspace changes these until it hands them over): request types, dashboard design and email templates. The other
 * areas use the switches that already existed, with the defaults they already had, so nothing an HR Workspace does
 * today stops working until the Super Workspace switches it off.
 */

/** New Workspace Permissions switches (HR Workspace level). Off until the Super Workspace hands the area over. */
export const ADMIN_SWITCHES = {
  requests: 'admin.requests',
  dashboards: 'admin.dashboards',
  emailTemplates: 'admin.email_templates',
  /** Organization Hierarchy and role tags (1 December 2026). */
  hierarchy: HIERARCHY_SWITCH,
  /** Employees list filters (1 December 2026). */
  employeeFilters: EMPLOYEE_FILTERS_SWITCH,
} as const;
export type AdminSwitch = (typeof ADMIN_SWITCHES)[keyof typeof ADMIN_SWITCHES];

export const ADMIN_AREA_GROUPS = ['requests_forms', 'design', 'time', 'pay_learning', 'compliance', 'access'] as const;
export type AdminAreaGroup = (typeof ADMIN_AREA_GROUPS)[number];
export const ADMIN_AREA_GROUP_LABEL: Record<AdminAreaGroup, string> = {
  requests_forms: 'Requests and forms',
  design: 'Dashboards, emails, hierarchy and lists',
  time: 'Attendance, holidays and leave',
  pay_learning: 'Salary and learning',
  compliance: 'HR policies and compliance',
  access: 'Access and permissions',
};

export interface AdminAreaDef {
  key: string;
  title: string;
  /** What the Super Workspace can do here, in plain words. */
  description: string;
  group: AdminAreaGroup;
  /** Console services the area needs: shown only when the company has at least one of them ([]: always). */
  features: readonly string[];
  /** The page that does the work. */
  href: string;
  /** More pages of the same area. */
  links?: readonly { label: string; href: string }[];
  /**
   * The Workspace Permissions switch that lets an HR Workspace change this area too (null: only the Super Workspace,
   * ever).
   */
  hrSwitch: string | null;
  /** Why the area is never handed over, when hrSwitch is null. */
  superOnlyReason?: string;
  /**
   * An area handed over part by part (Delete permissions, 1 December 2026): one Workspace Permissions switch per part,
   * per HR Workspace. hrSwitch stays null.
   */
  hrSwitches?: readonly { key: string; label: string; description: string }[];
}

export const ADMIN_AREAS: readonly AdminAreaDef[] = [
  {
    key: 'requests', title: 'Request types', group: 'requests_forms', features: [], href: '/settings/requests',
    description: 'Add, rename, hide or delete request types (Work from home, Comp off, Early leave and your own), choose who may raise each one and how it is approved.',
    links: [{ label: 'Request fields', href: '/settings/forms?form=request_wfh' }],
    hrSwitch: ADMIN_SWITCHES.requests,
  },
  {
    key: 'leave_types', title: 'Leave types (CL, PL, SL...)', group: 'requests_forms', features: ['leave'], href: '/leave/manage?tab=types',
    description: 'Each leave type is a card in the Request Center. Add, rename, switch off or delete leave types and choose where they show.',
    links: [{ label: 'Leave quantities', href: '/leave/manage?tab=quantities' }],
    hrSwitch: 'leave.create_types',
  },
  {
    key: 'forms', title: 'Forms and fields', group: 'requests_forms', features: [], href: '/settings/forms',
    description: 'Every form in SampCrew: add fields, rename, hide, delete, reorder, mark mandatory or optional, and write the "i" help.',
    hrSwitch: FORMS_SWITCH,
  },
  {
    key: 'dashboards', title: 'Dashboard cards', group: 'design', features: [], href: '/control-centre/dashboards',
    description: 'The cards on the HR Workspace and Employee Workspace dashboards: remove cards, rename them and pick their colours.',
    hrSwitch: ADMIN_SWITCHES.dashboards,
  },
  {
    key: 'email_templates', title: 'Email templates', group: 'design', features: [], href: '/settings/email-templates',
    description: 'Redesign the emails SampCrew sends: the company layout and each kind of email (account, notices, recruitment, communication).',
    links: [{ label: 'Communication Settings', href: '/communication-settings' }],
    hrSwitch: ADMIN_SWITCHES.emailTemplates,
  },
  {
    key: 'hierarchy', title: 'Organization Hierarchy and role tags', group: 'design', features: [], href: '/organization-hierarchy',
    description: 'Build the company tree everyone sees (founders, CEO, directors, departments, managers and employees) and give people role tags such as "Sales Manager" or "Director of IT".',
    hrSwitch: ADMIN_SWITCHES.hierarchy,
  },
  {
    key: 'employee_filters', title: 'Employees list filters', group: 'design', features: [], href: '/settings/employee-filters',
    description: 'The staff status, department and workspace dropdowns on the Employees list: rename, hide, reorder, add and delete options and choose what each one shows.',
    links: [{ label: 'Employees list', href: '/employees' }],
    hrSwitch: ADMIN_SWITCHES.employeeFilters,
  },
  {
    key: 'holidays', title: 'Holidays and weekly offs', group: 'time', features: ['attendance_basic', 'leave'], href: '/attendance/schedule',
    description: 'Mark holidays and weekly offs for the whole company or one HR Workspace, and set working days and hours.',
    links: [{ label: 'Holiday calendar', href: '/holidays' }],
    hrSwitch: 'leave.calendars',
  },
  {
    key: 'attendance', title: 'Attendance of every employee', group: 'time', features: ['attendance_basic'], href: '/attendance/register',
    description: 'See, correct and download the attendance of every employee, by HR Workspace, department or person.',
    links: [{ label: 'Employee Workspace attendance', href: '/attendance/employees' }, { label: 'HR Workspace attendance', href: '/attendance/hr-workspaces' }, { label: 'Attendance settings', href: '/settings/attendance' }],
    hrSwitch: 'attendance.edit',
  },
  {
    key: 'salary', title: 'Salary calculation rules', group: 'pay_learning', features: ['payroll'], href: '/settings/payroll',
    description: 'How salaries are worked out: components, statutory deductions (PF, ESI, PT), pay days and payroll settings.',
    links: [{ label: 'Salaries', href: '/payroll/salaries' }],
    hrSwitch: 'perm.payroll:configure',
  },
  {
    key: 'learning', title: 'Learning certificates and settings', group: 'pay_learning', features: ['learning'], href: '/learning/manage/settings',
    description: 'The design of completion certificates and how learning works for your company.',
    hrSwitch: 'perm.learning:configure',
  },
  {
    // HR Policies & Compliance (1 December 2026): handed over part by part. Publishing stays with the Super Workspace.
    key: 'policies', title: 'HR Policies & Compliance', group: 'compliance', features: [], href: '/hr-policies?tab=dashboard',
    description: 'Create, publish and revise the HR policies the whole organisation follows, clause by clause; track every acknowledgment, concern and report; map policies to appraisal parameters and salary areas.',
    links: [{ label: 'All policies', href: '/hr-policies?tab=policies' }, { label: 'Policy templates', href: '/hr-policies?tab=templates' }, { label: 'Compliance reports', href: '/hr-policies?tab=reports' }],
    hrSwitch: null,
    hrSwitches: [
      { key: POLICIES_SWITCH, label: 'Create and edit policies', description: 'Draft and edit policies and send them for review. Publishing stays with the Super Workspace.' },
      { key: POLICY_REPORTS_SWITCH, label: 'Compliance reports', description: 'See and download who acknowledged which policy, for the people the HR Workspace looks after.' },
      { key: POLICY_CONCERNS_SWITCH, label: 'Answer concerns', description: 'Reply to concerns and clarification requests from those people.' },
    ],
  },
  {
    key: 'deletes', title: 'Delete permissions and Delete centre', group: 'access', features: [], href: '/settings/delete-centre',
    description: 'Delete anything, one by one, ticked or all at once, with your password; clear single fields on employee records; restore any delete for 30 days. Choose per HR Workspace what its people may delete.',
    links: [{ label: 'Recently deleted', href: '/settings/recently-deleted' }, { label: 'Employee fields', href: '/settings/delete-centre?tab=fields' }],
    hrSwitch: null,
    hrSwitches: DELETE_AREA_LIST.filter((a) => a.levels.includes('hr')).map((a) => ({ key: deleteSwitchKey(a.key), label: a.label, description: a.description })),
  },
  {
    key: 'permissions', title: 'Workspace Permissions', group: 'access', features: [], href: '/settings/workspace-permissions',
    description: 'What HR Workspace and Employee Workspace people may do, category by category, and which areas here an HR Workspace may change.',
    hrSwitch: null, superOnlyReason: 'An HR Workspace can never give itself more access.',
  },
  {
    key: 'features', title: 'Features and menus', group: 'access', features: [], href: '/workspaces/basics',
    description: 'Which features and menu tabs each HR Workspace and Employee Workspace gets, within what the Console gave your company.',
    links: [{ label: 'Menu management', href: '/workspaces/menu' }, { label: 'HR Workspaces', href: '/workspaces/hr' }],
    hrSwitch: null, superOnlyReason: 'Only the Super Workspace decides what each workspace gets.',
  },
];

/**
 * The Super Workspace's menu leaves out the pages about a person's own work (no check-in, no raising requests or
 * leave, no My Day, no "My work"). A Super Workspace person who also holds an HR Workspace uses that HR Workspace's
 * My Day for their own day. Attendance stays: for the Super Workspace it is the dashboard of every employee. The
 * Holiday calendar stays too: the Super Workspace marks the company's days on it.
 */
export const SUPER_MENU_HIDDEN: readonly string[] = [
  '/requests', '/leave', '/tasks', '/profile', '/payslips', '/expenses', '/appraisal', '/goals', '/learning', '/assets/mine',
  '/onboarding-documents/mine', '/recruitment/interviews', '/recognition', '/surveys', '/settings/signature',
];

/** Pages the Super Workspace does not open at all: they only make sense for someone's own work. */
const SUPER_BLOCKED_EXACT = ['/my-day', '/requests', '/requests/new', '/requests/mine', '/leave', '/leave/apply', '/profile', '/payslips', '/assets/mine', '/onboarding-documents/mine'];
const SUPER_BLOCKED_PREFIXES = ['/my-day/', '/requests/new/', '/leave/apply/', '/learning/my/'];

/** Whether the Super Workspace keeps a page closed (path, no query). Approvals, request pages and admin pages stay open. */
export function isSuperPersonalPage(pathname: string): boolean {
  const p = pathname.split('?')[0]!.replace(/\/+$/, '') || '/';
  return SUPER_BLOCKED_EXACT.includes(p) || SUPER_BLOCKED_PREFIXES.some((x) => p.startsWith(x));
}

/** One HR Workspace (or the company-wide HR team) and whether it may change an area. */
export interface AdminHandOver { groupId: string; name: string; on: boolean }

export interface AdminAreaView {
  key: string;
  title: string;
  description: string;
  group: AdminAreaGroup;
  href: string;
  links: { label: string; href: string }[];
  /** The Console switched on a service this area needs (else the area is listed as not in the plan). */
  available: boolean;
  /** The Workspace Permissions switch handed over per HR Workspace; null when only the Super Workspace changes it. */
  hrSwitch: string | null;
  superOnlyReason: string | null;
  handOver: AdminHandOver[];
  /** Areas handed over part by part: each part's switch and who has it. */
  switches: { key: string; label: string; description: string; handOver: AdminHandOver[] }[];
  /** A short figure about the area (for example "7 of 9 request types on"). */
  summary: string | null;
}

export interface AdminCentreView {
  company: string;
  areas: AdminAreaView[];
  /** The services the Console gave the company, and the ones it did not. */
  services: { key: string; name: string; module: string; on: boolean }[];
  /** For the people of an HR Workspace: the areas the Super Workspace handed to them. */
  viewer: 'super' | 'hr';
}

export const adminHandOverInput = z.object({
  area: z.string().regex(/^[a-z_]{2,40}$/),
  groupId: z.union([z.literal(CENTRAL_GROUP), z.uuid()]),
  on: z.boolean(),
  /** For an area handed over part by part: which part (its switch key). */
  switch: z.string().regex(/^[a-z_.:]{2,60}$/).optional(),
}).strict();
export type AdminHandOverInput = z.infer<typeof adminHandOverInput>;
