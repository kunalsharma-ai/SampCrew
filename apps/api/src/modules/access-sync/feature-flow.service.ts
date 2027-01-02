import { Injectable } from '@nestjs/common';
import {
  flowCatalogue,
  isCoreFeature,
  isSwitchableFeature,
  moduleOfFeature,
  resolveLabels,
  ancestorsOf,
  type FeatureFlowView,
  type FeatureLabelInput,
  type FeatureLabels,
  type FlowSwitchInput,
  type FlowSwitchResult,
  type MenuLabelsInput,
  type PlatformFeatureState,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx, type TenantTx } from '../../platform/database/mongo.service';
import { flowRowsOf, loadFlowContext, nameOf, personTraceOf, switchFlow, traceOf } from '../../platform/entitlements/feature-flow';
import { Errors } from '../../platform/http/errors';
import { isSuperWorkspace } from '../communication/identity';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** Extra columns the Console sees on each row. */
export interface ConsoleFlowRow {
  key: string;
  platformState: PlatformFeatureState;
  archived: boolean;
  /** This company's own Console switch: true (given beyond the plan), false (switched off), null (follows the plan). */
  override: boolean | null;
}

/**
 * Feature flow (17 December 2026): one view of every module and page at every level (Console > Super > HR >
 * Employee), the first gate in the way of each, one switch that turns a feature on through every gate below the
 * Console, Console locks, and the names (Console names for everyone, the Super Workspace's own menu tab names).
 */
