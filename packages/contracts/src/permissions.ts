/**
 * SampCrew permission catalogue: the single source of truth for every permission
 * checked by the API, used by the web/mobile UIs to shape navigation, and
 * rendered into docs/architecture/05-roles-and-permissions.md.
 *
 * Format: `<resource>:<action>`. A role grants a permission together with a
 * scope (ABAC) that limits which records it applies to.
 */

export const SCOPES = ['own', 'team', 'department', 'entity', 'tenant'] as const;
export type Scope = (typeof SCOPES)[number];

/** Wider scopes include narrower ones. */
export const SCOPE_RANK: Record<Scope, number> = { own: 0, team: 1, department: 2, entity: 3, tenant: 4 };

export function widestScope(a: Scope, b: Scope): Scope {
  return SCOPE_RANK[a] >= SCOPE_RANK[b] ? a : b;
}

export interface PermissionDefinition {
  key: string;
  module: string;
  description: string;
  /** Phase in which the protected functionality ships. */
  phase: number;
  /** Which scopes make sense for this permission. Tenant-wide administrative permissions only allow `tenant`. */
  scopes: readonly Scope[];
  /** Environmental ABAC condition: the session must have completed MFA. */
  requiresMfa?: boolean;
  /** Marks access to highly sensitive personal data (bank, national IDs, payroll, biometrics). */
  sensitive?: boolean;
  /**
   * Which column of the HR Workspace Admin permission matrix it belongs to. Left out, it follows from the verb after
   * the last colon (see permissionAction).
   */
  action?: PermissionAction;
}

/** The columns of the permission matrix: every permission is one of these for its module. */
export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];
export const PERMISSION_ACTION_LABEL: Record<PermissionAction, string> = {
  view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', export: 'Export', manage: 'Manage',
};

const VERB_ACTION: Record<string, PermissionAction> = {
  read: 'view', view: 'view', use: 'view', respond: 'view', feedback: 'edit',
  create: 'create', invite: 'create', request: 'create', submit: 'create', punch: 'create', give: 'create',
  update: 'edit', edit: 'edit', correct: 'edit', run: 'edit',
  delete: 'delete', archive: 'delete',
  approve: 'approve', review: 'approve',
  export: 'export',
  manage: 'manage', configure: 'manage', lifecycle: 'manage', assign: 'manage', attrition: 'view',
};

/** The matrix column of a permission: its own `action`, or the one its verb implies (unknown verbs count as manage). */
export function permissionAction(p: { key: string; action?: PermissionAction }): PermissionAction {
  if (p.action) return p.action;
  const verb = p.key.split(':').pop()!;
  return VERB_ACTION[verb] ?? 'manage';
}

const ALL: readonly Scope[] = SCOPES;
const TENANT_ONLY: readonly Scope[] = ['tenant'];

