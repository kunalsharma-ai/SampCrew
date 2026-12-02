import { Injectable } from '@nestjs/common';
import {
  BOOLEAN_FEATURES, effectiveSections, EMPLOYEE_FORM_FIELDS, EMPLOYEE_SECTIONS, employeeDefaults, isCoreFeature, isFeaturePart,
  BASIC_SECTION_KEYS, CENTRAL_GROUP, EMPLOYEE_SELF_GRANTS, levelGrantScope, partsOffFor, SCOPE_RANK, workspaceFieldRules, workspacePermissionItems, workspacePermissionOn, workspacePermissionsOff,
  type AccessMapFeature, type AccessMapQuery, type Scope, type WorkspaceAccessMap,
  type EmployeeDefaultsInput, type EmployeeDefaultsView, type EmployeeSection, type EmployeeWorkspaceDetail, type EmployeeWorkspaceRow, type FeatureBadge,
  type FieldRuleRow, type FieldRulesInput, type FieldRulesView, type FieldState, type HrWorkspaceCard, type HrWorkspaceControlDetail, type LoginInfo,
  type PersonSectionsInput, type PersonSectionState, type SectionChange, type WorkspaceChangeRow, type WorkspaceControlOverview,
  type WorkspaceMenuInput, type WorkspaceMenuView, workspaceMenuOf,
} from '@crew/contracts';
import { AuditService, type AuditInput } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { levelFeatures, loadEntitlements } from '../../platform/entitlements/entitlements.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { isSuperWorkspace } from '../communication/identity';
import { companyFieldStates, employeeFormOf, EmployeeFormService, FIELD_RULES_ALL, fieldRulesKey, ownFieldRulesOf } from '../employees/employee-form';
import { fieldById, memberNames } from '../employees/employee-view';
import { HierarchyService } from '../hierarchy/hierarchy.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
type Level = 'super' | 'hr' | 'employee';

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const CORE = new Set(BOOLEAN_FEATURES.filter((f) => isCoreFeature(f.key)).map((f) => f.key as string));
const MODULE_NAME = new Map(BOOLEAN_FEATURES.map((f) => [f.key as string, { name: f.name, group: f.module }]));
const SECTIONS = EMPLOYEE_SECTIONS as readonly EmployeeSection[];
const nameOf = (e: Doc) => `${e.preferred_name ?? e.first_name ?? ''} ${e.last_name ?? ''}`.trim();

/**
 * Workspaces (30 November 2026, Kunal's spec): the Super Workspace's one place to see and change what every HR
 * Workspace and every Employee Workspace gets.
 *
 * - HR Workspaces get modules (hr_workspaces.features, changed through HierarchyService so every existing rule, the
 *   version check and the history stay as they are).
 * - Employee Workspaces get the company's predefined set of sections (workspace_modules.employee_default_sections)
 *   plus what the Super Workspace added for one person, minus what it removed (member_module_assignments
 *   added_sections / removed_sections). The pages of a section that is off are taken out of the person's
 *   entitlements (applyHierarchy), so the API refuses them.
 * - Field rules: the Add Employee form's fields hidden, required or locked for every HR Workspace or one of them.
 *
 * Only the Super Workspace reads or changes anything here; every change is versioned in config_versions (who and when,
 * shown on each badge) and audited. HR Workspaces cannot give an employee anything beyond the predefined set.
 */
