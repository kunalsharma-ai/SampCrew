import {
  ADMIN_ONLY_FEATURES,
  CENTRAL_GROUP,
  EMPLOYEE_SECTIONS,
  FEATURE_PARTS,
  SUPER_FIXABLE_GATES,
  ancestorsOf,
  companyWideForEmployees,
  effectiveSections,
  employeeDefaults,
  flowCatalogue,
  flowGate,
  isCoreFeature,
  moduleOfFeature,
  partsOffFor,
  workspaceMenuOf,
  workspacePermissionItems,
  workspacePermissionsOff,
  type EmployeeSection,
  type FeaturePart,
  type FeatureFlowRow,
  type FeatureFlowTrace,
  type FlowCell,
  type FlowGate,
  type FlowGateKey,
  type FlowLevel,
  type PersonFlowTrace,
} from '@crew/contracts';
import { loadSubject } from '../authz/authz.service';
import { hasPermission } from '../authz/policy';
import type { TenantTx } from '../database/mongo.service';
import { Errors } from '../http/errors';
import { applyHierarchy, loadEntitlements, workLevelOf, type Entitlements } from './entitlements.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * The permission a person needs to open a page of their own, where Workspace Permissions has a switch for it. A page
 * missing here has no Workspace Permissions gate (its module and section decide).
 */
export const PART_READ_PERMISSION: Record<string, string> = {
  'announcements.read': 'announcements:read',
  'leave.requests': 'leave:read',
  'attendance_basic.mine': 'attendance:read',
  'learning.mine': 'learning:read',
  'payroll.payslips': 'payslips:read',
  'performance.my_appraisal': 'performance:read',
  'performance.goals': 'performance:read',
  'performance.reviews': 'performance:read',
};

/** Everything the trace reads, loaded once for a company (and optionally one HR Workspace). */
export interface FlowContext {
  company: Entitlements;
  own: Doc | null;
  sub: Doc | null;
  controls: Doc | null;
  locks: Set<string>;
  space: Doc | null;
  spaces: Doc[];
  sectionsOff: Set<string>;
  employeePerms: Set<string>;
  hrPerms: Set<string>;
  menu: ReturnType<typeof workspaceMenuOf>;
  names: Map<string, { name?: string | null; description?: string | null; archived?: boolean }>;
}

export async function loadFlowContext(tx: TenantTx, hrWorkspaceId?: string | null): Promise<FlowContext> {
  // One after another: a transaction's session runs one operation at a time.
  const company = await loadEntitlements(tx);
  const own = await tx.collection('workspace_modules').findOne({ key: 'workspace' });
  const sub = await tx.collection('subscriptions').findOne({});
  const controls = await tx.collection('tenant_access_controls').findOne({});
  const spaces = await tx.collection('hr_workspaces').find({ status: { $in: ['active', 'suspended'] } }, { sort: { name: 1 }, projection: { name: 1, features: 1, employee_off_features: 1, status: 1 } });
  const perms = await tx.collection('level_permissions').find({ $or: [{ subject_type: 'employee_workspace', subject_id: 'all' }, { subject_type: 'hr_workspace', subject_id: { $in: [CENTRAL_GROUP, ...(hrWorkspaceId ? [hrWorkspaceId] : [])] } }] }, { projection: { subject_type: 1, subject_id: 1, permissions: 1 } });
  const labels = await tx.collection('platform_feature_labels').find({});
  const space = hrWorkspaceId ? spaces.find((w) => w.id === hrWorkspaceId) ?? null : null;
  const saved = (type: string, id: string) => perms.find((r) => r.subject_type === type && r.subject_id === id)?.permissions as Record<string, unknown> | undefined;
  return {
    company, own: own ?? null, sub: sub ?? null, controls: controls ?? null, space, spaces,
    locks: new Set((sub?.feature_locks ?? []) as string[]),
    sectionsOff: new Set(partsOffFor(effectiveSections(employeeDefaults(own?.employee_default_sections as string[] | null | undefined)))),
    employeePerms: workspacePermissionsOff('employee', [saved('employee_workspace', 'all')]).permissions,
    hrPerms: workspacePermissionsOff('hr', [saved('hr_workspace', hrWorkspaceId ?? CENTRAL_GROUP)]).permissions,
    menu: workspaceMenuOf(own),
    names: new Map(labels.map((l) => [l.key as string, { name: l.name as string | null, description: l.description as string | null, archived: Boolean(l.archived) }])),
  };
}