export const PERMISSIONS = [
  // Phase 1: foundation
  { key: 'tenant:read', module: 'Administration', description: 'View workspace settings', phase: 1, scopes: TENANT_ONLY },
  { key: 'tenant:manage', module: 'Administration', description: 'Change workspace settings (name, locale, timezone, branding)', phase: 1, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'org:read', module: 'Organization', description: 'View legal entities, business units, locations and departments', phase: 1, scopes: TENANT_ONLY },
  { key: 'hierarchy:read', module: 'Organization', description: 'See the HR Workspaces of the company, their modules, admins and people', phase: 29, scopes: TENANT_ONLY, action: 'view' },
  { key: 'hierarchy:manage', module: 'Organization', description: 'Create, change, suspend and archive HR Workspaces and decide which modules each one gets (Super Workspace)', phase: 29, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'employees:transfer', module: 'People', description: 'Move employees between HR Workspaces and the central group, keeping their history', phase: 29, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'modules:assign', module: 'People', description: "Choose which of the HR Workspace's modules each employee gets", phase: 29, scopes: ['department', 'entity', 'tenant'], action: 'manage' },
  { key: 'mobileapp:manage', module: 'Administration', description: 'Decide which modules and features the SampCrew mobile app shows to each level, and publish or restore its configuration (Super Workspace)', phase: 30, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'org:manage', module: 'Organization', description: 'Create and change legal entities, business units, locations and departments', phase: 1, scopes: TENANT_ONLY },
  { key: 'users:read', module: 'Administration', description: 'View workspace members', phase: 1, scopes: ALL },
  { key: 'users:invite', module: 'Administration', description: 'Invite people to the workspace', phase: 1, scopes: TENANT_ONLY },
  { key: 'mail:configure', module: 'Administration', description: "Set up the company's own email server (Settings > Email setup) that invitations and notices are sent from", phase: 31, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'comms:admin', module: 'Administration', description: 'Open Mail setup: the SMTP connections SampCrew sends through, the connection of each mail category, the activity log email and the delivery log (Super Workspace only)', phase: 40, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'mail:connect', module: 'Administration', description: "Replaced by Communication Settings (comms:admin) on 3 December 2026, then by Mail setup on 16 December 2026; kept so older role records still load", phase: 34, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'users:manage', module: 'Administration', description: 'Change member placement, suspend or reactivate members', phase: 1, scopes: ['department', 'entity', 'tenant'] },
  { key: 'roles:read', module: 'Administration', description: 'View roles and role assignments', phase: 1, scopes: TENANT_ONLY },
  { key: 'roles:manage', module: 'Administration', description: 'Create custom roles and assign roles to members', phase: 1, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'audit:read', module: 'Administration', description: 'View and verify the audit trail', phase: 1, scopes: TENANT_ONLY },
  { key: 'billing:read', module: 'Billing', description: 'View subscription, invoices and usage', phase: 1, scopes: TENANT_ONLY },
  { key: 'billing:manage', module: 'Billing', description: 'Change plan, seats, billing cycle and add-ons', phase: 1, scopes: TENANT_ONLY, requiresMfa: true },

  // Phase 2: core HRMS
  { key: 'employees:read', module: 'People', description: 'View employee profiles', phase: 2, scopes: ALL },
  { key: 'employees:create', module: 'People', description: 'Create employee records', phase: 2, scopes: ['entity', 'tenant'] },
  { key: 'employees:update', module: 'People', description: 'Update employee records', phase: 2, scopes: ALL },
  { key: 'employees:sensitive:read', module: 'People', description: 'View bank, tax and national ID details', phase: 2, scopes: ALL, requiresMfa: true, sensitive: true },
  { key: 'employees:lifecycle', module: 'People', description: 'Run confirmations, transfers, promotions and exits', phase: 2, scopes: ['department', 'entity', 'tenant'] },
  { key: 'documents:read', module: 'Documents', description: 'View employee documents', phase: 2, scopes: ALL },
  { key: 'documents:manage', module: 'Documents', description: 'Upload, generate and send documents for signature', phase: 2, scopes: ALL },
  { key: 'leave:read', module: 'Leave', description: 'View leave balances and requests', phase: 2, scopes: ALL },
  { key: 'leave:request', module: 'Leave', description: 'Apply for leave', phase: 2, scopes: ['own'] },
  { key: 'leave:approve', module: 'Leave', description: 'Approve or reject leave', phase: 2, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'leave:configure', module: 'Leave', description: 'Create and change leave types, their policies and approval rules, holidays, and make types available to HR Workspaces (Super Workspace)', phase: 2, scopes: TENANT_ONLY },
  { key: 'leave:allocate', module: 'Leave', description: 'Manage holiday calendars and see the leave dashboard, history and reports for the people in scope', phase: 2, scopes: ['department', 'entity', 'tenant'] },
  // Simplified leave (2026-11-23): leave types with visibility, manual quantities, approve and reject apart.
  { key: 'leave:reject', module: 'Leave', description: 'Reject leave applications', phase: 31, scopes: ['team', 'department', 'entity', 'tenant'], action: 'approve' },
  { key: 'leave:assign', module: 'Leave', description: 'Assign leave quantities to employees by hand (nothing is calculated)', phase: 31, scopes: ['department', 'entity', 'tenant'], action: 'manage' },
  { key: 'leavetypes:create', module: 'Leave', description: 'Create leave types (an HR Workspace only when the Super Workspace allows it, visible only within its modules)', phase: 31, scopes: TENANT_ONLY, action: 'create' },
  { key: 'leavetypes:edit', module: 'Leave', description: 'Edit leave types (an HR Workspace only the ones it created)', phase: 31, scopes: TENANT_ONLY, action: 'edit' },
  { key: 'leavetypes:disable', module: 'Leave', description: 'Disable and enable leave types (history stays)', phase: 31, scopes: TENANT_ONLY, action: 'delete' },
  { key: 'leavetypes:visibility', module: 'Leave', description: 'Choose where leave types appear: HR Workspace, Employee Workspace or both', phase: 31, scopes: TENANT_ONLY, action: 'manage' },

  // Phase 3: attendance and workforce
  { key: 'attendance:read', module: 'Attendance', description: 'View attendance records', phase: 3, scopes: ALL },
  { key: 'attendance:punch', module: 'Attendance', description: 'Record own attendance', phase: 3, scopes: ['own'] },
  { key: 'attendance:correct', module: 'Attendance', description: 'Request attendance corrections', phase: 3, scopes: ALL },
  { key: 'attendance:approve', module: 'Attendance', description: 'Approve corrections and overtime', phase: 3, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'attendance:configure', module: 'Attendance', description: 'Configure attendance policies, geofences and locks', phase: 3, scopes: TENANT_ONLY },
  // Issue #191: work from home for one person, and for many at once (an HR Workspace needs its switch in Workspace Permissions).
  { key: 'attendance:wfh:manage', module: 'Attendance', description: 'Assign work from home to one employee (their profile)', phase: 3, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'attendance:wfh:bulk', module: 'Attendance', description: 'Assign work from home to many employees at once', phase: 3, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'devices:manage', module: 'Attendance', description: 'Manage biometric devices and sync agents', phase: 3, scopes: ['entity', 'tenant'] },
  { key: 'shifts:read', module: 'Scheduling', description: 'View shifts and rosters', phase: 3, scopes: ALL },
  { key: 'shifts:manage', module: 'Scheduling', description: 'Create rosters, assign and swap shifts', phase: 3, scopes: ['team', 'department', 'entity', 'tenant'] },

  // Phase 4: recruitment
  { key: 'requisitions:read', module: 'Recruitment', description: 'View job requisitions', phase: 4, scopes: ALL },
  { key: 'requisitions:create', module: 'Recruitment', description: 'Raise job requisitions', phase: 4, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'requisitions:approve', module: 'Recruitment', description: 'Approve job requisitions and budgets', phase: 4, scopes: ['department', 'entity', 'tenant'] },
  { key: 'candidates:read', module: 'Recruitment', description: 'View candidates and applications', phase: 4, scopes: ALL },
  { key: 'candidates:manage', module: 'Recruitment', description: 'Manage candidates, move pipeline stages, communicate', phase: 4, scopes: ['own', 'department', 'entity', 'tenant'] },
  { key: 'interviews:feedback', module: 'Recruitment', description: 'Submit interview feedback and scorecards', phase: 4, scopes: ['own'] },
  { key: 'offers:manage', module: 'Recruitment', description: 'Draft and send offers', phase: 4, scopes: ['department', 'entity', 'tenant'] },
  { key: 'offers:approve', module: 'Recruitment', description: 'Approve offers', phase: 4, scopes: ['department', 'entity', 'tenant'], requiresMfa: true },
  { key: 'recruitment:configure', module: 'Recruitment', description: 'Configure pipeline stages, scorecards and the career site', phase: 4, scopes: ['tenant'] },

  // Phase 5: payroll and finance
  { key: 'payroll:read', module: 'Payroll', description: 'View payroll runs and reports', phase: 5, scopes: ['entity', 'tenant'], sensitive: true, requiresMfa: true },
  { key: 'payroll:run', module: 'Payroll', description: 'Prepare and compute payroll runs', phase: 5, scopes: ['entity', 'tenant'], sensitive: true, requiresMfa: true },
  { key: 'payroll:approve', module: 'Payroll', description: 'Approve and finalise payroll runs', phase: 5, scopes: ['entity', 'tenant'], sensitive: true, requiresMfa: true },
  { key: 'payroll:configure', module: 'Payroll', description: 'Configure salary components, structures and statutory settings', phase: 5, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'payslips:read', module: 'Payroll', description: 'View payslips', phase: 5, scopes: ALL, sensitive: true },
  { key: 'expenses:submit', module: 'Expenses', description: 'Submit expense claims', phase: 5, scopes: ['own'] },
  { key: 'expenses:approve', module: 'Expenses', description: 'Approve expense claims', phase: 5, scopes: ['team', 'department', 'entity', 'tenant'] },

  // Phase 6: talent and employee experience
  { key: 'performance:read', module: 'Performance', description: 'View goals and reviews', phase: 6, scopes: ALL },
  { key: 'performance:manage', module: 'Performance', description: 'Set goals for, write manager reviews of and request feedback on people in scope', phase: 6, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'performance:configure', module: 'Performance', description: 'Run review cycles, calibrate and release ratings', phase: 6, scopes: TENANT_ONLY },
  { key: 'learning:read', module: 'Learning', description: 'View courses and learning assignments', phase: 6, scopes: ALL },
  { key: 'learning:manage', module: 'Learning', description: 'Assign courses and track completion for people in scope', phase: 6, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'learning:configure', module: 'Learning', description: 'Manage the course catalogue and learning paths', phase: 6, scopes: TENANT_ONLY },
  { key: 'engagement:manage', module: 'Engagement', description: 'Run surveys, see anonymous results, manage company values and moderate recognition', phase: 6, scopes: TENANT_ONLY },
  { key: 'surveys:respond', module: 'Engagement', description: 'Answer anonymous surveys', phase: 6, scopes: ['own'] },
  { key: 'recognition:give', module: 'Engagement', description: 'Recognise colleagues on the recognition wall', phase: 6, scopes: ['own'] },

  // Phase 7: employee experience
  { key: 'helpdesk:use', module: 'Helpdesk', description: 'Raise HR helpdesk cases and read help articles', phase: 7, scopes: ['own'] },
  { key: 'helpdesk:manage', module: 'Helpdesk', description: 'Handle HR helpdesk cases for people in scope', phase: 7, scopes: ['entity', 'tenant'] },
  { key: 'helpdesk:configure', module: 'Helpdesk', description: 'Manage helpdesk categories, handlers, response targets and help articles', phase: 7, scopes: TENANT_ONLY },
  { key: 'announcements:read', module: 'Announcements', description: 'Read announcements addressed to you', phase: 7, scopes: ['own'] },
  { key: 'announcements:manage', module: 'Announcements', description: 'Publish announcements and see who has read them', phase: 7, scopes: TENANT_ONLY },

  // Phase 8-9: intelligence, automation, integrations
  { key: 'reports:read', module: 'Analytics', description: 'View workforce analytics and reports', phase: 8, scopes: ALL },
  { key: 'insights:attrition', module: 'Analytics', description: 'See attrition risk scores, and the factors behind them, for people in scope (never shown to managers by default)', phase: 8, scopes: ['entity', 'tenant'], sensitive: true },
  { key: 'automation:manage', module: 'Automation', description: 'Build, test and activate workflows', phase: 8, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'ai:use', module: 'AI', description: 'Use SampCrew AI assistants (always limited to the user\'s own permissions)', phase: 8, scopes: ['own'] },
  { key: 'ai:configure', module: 'AI', description: 'Configure AI providers, features and limits', phase: 8, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'integrations:manage', module: 'Integrations', description: 'Connect and disconnect integrations', phase: 9, scopes: TENANT_ONLY, requiresMfa: true },

  // Phase 10: enterprise
  { key: 'security:manage', module: 'Administration', description: 'Set up single sign-on and user provisioning (SCIM)', phase: 10, scopes: TENANT_ONLY, requiresMfa: true },
  { key: 'privacy:manage', module: 'Administration', description: 'Handle privacy requests: export a person\'s data and erase it', phase: 10, scopes: TENANT_ONLY, requiresMfa: true, sensitive: true },

  // Design refresh: staffing bids and the Workforce Universe
  { key: 'bids:read', module: 'Staffing bids', description: 'View staffing bids, their pricing and margins, and clients', phase: 11, scopes: ['own', 'entity', 'tenant'] },
  { key: 'bids:manage', module: 'Staffing bids', description: 'Create and price staffing bids, manage clients and templates, send approved proposals', phase: 11, scopes: ['own', 'entity', 'tenant'] },
  { key: 'bids:approve', module: 'Staffing bids', description: 'Approve staffing bids and their margins before they go to the client', phase: 11, scopes: ['entity', 'tenant'] },

  // Phase 27: HR Workspace Admin, background verification, assets, custom fields
  { key: 'modules:manage', module: 'Administration', description: 'Switch modules off (or back on) for the workspace, within what the plan includes', phase: 27, scopes: TENANT_ONLY, requiresMfa: true, action: 'manage' },
  { key: 'fields:manage', module: 'Administration', description: 'Add, change, reorder and archive custom fields on employee, asset, verification and other forms', phase: 27, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'bgv:view', module: 'Background verification', description: 'View background verification cases, checks, findings and reports', phase: 27, scopes: ['department', 'entity', 'tenant'], sensitive: true, action: 'view' },
  { key: 'bgv:create', module: 'Background verification', description: 'Start background verification for an employee, internally or with an agency', phase: 27, scopes: ['department', 'entity', 'tenant'], action: 'create' },
  { key: 'bgv:edit', module: 'Background verification', description: 'Work on checks: record findings and remarks, upload documents, share them with the agency', phase: 27, scopes: ['department', 'entity', 'tenant'], sensitive: true, action: 'edit' },
  { key: 'bgv:delete', module: 'Background verification', description: 'Cancel a verification case or remove a file from it (kept in the history)', phase: 27, scopes: ['entity', 'tenant'], action: 'delete' },
  { key: 'bgv:approve', module: 'Background verification', description: 'Set the final verification result: verified, failed or on hold', phase: 27, scopes: ['department', 'entity', 'tenant'], action: 'approve' },
  { key: 'bgv:export', module: 'Background verification', description: 'Export verification cases to Excel', phase: 27, scopes: ['entity', 'tenant'], sensitive: true, action: 'export' },
  { key: 'bgv:manage', module: 'Background verification', description: 'Add and manage external verification agencies', phase: 27, scopes: TENANT_ONLY, action: 'manage' },
  { key: 'assets:view', module: 'Assets', description: 'View company assets and who holds them (own scope: the assets you hold)', phase: 27, scopes: ALL, action: 'view' },
  { key: 'assets:create', module: 'Assets', description: 'Register assets and assign them to employees', phase: 27, scopes: ['department', 'entity', 'tenant'], action: 'create' },
  { key: 'assets:edit', module: 'Assets', description: 'Change asset details, take returns, record maintenance', phase: 27, scopes: ['department', 'entity', 'tenant'], action: 'edit' },
  { key: 'assets:delete', module: 'Assets', description: 'Delete assets that were never assigned, or retire them', phase: 27, scopes: ['entity', 'tenant'], action: 'delete' },
  { key: 'assets:approve', module: 'Assets', description: 'Write assets off as lost or damaged', phase: 27, scopes: ['entity', 'tenant'], action: 'approve' },
  { key: 'assets:export', module: 'Assets', description: 'Download asset reports in Excel and PDF', phase: 27, scopes: ['department', 'entity', 'tenant'], action: 'export' },
  { key: 'assets:manage', module: 'Assets', description: 'Manage asset categories', phase: 27, scopes: TENANT_ONLY, action: 'manage' },
  // Phase 28: employee workspace (HR Tasks, Manager Tasks, profile changes)
  { key: 'tasks:assign', module: 'People', description: 'Assign Manager Tasks to people in scope and review their progress', phase: 28, scopes: ['team', 'department', 'entity', 'tenant'] },
  { key: 'tasks:hr', module: 'People', description: 'Assign HR Tasks (documents, forms, acknowledgements) and verify the documents people upload', phase: 28, scopes: ['department', 'entity', 'tenant'] },
  { key: 'profiles:review', module: 'People', description: 'Review the profile changes employees submit: compare, approve, reject or ask for more', phase: 28, scopes: ['department', 'entity', 'tenant'] },
  // Phase 30: data import and master data
  { key: 'employees:export', module: 'People', description: 'Download the employee list as CSV or Excel', phase: 30, scopes: ['team', 'department', 'entity', 'tenant'], action: 'export' },
  { key: 'imports:read', module: 'Data import', description: 'See the data imports of the workspace (or of your HR Workspaces) and download their reports', phase: 30, scopes: TENANT_ONLY, action: 'view' },
  { key: 'imports:run', module: 'Data import', description: 'Import employees, candidates, clients and other records from Excel or CSV', phase: 30, scopes: TENANT_ONLY, action: 'create' },
  { key: 'masterdata:manage', module: 'Organization', description: 'Add, rename, categorise and disable master data: industries, job titles, job roles, skills, education and other dropdown values', phase: 30, scopes: TENANT_ONLY, action: 'manage' },
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map((p) => p.key);

const BY_KEY = new Map<string, PermissionDefinition>(PERMISSIONS.map((p) => [p.key, p]));

export function getPermission(key: string): PermissionDefinition | undefined {
  return BY_KEY.get(key);
}

export function isPermissionKey(key: string): key is PermissionKey {
  return BY_KEY.has(key);
}
