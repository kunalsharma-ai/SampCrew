/**
 * Feature entitlements. A plan includes a set of features (boolean) and limits (numeric).
 * The API gates routes with @RequireFeature(); the UIs use the same keys to shape navigation.
 */

export interface FeatureDefinition {
  key: string;
  name: string;
  module: string;
  kind: 'boolean' | 'limit';
  /** Phase in which the gated functionality ships. */
  phase: number;
  unit?: string;
  /** Foundation every workspace needs (employee records). It cannot be switched off. */
  core?: boolean;
  /**
   * A commercial entitlement SAMPLEDGE can sell and record on a plan before the in-app function ships
   * (for example, an SLA). Shown as "planned" in the Console and in plan comparisons.
   */
  planned?: boolean;
}

export const FEATURES = [
  { key: 'core_hr', name: 'Core HR and employee records', module: 'People', kind: 'boolean', phase: 2, core: true },
  { key: 'leave', name: 'Leave management', module: 'Leave', kind: 'boolean', phase: 2 },
  { key: 'self_service', name: 'Employee and manager self-service', module: 'People', kind: 'boolean', phase: 2 },
  { key: 'documents', name: 'Documents and e-signatures', module: 'Documents', kind: 'boolean', phase: 2 },
  { key: 'onboarding', name: 'Onboarding checklists for new joiners', module: 'People', kind: 'boolean', phase: 2 },
  { key: 'attendance_basic', name: 'Web and mobile attendance', module: 'Attendance', kind: 'boolean', phase: 3 },
  { key: 'attendance_advanced', name: 'Geofencing, kiosks, biometric devices', module: 'Attendance', kind: 'boolean', phase: 3 },
  { key: 'shift_scheduling', name: 'Shift and roster management', module: 'Scheduling', kind: 'boolean', phase: 3 },
  { key: 'recruitment', name: 'Recruitment CRM and ATS', module: 'Recruitment', kind: 'boolean', phase: 4 },
  { key: 'payroll', name: 'Payroll', module: 'Payroll', kind: 'boolean', phase: 5 },
  { key: 'expenses', name: 'Expenses and reimbursements', module: 'Expenses', kind: 'boolean', phase: 5 },
  { key: 'performance', name: 'Goals, performance reviews and feedback', module: 'Performance', kind: 'boolean', phase: 6 },
  { key: 'learning', name: 'Learning, courses and learning paths', module: 'Learning', kind: 'boolean', phase: 6 },
  { key: 'engagement', name: 'Recognition wall, company values and surveys', module: 'Engagement', kind: 'boolean', phase: 6 },
  { key: 'helpdesk', name: 'HR helpdesk (Ask HR) and help articles', module: 'Helpdesk', kind: 'boolean', phase: 7 },
  { key: 'announcements', name: 'Announcements with read receipts', module: 'Announcements', kind: 'boolean', phase: 7 },
  { key: 'background_verification', name: 'Background verification, internal and with agencies', module: 'Background verification', kind: 'boolean', phase: 27 },
  { key: 'asset_management', name: 'Asset inventory, allocation and acknowledgement', module: 'Assets', kind: 'boolean', phase: 27 },
  { key: 'email_signatures', name: 'Email signatures, Outlook sync and festival wishes', module: 'Communication', kind: 'boolean', phase: 18 },
  { key: 'email_studio', name: 'Email Studio: branded email templates, automation rules and delivery reports', module: 'Communication', kind: 'boolean', phase: 31 },
  { key: 'automation', name: 'Workflow Automation Studio', module: 'Automation', kind: 'boolean', phase: 8 },
  { key: 'ai_copilot', name: 'SampCrew AI Copilots', module: 'AI', kind: 'boolean', phase: 8 },
  { key: 'workforce_analytics', name: 'Workforce analytics and Ask Anything', module: 'Analytics', kind: 'boolean', phase: 8 },
  { key: 'crew_iq', name: 'SampCrew IQ in-app assistant', module: 'AI', kind: 'boolean', phase: 11 },
  { key: 'workforce_universe', name: 'Workforce Universe, skills and scenario planning', module: 'Analytics', kind: 'boolean', phase: 11 },
  { key: 'staffing_bids', name: 'Staffing bids, clients, rate cards and proposals', module: 'Staffing bids', kind: 'boolean', phase: 11 },
  { key: 'data_import', name: 'Data import from Excel and CSV (employees, candidates, clients and more)', module: 'Data import', kind: 'boolean', phase: 30 },
  { key: 'integrations_advanced', name: 'Advanced integrations and webhooks', module: 'Integrations', kind: 'boolean', phase: 9 },
  { key: 'global_payroll', name: 'Global payroll provider integrations', module: 'Payroll', kind: 'boolean', phase: 9, planned: true },
  { key: 'multi_entity', name: 'Multiple legal entities and countries', module: 'Organization', kind: 'boolean', phase: 1 },
  { key: 'custom_roles', name: 'Custom roles', module: 'Administration', kind: 'boolean', phase: 1 },
  { key: 'audit_export', name: 'Audit log export', module: 'Administration', kind: 'boolean', phase: 1 },
  { key: 'sso', name: 'Single sign-on (OpenID Connect) and user provisioning (SCIM)', module: 'Security', kind: 'boolean', phase: 10 },
  { key: 'enterprise_support', name: 'Enterprise support and SLA', module: 'Support', kind: 'boolean', phase: 1, planned: true },
  { key: 'max_employees', name: 'Employees included', module: 'Billing', kind: 'limit', phase: 1, unit: 'employees' },
  { key: 'max_legal_entities', name: 'Legal entities', module: 'Organization', kind: 'limit', phase: 1, unit: 'entities' },
  { key: 'max_hr_workspaces', name: 'HR Workspaces', module: 'Organization', kind: 'limit', phase: 29, unit: 'HR Workspaces' },
  { key: 'max_employee_workspaces', name: 'Employee Workspaces (sign-in accounts)', module: 'Organization', kind: 'limit', phase: 30, unit: 'Employee Workspaces' },
  { key: 'ai_credits_monthly', name: 'AI credits per month', module: 'AI', kind: 'limit', phase: 8, unit: 'credits' },
  { key: 'storage_gb', name: 'Document storage', module: 'Documents', kind: 'limit', phase: 2, unit: 'GB' },
] as const satisfies readonly FeatureDefinition[];