@Injectable()
export class WorkspaceControlService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly hierarchy: HierarchyService,
    private readonly employeeForm: EmployeeFormService,
    private readonly resets: PasswordResetService,
  ) {}

  // Access -------------------------------------------------------------------------------------------------------------

  private async requireSuper(tx: TenantTx, attempt?: Omit<AuditInput, 'action'>) {
    const me = requestContext.tenantActor().membershipId;
    if (await isSuperWorkspace(tx, me)) return me;
    if (attempt) await this.db.tenant((t) => this.audit.record(t, { ...attempt, action: 'delegation.denied' })).catch(() => undefined);
    throw Errors.forbidden('Only the Super Workspace manages Workspaces. HR Workspaces give their employees only the Employee Workspace basics.');
  }

  // Shared lookups ------------------------------------------------------------------------------------------------------

  /** The access level of each membership (the highest one it holds). */
  private async levels(tx: TenantTx, membershipIds: string[]): Promise<Map<string, Level>> {
    const out = new Map<string, Level>();
    if (!membershipIds.length) return out;
    const roles = new Map((await tx.collection('roles').find({ is_system: true, key: { $in: ['super_workspace', 'hr_workspace', 'employee_workspace'] } }, { projection: { key: 1 } })).map((r) => [r.id as string, r.key as string]));
    const rows = await tx.collection('role_assignments').find({ membership_id: { $in: membershipIds }, role_id: { $in: [...roles.keys()] } }, { projection: { membership_id: 1, role_id: 1 } });
    const rank: Record<Level, number> = { super: 3, hr: 2, employee: 1 };
    for (const id of membershipIds) out.set(id, 'employee');
    for (const r of rows) {
      const key = roles.get(r.role_id);
      const lvl: Level = key === 'super_workspace' ? 'super' : key === 'hr_workspace' ? 'hr' : 'employee';
      if (rank[lvl] > rank[out.get(r.membership_id)!]) out.set(r.membership_id, lvl);
    }
    return out;
  }

  /** Login details (never a password: passwords are stored as one-way hashes and cannot be shown). */
  private async logins(tx: TenantTx, membershipIds: string[]): Promise<Map<string, LoginInfo>> {
    const out = new Map<string, LoginInfo>();
    if (!membershipIds.length) return out;
    const ms = await tx.collection('memberships').find({ id: { $in: membershipIds } }, { projection: { user_id: 1, status: 1, created_at: 1 } });
    const users = new Map((await (await tx.users()).find({ id: { $in: ms.map((m) => m.user_id) } }, { projection: { email: 1, last_login_at: 1, mfa_enabled: 1 } })).map((u) => [u.id as string, u]));
    for (const m of ms) {
      const u = users.get(m.user_id) ?? {};
      out.set(m.id as string, { email: (u.email as string | undefined) ?? null, status: (m.status as LoginInfo['status']) ?? 'active', lastLoginAt: iso(u.last_login_at), mfaEnabled: Boolean(u.mfa_enabled), createdAt: iso(m.created_at) });
    }
    return out;
  }

  private async companyDefaults(tx: TenantTx) {
    const row = await tx.collection('workspace_modules').findOne({ key: 'workspace' });
    const stored = (row?.employee_default_sections ?? null) as string[] | null;
    return { sections: employeeDefaults(stored), customised: stored !== null, row };
  }

  private async companyFeatures(tx: TenantTx) {
    const e = await loadEntitlements(tx);
    return e.features;
  }

  private async names(tx: TenantTx, ids: (string | null | undefined)[]) {
    return memberNames(tx, [...new Set(ids.filter(Boolean))]);
  }

  // Permission centre ----------------------------------------------------------------------------------------------------

  /**
   * What a person of one workspace gets (2 December 2026): the features after every level above (the same chain each
   * request uses), the permissions of the access level less the Workspace Permissions switches, the predefined
   * sections and the menu settings. The Web Portal builds that person's menu from it with the real menu functions.
   *  - hr: an HR Workspace admin of `hrWorkspaceId` (or a company-wide HR person for "central"), in the HR Workspace view;
   *  - employee: an employee of `hrWorkspaceId` (or of no HR Workspace for "central") with the predefined sections, which
   *    is also every HR Workspace person's My Day.
   */
  accessMap(q: AccessMapQuery): Promise<WorkspaceAccessMap> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const spaceId = q.hrWorkspaceId === CENTRAL_GROUP ? null : q.hrWorkspaceId;
      const space = spaceId ? await tx.collection('hr_workspaces').findOne({ id: spaceId, status: { $ne: 'archived' } }, { projection: { name: 1, features: 1 } }) : null;
      if (spaceId && !space) throw Errors.notFound('HR Workspace');
      const company = await loadEntitlements(tx);
      const features = await levelFeatures(tx, q.level, spaceId);
      const defaults = await this.companyDefaults(tx);
      if (q.level === 'employee') for (const k of partsOffFor(defaults.sections)) features.delete(k);

      // Permissions: the level's grants (as the access level role holds them), limited like an HR Workspace admin's.
      const roleKey = q.level === 'hr' ? 'hr_workspace' : 'employee_workspace';
      const role = await tx.collection('roles').findOne({ is_system: true, key: roleKey }, { projection: { _id: 1 } });
      const rows = role ? await tx.collection('role_permissions').find({ role_id: role.id }, { projection: { permission: 1, scope: 1 } }) : [];
      const controls = await tx.collection('tenant_access_controls').findOne({}, { projection: { disabled_permissions: 1 } });
      const disabled = new Set<string>((controls?.disabled_permissions ?? []) as string[]);
      const subjectType = q.level === 'hr' ? 'hr_workspace' : 'employee_workspace';
      const subjectId = q.level === 'hr' ? q.hrWorkspaceId : 'all';
      const saved = await tx.collection('level_permissions').findOne({ subject_type: subjectType, subject_id: subjectId });
      const switches = (saved?.permissions ?? null) as Record<string, unknown> | null;
      const off = workspacePermissionsOff(q.level, [switches]).permissions;
      const permissions: Record<string, Scope> = {};
      const put = (p: string, scope: Scope) => {
        if (disabled.has(p) || off.has(p)) return;
        if (!permissions[p] || SCOPE_RANK[scope] > SCOPE_RANK[permissions[p]!]) permissions[p] = scope;
      };
      for (const r of rows) {
        const own = q.level === 'employee' ? (EMPLOYEE_SELF_GRANTS as Record<string, Scope | undefined>)[r.permission as string] : undefined;
        // Employee Workspace: someone nobody reports to (the common case) holds their own records only.
        if (q.level === 'employee') { if (own) put(r.permission as string, own); continue; }
        const scope = levelGrantScope(r.permission as string, r.scope as Scope, spaceId ? { hrWorkspaceIds: [spaceId] } : null);
        if (scope) put(r.permission as string, scope);
      }
      const items = workspacePermissionItems(q.level).filter((i) => !i.locked);
      const who = saved?.updated_by_membership_id ? (await this.names(tx, [saved.updated_by_membership_id])).get(saved.updated_by_membership_id) ?? null : null;

      // Every module: given here, not given yet (the company has it), or not in the plan (nobody below can have it).
      const modules: AccessMapFeature[] = BOOLEAN_FEATURES.filter((f) => !CORE.has(f.key) && !isFeaturePart(f.key) && !('planned' in f && f.planned)).map((f) => ({
        key: f.key as string, name: f.name, group: f.module,
        state: features.has(f.key) ? 'given' : company.features.has(f.key) ? 'not_given' : 'not_in_plan',
      }));

      // Sync: the latest change that reached this workspace, and what is still on its way.
      const reach = spaceId ? { $or: [{ scope: 'company' }, { hr_workspace_ids: spaceId }, { 'affected.hrWorkspaces.id': spaceId }] } : {};
      const last = await tx.collection('access_sync_events').findOne(reach, { sort: { created_at: -1 }, projection: { created_at: 1, delivered_at: 1 } });
      const lastDelivered = await tx.collection('access_sync_events').findOne({ ...reach, status: 'delivered' }, { sort: { delivered_at: -1 }, projection: { delivered_at: 1 } });
      const waiting = await tx.collection('access_sync_events').count({ ...reach, status: { $in: ['pending', 'retrying'] } });
      const failed = await tx.collection('access_sync_events').count({ ...reach, status: 'failed', created_at: { $gte: new Date(Date.now() - 7 * 86_400_000) } });
      const version = ((await tx.collection('access_versions').findOne({}))?.version as number | undefined) ?? 0;
      return {
        level: q.level,
        hrWorkspaceId: q.hrWorkspaceId,
        name: space ? (space.name as string) : q.level === 'hr' ? 'Company HR team (central)' : 'Employees of no HR Workspace',
        features: [...features].sort(),
        permissions,
        sections: q.level === 'employee' ? defaults.sections : [],
        menu: workspaceMenuOf(defaults.row),
        candidateCrm: q.level === 'hr' && (await tx.collection('candidate_crm_access').exists({ key: q.hrWorkspaceId, enabled: true })),
        careerEnquiry: q.level === 'hr' && !(await tx.collection('career_access').exists({ key: q.hrWorkspaceId, enabled: false })),
        modules,
        switches: { on: items.filter((i) => workspacePermissionOn(i, switches)).length, total: items.length, updatedAt: iso(saved?.updated_at), updatedBy: who },
        sync: { version, lastChangeAt: iso(last?.created_at), lastDeliveredAt: iso(lastDelivered?.delivered_at), waiting, failed },
      };
    });
  }

  // Overview -----------------------------------------------------------------------------------------------------------

  overview(): Promise<WorkspaceControlOverview> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const tenant = await tx.collection('tenants').findOne({});
      const spaces = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { projection: { status: 1, features: 1 } });
      const employees = await tx.collection('employees').find({ status: { $ne: 'exited' } }, { projection: { membership_id: 1, status: 1 } });
      const levels = await this.levels(tx, employees.map((e) => e.membership_id).filter(Boolean));
      const staff = employees.filter((e) => !e.membership_id || levels.get(e.membership_id) === 'employee');
      const logins = await this.logins(tx, staff.map((e) => e.membership_id).filter(Boolean));
      const features = await this.companyFeatures(tx);
      const modules = [...features].filter((k) => !isFeaturePart(k) && !CORE.has(k));
      const assigned = new Set(spaces.flatMap((w) => (w.features ?? []) as string[]).filter((k) => modules.includes(k)));
      const overrides = await tx.collection('member_module_assignments').find({ membership_id: { $in: staff.map((e) => e.membership_id).filter(Boolean) } }, { projection: { added_sections: 1, removed_sections: 1 } });
      const d = await this.companyDefaults(tx);
      return {
        company: { name: (tenant?.name as string) ?? '' },
        hrWorkspaces: { total: spaces.length, active: spaces.filter((w) => w.status === 'active').length, disabled: spaces.filter((w) => w.status !== 'active').length },
        employeeWorkspaces: {
          total: staff.length,
          active: staff.filter((e) => e.membership_id && logins.get(e.membership_id)?.status === 'active').length,
          disabled: staff.filter((e) => e.membership_id && ['suspended', 'deactivated'].includes(logins.get(e.membership_id)?.status ?? '')).length,
          pendingLogins: staff.filter((e) => !e.membership_id || logins.get(e.membership_id)?.status === 'invited').length,
        },
        features: { available: modules.length, assigned: assigned.size },
        overrides: { added: overrides.reduce((n, o) => n + ((o.added_sections ?? []) as string[]).length, 0), removed: overrides.reduce((n, o) => n + ((o.removed_sections ?? []) as string[]).length, 0) },
        defaults: { sections: d.sections.length, total: SECTIONS.length, customised: d.customised },
        recent: await this.recent(tx, 8),
      };
    });
  }

  /** The latest changes to what workspaces get, newest first, in plain words. */
  private async recent(tx: TenantTx, limit: number, target?: { type: 'hr_workspace' | 'member'; id: string }): Promise<WorkspaceChangeRow[]> {
    const rows = await tx.collection('config_versions').find(target ? { target_type: target.type, target_id: target.id } : {}, { sort: { created_at: -1 }, limit });
    const people = await this.names(tx, rows.map((r) => r.actor_membership_id));
    const spaces = new Map((await tx.collection('hr_workspaces').find({ id: { $in: rows.filter((r) => r.target_type === 'hr_workspace').map((r) => r.target_id) } }, { projection: { name: 1 } })).map((w) => [w.id as string, w.name as string]));
    const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.filter((r) => r.target_type === 'member').map((r) => r.target_id) } }, { projection: { first_name: 1, last_name: 1, preferred_name: 1 } })).map((e) => [e.id as string, nameOf(e)]));
    return rows.map((r) => ({
      id: r.id, at: iso(r.created_at)!, by: people.get(r.actor_membership_id) ?? r.actor_label ?? null, targetType: r.target_type, targetId: r.target_id,
      target: r.target_type === 'company' ? 'All Employee Workspaces' : r.target_type === 'hr_workspace' ? spaces.get(r.target_id) ?? 'HR Workspace' : emps.get(r.target_id) ?? 'Employee Workspace',
      summary: describe(r.action as string, (r.changes ?? {}) as Record<string, { from: unknown; to: unknown }>),
    }));
  }

  // HR Workspaces -----------------------------------------------------------------------------------------------------

  hrWorkspaces(): Promise<{ items: HrWorkspaceCard[] }> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const rows = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { sort: { name: 1 } });
      return { items: await this.cards(tx, rows) };
    });
  }

  private async cards(tx: TenantTx, rows: Doc[]): Promise<HrWorkspaceCard[]> {
    const ids = rows.map((r) => r.id as string);
    const counts = new Map<string, number>();
    for (const e of await tx.collection('employees').find({ hr_workspace_id: { $in: ids }, status: { $ne: 'exited' } }, { projection: { hr_workspace_id: 1 } })) counts.set(e.hr_workspace_id, (counts.get(e.hr_workspace_id) ?? 0) + 1);
    const admins = await this.adminsOf(tx, ids);
    const names = await this.names(tx, [...admins.values()].flat());
    const features = await this.companyFeatures(tx);
    return rows.map((w) => ({
      id: w.id, name: w.name, code: w.code ?? null, status: w.status, members: counts.get(w.id) ?? 0,
      features: ((w.features ?? []) as string[]).filter((k) => features.has(k) && !CORE.has(k)).length,
      admins: (admins.get(w.id) ?? []).map((m) => ({ membershipId: m, name: names.get(m) ?? null })),
      createdAt: iso(w.created_at),
    }));
  }

  private async adminsOf(tx: TenantTx, ids: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>(ids.map((id) => [id, []]));
    const role = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { key: 1 } });
    if (!role) return out;
    const rows = await tx.collection('role_assignments').find({ role_id: role.id, 'constraints.hrWorkspaceIds': { $in: ids } });
    const live = new Set(await tx.collection('memberships').distinct<string>('id', { id: { $in: rows.map((r) => r.membership_id) }, status: { $in: ['active', 'invited', 'suspended'] } }));
    for (const r of rows) {
      if (!live.has(r.membership_id)) continue;
      for (const id of (r.constraints?.hrWorkspaceIds ?? []) as string[]) out.get(id)?.push(r.membership_id);
    }
    return out;
  }

  hrWorkspace(id: string): Promise<HrWorkspaceControlDetail> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const w = await tx.collection('hr_workspaces').findOne({ id, status: { $ne: 'archived' } });
      if (!w) throw Errors.notFound('HR Workspace');
      const [card] = await this.cards(tx, [w]);
      const logins = await this.logins(tx, card!.admins.map((a) => a.membershipId));
      const features = await this.companyFeatures(tx);
      const controls = await tx.collection('tenant_access_controls').findOne({}, { projection: { non_delegable_features: 1 } });
      const kept = new Set((controls?.non_delegable_features ?? []) as string[]);
      const given = new Set((w.features ?? []) as string[]);
      // Who gave each module, and when: the first version that has it (created = given at setup, later = added).
      const history = await tx.collection('config_versions').find({ target_type: 'hr_workspace', target_id: id }, { sort: { created_at: 1 } });
      const people = await this.names(tx, history.map((h) => h.actor_membership_id));
      const since = new Map<string, { action: string; change: SectionChange }>();
      for (const h of history) {
        const f = (h.changes as Doc | undefined)?.features as { from?: string[]; to?: string[] } | undefined;
        if (!f) continue;
        for (const k of f.to ?? []) if (!(f.from ?? []).includes(k)) since.set(k, { action: h.action, change: { by: people.get(h.actor_membership_id) ?? h.actor_label ?? null, at: iso(h.created_at) } });
        for (const k of f.from ?? []) if (!(f.to ?? []).includes(k)) since.set(k, { action: 'removed', change: { by: people.get(h.actor_membership_id) ?? h.actor_label ?? null, at: iso(h.created_at) } });
      }
      const badges: FeatureBadge[] = BOOLEAN_FEATURES.filter((f) => !CORE.has(f.key) && !('planned' in f && f.planned)).map((f) => {
        const key = f.key as string;
        const s = since.get(key);
        const state: FeatureBadge['state'] = !features.has(key) || kept.has(key) ? 'locked' : !given.has(key) ? 'off' : s && s.action !== 'created' ? 'added' : 'default';
        return { key, name: f.name, group: f.module, state, changed: state === 'locked' ? null : (s?.change ?? (state === 'default' ? { by: null, at: iso(w.created_at) } : null)) };
      });
      const employees = await tx.collection('employees').find({ hr_workspace_id: id, status: { $ne: 'exited' } }, { sort: { first_name: 1 }, limit: 500 });
      return {
        ...card!,
        featureCount: card!.features,
        description: w.description ?? '', version: w.version ?? 1,
        admins: card!.admins.map((a) => ({ ...a, login: logins.get(a.membershipId) ?? { email: null, status: 'none', lastLoginAt: null, mfaEnabled: false, createdAt: null } })),
        features: badges,
        employees: await this.rows(tx, employees),
        fieldRules: await this.fieldRulesIn(tx, id),
      };
    });
  }

  /** Gives or takes modules from an HR Workspace: the existing HR Workspace rules (never beyond the company's). */
  async setHrFeatures(id: string, input: { features: string[]; version: number }) {
    await this.db.tenant((tx) => this.requireSuper(tx, { resourceType: 'hr_workspace', resourceId: id, metadata: { reason: 'not_super_workspace' } }));
    await this.hierarchy.update(id, { features: input.features, version: input.version } as never);
    return this.hrWorkspace(id);
  }

  // Employee Workspaces ----------------------------------------------------------------------------------------------

  private async rows(tx: TenantTx, employees: Doc[]): Promise<EmployeeWorkspaceRow[]> {
    const mids = employees.map((e) => e.membership_id).filter(Boolean) as string[];
    const logins = await this.logins(tx, mids);
    const spaces = new Map((await tx.collection('hr_workspaces').find({ id: { $in: [...new Set(employees.map((e) => e.hr_workspace_id).filter(Boolean))] } }, { projection: { name: 1 } })).map((w) => [w.id as string, w.name as string]));
    const a = new Map((await tx.collection('member_module_assignments').find({ membership_id: { $in: mids } }, { projection: { membership_id: 1, added_sections: 1, removed_sections: 1 } })).map((r) => [r.membership_id as string, r]));
    const { sections: defaults } = await this.companyDefaults(tx);
    return employees.map((e) => {
      const o = e.membership_id ? a.get(e.membership_id) : undefined;
      const added = ((o?.added_sections ?? []) as string[]).filter((k) => !defaults.includes(k));
      const removed = ((o?.removed_sections ?? []) as string[]).filter((k) => defaults.includes(k) && !BASIC_SECTION_KEYS.includes(k));
      return {
        employeeId: e.id, membershipId: e.membership_id ?? null, name: nameOf(e), code: e.employee_code ?? '',
        hrWorkspaceId: e.hr_workspace_id ?? null, hrWorkspaceName: e.hr_workspace_id ? spaces.get(e.hr_workspace_id) ?? null : null,
        status: e.status, login: e.membership_id ? logins.get(e.membership_id)?.status ?? 'none' : 'none',
        defaults: defaults.length - removed.length, added: added.length, removed: removed.length,
      };
    });
  }

  employees(q: { q?: string; hrWorkspaceId?: string; overridden?: 'true' | 'false'; limit: number; offset: number }): Promise<{ items: EmployeeWorkspaceRow[]; total: number }> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const filter: Doc = { status: { $ne: 'exited' } };
      if (q.hrWorkspaceId) filter.hr_workspace_id = q.hrWorkspaceId === 'central' ? null : q.hrWorkspaceId;
      let list = await tx.collection('employees').find(filter, { sort: { first_name: 1, last_name: 1 }, limit: 5000, projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, membership_id: 1, hr_workspace_id: 1, status: 1, work_email: 1 } });
      // Employee Workspaces only: people whose login is at the Super or HR Workspace level are listed there.
      const levels = await this.levels(tx, list.map((e) => e.membership_id).filter(Boolean));
      list = list.filter((e) => !e.membership_id || levels.get(e.membership_id) === 'employee');
      if (q.q) {
        const needle = q.q.toLowerCase();
        list = list.filter((e) => `${nameOf(e)} ${e.employee_code ?? ''} ${e.work_email ?? ''}`.toLowerCase().includes(needle));
      }
      let rows = await this.rows(tx, list);
      if (q.overridden === 'true') rows = rows.filter((r) => r.added || r.removed);
      return { items: rows.slice(q.offset, q.offset + q.limit), total: rows.length };
    });
  }

  employee(employeeId: string): Promise<EmployeeWorkspaceDetail> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const e = await tx.collection('employees').findOne({ id: employeeId });
      if (!e) throw Errors.notFound('Employee');
      const [row] = await this.rows(tx, [e]);
      const login = e.membership_id ? (await this.logins(tx, [e.membership_id])).get(e.membership_id) : undefined;
      const a = e.membership_id ? await tx.collection('member_module_assignments').findOne({ membership_id: e.membership_id }) : null;
      const { sections: defaults } = await this.companyDefaults(tx);
      const added = (a?.added_sections ?? []) as string[];
      const removed = (a?.removed_sections ?? []) as string[];
      const on = new Set(effectiveSections(defaults, added, removed));
      const features = await this.companyFeatures(tx);
      // Who changed each section for this person, and when (latest change wins).
      const history = await tx.collection('config_versions').find({ target_type: 'member', target_id: employeeId, action: 'sections_changed' }, { sort: { created_at: 1 } });
      const people = await this.names(tx, history.map((h) => h.actor_membership_id));
      const changed = new Map<string, SectionChange>();
      for (const h of history) {
        const c = (h.changes ?? {}) as { added?: { from: string[]; to: string[] }; removed?: { from: string[]; to: string[] } };
        const touched = new Set([...diff(c.added), ...diff(c.removed)]);
        for (const k of touched) changed.set(k, { by: people.get(h.actor_membership_id) ?? h.actor_label ?? null, at: iso(h.created_at) });
      }
      const sections: PersonSectionState[] = SECTIONS.map((s) => {
        const source: PersonSectionState['source'] = s.basic ? 'basic' : !on.has(s.key) ? (defaults.includes(s.key) ? 'removed' : 'off') : defaults.includes(s.key) ? 'default' : 'added';
        return {
          key: s.key, label: s.label, group: s.group, hint: s.hint, on: on.has(s.key), source,
          changed: source === 'added' || source === 'removed' ? changed.get(s.key) ?? null : null,
          unavailable: s.parts.length > 0 && s.parts.every((p) => !features.has(p)),
        };
      });
      const departments = await fieldById(tx, 'departments', [e.current_department_id]);
      const designations = await fieldById(tx, 'designations', [e.designation_id]);
      return {
        ...row!,
        email: (e.work_email as string | null) ?? login?.email ?? null,
        department: departments.get(e.current_department_id) ?? null,
        designation: designations.get(e.designation_id) ?? null,
        loginInfo: login ?? { email: null, status: 'none', lastLoginAt: null, mfaEnabled: false, createdAt: null },
        sections,
        version: (a?.sections_version as number | undefined) ?? 0,
      };
    });
  }

  /** Adds sections to one person beyond the predefined set, or takes some away (Super Workspace only). */
  async setSections(employeeId: string, input: PersonSectionsInput) {
    await this.db.tenant(async (tx) => {
      const me = await this.requireSuper(tx, { resourceType: 'employee', resourceId: employeeId, metadata: { reason: 'not_super_workspace', add: input.add, remove: input.remove } });
      const e = await tx.collection('employees').findOne({ id: employeeId });
      if (!e) throw Errors.notFound('Employee');
      if (!e.membership_id) throw Errors.badRequest('no_login', 'This person has no SampCrew login yet, so there is nothing to give them. Invite them first.');
      const { sections: defaults } = await this.companyDefaults(tx);
      const current = await tx.collection('member_module_assignments').findOne({ membership_id: e.membership_id });
      const version = (current?.sections_version as number | undefined) ?? 0;
      if (input.version !== version) throw Errors.conflict('version_conflict', "Someone else changed this person's sections while you were editing. Reload and try again.");
      const beforeAdded = ((current?.added_sections ?? []) as string[]).slice().sort();
      const beforeRemoved = ((current?.removed_sections ?? []) as string[]).slice().sort();
      const added = new Set(beforeAdded);
      const removed = new Set(beforeRemoved);
      for (const k of input.add) {
        removed.delete(k);
        if (!defaults.includes(k)) added.add(k);
      }
      for (const k of input.remove) {
        added.delete(k);
        if (defaults.includes(k)) removed.add(k);
      }
      const nextAdded = [...added].sort();
      const nextRemoved = [...removed].sort();
      if (nextAdded.join() === beforeAdded.join() && nextRemoved.join() === beforeRemoved.join()) return;
      const next = version + 1;
      const set = { added_sections: nextAdded, removed_sections: nextRemoved, sections_version: next, updated_by_level: 'super', updated_by_membership_id: me };
      if (current) {
        const n = await tx.collection('member_module_assignments').update({ id: current.id, sections_version: current.sections_version ?? 0 }, { $set: set });
        if (!n) throw Errors.conflict('version_conflict', "Someone else changed this person's sections at the same moment. Reload and try again.");
      } else await tx.collection('member_module_assignments').insert({ membership_id: e.membership_id, withheld_features: [], version: 1, ...set });
      const changes = { added: { from: beforeAdded, to: nextAdded }, removed: { from: beforeRemoved, to: nextRemoved } };
      await tx.collection('config_versions').insert({ level: 'super', target_type: 'member', target_id: employeeId, version: next, action: 'sections_changed', changes, actor_membership_id: me, actor_label: requestContext.get()?.actor?.label ?? null });
      await this.audit.record(tx, { action: 'employee.sections_changed', resourceType: 'employee', resourceId: employeeId, changes, metadata: { level: 'super', hrWorkspaceId: e.hr_workspace_id ?? null } });
      await this.notifications.signal(tx, [e.membership_id], 'access.changed', { employeeId });
    });
    return this.employee(employeeId);
  }

  // The predefined set -------------------------------------------------------------------------------------------------

  defaults(): Promise<EmployeeDefaultsView> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const d = await this.companyDefaults(tx);
      const features = await this.companyFeatures(tx);
      const by = d.row?.employee_defaults_by_membership_id ? (await this.names(tx, [d.row.employee_defaults_by_membership_id])).get(d.row.employee_defaults_by_membership_id) ?? null : null;
      return {
        sections: d.sections, customised: d.customised, updatedAt: iso(d.row?.employee_defaults_at), updatedBy: by,
        catalogue: SECTIONS.map((s) => ({ key: s.key, label: s.label, group: s.group, hint: s.hint, basic: Boolean(s.basic), on: d.sections.includes(s.key), unavailable: s.parts.length > 0 && s.parts.every((p) => !features.has(p)) })),
      };
    });
  }

  /** Changes the predefined set every Employee Workspace gets (null: back to SampCrew's). */
  async setDefaults(input: EmployeeDefaultsInput) {
    await this.db.tenant(async (tx) => {
      const me = await this.requireSuper(tx, { resourceType: 'workspace_modules', metadata: { reason: 'not_super_workspace' } });
      const before = await this.companyDefaults(tx);
      const next = input.sections === null ? null : employeeDefaults(input.sections);
      const after = employeeDefaults(next);
      if (before.customised === (next !== null) && before.sections.join() === after.join()) return;
      const set = { employee_default_sections: next, employee_defaults_by_membership_id: me, employee_defaults_at: new Date() };
      if (before.row) await tx.collection('workspace_modules').updateOne({ id: before.row.id }, { $set: set });
      else await tx.collection('workspace_modules').insert({ key: 'workspace', disabled_features: [], employee_level_off: [], employee_level_off_by_hr: [], hr_level_off: [], ...set });
      const changes = { sections: { from: before.sections, to: after } };
      const version = await tx.collection('config_versions').count({ target_type: 'company', action: 'employee_defaults_changed' });
      await tx.collection('config_versions').insert({ level: 'super', target_type: 'company', target_id: 'employee_defaults', version: version + 1, action: 'employee_defaults_changed', changes, actor_membership_id: me, actor_label: requestContext.get()?.actor?.label ?? null });
      await this.audit.record(tx, { action: 'workspace.employee_defaults_changed', resourceType: 'workspace_modules', changes, metadata: { level: 'super', reset: next === null } });
    });
    return this.defaults();
  }

  // Menu management (issue #102) -----------------------------------------------------------------------------------------

  /** The HR and Employee Workspace menus as the Super Workspace set them. */
  menu(): Promise<WorkspaceMenuView> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const d = await this.companyDefaults(tx);
      const row = d.row;
      const byId = (row?.menu_by_membership_id ?? null) as string | null;
      const by = byId ? (await this.names(tx, [byId])).get(byId) ?? null : null;
      return { ...workspaceMenuOf(row), employeeSections: d.sections, customised: Array.isArray(row?.employee_menu_hidden), updatedAt: iso(row?.menu_at), updatedBy: by };
    });
  }

  /**
   * Saves both menus at once: the predefined Employee Workspace sections (when given), the extra tabs opened to every
   * Employee Workspace, and the HR Workspace tabs switched off. Only the Super Workspace; versioned and audited.
   */
  async setMenu(input: WorkspaceMenuInput): Promise<WorkspaceMenuView> {
    await this.db.tenant(async (tx) => {
      const me = await this.requireSuper(tx, { resourceType: 'workspace_modules', metadata: { reason: 'not_super_workspace', area: 'menu' } });
      const before = await this.companyDefaults(tx);
      const was = workspaceMenuOf(before.row);
      const next = workspaceMenuOf({ employee_menu_extra: input.employeeExtra, employee_menu_hidden: input.employeeHidden ?? undefined, hr_menu_off: input.hrOff });
      const changes: Doc = {};
      for (const k of ['employeeExtra', 'employeeHidden', 'hrOff'] as const) if (was[k].join() !== next[k].join()) changes[k] = { from: was[k], to: next[k] };
      const resetHidden = input.employeeHidden === null && Array.isArray(before.row?.employee_menu_hidden);
      if (!Object.keys(changes).length && !resetHidden) return;
      const set: Doc = { employee_menu_extra: next.employeeExtra, employee_menu_hidden: input.employeeHidden === null ? null : next.employeeHidden, hr_menu_off: next.hrOff, menu_by_membership_id: me, menu_at: new Date() };
      if (before.row) await tx.collection('workspace_modules').updateOne({ id: before.row.id }, { $set: set });
      else await tx.collection('workspace_modules').insert({ key: 'workspace', disabled_features: [], employee_level_off: [], employee_level_off_by_hr: [], hr_level_off: [], ...set });
      const version = await tx.collection('config_versions').count({ target_type: 'company', action: 'workspace_menu_changed' });
      await tx.collection('config_versions').insert({ level: 'super', target_type: 'company', target_id: 'workspace_menu', version: version + 1, action: 'workspace_menu_changed', changes, actor_membership_id: me, actor_label: requestContext.get()?.actor?.label ?? null });
      await this.audit.record(tx, { action: 'workspace.menu_changed', resourceType: 'workspace_modules', changes, metadata: { level: 'super', reset: input.employeeHidden === null } });
    });
    return this.menu();
  }

  // Field rules --------------------------------------------------------------------------------------------------------

  private async fieldRulesIn(tx: TenantTx, scope: 'all' | string): Promise<FieldRulesView> {
    const company = await companyFieldStates(tx);
    const own = scope === 'all' ? {} : await ownFieldRulesOf(tx, scope);
    const effective = workspaceFieldRules(company, own);
    const row = await tx.collection('form_settings').findOne({ form_key: scope === 'all' ? FIELD_RULES_ALL : fieldRulesKey(scope) });
    const by = row?.updated_by_membership_id ? (await this.names(tx, [row.updated_by_membership_id])).get(row.updated_by_membership_id) ?? null : null;
    const rows: FieldRuleRow[] = EMPLOYEE_FORM_FIELDS.map((f) => ({
      key: f.key, label: f.label, step: f.step, company: company[f.key] ?? 'optional', own: (own[f.key] as FieldState | undefined) ?? null,
      effective: effective[f.key] ?? 'optional', fixed: 'locked' in f && f.locked === true,
    }));
    return { scope, rows, updatedAt: iso(row?.updated_at), updatedBy: by };
  }

  fieldRules(scope: 'all' | string): Promise<FieldRulesView> {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      if (scope !== 'all' && !(await tx.collection('hr_workspaces').exists({ id: scope, status: { $ne: 'archived' } }))) throw Errors.notFound('HR Workspace');
      return this.fieldRulesIn(tx, scope);
    });
  }

  /**
   * Saves field rules. For every HR Workspace ('all'), shown/required/hidden are the company form's own rules (the same
   * ones Form management shows) and locks are kept beside them; for one HR Workspace each field either follows the
   * company form (null) or has its own state.
   */
  async setFieldRules(scope: 'all' | string, input: FieldRulesInput) {
    if (scope === 'all') {
      const toSave = await this.db.tenant(async (tx) => {
        await this.requireSuper(tx, { resourceType: 'form_settings', metadata: { reason: 'not_super_workspace', scope } });
        const base = await employeeFormOf(tx);
        const fields = { ...base.fields } as Record<string, { visible: boolean; required: boolean; label: string | null; hint: string | null; placeholder: string | null }>;
        const locks: Record<string, FieldState> = {};
        // The saved rules only: the Add Employee form's default required fields (1 December 2026) stay defaults, so
        // imports and other hires keep not applying them.
        const current = await companyFieldStates(tx, { defaults: false });
        for (const f of EMPLOYEE_FORM_FIELDS) {
          if ('locked' in f && f.locked) continue;
          if (input.fields[f.key] === undefined && !base.fields[f.key as keyof typeof base.fields] && current[f.key] !== 'locked') continue;
          const st = (input.fields[f.key] ?? current[f.key] ?? 'optional') as FieldState;
          const r = fields[f.key] ?? { visible: true, required: false, label: null, hint: null, placeholder: null };
          if (st === 'locked') { locks[f.key] = 'locked'; fields[f.key] = { ...r, visible: true, required: false }; }
          else fields[f.key] = { ...r, visible: st !== 'hidden', required: st === 'required' };
        }
        const me = requestContext.tenantActor().membershipId;
        await tx.collection('form_settings').upsert({ form_key: FIELD_RULES_ALL }, { form_key: FIELD_RULES_ALL, settings: { fields: locks }, updated_by_membership_id: me }, { $set: { settings: { fields: locks }, updated_by_membership_id: me }, $inc: { version: 1 } });
        return { workEmailDomains: base.workEmailDomains, enforceWorkEmailDomain: base.enforceWorkEmailDomain, fields };
      });
      await this.employeeForm.save(toSave as never);
      return this.fieldRules('all');
    }
    await this.db.tenant(async (tx) => {
      const me = await this.requireSuper(tx, { resourceType: 'form_settings', metadata: { reason: 'not_super_workspace', scope } });
      const w = await tx.collection('hr_workspaces').findOne({ id: scope, status: { $ne: 'archived' } });
      if (!w) throw Errors.notFound('HR Workspace');
      const before = await ownFieldRulesOf(tx, scope);
      const next: Record<string, FieldState> = {};
      for (const f of EMPLOYEE_FORM_FIELDS) {
        if ('locked' in f && f.locked) continue;
        const v = f.key in input.fields ? input.fields[f.key] : before[f.key];
        if (v) next[f.key] = v;
      }
      if (JSON.stringify(before) === JSON.stringify(next)) return;
      await tx.collection('form_settings').upsert({ form_key: fieldRulesKey(scope) }, { form_key: fieldRulesKey(scope), settings: { fields: next }, updated_by_membership_id: me }, { $set: { settings: { fields: next }, updated_by_membership_id: me }, $inc: { version: 1 } });
      await this.audit.record(tx, { action: 'hr_workspace.field_rules_changed', resourceType: 'hr_workspace', resourceId: scope, changes: { fields: { from: before, to: next } }, metadata: { level: 'super', name: w.name as string } });
    });
    return this.fieldRules(scope);
  }

  // Logins --------------------------------------------------------------------------------------------------------------

  /** Emails a person a link to choose a new password (the Super Workspace never sees or sets the password). */
  async sendPasswordReset(membershipId: string) {
    const email = await this.db.tenant(async (tx) => {
      await this.requireSuper(tx, { resourceType: 'membership', resourceId: membershipId, metadata: { reason: 'not_super_workspace', action: 'password_reset' } });
      const login = (await this.logins(tx, [membershipId])).get(membershipId);
      if (!login?.email) throw Errors.notFound('Login');
      if (login.status !== 'active') throw Errors.badRequest('login_not_active', login.status === 'invited' ? 'They have not accepted their invitation yet. Send the invitation again instead.' : 'This login is not active, so it cannot reset its password.');
      await this.audit.record(tx, { action: 'member.password_reset_sent', resourceType: 'membership', resourceId: membershipId, metadata: { level: 'super' } });
      return login.email;
    });
    await this.resets.request('user', email, 'web');
    return { sent: true, email };
  }
}