const has = (list: unknown, keys: readonly string[]) => ((list ?? []) as string[]).some((k) => keys.includes(k));
const PARTS = FEATURE_PARTS as readonly FeaturePart[];

/** The web pages of a key: a page's own, or every page of a module. */
const hrefsOf = (key: string) => (PARTS.find((p) => p.key === key)?.web ?? PARTS.filter((p) => p.feature === key && p.kind !== 'action').flatMap((p) => p.web)).filter(Boolean);
/** The pages a key stands for: itself (a page) or the module's pages. */
const pagesOf = (key: string) => (PARTS.some((p) => p.key === key) ? [key] : PARTS.filter((p) => p.feature === key && p.kind !== 'action').map((p) => p.key));

export const nameOf = (ctx: Pick<FlowContext, 'names'>, key: string) => ctx.names.get(key)?.name || flowCatalogue().find((c) => c.key === key)?.name || key;

/** Every gate of one key at one level, in order, each with on/off, why and where to change it. */
export function traceGates(ctx: FlowContext, key: string, level: FlowLevel): FlowGate[] {
  const module = moduleOfFeature(key);
  const chain = [...ancestorsOf(key), key];
  const core = isCoreFeature(module);
  const reasons = chain.map((k) => ctx.company.blocked[k]).filter(Boolean);
  const name = nameOf(ctx, key);
  const out: FlowGate[] = [];
  const gate = (k: FlowGateKey, on: boolean, why: string | null, href: string | null, soft?: boolean) => {
    const g = flowGate(k);
    if (!(g.levels as readonly FlowLevel[]).includes(level)) return;
    out.push({ key: k, owner: g.owner, label: g.label, on, why: on ? null : why, href, ...(soft ? { soft } : {}) });
  };
  const inCompany = core || chain.every((k) => ctx.company.features.has(k));
  gate('console_platform', !reasons.includes('platform_off'), `${name} is switched off for the whole application in the Console.`, null);
  const planOff = !inCompany && !reasons.some((r) => r === 'platform_off' || r === 'workspace_off' || r === 'admin_off');
  gate('plan', !planOff, `${name} is not in this company's plan or add-ons.`, '/settings/billing');
  gate('console_company', !reasons.includes('workspace_off'), `The Console switched ${name} off for this company.`, null);
  const web = has(ctx.controls?.web_off_features, chain);
  const phone = has(ctx.controls?.mobile_off_features, chain);
  gate('console_apps', !web && !phone, web && phone ? 'The Console switched it off on the web and in the phone app.' : web ? 'The Console switched it off on the web.' : 'The Console switched it off in the phone app.', null, !web);
  gate('super_company', !reasons.includes('admin_off'), `The Super Workspace switched ${name} off for the whole company.`, '/settings/hr-admin?tab=features');
  if (level === 'super' || (core && key === module)) return out;
  const levelList = level === 'hr' ? ctx.own?.hr_level_off : ctx.own?.employee_level_off;
  const adminOnly = level === 'employee' && ADMIN_ONLY_FEATURES.has(module);
  gate('super_level', !adminOnly && !has(levelList, chain), adminOnly ? `${name} is for administrators only and never reaches Employee Workspace.` : `Feature management switched it off for the ${level === 'hr' ? 'HR' : 'Employee'} Workspace level.`, '/settings/hr-admin?tab=features');
  const kept = has(ctx.controls?.non_delegable_features, [module]);
  if (ctx.space) {
    gate('console_kept', !kept, 'The Console keeps this module at company level: it never reaches an HR Workspace.', null);
    // Issue #190: company news reaches Employee Workspace people whatever their HR Workspace holds.
    gate('hr_modules', has(ctx.space.features, [module]) || (level === 'employee' && companyWideForEmployees(key)), `${ctx.space.name as string} was not given this module.`, `/workspaces/hr/${ctx.space.id as string}?tab=modules`);
  }
  if (level === 'employee') {
    const pages = pagesOf(key);
    const off = pages.length > 0 && pages.every((p) => ctx.sectionsOff.has(p));
    const section = (EMPLOYEE_SECTIONS as readonly EmployeeSection[]).find((s) => s.parts.some((p) => pages.includes(p)));
    gate('super_sections', !off, `${section?.label ?? name} is not in the Employee Workspace sections.`, '/workspaces/employee-workspace?tab=sections');
    const hrOff = ctx.space ? ctx.space.employee_off_features : ctx.own?.employee_level_off_by_hr;
    gate('hr_employee', !has(hrOff, chain), ctx.space ? `${ctx.space.name as string} switched it off for its employees.` : 'Company HR switched it off for Employee Workspaces.', '/employee-features');
  }
  const perm = PART_READ_PERMISSION[key];
  const perms = level === 'employee' ? ctx.employeePerms : ctx.hrPerms;
  gate('super_permission', !perm || !perms.has(perm), `Its switch is off in Workspace Permissions for the ${level === 'hr' ? 'HR' : 'Employee'} Workspace.`, `/settings/workspace-permissions?level=${level}`);
  const hrefs = hrefsOf(key);
  const menuOff = level === 'employee' ? ctx.menu.employeeHidden : ctx.menu.hrOff;
  const hidden = hrefs.length > 0 && hrefs.every((h) => menuOff.includes(h));
  gate('super_menu', !hidden, `Its tab is hidden in Menu management for the ${level === 'hr' ? 'HR' : 'Employee'} Workspace (the page still opens from links).`, '/workspaces/menu', true);
  return out;
}