export type FeatureKey = (typeof FEATURES)[number]['key'];
export type BooleanFeatureKey = Extract<(typeof FEATURES)[number], { kind: 'boolean' }>['key'];
export type LimitFeatureKey = Extract<(typeof FEATURES)[number], { kind: 'limit' }>['key'];

/** -1 means unlimited. */
export const UNLIMITED = -1;

/** Plan keys: the four launch plans and any plan SAMPLEDGE creates in the Console. */
export const PLAN_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;

export interface PlanTemplate {
  key: 'starter' | 'professional' | 'business' | 'enterprise';
  name: string;
  tagline: string;
  sortOrder: number;
  /** List prices per employee per month. Configurable in the Super Admin Console; these are launch defaults, not final commercial pricing. */
  prices: { currency: 'USD' | 'INR'; monthly: string; annualPerMonth: string }[];
  minimumSeats: number;
  quoteOnly: boolean;
  features: BooleanFeatureKey[];
  limits: Record<LimitFeatureKey, number>;
}

const STARTER: BooleanFeatureKey[] = ['core_hr', 'leave', 'self_service', 'documents', 'onboarding', 'attendance_basic', 'helpdesk', 'announcements', 'email_signatures', 'email_studio', 'crew_iq', 'workforce_universe', 'background_verification', 'asset_management', 'data_import'];
const PROFESSIONAL: BooleanFeatureKey[] = [...STARTER, 'recruitment', 'staffing_bids', 'attendance_advanced', 'shift_scheduling', 'automation', 'custom_roles'];
const BUSINESS: BooleanFeatureKey[] = [...PROFESSIONAL, 'payroll', 'expenses', 'performance', 'learning', 'engagement', 'ai_copilot', 'workforce_analytics', 'integrations_advanced', 'multi_entity', 'audit_export'];
const ENTERPRISE: BooleanFeatureKey[] = [...BUSINESS, 'global_payroll', 'sso', 'enterprise_support'];

