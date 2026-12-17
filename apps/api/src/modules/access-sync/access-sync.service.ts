import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ACCESS_SYNC_LEVEL_LABEL, ACCESS_SYNC_MAX_ATTEMPTS, ACCESS_SYNC_STATUSES, accessSyncAreas, CENTRAL_GROUP,
  type AccessSyncEventView, type AccessSyncLevel, type AccessSyncList, type AccessSyncQuery, type AccessSyncScope, type AccessSyncStatus,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, PlatformTx, registerAccessSync, TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { HierarchyService } from '../hierarchy/hierarchy.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * The settings that decide what people may use, at every level. A transaction that writes any of them gets a sync
 * record (see AccessSyncHook in mongo.service). New settings join by being added here, not by each module remembering.
 */
export const ACCESS_TENANT_TABLES = [
  // Console Admin, for one company
  'subscriptions', 'subscription_addons', 'tenant_access_controls', 'member_feature_access',
  // Super Workspace and HR Workspace
  'workspace_modules', 'hr_workspaces', 'level_permissions', 'member_module_assignments', 'role_assignments', 'role_permissions',
  'form_settings', 'custom_fields', 'request_settings', 'notification_policies', 'mobile_app_config_versions', 'leave_types',
  // HR Policies (1 December 2026): a published version reaches every workspace's open screens and phones at once.
  'hr_policy_versions',
] as const;
/** Platform-wide settings (no tenant_id): a change reaches every company. */
export const ACCESS_SHARED_TABLES = ['platform_feature_states', 'platform_feature_labels', 'plans', 'plan_features', 'addons', 'features'] as const;
/** Watched only to notice a company being created (or removed): its first settings are its setup, not a change. */
const COMPANY_TABLE = 'tenants';
const WATCHED = new Set<string>([...ACCESS_TENANT_TABLES, ...ACCESS_SHARED_TABLES, COMPANY_TABLE]);
const SHARED = new Set<string>(ACCESS_SHARED_TABLES);
/** Settings that belong to one person: the change reaches that person (and the screens that list them). */
const PER_MEMBER = new Set(['member_feature_access', 'member_module_assignments', 'role_assignments']);
/** Subscription columns that change access; billing bookkeeping (periods, invoices, provider ids) does not. */
const SUBSCRIPTION_ACCESS_FIELDS = new Set(['plan_id', 'status', 'feature_overrides', 'deal', 'locked_at', 'trial_ends_on']);
/** How long a server holds a record it is delivering before another may take it over. */
const LEASE_MS = 2 * 60_000;

function backoffMs(attempt: number): number {
  return Math.min(10 * 60_000, 5_000 * 3 ** Math.max(0, attempt - 1));
}

interface Pending {
  tenantId: string | null;
  tables: Set<string>;
  members: Set<string>;
  hrWorkspaces: Set<string>;
  company: boolean;
}

/**
 * Central access sync: one place that turns any change to what people may use into a delivered, audited, retried
 * update of every workspace below it.
 *
 *  1. Record (inside the change's own transaction, so a change never exists without its record): which settings were
 *     written, by whom and at which level, and its scope (the company, some HR Workspaces, or some people).
 *  2. Deliver (straight after commit; the worker retries what failed): work out the HR Workspaces and people it reaches,
 *     tell their open screens to reload (live stream), raise the workspace's access version (phones), apply the
 *     Console's company-level effects (hierarchy recalculation) and write an audit event naming the workspaces reached.
 *  3. A failed delivery is retried with back-off (5 s, 15 s, 45 s ... up to 10 minutes) and shows as failed after
 *     ACCESS_SYNC_MAX_ATTEMPTS tries, with a Retry button for the Super Workspace and the Console. Never silent.
 *
 * Access itself is never cached: every request works it out afresh through loadEntitlements and the subject (authz),
 * so the API refuses what was taken away even before the screens reload. This service makes the screens follow.
 */