const locked = (ctx: FlowContext, key: string) => [...ancestorsOf(key), key].some((k) => ctx.locks.has(k));

export function cellOf(ctx: FlowContext, key: string, level: FlowLevel): FlowCell {
  const gates = traceGates(ctx, key, level);
  const blockedBy = gates.find((g) => !g.on && !g.soft) ?? null;
  const fixable = !locked(ctx, key) && gates.every((g) => g.on || SUPER_FIXABLE_GATES.has(g.key));
  return { on: !blockedBy, blockedBy, fixable: Boolean(blockedBy) && fixable };
}

export function traceOf(ctx: FlowContext, key: string, level: FlowLevel): FeatureFlowTrace {
  const gates = traceGates(ctx, key, level);
  const c = cellOf(ctx, key, level);
  return { key, name: nameOf(ctx, key), level, hrWorkspaceId: (ctx.space?.id as string | undefined) ?? null, on: c.on, locked: locked(ctx, key), fixable: c.fixable, gates };
}

/** Every module and page with its state at each level (archived ones left out unless asked). */
export function flowRowsOf(ctx: FlowContext, opts: { archived?: boolean } = {}): FeatureFlowRow[] {
  return flowCatalogue()
    .filter((c) => opts.archived || !ctx.names.get(c.key)?.archived)
    .map((c) => {
      const label = ctx.names.get(c.key);
      return {
        key: c.key, name: label?.name || c.name, defaultName: c.name, description: label?.description ?? null, module: c.module, parent: c.parent, audience: c.audience,
        core: isCoreFeature(moduleOfFeature(c.key)), locked: locked(ctx, c.key),
        levels: { super: cellOf(ctx, c.key, 'super'), hr: cellOf(ctx, c.key, 'hr'), employee: cellOf(ctx, c.key, 'employee') },
      };
    });
}

/**
 * The flow switch: turns a module or page on for a level through every Super Workspace and HR Workspace gate below the
 * Console, or off in one place (the level switch of Feature management). Returns what it changed, in plain words.
 * The caller checks who may do it (Super Workspace, or the Console for a company) and locks.
 */