export const PLAN_TEMPLATES: readonly PlanTemplate[] = [
  {
    key: 'starter', name: 'Starter', tagline: 'Core HR, employee records, basic attendance and leave', sortOrder: 1,
    prices: [{ currency: 'USD', monthly: '4.00', annualPerMonth: '3.20' }, { currency: 'INR', monthly: '149.00', annualPerMonth: '119.00' }],
    minimumSeats: 5, quoteOnly: false, features: STARTER,
    limits: { max_employees: 100, max_legal_entities: 1, max_hr_workspaces: 2, max_employee_workspaces: 100, ai_credits_monthly: 0, storage_gb: 10 },
  },
  {
    key: 'professional', name: 'Professional', tagline: 'Recruitment, advanced attendance, shifts and automation', sortOrder: 2,
    prices: [{ currency: 'USD', monthly: '8.00', annualPerMonth: '6.40' }, { currency: 'INR', monthly: '299.00', annualPerMonth: '239.00' }],
    minimumSeats: 10, quoteOnly: false, features: PROFESSIONAL,
    limits: { max_employees: 1000, max_legal_entities: 1, max_hr_workspaces: 10, max_employee_workspaces: 1000, ai_credits_monthly: 500, storage_gb: 50 },
  },
  {
    key: 'business', name: 'Business', tagline: 'Payroll, AI Copilot, analytics and advanced integrations', sortOrder: 3,
    prices: [{ currency: 'USD', monthly: '14.00', annualPerMonth: '11.20' }, { currency: 'INR', monthly: '499.00', annualPerMonth: '399.00' }],
    minimumSeats: 25, quoteOnly: false, features: BUSINESS,
    limits: { max_employees: 5000, max_legal_entities: 10, max_hr_workspaces: 50, max_employee_workspaces: 5000, ai_credits_monthly: 5000, storage_gb: 250 },
  },
  {
    key: 'enterprise', name: 'Enterprise', tagline: 'Global payroll, SSO, multi-country, custom workflows and enterprise support', sortOrder: 4,
    prices: [], minimumSeats: 250, quoteOnly: true, features: ENTERPRISE,
    limits: { max_employees: UNLIMITED, max_legal_entities: UNLIMITED, max_hr_workspaces: UNLIMITED, max_employee_workspaces: UNLIMITED, ai_credits_monthly: 50000, storage_gb: 2000 },
  },
];

/**
 * Which module switch a permission belongs to: when the module is off for a workspace (or for one member),
 * the permission has no effect there, so the Console shows it under that module. Permissions with no entry
 * (administration, organization, billing) belong to the always-on foundation.
 */
export const PERMISSION_MODULE_FEATURE: Record<string, BooleanFeatureKey> = {
  People: 'core_hr',
  Documents: 'documents',
  Leave: 'leave',
  Attendance: 'attendance_basic',
  Scheduling: 'shift_scheduling',
  Recruitment: 'recruitment',
  Payroll: 'payroll',
  Expenses: 'expenses',
  Performance: 'performance',
  Learning: 'learning',
  Engagement: 'engagement',
  Helpdesk: 'helpdesk',
  Announcements: 'announcements',
  Analytics: 'workforce_analytics',
  Automation: 'automation',
  AI: 'ai_copilot',
  Integrations: 'integrations_advanced',
  'Staffing bids': 'staffing_bids',
  'Background verification': 'background_verification',
  Assets: 'asset_management',
  'Data import': 'data_import',
};

/**
 * Modules for administrators only: never switched on for the Employee Workspace level, at any level, whatever a
 * screen sends. Employee Workspace has no import rights at all (the permissions are not in its level either).
 */
export const ADMIN_ONLY_FEATURES: ReadonlySet<string> = new Set(['data_import']);

/**
 * Issue #190 (21 December 2026): company news reaches every Employee Workspace person. An employee placed in an HR
 * Workspace gets only the modules that HR Workspace holds, but reading announcements is not one of them: the sender
 * picks the audience, and the HR Workspace's modules decide only whether it may publish (announcements.manage). These
 * pages (and their module, so the page has a module to live in) stay for Employee Workspace people whatever their HR
 * Workspace holds. The plan, the Console, Feature management for the Employee Workspace level, the sections, the
 * Workspace Permissions switch and what the HR Workspace switched off for its employees still apply.
 */
export const COMPANY_WIDE_EMPLOYEE_PAGES: ReadonlySet<string> = new Set(['announcements.read']);
/** The modules of COMPANY_WIDE_EMPLOYEE_PAGES. */
export const COMPANY_WIDE_EMPLOYEE_MODULES: ReadonlySet<string> = new Set([...COMPANY_WIDE_EMPLOYEE_PAGES].map((k) => k.split('.')[0]!));
/** Whether an Employee Workspace person keeps this key (module or page) whatever their HR Workspace holds. */
export const companyWideForEmployees = (key: string) => COMPANY_WIDE_EMPLOYEE_PAGES.has(key) || COMPANY_WIDE_EMPLOYEE_MODULES.has(key);

export const BOOLEAN_FEATURES = FEATURES.filter((f) => f.kind === 'boolean') as readonly Extract<(typeof FEATURES)[number], { kind: 'boolean' }>[];

export function isCoreFeature(key: string): boolean {
  return FEATURES.some((f) => f.key === key && 'core' in f && f.core === true);
}

export const LIMIT_FEATURES = FEATURES.filter((f) => f.kind === 'limit') as readonly Extract<(typeof FEATURES)[number], { kind: 'limit' }>[];
export const LIMIT_KEYS = LIMIT_FEATURES.map((f) => f.key) as LimitFeatureKey[];

export function isPlannedFeature(key: string): boolean {
  return FEATURES.some((f) => f.key === key && 'planned' in f && f.planned === true);
}