@Injectable()
export class FeatureFlowService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  // Workspace (Super Workspace, HR Workspace) ----------------------------------------------------------------------

  view(hrWorkspaceId?: string | null): Promise<FeatureFlowView> {
    return this.db.tenant((tx) => this.viewIn(tx, hrWorkspaceId ?? null));
  }

  trace(key: string, level: FlowSwitchInput['level'], hrWorkspaceId?: string | null) {
    this.known(key);
    return this.db.tenant(async (tx) => traceOf(await this.contextIn(tx, hrWorkspaceId ?? null), key, level));
  }

  /** Issue #190: one person's path to a module or page, with what was set for them alone (Super Workspace only). */
  personTrace(employeeId: string, key: string) {
    this.known(key);
    return this.db.tenant(async (tx) => {
      if (!(await isSuperWorkspace(tx, requestContext.tenantActor().membershipId))) throw Errors.forbidden('Only the Super Workspace checks one person\u2019s path.');
      return personTraceOf(tx, employeeId, key);
    });
  }

  /** The Super Workspace's flow switch. Refused for a Console lock, and when the Console or the plan keeps it off. */
  switch(input: FlowSwitchInput): Promise<FlowSwitchResult> {
    this.known(input.key);
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      if (!(await isSuperWorkspace(tx, me))) {
        await this.db.tenant((t) => this.audit.record(t, { action: 'delegation.denied', resourceType: 'feature_flow', resourceId: null, metadata: { reason: 'not_super_workspace', key: input.key } })).catch(() => undefined);
        throw Errors.forbidden('Only the Super Workspace switches a feature for a whole level.');
      }
      const ctx = await this.contextIn(tx, input.hrWorkspaceId ?? null);
      const name = nameOf(ctx, input.key);
      if ([...ancestorsOf(input.key), input.key].some((k) => ctx.locks.has(k))) {
        throw Errors.forbiddenCode('feature_locked', `${name} is locked by the Console Admin for your company, so it cannot be changed here.`, { key: input.key });
      }
      if (input.on) {
        const before = traceOf(ctx, input.key, input.level);
        const console = before.gates.find((g) => !g.on && (g.owner === 'console' || g.key === 'plan') && !g.soft);
        if (console) throw Errors.forbiddenCode('feature_restricted', `${console.why} Only the Console Admin can change that.`, { key: input.key, gate: console.key });
      } else if (input.level === 'super' && isCoreFeature(input.key)) throw Errors.badRequest('core_feature', `${name} is always on.`);
      return this.apply(tx, input, me, 'super');
    });
  }

  /** The Super Workspace's own names for its menu tabs (its company only). */
  setMenuLabels(input: MenuLabelsInput) {
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      if (!(await isSuperWorkspace(tx, me))) throw Errors.forbidden('Only the Super Workspace renames menu tabs.');
      const own = await tx.collection('workspace_modules').findOne({ key: 'workspace' });
      const before = ((own?.menu_labels ?? {}) as Record<string, string>);
      const next: Record<string, string> = { ...before };
      for (const [href, label] of Object.entries(input.labels)) {
        if (label.trim()) next[href] = label.trim();
        else delete next[href];
      }
      const set = { menu_labels: next, menu_labels_by_membership_id: me, menu_labels_at: new Date() };
      if (own) await tx.collection('workspace_modules').updateOne({ id: own.id }, { $set: set });
      else await tx.collection('workspace_modules').insert({ key: 'workspace', disabled_features: [], employee_level_off: [], employee_level_off_by_hr: [], hr_level_off: [], ...set });
      await this.audit.record(tx, { action: 'workspace.menu_renamed', resourceType: 'workspace_modules', resourceId: null, changes: { from: before, to: next } });
      return { labels: next };
    });
  }

  menuLabels() {
    return this.db.tenant(async (tx) => ({ labels: (((await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { menu_labels: 1 } }))?.menu_labels ?? {}) as Record<string, string>) }));
  }

  // Console ------------------------------------------------------------------------------------------------------------

  async consoleView(tenantId: string, hrWorkspaceId?: string | null): Promise<FeatureFlowView & { console: ConsoleFlowRow[]; tenant: { id: string; name: string } }> {
    const { tenant, states, labels } = await this.db.platform(async (tx) => ({
      tenant: await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1 } }),
      states: new Map((await tx.collection('platform_feature_states').find({})).map((r) => [r.key as string, r.state as PlatformFeatureState])),
      labels: new Map((await tx.collection('platform_feature_labels').find({})).map((r) => [r.key as string, Boolean(r.archived)])),
    }));
    if (!tenant) throw Errors.notFound('Workspace');
    const view = await this.db.tenant(async (tx) => {
      const v = await this.viewIn(tx, hrWorkspaceId ?? null, true);
      const sub = await tx.collection('subscriptions').findOne({});
      return { v, overrides: (sub?.feature_overrides ?? {}) as Record<string, unknown> };
    }, { tenantId });
    const consoleRows = flowCatalogue().map((c): ConsoleFlowRow => {
      const o = view.overrides[c.key];
      return { key: c.key, platformState: states.get(c.key) ?? 'active', archived: labels.get(c.key) ?? false, override: typeof o === 'boolean' ? o : null };
    });
    return { ...view.v, console: consoleRows, tenant: { id: tenant.id as string, name: tenant.name as string } };
  }

  consoleTrace(tenantId: string, key: string, level: FlowSwitchInput['level'], hrWorkspaceId?: string | null) {
    this.known(key);
    return this.db.tenant(async (tx) => traceOf(await this.contextIn(tx, hrWorkspaceId ?? null), key, level), { tenantId });
  }

  /** The Console's flow switch for one company: the same chain below the Console, locks do not apply to it. */
  async consoleSwitch(tenantId: string, input: FlowSwitchInput): Promise<FlowSwitchResult> {
    this.known(input.key);
    const result = await this.db.tenant((tx) => this.apply(tx, input, null, 'console'), { tenantId });
    await this.platformAudit(tenantId, 'access.flow_switched', { key: input.key, level: input.level, on: input.on, hrWorkspaceId: input.hrWorkspaceId ?? null, changed: result.changed });
    return result;
  }

  async setLock(tenantId: string, key: string, locked: boolean) {
    this.known(key);
    await this.db.platform(async (tx) => {
      const sub = await tx.collection('subscriptions').findOne({ tenant_id: tenantId });
      if (!sub) throw Errors.badRequest('no_subscription', 'This workspace has no subscription.');
      const before = (sub.feature_locks ?? []) as string[];
      const next = locked ? [...new Set([...before, key])] : before.filter((k) => k !== key);
      await tx.collection('subscriptions').updateOne({ id: sub.id }, { $set: { feature_locks: next.sort() } });
      await this.audit.record(tx, { tenantId, action: 'access.feature_locked', resourceType: 'subscription', resourceId: sub.id as string, changes: { key, from: before.includes(key), to: locked } });
    });
    return { key, locked };
  }

  /** Console names, descriptions and archive for every company. Archive switches it off everywhere; restore back on. */
  async setLabel(input: FeatureLabelInput) {
    this.known(input.key);
    return this.db.platform(async (tx) => {
      const by = requestContext.platformActor();
      const admin = await tx.collection('platform_admins').findOne({ id: by.adminId }, { projection: { email: 1 } });
      const who = (admin?.email as string | undefined) ?? by.adminId ?? by.label;
      const before = await tx.collection('platform_feature_labels').findOne({ key: input.key });
      const fields: Doc = { updated_by: who };
      if (input.name !== undefined) fields.name = input.name;
      if (input.description !== undefined) fields.description = input.description || null;
      if (input.archived !== undefined) {
        if (input.archived && isCoreFeature(moduleOfFeature(input.key)) && input.key === moduleOfFeature(input.key)) throw Errors.badRequest('core_feature', 'Core HR cannot be archived.');
        fields.archived = input.archived;
        const state: PlatformFeatureState = input.archived ? 'off' : 'active';
        await tx.collection('platform_feature_states').upsert({ key: input.key }, { key: input.key, state, reason: input.archived ? 'archived' : null, updated_by: who }, { $set: { state, reason: input.archived ? 'archived' : null, updated_by: who } });
      }
      await tx.collection('platform_feature_labels').upsert({ key: input.key }, { key: input.key, archived: false, ...fields }, { $set: fields });
      await this.audit.record(tx, { tenantId: null, action: 'platform.feature_renamed', resourceType: 'feature', resourceId: null, changes: { key: input.key, from: before ? { name: before.name ?? null, description: before.description ?? null, archived: Boolean(before.archived) } : null, to: fields } });
      return (await tx.collection('platform_feature_labels').findOne({ key: input.key })) as Doc;
    });
  }

  // Shared -------------------------------------------------------------------------------------------------------------

  /** The names a person's apps show (Console names, then the company's own menu tab names). */
  static async labelsIn(tx: TenantTx): Promise<FeatureLabels> {
    const platform = await tx.collection('platform_feature_labels').find({ name: { $ne: null } }, { projection: { key: 1, name: 1 } });
    const own = await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { menu_labels: 1 } });
    return resolveLabels(platform.map((r) => ({ key: r.key as string, name: r.name as string | null })), own?.menu_labels as Record<string, unknown> | null | undefined);
  }

  private known(key: string) {
    if (!isSwitchableFeature(key)) throw Errors.validation('Unknown module or page');
  }

  private async contextIn(tx: TenantTx, hrWorkspaceId: string | null) {
    if (hrWorkspaceId && !(await tx.collection('hr_workspaces').exists({ id: hrWorkspaceId, status: { $ne: 'archived' } }))) throw Errors.notFound('HR Workspace');
    return loadFlowContext(tx, hrWorkspaceId);
  }

  private async viewIn(tx: TenantTx, hrWorkspaceId: string | null, archived = false): Promise<FeatureFlowView> {
    const ctx = await this.contextIn(tx, hrWorkspaceId);
    const last = await tx.collection('access_sync_events').find({}, { sort: { created_at: -1 }, limit: 1, projection: { status: 1, created_at: 1 } });
    const failed = await tx.collection('access_sync_events').count({ status: 'failed' });
    return {
      hrWorkspaceId,
      hrWorkspaces: ctx.spaces.filter((w) => w.status === 'active').map((w) => ({ id: w.id as string, name: w.name as string })),
      rows: flowRowsOf(ctx, { archived }),
      sync: last[0] ? { status: last[0].status as string, at: last[0].created_at ? new Date(last[0].created_at as Date).toISOString() : null, failed } : null,
    };
  }

  private async apply(tx: TenantTx, input: FlowSwitchInput, by: string | null, who: 'super' | 'console'): Promise<FlowSwitchResult> {
    const changed = await switchFlow(tx, input, by);
    if (who === 'super') await this.audit.record(tx, { action: 'workspace.feature_flow_switched', resourceType: 'workspace_modules', resourceId: null, changes: { key: input.key, level: input.level, on: input.on, hrWorkspaceId: input.hrWorkspaceId ?? null, changed } });
    const trace = traceOf(await loadFlowContext(tx, input.hrWorkspaceId ?? null), input.key, input.level);
    return { trace, changed };
  }

  private platformAudit(tenantId: string, action: string, changes: Doc) {
    return this.db.platform((tx: PlatformTx) => this.audit.record(tx, { tenantId, action, resourceType: 'feature', resourceId: null, changes }));
  }
}