export async function switchFlow(tx: TenantTx, input: { key: string; level: FlowLevel; on: boolean; hrWorkspaceId?: string | null }, by: string | null): Promise<string[]> {
  const { key, level, on } = input;
  const module = moduleOfFeature(key);
  // Turning a whole module on also turns on its pages and buttons wherever they were switched off below the Console.
  const chain = [...ancestorsOf(key), key, ...(key === module ? PARTS.filter((p) => p.feature === key).map((p) => p.key) : [])];
  const ctx = await loadFlowContext(tx, input.hrWorkspaceId ?? null);
  const name = nameOf(ctx, key);
  const own = ctx.own ?? {};
  const changed: string[] = [];
  const without = (list: unknown, keys: readonly string[]) => ((list ?? []) as string[]).filter((k) => !keys.includes(k));
  const set: Doc = {};
  if (!on) {
    if (level === 'super') set.disabled_features = [...new Set([...((own.disabled_features ?? []) as string[]), key])];
    else if (level === 'hr') set.hr_level_off = [...new Set([...((own.hr_level_off ?? []) as string[]), key])];
    else set.employee_level_off = [...new Set([...((own.employee_level_off ?? []) as string[]), key])];
    changed.push(`Feature management: ${name} switched off for the ${level === 'super' ? 'whole company' : `${level === 'hr' ? 'HR' : 'Employee'} Workspace level`}`);
  } else {
    if (has(own.disabled_features, chain)) { set.disabled_features = without(own.disabled_features, chain); changed.push(`Feature management: ${name} on for the whole company`); }
    if (level === 'hr' && has(own.hr_level_off, chain)) { set.hr_level_off = without(own.hr_level_off, chain); changed.push(`Feature management: ${name} on for the HR Workspace level`); }
    if (level === 'employee') {
      if (has(own.employee_level_off, chain)) { set.employee_level_off = without(own.employee_level_off, chain); changed.push(`Feature management: ${name} on for the Employee Workspace level`); }
      if (has(own.employee_level_off_by_hr, chain)) { set.employee_level_off_by_hr = without(own.employee_level_off_by_hr, chain); changed.push('Company HR\u2019s Employee features: switched back on'); }
      const pages = pagesOf(key);
      const sections = (EMPLOYEE_SECTIONS as readonly EmployeeSection[]).filter((s) => !s.basic && s.parts.some((p) => pages.includes(p)));
      const stored = own.employee_default_sections as string[] | null | undefined;
      if (Array.isArray(stored)) {
        const add = sections.map((s) => s.key).filter((k) => !stored.includes(k));
        if (add.length) { set.employee_default_sections = [...stored, ...add]; changed.push(`Employee Workspace sections: ${sections.filter((s) => add.includes(s.key)).map((s) => s.label).join(', ')} added`); }
      }
      const hidden = workspaceMenuOf(own).employeeHidden;
      const hrefs = [...hrefsOf(key), ...sections.flatMap((s) => [...s.hrefs])];
      if (Array.isArray(own.employee_menu_hidden) && hidden.some((h) => hrefs.includes(h))) { set.employee_menu_hidden = hidden.filter((h) => !hrefs.includes(h)); changed.push('Menu management: tab shown in the Employee Workspace menu'); }
    }
    if (level === 'hr') {
      const hrefs = hrefsOf(key);
      const off = workspaceMenuOf(own).hrOff;
      if (off.some((h) => hrefs.includes(h))) { set.hr_menu_off = off.filter((h) => !hrefs.includes(h)); changed.push('Menu management: tab switched on for HR Workspaces'); }
    }
    // HR Workspaces: the module given (for the HR level), and nothing switched off for their employees.
    if (level !== 'super') {
      const targets = ctx.space ? [ctx.space] : ctx.spaces;
      const kept = has(ctx.controls?.non_delegable_features, [module]);
      for (const w of targets) {
        const upd: Doc = {};
        if (!kept && !isCoreFeature(module) && !has(w.features, [module])) upd.features = [...((w.features ?? []) as string[]), module];
        if (level === 'employee' && has(w.employee_off_features, chain)) upd.employee_off_features = without(w.employee_off_features, chain);
        if (Object.keys(upd).length) {
          await tx.collection('hr_workspaces').updateOne({ id: w.id }, { $set: upd });
          changed.push(`${w.name as string}: ${upd.features ? 'module given' : ''}${upd.features && upd.employee_off_features ? ' and ' : ''}${upd.employee_off_features ? 'switched back on for its employees' : ''}`);
        }
      }
    }
    // Workspace Permissions: the switch of the permission the page needs.
    const perm = PART_READ_PERMISSION[key] ?? (pagesOf(key).map((p) => PART_READ_PERMISSION[p]).find(Boolean) as string | undefined);
    if (perm && level !== 'super') {
      const items = workspacePermissionItems(level).filter((i) => !i.locked && i.permissions.includes(perm));
      const subjects = level === 'employee' ? [{ type: 'employee_workspace', id: 'all' }] : [{ type: 'hr_workspace', id: CENTRAL_GROUP }, ...(ctx.space ? [ctx.space] : ctx.spaces).map((w) => ({ type: 'hr_workspace', id: w.id as string }))];
      for (const s of subjects) {
        const row = await tx.collection('level_permissions').findOne({ subject_type: s.type, subject_id: s.id });
        const saved = (row?.permissions ?? {}) as Record<string, unknown>;
        const off = items.filter((i) => saved[i.key] === false);
        if (!row || !off.length) continue;
        const next = { ...saved };
        for (const i of off) next[i.key] = true;
        await tx.collection('level_permissions').updateOne({ id: row.id }, { $set: { permissions: next } });
        changed.push(`Workspace Permissions: ${off.map((i) => i.label).join(', ')} switched on`);
      }
    }
  }
  if (Object.keys(set).length) {
    const fields = { ...set, ...(by ? { updated_by_membership_id: by } : {}) };
    if (ctx.own) await tx.collection('workspace_modules').updateOne({ id: ctx.own.id }, { $set: fields });
    else await tx.collection('workspace_modules').insert({ key: 'workspace', disabled_features: [], employee_level_off: [], employee_level_off_by_hr: [], hr_level_off: [], ...fields });
  }
  return changed;
}

