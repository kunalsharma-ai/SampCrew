import { z } from 'zod';

/**
 * Central access sync: every change to what people may use, at any level, and how it reached the levels below.
 *
 * Console Admin > Super Workspace > HR Workspace > Employee Workspace. A change is written together with a sync record;
 * the record is then delivered: the HR Workspaces and people it reaches are worked out, their open screens reload at
 * once (web: live stream; phone: access version check), the workspace's access version goes up and the audit log
 * names the workspaces reached. A delivery that fails is retried with back-off and shows as failed after the last try.
 */
export const ACCESS_SYNC_STATUSES = ['pending', 'delivered', 'retrying', 'failed'] as const;
export type AccessSyncStatus = (typeof ACCESS_SYNC_STATUSES)[number];
export const ACCESS_SYNC_LEVELS = ['console', 'super', 'hr', 'employee', 'system'] as const;
export type AccessSyncLevel = (typeof ACCESS_SYNC_LEVELS)[number];
export type AccessSyncScope = 'company' | 'hr_workspaces' | 'members';

/** Who made a change, in level names (never personal designations). */
export const ACCESS_SYNC_LEVEL_LABEL: Record<AccessSyncLevel, string> = {
  console: 'Console Admin',
  super: 'Super Workspace',
  hr: 'HR Workspace',
  employee: 'Employee Workspace',
  system: 'SampCrew (automatic)',
};

/** How many times a delivery is tried before it shows as failed. */
export const ACCESS_SYNC_MAX_ATTEMPTS = 6;

/** Plain-language names of the settings a change wrote. */
export const ACCESS_SYNC_AREA_LABEL: Record<string, string> = {
  hr_policy_versions: 'HR policies (published versions)',
  subscriptions: 'Plan and Console switches',
  subscription_addons: 'Add-ons',
  tenant_access_controls: 'Console access controls',
  member_feature_access: 'Console per-person access',
  workspace_modules: 'Features by level',
  hr_workspaces: 'HR Workspace features',
  level_permissions: 'Workspace Permissions',
  member_module_assignments: 'Employee sections and features',
  role_assignments: 'Access levels',
  role_permissions: 'Access level permissions',
  form_settings: 'Forms and fields',
  custom_fields: 'Custom fields',
  request_settings: 'Request types',
  notification_policies: 'Notification rules',
  mobile_app_config_versions: 'Phone app setup',
  leave_types: 'Leave types',
  platform_feature_states: 'Feature management (whole platform)',
  plans: 'Plans',
  plan_features: 'Plan modules and limits',
  addons: 'Add-on catalogue',
  features: 'Feature catalogue',
};

export function accessSyncAreas(tables: readonly string[]): string[] {
  return [...new Set(tables.map((t) => ACCESS_SYNC_AREA_LABEL[t] ?? t.replace(/_/g, ' ')))];
}

export const accessSyncQuery = z.object({
  status: z.enum(ACCESS_SYNC_STATUSES).optional(),
  tenantId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).strict();
export type AccessSyncQuery = z.infer<typeof accessSyncQuery>;

export interface AccessSyncEventView {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  createdAt: string;
  level: AccessSyncLevel;
  levelLabel: string;
  /** Who: the person's name, or "Console Admin"/"SampCrew (automatic)". */
  actorLabel: string | null;
  /** What changed: areas of settings, and the audit actions recorded with it. */
  areas: string[];
  actions: string[];
  scope: AccessSyncScope;
  /** Which workspaces it reached. */
  affected: { hrWorkspaces: { id: string; name: string }[]; central: boolean; people: number; companies?: number };
  status: AccessSyncStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  deliveredAt: string | null;
  version: number | null;
}

export interface AccessSyncList {
  items: AccessSyncEventView[];
  counts: Record<AccessSyncStatus, number>;
  /** The workspace's current access version (null on the Console list across companies). */
  version: number | null;
}

/** What one person may use right now, worked out by the one resolver every check uses. */
export interface EffectiveAccessView {
  version: number;
  level: 'super' | 'hr' | 'employee';
  features: string[];
  /** Why each switched-off feature is off (plan, Console, Super Workspace, HR Workspace, person, app). */
  blocked: Record<string, string>;
  limits: Record<string, number>;
}