@Injectable()
export class AccessSyncService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AccessSyncService.name);
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private readonly inflight = new Set<Promise<unknown>>();
  /** Test seam: the next N deliveries to one company fail (to prove retries and the failed status). */
  failNextDeliveries: { tenantId: string; count: number } | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly hierarchy: HierarchyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    registerAccessSync({ tables: WATCHED, beforeCommit: (tx) => this.record(tx), afterCommit: (ids) => this.deliverSoon(ids) });
  }

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true' || this.config.CREW_ENV === 'test') return;
    this.timer = setInterval(() => void this.runDue().catch((err: Error) => this.logger.error(`Access sync tick failed: ${err.message}`)), 3000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    registerAccessSync(null);
    await this.settle();
  }

  /** Waits for deliveries started after commits (tests, shutdown). */
  async settle(): Promise<void> {
    while (this.inflight.size) await Promise.allSettled([...this.inflight]);
  }

  // 1. Record --------------------------------------------------------------------------------------------------------

  /** Writes one sync record per workspace the transaction changed settings of. Called just before commit. */
  async record(tx: TenantTx | PlatformTx): Promise<string[]> {
    const byTenant = new Map<string | null, Pending>();
    // A company created (sign-up, Console) or removed in this same transaction: nobody's access changed.
    const setUp = new Set(tx.accessWrites.filter((w) => w.table === COMPANY_TABLE && w.fields === null).flatMap((w) => w.rows.map((r) => r.id)));
    for (const w of tx.accessWrites) {
      if (w.table === COMPANY_TABLE) continue;
      if (w.table === 'subscriptions' && w.fields && !w.fields.some((f) => SUBSCRIPTION_ACCESS_FIELDS.has(f))) continue;
      for (const row of w.rows) {
        const tenantId = SHARED.has(w.table) ? null : tx instanceof TenantTx ? tx.tenantId : row.tenant_id;
        if (!SHARED.has(w.table) && (!tenantId || setUp.has(tenantId))) continue;
        const p = byTenant.get(tenantId) ?? { tenantId, tables: new Set(), members: new Set(), hrWorkspaces: new Set(), company: false };
        byTenant.set(tenantId, p);
        p.tables.add(w.table);
        if (PER_MEMBER.has(w.table) && row.membership_id) p.members.add(row.membership_id);
        else if (w.table === 'hr_workspaces' && row.id) p.hrWorkspaces.add(row.id);
        else if (w.table === 'level_permissions' && row.subject_type === 'hr_workspace' && row.subject_id && row.subject_id !== CENTRAL_GROUP) p.hrWorkspaces.add(row.subject_id);
        else p.company = true;
      }
    }
    if (!byTenant.size) return [];
    const ctx = requestContext.get();
    const actor = ctx?.actor;
    const ids: string[] = [];
    const actions = [...new Set(tx.auditActions)].slice(0, 20);
    for (const p of byTenant.values()) {
      const level = await this.levelOf(tx, p.tenantId);
      const scope: AccessSyncScope = p.company ? 'company' : p.hrWorkspaces.size ? 'hr_workspaces' : 'members';
      const row = await tx.collection('access_sync_events').insert({
        tenant_id: p.tenantId, level, scope, tables: [...p.tables].sort(), actions,
        hr_workspace_ids: [...p.hrWorkspaces], membership_ids: [...p.members].slice(0, 5000),
        actor_label: actor?.label ?? (level === 'console' ? 'Console Admin' : 'SampCrew (automatic)'),
        actor_membership_id: actor?.kind === 'user' ? actor.membershipId : null,
        status: 'pending', attempts: 0, next_attempt_at: new Date(),
      });
      ids.push(row.id as string);
    }
    return ids;
  }

  /** The level the change was made at: Console Admin, Super Workspace, HR Workspace (from the person's access level). */
  private async levelOf(tx: TenantTx | PlatformTx, tenantId: string | null): Promise<AccessSyncLevel> {
    const actor = requestContext.get()?.actor;
    if (!actor) return 'system';
    if (actor.kind === 'platform_admin') return 'console';
    if (actor.kind !== 'user' || !tenantId || actor.tenantId !== tenantId) return 'system';
    const held = await tx.collection('role_assignments').find({ membership_id: actor.membershipId }, { projection: { role_id: 1 } });
    const keys = new Set((await tx.collection('roles').find({ id: { $in: held.map((h) => h.role_id) }, is_system: true }, { projection: { key: 1 } })).map((r) => r.key as string));
    return keys.has('super_workspace') ? 'super' : keys.has('hr_workspace') ? 'hr' : 'employee';
  }

  // 2. Deliver -------------------------------------------------------------------------------------------------------

  /** Starts delivering just-committed records; never throws (the worker picks up whatever did not finish). */
  deliverSoon(ids: string[]) {
    const p = (async () => {
      for (const id of ids) await this.deliver(id).catch((err: Error) => this.logger.warn(`Access sync ${id} not delivered yet: ${err.message}`));
    })();
    this.inflight.add(p);
    void p.finally(() => this.inflight.delete(p));
  }

  /** Delivers every record that is due (pending, or retrying after its back-off). The worker calls it every 3 seconds. */
  async runDue(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      const due = await this.db.platform((tx) => tx.collection('access_sync_events').find(
        { status: { $in: ['pending', 'retrying'] }, next_attempt_at: { $lte: new Date() } }, { sort: { created_at: 1 }, limit: 50, projection: { _id: 1 } },
      ));
      let n = 0;
      for (const r of due) if (await this.deliver(r.id as string).catch(() => false)) n++;
      return n;
    } finally {
      this.ticking = false;
    }
  }

  /** Claims one record (so two servers never deliver it twice) and delivers it. True when delivered now. */
  async deliver(id: string): Promise<boolean> {
    const now = new Date();
    const ev = await this.db.platform(async (tx) => {
      const r = await tx.collection('access_sync_events').findOne({ id, status: { $in: ['pending', 'retrying'] }, next_attempt_at: { $lte: now } });
      if (!r) return null;
      await tx.collection('access_sync_events').updateOne({ id }, { $set: { next_attempt_at: new Date(now.getTime() + LEASE_MS) } });
      return r;
    });
    if (!ev) return false;
    try {
      const fail = this.failNextDeliveries;
      if (fail && fail.count > 0 && fail.tenantId === ev.tenant_id) {
        fail.count--;
        throw new Error('Delivery failed (simulated)');
      }
      if (!ev.tenant_id) await this.fanOut(ev);
      else await this.deliverToWorkspace(ev);
      return true;
    } catch (err) {
      const attempts = ((ev.attempts as number) ?? 0) + 1;
      const failed = attempts >= ACCESS_SYNC_MAX_ATTEMPTS;
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      await this.db.platform((tx) => tx.collection('access_sync_events').updateOne({ id }, {
        $set: { attempts, status: failed ? 'failed' : 'retrying', last_error: message, next_attempt_at: new Date(Date.now() + backoffMs(attempts)) },
      }));
      if (failed) this.logger.error(`Access sync ${id} failed after ${attempts} attempts: ${message}`);
      throw err;
    }
  }

  /** A platform-wide change: one record per company that can be affected, each delivered on its own. */
  private async fanOut(ev: Doc) {
    const children = await this.db.platform(async (tx) => {
      const tenants = await tx.collection('subscriptions').distinct<string>('tenant_id', { status: { $in: ['trialing', 'active', 'past_due'] } });
      const out: string[] = [];
      for (const tenantId of tenants) {
        const c = await tx.collection('access_sync_events').insert({
          tenant_id: tenantId, parent_id: ev.id, level: ev.level, scope: 'company', tables: ev.tables, actions: ev.actions,
          hr_workspace_ids: [], membership_ids: [], actor_label: ev.actor_label, status: 'pending', attempts: 0, next_attempt_at: new Date(),
        });
        out.push(c.id as string);
      }
      await tx.collection('access_sync_events').updateOne({ id: ev.id }, {
        $set: { status: 'delivered', delivered_at: new Date(), attempts: ((ev.attempts as number) ?? 0) + 1, last_error: null, affected: { hrWorkspaces: [], central: false, people: 0, companies: out.length } },
      });
      return out;
    });
    this.deliverSoon(children);
  }

  /** Works out who is reached, tells them, raises the access version and records it, in the workspace's own transaction. */
  private async deliverToWorkspace(ev: Doc) {
    await this.db.tenant(async (tx) => {
      tx.skipAccessSync = true;
      // The Console changed what the company holds: HR Workspace modules no longer held are recorded as inactive.
      if (ev.level === 'console') await this.hierarchy.recalculate(tx, { level: 'console', label: (ev.actor_label as string | null) ?? 'Console Admin' });
      const reach = await this.reach(tx, ev.scope as AccessSyncScope, (ev.hr_workspace_ids ?? []) as string[], (ev.membership_ids ?? []) as string[]);
      const versions = tx.collection('access_versions');
      const current = await versions.findOne({});
      const version = ((current?.version as number | undefined) ?? 0) + 1;
      if (current) await versions.updateOne({ id: current.id }, { $set: { version } });
      else await versions.insert({ version });
      await this.notifications.signal(tx, reach.people, 'access.changed', { version, syncId: ev.id, level: ev.level });
      const affected = { hrWorkspaces: reach.hrWorkspaces, central: reach.central, people: reach.people.length };
      await this.audit.record(tx, {
        tenantId: tx.tenantId, action: 'access_sync.delivered', resourceType: 'access_sync_event', resourceId: ev.id, actorLabel: (ev.actor_label as string | null) ?? 'system',
        metadata: {
          level: ev.level, areas: accessSyncAreas((ev.tables ?? []) as string[]), actions: ev.actions ?? [], version,
          hrWorkspaces: reach.hrWorkspaces.map((w) => w.name), central: reach.central, people: reach.people.length, attempt: ((ev.attempts as number) ?? 0) + 1,
        },
      });
      await tx.collection('access_sync_events').updateOne({ id: ev.id }, {
        $set: { status: 'delivered', delivered_at: new Date(), attempts: ((ev.attempts as number) ?? 0) + 1, last_error: null, affected, version },
      });
    }, { tenantId: ev.tenant_id as string });
  }

  /**
   * Who a change reaches, inside one company only:
   *  - company: everyone (every HR Workspace and the central group);
   *  - hr_workspaces: the Super Workspace, company-wide HR, the HR Workspace people of those HR Workspaces and their
   *    employees; nobody in another HR Workspace;
   *  - members: those people, and the Super Workspace people who manage them.
   */
  private async reach(tx: TenantTx, scope: AccessSyncScope, hrIds: string[], memberIds: string[]) {
    const spaces = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { projection: { name: 1 } });
    const nameOf = new Map(spaces.map((w) => [w.id as string, w.name as string]));
    const active = new Set(await tx.collection('memberships').distinct<string>('id', { status: 'active' }));
    if (scope === 'company') {
      return { people: [...active], hrWorkspaces: spaces.map((w) => ({ id: w.id as string, name: w.name as string })), central: true };
    }
    const roles = new Map((await tx.collection('roles').find({ is_system: true, key: { $in: ['super_workspace', 'hr_workspace'] } }, { projection: { key: 1 } })).map((r) => [r.id as string, r.key as string]));
    const grants = await tx.collection('role_assignments').find({ role_id: { $in: [...roles.keys()] } }, { projection: { membership_id: 1, role_id: 1, constraints: 1 } });
    // Company-wide administrators (Super Workspace, HR Workspace not limited to HR Workspaces) see every HR Workspace.
    const companyWide = grants.filter((g) => roles.get(g.role_id) === 'super_workspace' || !((g.constraints?.hrWorkspaceIds ?? []) as string[]).length).map((g) => g.membership_id as string);
    const people = new Set<string>(companyWide);
    let reachedIds: string[];
    let central = false;
    if (scope === 'hr_workspaces') {
      reachedIds = hrIds;
      for (const g of grants) if (((g.constraints?.hrWorkspaceIds ?? []) as string[]).some((id) => hrIds.includes(id))) people.add(g.membership_id as string);
      for (const m of await tx.collection('employees').distinct<string>('membership_id', { hr_workspace_id: { $in: hrIds } })) if (m) people.add(m);
    } else {
      for (const m of memberIds) people.add(m);
      const placed = await tx.collection('employees').find({ membership_id: { $in: memberIds } }, { projection: { hr_workspace_id: 1 } });
      reachedIds = [...new Set(placed.map((e) => e.hr_workspace_id as string | null).filter((x): x is string => !!x))];
      central = placed.some((e) => !e.hr_workspace_id) || placed.length < memberIds.length;
    }
    return {
      people: [...people].filter((m) => active.has(m)),
      hrWorkspaces: reachedIds.filter((id) => nameOf.has(id)).map((id) => ({ id, name: nameOf.get(id)! })),
      central,
    };
  }

  // 3. Status and retry ----------------------------------------------------------------------------------------------

  /** The workspace's access version (phones compare it). */
  async version(): Promise<number> {
    return this.db.tenant(async (tx) => ((await tx.collection('access_versions').findOne({}))?.version as number | undefined) ?? 0);
  }

  /**
   * Sync status for the Super Workspace (every record of the company) or an HR Workspace person (company-wide records
   * and those that reached their own HR Workspaces).
   */
  async list(q: AccessSyncQuery, visibleHrIds: string[] | 'all'): Promise<AccessSyncList> {
    return this.db.tenant(async (tx) => {
      const filter: Doc = visibleHrIds === 'all' ? {} : { $or: [{ scope: 'company' }, { hr_workspace_ids: { $in: visibleHrIds } }, { 'affected.hrWorkspaces.id': { $in: visibleHrIds } }] };
      const rows = await tx.collection('access_sync_events').find(q.status ? { ...filter, status: q.status } : filter, { sort: { created_at: -1 }, limit: q.limit });
      const counts = await this.counts(tx, filter);
      const version = ((await tx.collection('access_versions').findOne({}))?.version as number | undefined) ?? 0;
      return { items: rows.map((r) => view(r)), counts, version };
    });
  }

  /** Console: every company's sync records (or one company's), newest first, with the company name. */
  async listAll(q: AccessSyncQuery): Promise<AccessSyncList> {
    return this.db.platform(async (tx) => {
      const filter: Doc = q.tenantId ? { tenant_id: q.tenantId } : {};
      const rows = await tx.collection('access_sync_events').find(q.status ? { ...filter, status: q.status } : filter, { sort: { created_at: -1 }, limit: q.limit });
      const names = new Map((await tx.collection('tenants').find({ id: { $in: [...new Set(rows.map((r) => r.tenant_id).filter(Boolean))] } }, { projection: { name: 1 } })).map((t) => [t.id as string, t.name as string]));
      return { items: rows.map((r) => ({ ...view(r), tenantName: r.tenant_id ? (names.get(r.tenant_id) ?? null) : null })), counts: await this.counts(tx, filter), version: null };
    });
  }

  private async counts(tx: TenantTx | PlatformTx, filter: Doc): Promise<Record<AccessSyncStatus, number>> {
    const out = Object.fromEntries(ACCESS_SYNC_STATUSES.map((s) => [s, 0])) as Record<AccessSyncStatus, number>;
    const since = new Date(Date.now() - 30 * 86_400_000);
    for (const r of await tx.collection('access_sync_events').aggregate<{ id: AccessSyncStatus; n: number }>([{ $match: { ...filter, created_at: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }])) out[r.id] = r.n;
    return out;
  }

  /** Sends a failed (or waiting) record again now. Within one company when `tenantId` is given (Super Workspace). */
  async retry(id: string, tenantId: string | null): Promise<AccessSyncEventView> {
    await this.db.platform(async (tx) => {
      const r = await tx.collection('access_sync_events').findOne(tenantId ? { id, tenant_id: tenantId } : { id });
      if (!r) throw Errors.notFound('Sync record');
      if (r.status === 'delivered') throw Errors.conflict('already_delivered', 'This change already reached everyone it applies to.');
      await tx.collection('access_sync_events').updateOne({ id }, { $set: { status: 'pending', next_attempt_at: new Date() } });
      await this.audit.record(tx, { tenantId: r.tenant_id ?? null, action: 'access_sync.retried', resourceType: 'access_sync_event', resourceId: id, metadata: { attempts: r.attempts } });
    });
    await this.deliver(id).catch(() => undefined);
    const r = await this.db.platform((tx) => tx.collection('access_sync_events').findOne({ id }));
    return view(r!);
  }
}

function iso(d: unknown): string | null {
  return d ? new Date(d as string).toISOString() : null;
}

export function view(r: Doc): AccessSyncEventView {
  const level = r.level as AccessSyncLevel;
  const a = (r.affected ?? {}) as Doc;
  return {
    id: r.id, tenantId: r.tenant_id ?? null, createdAt: iso(r.created_at)!, level, levelLabel: ACCESS_SYNC_LEVEL_LABEL[level] ?? level,
    actorLabel: r.actor_label ?? null, areas: accessSyncAreas((r.tables ?? []) as string[]), actions: (r.actions ?? []) as string[], scope: r.scope,
    affected: { hrWorkspaces: (a.hrWorkspaces ?? []) as { id: string; name: string }[], central: Boolean(a.central), people: (a.people as number | undefined) ?? 0, ...(a.companies !== undefined ? { companies: a.companies as number } : {}) },
    status: r.status, attempts: r.attempts ?? 0, lastError: r.last_error ?? null,
    nextAttemptAt: r.status === 'retrying' || r.status === 'pending' ? iso(r.next_attempt_at) : null, deliveredAt: iso(r.delivered_at), version: r.version ?? null,
  };
}