/** Why a page is off for a whole level, for the warning shown before a feature is used for that level (issue #174). */
export interface LevelReach { on: boolean; why: string | null; fix: string | null; href: string | null; fixable: boolean; owner: string | null }

const reachOf = (ctx: FlowContext, part: string, level: 'hr' | 'employee'): LevelReach => {
  const c = cellOf(ctx, part, level);
  const g = c.blockedBy;
  if (!g) return { on: true, why: null, fix: null, href: null, fixable: false, owner: null };
  const fix = c.fixable
    ? `Use "Turn on for ${level === 'hr' ? 'HR' : 'Employee'} Workspace" to switch on every setting in the way at once, or change it in ${g.label}.`
    : g.owner === 'console' ? 'Only the Console Admin (SAMPLEDGE) can change this. Ask them through Support.' : `Change it in ${g.label}.`;
  return { on: false, why: g.why, fix, href: g.href, fixable: c.fixable, owner: g.owner };
};

/**
 * Issue #174 and the 17 December 2026 feature flow: whether a page (FEATURE_PARTS key) reaches the Employee Workspace
 * and HR Workspace levels as a whole, and if not, the first gate in the way (every gate of the chain, not only some).
 */
export async function levelReach(tx: TenantTx, part: string): Promise<{ employee: LevelReach; hr: LevelReach }> {
  const ctx = await loadFlowContext(tx);
  return { employee: reachOf(ctx, part, 'employee'), hr: reachOf(ctx, part, 'hr') };
}

/**
 * One person's path to a module or page (issue #190). The level gates come from traceGates for the person's level and
 * their own HR Workspace; then come the settings made for this person alone (their sections, modules withheld from
 * them) and what their access actually gives them, worked out with the same code that builds their access on every
 * request (applyHierarchy and loadSubject), so the answer always matches what the person sees.
 */