const diff = (c?: { from: string[]; to: string[] }) => (c ? [...c.to.filter((k) => !c.from.includes(k)), ...c.from.filter((k) => !c.to.includes(k))] : []);
const SECTION_LABEL = new Map(SECTIONS.map((s) => [s.key, s.label]));
const moduleName = (k: string) => MODULE_NAME.get(k)?.name ?? SECTION_LABEL.get(k) ?? k;

/** One change in plain words, for the activity list. */
function describe(action: string, changes: Record<string, { from: unknown; to: unknown }>): string {
  const list = (c?: { from: unknown; to: unknown }) => {
    if (!c) return { plus: [] as string[], minus: [] as string[] };
    const from = (c.from ?? []) as string[];
    const to = (c.to ?? []) as string[];
    return { plus: to.filter((k) => !from.includes(k)), minus: from.filter((k) => !to.includes(k)) };
  };
  const words = (plus: string[], minus: string[], verbs = ['Gave', 'Took away']) => [
    plus.length ? `${verbs[0]} ${plus.map(moduleName).join(', ')}` : '',
    minus.length ? `${verbs[1]} ${minus.map(moduleName).join(', ')}` : '',
  ].filter(Boolean).join('; ');
  if (action === 'sections_changed') {
    const a = list(changes.added);
    const r = list(changes.removed);
    return words([...a.plus, ...r.minus], [...a.minus, ...r.plus], ['Gave', 'Took away']) || 'Sections changed';
  }
  if (action === 'employee_defaults_changed') {
    const s = list(changes.sections);
    return `Employee basics: ${words(s.plus, s.minus, ['added', 'removed']) || 'reset to SampCrew defaults'}`;
  }
  if (changes.features) {
    const f = list(changes.features);
    return action === 'created' ? `Created with ${f.plus.length} modules` : words(f.plus, f.minus) || 'Modules changed';
  }
  if (changes.modules) { const m = list(changes.modules); return words(m.plus, m.minus) || 'Modules changed'; }
  if (action.startsWith('status_')) return `Status: ${action.slice(7)}`;
  if (action === 'admins_changed') return 'HR Workspace admins changed';
  if (action === 'permissions_changed') return 'Employee data permissions changed';
  return action.replace(/_/g, ' ');
}