export async function personTraceOf(tx: TenantTx, employeeId: string, key: string): Promise<PersonFlowTrace> {
  const e = await tx.collection('employees').findOne({ id: employeeId, erased_at: null }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, membership_id: 1, hr_workspace_id: 1 } });
  if (!e) throw Errors.notFound('Employee');
  const membershipId = (e.membership_id as string | null) ?? null;
  if (!membershipId) throw Errors.badRequest('no_login', 'This person has no SampCrew login yet, so nothing reaches them.');
  const membership = await tx.collection('memberships').findOne({ id: membershipId }, { projection: { user_id: 1, status: 1 } });
  if (!membership || membership.status !== 'active') throw Errors.badRequest('login_not_active', 'This person\u2019s login is not active, so nothing reaches them.');
  const level = await workLevelOf(tx, membershipId);
  const space = level === 'employee' && e.hr_workspace_id ? (e.hr_workspace_id as string) : null;
  const ctx = await loadFlowContext(tx, space);
  const gates = traceGates(ctx, key, level);
  const name = nameOf(ctx, key);
  const module = moduleOfFeature(key);
  const add = (k: FlowGateKey, on: boolean, why: string | null, href: string | null) => {
    const g = flowGate(k);
    if ((g.levels as readonly FlowLevel[]).includes(level)) gates.push({ key: k, owner: g.owner, label: g.label, on, why: on ? null : why, href });
  };
  // What this person actually holds, from the same chain as every request.
  const features = new Set(ctx.company.features);
  const blocked: Entitlements['blocked'] = { ...ctx.company.blocked };
  await applyHierarchy(tx, membershipId, features, blocked, ctx.own);
  const reaches = (isCoreFeature(module) && key === module) || [...ancestorsOf(key), key].every((k) => features.has(k));
  const mine = await tx.collection('member_module_assignments').findOne({ membership_id: membershipId }, { projection: { removed_sections: 1, withheld_features: 1 } });
  if (level === 'employee') {
    const pages = pagesOf(key);
    const removed = new Set((mine?.removed_sections ?? []) as string[]);
    const section = (EMPLOYEE_SECTIONS as readonly EmployeeSection[]).find((s) => s.parts.some((p) => pages.includes(p)));
    add('person_sections', !(section && removed.has(section.key)), `${section?.label ?? name} was removed from this person\u2019s own sections.`, `/workspaces/employees/${employeeId}`);
  }
  const withheld = ((mine?.withheld_features ?? []) as string[]).some((k) => [...ancestorsOf(key), key].includes(k));
  add('person_modules', !withheld, `${name} was withheld from this person (Employee features of their HR Workspace).`, '/employee-features');
  const perm = PART_READ_PERMISSION[key];
  if (perm) {
    const subject = await loadSubject(tx, membershipId, membership.user_id as string, false);
    add('person_permission', hasPermission(subject, perm).allowed, `This person\u2019s access does not give ${perm} (Workspace Permissions for their level, or Access levels).`, `/settings/workspace-permissions?level=${level === 'hr' ? 'hr' : 'employee'}`);
  }
  // Anything the steps above did not name keeps it away too: say so rather than show every step on.
  const hard = gates.filter((g) => !g.on && !g.soft);
  if (!reaches && !hard.length) add('person_modules', false, `${name} does not reach this person (${blocked[key] ?? blocked[module] ?? 'switched off above them'}).`, null);
  const on = reaches && !gates.some((g) => !g.on && !g.soft);
  const ws = space ? ctx.spaces.find((w) => w.id === space) : null;
  const display = `${(e.preferred_name as string | null) || (e.first_name as string)} ${(e.last_name as string | null) ?? ''}`.trim();
  return {
    key, name, level, hrWorkspaceId: space, on, locked: locked(ctx, key), fixable: false, gates,
    person: { employeeId, name: display, level, hrWorkspace: ws ? { id: ws.id as string, name: ws.name as string } : null },
  };
}
