import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ACCESS_LEVEL_LABEL,
  type SamConnectCompanyRow,
  type SamConnectEventView,
  type SamConnectLaunch,
  type SamConnectLevel,
  type SamConnectOverview,
  type SamConnectPeopleCounts,
  type SamConnectPersonRow,
  type SamConnectPersonStatus,
  type SamConnectStatusView,
  type SamConnectSyncStatus,
  type SamConnectActivityView,
  type SamConnectFeatures,
  type SamConnectMyNoticesView,
  type SamConnectRelation,
  type SamConnectSettingsView,
  allSamConnectFeatures,
  andSamConnectFeatures,
  samConnectFeaturesOf,
  samConnectNotifyEffective,
  samConnectNotifyRulesOf,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { type DomainEvent, OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { probeSamConnect } from '../../platform/integrations/sam-connect-probe';
import { accessLevels } from '../employees/employee-view';
import { CONNECT_PEOPLE_BATCH, ConnectHttpError, type ConnectPersonInput, type ConnectWorkplaceActivity, SamConnectClient } from './sam-connect.client';

/**
 * What one company's people may use: Console's allowance, the Super Workspace's company choice and, for HR and
 * Employee Workspace, the choice for their level. A switch nobody set is on.
 */
export function samConnectFeaturesFor(row: Doc | undefined | null, level: SamConnectLevel | null): { company: SamConnectFeatures; person: SamConnectFeatures } {
  const settings = (row?.settings ?? {}) as { company?: unknown; levels?: Record<string, unknown> };
  const company = andSamConnectFeatures(samConnectFeaturesOf(row?.allowed), samConnectFeaturesOf(settings.company));
  const person = !level || level === 'super' ? company : andSamConnectFeatures(company, samConnectFeaturesOf(settings.levels?.[level]));
  return { company, person };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** Changes in SampCrew that can change who has a SampConnect account, or what it says. Each marks the company for a sync. */
export const SAM_CONNECT_TRIGGERS = [
  'tenant.created',
  'membership.created',
  'membership.activated',
  'membership.changed',
  'membership.roles_changed',
  'employee.created',
  'employee.changed',
  'employee.job_changed',
  'employee.transferred',
  'employee.exited',
  'hr_workspace.created',
  'hr_workspace.status_changed',
  'org.designation.changed',
  'subscription.changed',
] as const;

/** The worker looks for due companies this often. */
const TICK_MS = 5_000;
/** Every company is compared with SampConnect again this often, in case an event was missed. */
const RECONCILE_MS = 10 * 60_000;
/** How long a worker owns a company it took (also: two API servers never sync the same company at once). */
const LEASE_MS = 3 * 60_000;
/** Companies synced per tick. */
const PER_TICK = 5;

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const backoff = (attempts: number, baseMs: number, maxMs: number) => Math.min(baseMs * 2 ** Math.max(0, attempts - 1), maxMs);
const emptyCounts = (): SamConnectPeopleCounts => ({
  super: 0,
  hr: 0,
  employee: 0,
  total: 0,
  synced: 0,
  failed: 0,
  deactivated: 0,
  pending: 0,
});
const LEVEL_TITLE: Record<SamConnectLevel, string> = {
  super: ACCESS_LEVEL_LABEL.super_workspace,
  hr: ACCESS_LEVEL_LABEL.hr_workspace,
  employee: ACCESS_LEVEL_LABEL.employee_workspace,
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Desired extends ConnectPersonInput {
  membershipId: string;
  level: SamConnectLevel;
  hash: string;
}

/**
 * SampConnect in place of SampCrew Chat (23 December 2026).
 *
 * Provisioning: every company (Super Workspace) gets a SampConnect organization and every login (Super, HR and
 * Employee Workspace) an account, through SampConnect's partner API, with SampCrew as the source of truth. A change
 * that matters (a login added one at a time or by bulk import, activated, suspended, renamed, given another level, a
 * company suspended) marks the company "dirty"; a worker on each API server takes due companies under a lease and
 * sends what changed (people in calls of 100, each with a hash so unchanged people are not sent again). SampConnect's
 * calls are idempotent, so a retry never makes a second account. A failed company is retried with back-off, failed
 * people on the next pass, and every company is compared again every ten minutes. Every call is in the history.
 *
 * Launch: the signed-in person asks for a one-minute, one-use code (made by SampConnect with the company's module
 * key) and the browser opens SampConnect with it in the address fragment. No password or lasting credential is ever
 * passed. Signing out of SampCrew ends the SampConnect sessions SampCrew opened.
 *
 * SampCrew never reads a message, call, meeting or file of SampConnect.
 */
@Injectable()
export class SamConnectService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('SamConnect');
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastReconcile = 0;
  private readonly readyCache = new Map<string, { at: number; on: boolean }>();
  private health: {
    ok: boolean;
    detail: string;
    checkedAt: string;
    hash: string;
  } | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly integrations: PlatformIntegrationsService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    for (const type of SAM_CONNECT_TRIGGERS) this.outbox.subscribe(type, (e) => this.onChange(e));
    this.outbox.subscribe('auth.logged_out', (e) => this.onLoggedOut(e));
  }

  onApplicationBootstrap() {
    if (process.env.CREW_DISABLE_DISPATCHER === 'true') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  private async client() {
    const cfg = await this.integrations.samConnect();
    return cfg ? { cfg, http: new SamConnectClient(cfg.url, this.allowPrivate()) } : null;
  }

  // ─── Marking companies for a sync ─────────────────────────────────────────────────────────────────────────────────

  private async onChange(e: DomainEvent) {
    const tenantId = e.tenantId ?? (e.payload.tenantId as string | undefined) ?? null;
    if (tenantId) await this.markDirty(tenantId);
  }

  /** Something changed for this company: sync it soon (a company waiting after a failure keeps its back-off). */
  async markDirty(tenantId: string, opts: { now?: boolean } = {}) {
    const now = new Date();
    await this.db.platform(async (tx) => {
      const orgs = tx.collection('sam_connect_orgs');
      const row = await orgs.findOne({ tenant_id: tenantId }, { projection: { status: 1, next_attempt_at: 1 } });
      if (!row) {
        if (await tx.collection('tenants').exists({ id: tenantId }))
          await orgs.insert({
            tenant_id: tenantId,
            dirty_at: now,
            next_attempt_at: now,
          });
        return;
      }
      const waiting = row.status === 'failed' && !opts.now;
      await orgs.updateOne(
        { id: row.id },
        {
          $set: { dirty_at: now, ...(waiting ? {} : { next_attempt_at: now }) },
        },
      );
    });
    this.readyCache.delete(tenantId);
  }

  /** Gives every company a row and marks them all: the periodic comparison with SampConnect. */
  async markAll() {
    const now = new Date();
    await this.db.platform(async (tx) => {
      const orgs = tx.collection('sam_connect_orgs');
      const known = new Set(await orgs.distinct<string>('tenant_id'));
      const tenants = await tx.collection('tenants').find({}, { projection: { id: 1 } });
      for (const t of tenants)
        if (!known.has(t.id))
          await orgs.insert({
            tenant_id: t.id,
            dirty_at: now,
            next_attempt_at: now,
          });
      await orgs.update({ dirty_at: null }, { $set: { dirty_at: now } });
    });
  }

  // ─── Worker ───────────────────────────────────────────────────────────────────────────────────────────────────────

  /** One worker pass. Never throws: a failure is kept on the company and in the history. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const c = await this.client();
      if (!c) return 0;
      if (Date.now() - this.lastReconcile > RECONCILE_MS) {
        this.lastReconcile = Date.now();
        await this.markAll();
      }
      let n = 0;
      for (; n < PER_TICK; n++) {
        const row = await this.claim();
        if (!row) break;
        await this.syncCompany(row, c).catch((err: Error) => this.log.error(`Sync of ${row.tenant_id} failed: ${err.message}`));
      }
      return n;
    } catch (err) {
      this.log.error(`SampConnect worker: ${(err as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** Takes the company that is due longest, under a lease. */
  private claim(): Promise<Doc | undefined> {
    return this.db.platform(async (tx) => {
      const orgs = tx.collection('sam_connect_orgs');
      const now = new Date();
      const next = await orgs.findOne({ dirty_at: { $ne: null }, next_attempt_at: { $lte: now } }, { sort: { next_attempt_at: 1 } });
      if (!next) return undefined;
      const took = await orgs.updateOne({ id: next.id, next_attempt_at: next.next_attempt_at }, { $set: { next_attempt_at: new Date(now.getTime() + LEASE_MS) } });
      return took ? next : undefined;
    });
  }

  /** Syncs one company now (Console "Sync now", the launch of someone not synced yet, tests). */
  async syncNow(tenantId: string): Promise<SamConnectSyncStatus> {
    const c = await this.client();
    if (!c) throw Errors.badRequest('sam_connect_off', 'SampConnect is not set up. Add it in Console > Integrations.');
    await this.markDirty(tenantId, { now: true });
    const row = await this.db.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }));
    if (!row) throw Errors.notFound('Company');
    return this.syncCompany(row, c);
  }

  private moduleKey(row: Doc): string | null {
    if (!row.module_key_enc) return null;
    try {
      return (
        JSON.parse(decryptField(row.module_key_enc, this.config.fieldKeys)) as {
          apiKey: string;
        }
      ).apiKey;
    } catch {
      return null;
    }
  }

  private async event(tenantId: string | null, kind: string, ok: boolean, detail: string, counts?: Record<string, number>, durationMs?: number) {
    await this.db
      .platform((tx) =>
        tx.collection('sam_connect_events').insert({
          tenant_id: tenantId,
          kind,
          ok,
          detail: detail.slice(0, 1000),
          counts: counts ?? null,
          duration_ms: durationMs ?? null,
        }),
      )
      .catch((e: Error) => this.log.warn(`History not written: ${e.message}`));
  }

  /** What SampCrew says this company's people should be in SampConnect. */
  private async desired(tenantId: string, orgActive: boolean, disabled: boolean, row: Doc) {
    return this.db.tenant(
      async (tx) => {
        const tenant = await tx.collection('tenants').findOne({});
        const memberships = await tx.collection('memberships').find(
          { status: { $in: ['active', 'suspended'] } },
          {
            projection: { user_id: 1, status: 1, created_at: 1 },
            sort: { created_at: 1 },
          },
        );
        const ids = memberships.map((m) => m.id as string);
        const levels = await accessLevels(tx, ids);
        const users = new Map((await (await tx.users()).find({ id: { $in: memberships.map((m) => m.user_id) } }, { projection: { email: 1, full_name: 1 } })).map((u) => [u.id as string, u]));
        const employees = await tx.collection('employees').find({ membership_id: { $in: ids } }, { projection: { membership_id: 1, current_designation_id: 1 } });
        const designationIds = employees.map((e) => e.current_designation_id).filter(Boolean);
        const designations = new Map(
          (designationIds.length ? await tx.collection('designations').find({ id: { $in: designationIds } }, { projection: { name: 1 } }) : []).map((d) => [d.id as string, d.name as string]),
        );
        const designationOf = new Map(employees.map((e) => [e.membership_id as string, designations.get(e.current_designation_id) ?? null]));
        const people: Desired[] = [];
        let owner: Desired | null = null;
        for (const m of memberships) {
          const u = users.get(m.user_id);
          const email = String(u?.email ?? '').toLowerCase();
          const name = String(u?.full_name ?? '').trim();
          if (!u || !EMAIL.test(email) || !name) continue;
          const level = levels.get(m.id) ?? 'employee';
          const designation = designationOf.get(m.id);
          const p: Omit<Desired, 'hash'> = {
            membershipId: m.id,
            externalUserId: m.user_id,
            email,
            name: name.slice(0, 120),
            title: `${LEVEL_TITLE[level]}${designation ? ` · ${designation}` : ''}`.slice(0, 120),
            // Super Workspace runs the company, so it administers the organization; HR and Employee Workspaces are members.
            role: level === 'super' ? 'admin' : 'member',
            status: m.status === 'active' && orgActive && !disabled ? 'active' : 'deactivated',
            level,
            // Workplace switches for this person's level (SampConnect turns them into the person's feature rules).
            features: samConnectFeaturesFor(row, level).person,
          };
          const d = {
            ...p,
            hash: createHash('sha256')
              .update(JSON.stringify([p.email, p.name, p.title, p.role, p.status, p.features]))
              .digest('hex'),
          };
          people.push(d);
          if (!owner && level === 'super' && m.status === 'active') owner = d;
        }
        return { tenant, people, owner };
      },
      { tenantId },
    );
  }

  /** Brings one company's organization and people in line with SampCrew. Returns where the company stands. */
  private async syncCompany(row: Doc, c: { cfg: { partnerKey: string }; http: SamConnectClient }): Promise<SamConnectSyncStatus> {
    const tenantId = row.tenant_id as string;
    const started = new Date();
    const finish = async (status: SamConnectSyncStatus, set: Doc, opts: { clean: boolean; retryInMs?: number }) => {
      await this.db.platform(async (tx) => {
        const orgs = tx.collection('sam_connect_orgs');
        await orgs.updateOne(
          { id: row.id },
          {
            $set: {
              status,
              last_sync_at: new Date(),
              ...set,
              next_attempt_at: new Date(Date.now() + (opts.retryInMs ?? 0)),
            },
          },
        );
        // A change that came in while this sync ran keeps the company dirty.
        if (opts.clean) await orgs.updateOne({ id: row.id, dirty_at: { $lte: started } }, { $set: { dirty_at: null } });
      });
      this.readyCache.delete(tenantId);
      return status;
    };
    const failed = async (detail: string) => {
      const attempts = (row.attempts ?? 0) + 1;
      await this.event(tenantId, 'sync', false, detail, undefined, Date.now() - started.getTime());
      return finish('failed', { last_error: detail.slice(0, 1000), attempts }, { clean: false, retryInMs: backoff(attempts, 30_000, 60 * 60_000) });
    };

    let data: Awaited<ReturnType<SamConnectService['desired']>>;
    try {
      const tenantStatus = await this.db.platform((tx) => tx.collection('tenants').findOne({ id: tenantId }, { projection: { status: 1 } }));
      if (!tenantStatus) return finish('failed', { last_error: 'The company no longer exists' }, { clean: true });
      data = await this.desired(tenantId, tenantStatus.status === 'active', Boolean(row.disabled), row);
    } catch (e) {
      return failed(`Could not read the company's logins: ${(e as Error).message}`);
    }
    const { tenant, people, owner } = data;
    if (!owner) {
      const detail = "Waiting for an active Super Workspace login: it becomes the organization's owner in SampConnect.";
      return finish('pending', { last_error: detail }, { clean: false, retryInMs: 10 * 60_000 });
    }
    if (row.disabled && !row.connect_tenant_id) return finish('disabled', { last_error: null }, { clean: true });

    // The organization (made once; renamed, suspended or reactivated with the company).
    const key = this.moduleKey(row);
    let org;
    try {
      org = await c.http.upsertOrg(c.cfg.partnerKey, tenantId, {
        name: String(tenant?.name ?? 'Company')
          .slice(0, 120)
          .padEnd(2, '.'),
        owner: {
          externalUserId: owner.externalUserId,
          email: owner.email,
          name: owner.name,
        },
        issueModuleKey: !key,
        status: tenant?.status === 'active' && !row.disabled ? 'active' : 'suspended',
        features: samConnectFeaturesFor(row, null).company,
      });
    } catch (e) {
      return failed(`Organization: ${(e as Error).message}`);
    }
    await this.db.platform((tx) =>
      tx.collection('sam_connect_orgs').updateOne(
        { id: row.id },
        {
          $set: {
            connect_tenant_id: org.tenantId,
            connect_slug: org.slug,
            ...(org.moduleKey
              ? {
                  module_key_enc: encryptField(
                    JSON.stringify({
                      apiKey: org.moduleKey.connectApiKey,
                      signingSecret: org.moduleKey.signingSecret,
                    }),
                    this.config.fieldKeys,
                  ),
                }
              : {}),
          },
        },
      ),
    );
    if (org.created) await this.event(tenantId, 'organization', true, `Organization ${org.slug} made in SampConnect`);

    // People: only what changed since the last successful send, plus anyone who failed or left.
    const saved = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId }));
    const byMembership = new Map(saved.map((p) => [p.membership_id as string, p]));
    const wanted = new Set(people.map((p) => p.membershipId));
    const send: Desired[] = [];
    for (const p of people) {
      const prev = byMembership.get(p.membershipId);
      if (!prev && p.status !== 'active') continue;
      if (!prev || prev.hash !== p.hash || prev.status === 'failed' || prev.status === 'pending') send.push(p);
    }
    // Logins that are gone from SampCrew (deleted, or still only invited again): their accounts are deactivated, kept.
    for (const prev of saved) {
      if (wanted.has(prev.membership_id) || prev.status === 'deactivated') continue;
      send.push({
        membershipId: prev.membership_id,
        externalUserId: prev.user_id,
        email: prev.email,
        name: prev.name ?? prev.email,
        title: null,
        role: 'member',
        status: 'removed',
        level: prev.level,
        hash: 'removed',
      });
    }
    const tally: Record<string, number> = {
      sent: send.length,
      created: 0,
      linked: 0,
      updated: 0,
      unchanged: 0,
      deactivated: 0,
      failed: 0,
    };
    let httpError: string | null = null;
    for (let i = 0; i < send.length; i += CONNECT_PEOPLE_BATCH) {
      const batch = send.slice(i, i + CONNECT_PEOPLE_BATCH);
      let results;
      try {
        results = (
          await c.http.upsertPeople(
            c.cfg.partnerKey,
            tenantId,
            batch.map(({ externalUserId, email, name, title, role, status, features }) => ({
              externalUserId,
              email,
              name,
              title,
              role,
              status,
              ...(features ? { features } : {}),
            })),
          )
        ).results;
      } catch (e) {
        httpError = `People ${i + 1}-${i + batch.length}: ${(e as Error).message}`;
        await this.db.platform(async (tx) => {
          for (const p of batch)
            await tx.collection('sam_connect_people').upsert(
              { tenant_id: tenantId, membership_id: p.membershipId },
              {
                tenant_id: tenantId,
                membership_id: p.membershipId,
                user_id: p.externalUserId,
                email: p.email,
                name: p.name,
                level: p.level,
                status: 'pending',
                last_error: httpError,
              },
              { $set: { last_error: httpError } },
            );
        });
        if (e instanceof ConnectHttpError && (e.status === 401 || e.status === 404)) break;
        continue;
      }
      const byExt = new Map(results.map((r) => [r.externalUserId, r]));
      await this.db.platform(async (tx) => {
        for (const p of batch) {
          const r = byExt.get(p.externalUserId);
          const outcome = r?.outcome ?? 'failed';
          tally[outcome] = (tally[outcome] ?? 0) + 1;
          const status: SamConnectPersonStatus = outcome === 'failed' ? 'failed' : outcome === 'deactivated' || p.status !== 'active' ? 'deactivated' : 'synced';
          const set = {
            user_id: p.externalUserId,
            email: p.email,
            name: p.name,
            level: p.level,
            status,
            outcome,
            last_error: outcome === 'failed' ? (r?.error ?? 'SampConnect did not answer for this person').slice(0, 500) : null,
            ...(outcome === 'failed'
              ? {}
              : {
                  hash: p.hash,
                  synced_at: new Date(),
                  connect_user_id: r?.userId ?? null,
                }),
          };
          await tx.collection('sam_connect_people').upsert({ tenant_id: tenantId, membership_id: p.membershipId }, { tenant_id: tenantId, membership_id: p.membershipId, ...set }, { $set: set });
        }
      });
    }

    const counts = await this.counts(tenantId);
    const detail = httpError
      ? httpError
      : send.length
        ? `${send.length} sent: ${tally.created} created, ${tally.linked} linked to existing accounts, ${tally.updated} updated, ${tally.deactivated} deactivated, ${tally.failed} failed`
        : 'Already in step';
    if (send.length || httpError) await this.event(tenantId, 'sync', !httpError && !tally.failed, detail, tally, Date.now() - started.getTime());
    if (httpError) {
      const attempts = (row.attempts ?? 0) + 1;
      return finish('failed', { people: counts, last_error: httpError.slice(0, 1000), attempts }, { clean: false, retryInMs: backoff(attempts, 30_000, 60 * 60_000) });
    }
    if (counts.failed) {
      const attempts = (row.attempts ?? 0) + 1;
      return finish(
        'attention',
        {
          people: counts,
          last_error: `${counts.failed} ${counts.failed === 1 ? 'person' : 'people'} could not be given an account (Console > SampConnect lists why)`,
          attempts,
          last_success_at: new Date(),
        },
        { clean: false, retryInMs: backoff(attempts, 60_000, 6 * 60 * 60_000) },
      );
    }
    return finish(
      row.disabled ? 'disabled' : 'synced',
      {
        people: counts,
        last_error: null,
        attempts: 0,
        last_success_at: new Date(),
      },
      { clean: true },
    );
  }

  private async counts(tenantId: string): Promise<SamConnectPeopleCounts> {
    const rows = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId }, { projection: { level: 1, status: 1 } }));
    const c = emptyCounts();
    for (const r of rows) {
      c.total++;
      c[r.status as SamConnectPersonStatus]++;
      if (r.status !== 'deactivated') c[r.level as SamConnectLevel]++;
    }
    return c;
  }

  // ─── The signed-in person ─────────────────────────────────────────────────────────────────────────────────────────

  /** Is SampConnect ready for this company (organization made, launch key kept, not switched off)? Cached 15 seconds. */
  async readyFor(tenantId: string): Promise<boolean> {
    const hit = this.readyCache.get(tenantId);
    if (hit && Date.now() - hit.at < 15_000) return hit.on;
    const cfg = await this.integrations.samConnect();
    const row = cfg ? await this.db.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }, { projection: { module_key_enc: 1, disabled: 1 } })) : undefined;
    const on = Boolean(cfg && row?.module_key_enc && !row.disabled);
    this.readyCache.set(tenantId, { at: Date.now(), on });
    return on;
  }

  async status(): Promise<SamConnectStatusView> {
    const actor = requestContext.tenantActor();
    const cfg = await this.integrations.samConnect();
    if (!cfg)
      return {
        on: false,
        ready: false,
        origin: null,
        reason: 'SampConnect is not set up for SampCrew yet.',
        chatReadOnly: false,
        fullApp: false,
      };
    const origin = new URL(cfg.url).origin;
    // One after the other: a transaction runs one command at a time.
    const [row, person] = await this.db.platform(async (tx) => [
      await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }),
      await tx.collection('sam_connect_people').findOne({
        tenant_id: actor.tenantId,
        membership_id: actor.membershipId,
      }),
    ]);
    if (row?.disabled)
      return {
        on: false,
        ready: false,
        origin,
        reason: 'SampConnect is switched off for your company.',
        chatReadOnly: false,
        fullApp: false,
      };
    const companyReady = Boolean(row?.module_key_enc);
    const ready = companyReady && person?.status === 'synced';
    const reason = ready
      ? null
      : !companyReady
        ? "Your company's SampConnect is being set up. It opens here within a minute or two."
        : person?.status === 'failed'
          ? `Your SampConnect account could not be made: ${person.last_error ?? 'unknown reason'}. Your Super Workspace or SampCrew support can see why.`
          : 'Your SampConnect account is being made. Try again in a moment.';
    const fullApp = samConnectFeaturesFor(row, (person?.level as SamConnectLevel) ?? 'employee').person.fullApp;
    return { on: true, ready, origin, reason, chatReadOnly: companyReady, fullApp };
  }

  /** A one-minute, one-use address that opens SampConnect signed in as the person asking. */
  async launch(view: 'embed' | 'tab', mode: 'workplace' | 'full' = view === 'embed' ? 'workplace' : 'full'): Promise<SamConnectLaunch> {
    const actor = requestContext.tenantActor();
    const c = await this.client();
    if (!c) throw Errors.badRequest('sam_connect_off', 'SampConnect is not set up for SampCrew yet.');
    const load = () =>
      this.db.platform(async (tx) => [
        await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }),
        await tx.collection('sam_connect_people').findOne({
          tenant_id: actor.tenantId,
          membership_id: actor.membershipId,
        }),
      ]);
    let [row, person] = await load();
    if (row?.disabled) throw Errors.forbiddenCode('sam_connect_disabled', 'SampConnect is switched off for your company.');
    if (mode === 'full' && !samConnectFeaturesFor(row, (person?.level as SamConnectLevel) ?? 'employee').person.fullApp)
      throw Errors.forbiddenCode('sam_connect_full_off', 'Full SampConnect is switched off for you. Your workplace chat still opens here.');
    // Someone added a moment ago, before the worker reached them: make their account now rather than make them wait.
    if (!row?.module_key_enc || person?.status !== 'synced') {
      await this.syncNow(actor.tenantId);
      [row, person] = await load();
    }
    const key = row ? this.moduleKey(row) : null;
    if (!key || person?.status !== 'synced')
      throw Errors.conflict(
        'sam_connect_not_ready',
        person?.last_error ? `Your SampConnect account could not be made: ${person.last_error}` : (row?.last_error ?? 'Your SampConnect account is not ready yet. Try again in a moment.'),
      );
    try {
      const t = await c.http.launch(key, actor.userId, view, mode);
      return { url: t.url, expiresAt: t.expiresAt };
    } catch (e) {
      const detail = (e as Error).message;
      await this.event(actor.tenantId, 'launch', false, `Could not open SampConnect: ${detail}`);
      if (e instanceof ConnectHttpError && e.status === 401) {
        // The launch key stopped working (renewed in SampConnect): ask for a new one on the next sync.
        await this.db.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ id: row!.id }, { $set: { module_key_enc: null } }));
        await this.markDirty(actor.tenantId, { now: true });
      }
      throw Errors.badRequest('sam_connect_unreachable', `SampConnect could not be opened: ${detail}`);
    }
  }

  // ─── Help & Support conversations ─────────────────────────────────────────────────────────────────────────────────

  /** The partner client for Help & Support's queue, or null when SampConnect is not set up. */
  async partner(): Promise<{ partnerKey: string; http: SamConnectClient } | null> {
    const c = await this.client();
    return c ? { partnerKey: c.cfg.partnerKey, http: c.http } : null;
  }

  /** The company's launch key (null: not made yet or switched off). */
  async companyKey(tenantId: string): Promise<string | null> {
    const row = await this.db.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }));
    return row && !row.disabled ? this.moduleKey(row) : null;
  }

  /** Opens SampConnect straight in a conversation, as a given SampConnect account of a company (a person, or the support agent). */
  async launchInto(tenantId: string, externalUserId: string, conversationId: string, view: 'embed' | 'tab'): Promise<SamConnectLaunch> {
    const c = await this.client();
    if (!c) throw Errors.badRequest('sam_connect_off', 'SampConnect is not set up for SampCrew yet.');
    const key = await this.companyKey(tenantId);
    if (!key) throw Errors.conflict('sam_connect_not_ready', "The company's SampConnect is not ready yet. Try again in a moment.");
    try {
      const t = await c.http.launch(key, externalUserId, view, 'workplace', conversationId);
      return { url: t.url, expiresAt: t.expiresAt };
    } catch (e) {
      throw Errors.badRequest('sam_connect_unreachable', `SampConnect could not be opened: ${(e as Error).message}`);
    }
  }

  // ─── Workplace notices and settings ───────────────────────────────────────────────────────────────────────────────

  private readonly activityCache = new Map<string, { at: number; value: ConnectWorkplaceActivity }>();

  /**
   * SampConnect workplace notices for the signed-in person. SampConnect answers only with activity from people SampCrew
   * linked (never the person's personal Network); here every sender is checked again against SampCrew's live records
   * (an active login of this company), labelled by what they are to the person (reporting manager, HR, Super Workspace,
   * colleague), and the company's rules and the person's choices are applied. Nothing is stored.
   */
  async activity(): Promise<SamConnectActivityView> {
    const actor = requestContext.tenantActor();
    const off: SamConnectActivityView = {
      on: false,
      unread: 0,
      chats: [],
      calls: [],
      meetings: [],
      deliver: { desktop: false, sound: false, preview: false },
      features: allSamConnectFeatures(false),
      at: new Date().toISOString(),
    };
    const c = await this.client();
    if (!c) return off;
    const [row, person] = await this.db.platform(async (tx) => [
      await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }),
      await tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: actor.membershipId }),
    ]);
    if (!row?.module_key_enc || row.disabled || person?.status !== 'synced') return off;
    const features = samConnectFeaturesFor(row, person.level as SamConnectLevel).person;
    const notice = samConnectNotifyEffective(samConnectNotifyRulesOf(row.settings?.notify), person.notify_prefs);
    const key = `${actor.tenantId}:${actor.userId}:${notice.preview ? 1 : 0}`;
    let a = this.activityCache.get(key);
    if (!a || Date.now() - a.at > 5_000) {
      try {
        a = { at: Date.now(), value: await c.http.activity(c.cfg.partnerKey, actor.tenantId, actor.userId, notice.preview) };
      } catch (e) {
        this.log.warn(`SampConnect activity not read: ${(e as Error).message}`);
        return { ...off, on: true, features };
      }
      this.activityCache.set(key, a);
      if (this.activityCache.size > 5_000) this.activityCache.delete(this.activityCache.keys().next().value!);
    }
    const act = a.value;
    const senders = [...new Set([...act.chats.map((x) => x.last.sender.externalUserId), ...act.calls.map((x) => x.caller.externalUserId), ...act.meetings.map((x) => x.organizer.externalUserId)])];
    const relation = await this.relations(actor.tenantId, actor.membershipId, senders);
    const who = (s: { externalUserId: string; name: string }) => {
      const r = relation.get(s.externalUserId);
      return r ? { name: s.name, relation: r } : null;
    };
    const chats = features.chat
      ? act.chats.flatMap((x) => {
          const sender = who(x.last.sender);
          if (!sender || x.muted) return [];
          const byKind = notice[x.kind === 'direct' ? 'direct' : 'group'];
          const byPerson = sender.relation !== 'colleague' && notice[sender.relation];
          if (!byKind && !byPerson) return [];
          return [
            {
              conversationId: x.conversationId,
              kind: x.kind,
              name: x.name,
              unread: x.unread,
              mentioned: x.mentioned,
              sender,
              messageId: x.last.messageId,
              at: x.last.at,
              preview: notice.preview ? x.last.preview : null,
            },
          ];
        })
      : [];
    const calls = act.calls.flatMap((x) => {
      const caller = who(x.caller);
      const allowed = x.media === 'video' ? features.videoCalls && notice.video_call : features.voiceCalls && notice.voice_call;
      return caller && allowed ? [{ callId: x.callId, media: x.media, caller, startedAt: x.startedAt }] : [];
    });
    const meetings =
      features.meetings && notice.meetings
        ? act.meetings.flatMap((x) => {
            const organizer = who(x.organizer);
            return organizer ? [{ meetingId: x.meetingId, title: x.title, startsAt: x.startsAt, endsAt: x.endsAt, organizer, response: x.response, status: x.status, changedAt: x.changedAt }] : [];
          })
        : [];
    return {
      on: true,
      unread: chats.reduce((n, x) => n + x.unread, 0),
      chats,
      calls,
      meetings,
      deliver: { desktop: notice.desktop, sound: notice.sound, preview: notice.preview },
      features,
      at: act.generatedAt,
    };
  }

  /**
   * What each sender is to this person, from SampCrew's own records: only active logins of this company count. The
   * reporting manager and HR manager come from the person's employee record; HR and Super Workspace from access levels.
   */
  private async relations(tenantId: string, membershipId: string, userIds: string[]): Promise<Map<string, SamConnectRelation>> {
    if (!userIds.length) return new Map();
    return this.db.tenant(
      async (tx) => {
        const members = await tx.collection('memberships').find({ user_id: { $in: userIds }, status: 'active' }, { projection: { user_id: 1 } });
        const levels = await accessLevels(
          tx,
          members.map((m) => m.id),
        );
        const me = await tx.collection('employees').findOne({ membership_id: membershipId }, { projection: { current_manager_employee_id: 1, hr_manager_employee_id: 1 } });
        const bossIds = [me?.current_manager_employee_id, me?.hr_manager_employee_id].filter(Boolean);
        const bosses = bossIds.length ? await tx.collection('employees').find({ id: { $in: bossIds } }, { projection: { membership_id: 1 } }) : [];
        const membershipOf = new Map(bosses.map((e) => [e.id as string, e.membership_id as string]));
        const managerMembership = me?.current_manager_employee_id ? membershipOf.get(me.current_manager_employee_id) : undefined;
        const hrMembership = me?.hr_manager_employee_id ? membershipOf.get(me.hr_manager_employee_id) : undefined;
        const out = new Map<string, SamConnectRelation>();
        for (const m of members) {
          const level = levels.get(m.id) ?? 'employee';
          out.set(
            m.user_id as string,
            m.id === managerMembership ? 'manager' : m.id === hrMembership || level === 'hr' ? 'hr' : level === 'super' ? 'super' : 'colleague',
          );
        }
        return out;
      },
      { tenantId },
    );
  }

  /** Super Workspace: what the company uses and which notices SampCrew shows. */
  async settings(tenantId: string): Promise<SamConnectSettingsView> {
    const row = await this.db.platform((tx) => tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }, { projection: { allowed: 1, settings: 1 } }));
    const s = (row?.settings ?? {}) as { company?: unknown; levels?: Record<string, unknown>; notify?: unknown };
    return {
      allowed: samConnectFeaturesOf(row?.allowed),
      company: samConnectFeaturesOf(s.company),
      levels: { hr: samConnectFeaturesOf(s.levels?.hr), employee: samConnectFeaturesOf(s.levels?.employee) },
      notify: samConnectNotifyRulesOf(s.notify),
    };
  }

  async saveSettings(tenantId: string, input: { company: SamConnectFeatures; levels: { hr: SamConnectFeatures; employee: SamConnectFeatures }; notify: Record<string, string> }) {
    const before = await this.settings(tenantId);
    await this.db.platform(async (tx) => {
      const r = await tx.collection('sam_connect_orgs').updateOne({ tenant_id: tenantId }, { $set: { settings: input } });
      if (!r) throw Errors.conflict('sam_connect_not_ready', "Your company's SampConnect is not set up yet.");
      await this.audit.record(tx, {
        tenantId,
        action: 'sam_connect.settings_changed',
        resourceType: 'sam_connect',
        resourceId: tenantId,
        changes: { before: { company: before.company, levels: before.levels, notify: before.notify }, after: input },
      });
    });
    this.activityCache.clear();
    await this.markDirty(tenantId, { now: true });
    void this.tick();
    return this.settings(tenantId);
  }

  /** The signed-in person's SampConnect notices in SampCrew. */
  async myNotices(): Promise<SamConnectMyNoticesView> {
    const actor = requestContext.tenantActor();
    const [row, person] = await this.db.platform(async (tx) => [
      await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }, { projection: { allowed: 1, settings: 1 } }),
      await tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: actor.membershipId }, { projection: { notify_prefs: 1, level: 1 } }),
    ]);
    const rules = samConnectNotifyRulesOf(row?.settings?.notify);
    return {
      rules,
      effective: samConnectNotifyEffective(rules, person?.notify_prefs),
      features: samConnectFeaturesFor(row, (person?.level as SamConnectLevel) ?? 'employee').person,
    };
  }

  async saveMyNotices(prefs: Record<string, boolean>): Promise<SamConnectMyNoticesView> {
    const actor = requestContext.tenantActor();
    await this.db.platform(async (tx) => {
      const person = await tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: actor.membershipId }, { projection: { notify_prefs: 1 } });
      if (!person) throw Errors.conflict('sam_connect_not_ready', 'Your SampConnect account is not ready yet.');
      await tx.collection('sam_connect_people').updateOne({ id: person.id }, { $set: { notify_prefs: { ...(person.notify_prefs ?? {}), ...prefs } } });
    });
    for (const k of this.activityCache.keys()) if (k.startsWith(`${actor.tenantId}:${actor.userId}:`)) this.activityCache.delete(k);
    return this.myNotices();
  }

  /** Signing out of SampCrew ends the SampConnect sessions SampCrew opened for that person (not their phone app). */
  private async onLoggedOut(e: DomainEvent) {
    const userId = e.payload.userId as string | undefined;
    if (!e.tenantId || !userId) return;
    const c = await this.client();
    if (!c) return;
    const person = await this.db.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: e.tenantId, user_id: userId, status: 'synced' }, { projection: { id: 1 } }));
    if (!person) return;
    try {
      const r = await c.http.signOut(c.cfg.partnerKey, e.tenantId, userId);
      await this.event(e.tenantId, 'sign_out', true, `Signed out of SampCrew: ${r.ended} SampConnect session(s) opened from SampCrew ended`);
    } catch (err) {
      // Not retried: the SampConnect session still ends when it expires, and a sign-out is not worth failing an event for.
      await this.event(e.tenantId, 'sign_out', false, `Sign-out not passed on: ${(err as Error).message}`);
    }
  }

  // ─── Console Admin and Super Workspace views ──────────────────────────────────────────────────────────────────────

  private companyRow(r: Doc, t: Doc | undefined, configured: boolean): SamConnectCompanyRow {
    const people = {
      ...emptyCounts(),
      ...(r.people ?? {}),
    } as SamConnectPeopleCounts;
    return {
      tenantId: r.tenant_id,
      name: t?.name ?? '',
      slug: t?.slug ?? '',
      tenantStatus: t?.status ?? 'closed',
      syncStatus: !configured ? 'not_configured' : r.disabled ? 'disabled' : r.status,
      connectSlug: r.connect_slug ?? null,
      people,
      lastSyncAt: iso(r.last_sync_at),
      lastSuccessAt: iso(r.last_success_at),
      lastError: r.last_error ?? null,
      nextAttemptAt: r.dirty_at ? iso(r.next_attempt_at) : null,
      attempts: r.attempts ?? 0,
      allowed: samConnectFeaturesOf(r.allowed),
    };
  }

  private async healthCheck(cfg: { url: string; partnerKey: string; hash: string }) {
    if (this.health && this.health.hash === cfg.hash && Date.now() - new Date(this.health.checkedAt).getTime() < 60_000) return this.health;
    let ok = true;
    let detail: string;
    try {
      detail = await probeSamConnect(cfg.url, cfg.partnerKey, this.allowPrivate(), new URL(this.config.WEB_PUBLIC_URL).origin);
    } catch (e) {
      ok = false;
      detail = (e as Error).message;
    }
    this.health = {
      ok,
      detail,
      checkedAt: new Date().toISOString(),
      hash: cfg.hash,
    };
    return this.health;
  }

  async overview(): Promise<SamConnectOverview> {
    const cfg = await this.integrations.samConnect();
    const saved = await this.integrations.resolve('sam_connect');
    const { rows, tenants, events } = await this.db.platform(async (tx) => {
      const rows = await tx.collection('sam_connect_orgs').find({}, { sort: { updated_at: -1 } });
      const tenants = new Map((await tx.collection('tenants').find({}, { projection: { name: 1, slug: 1, status: 1 } })).map((t) => [t.id as string, t]));
      const events = await tx.collection('sam_connect_events').find({}, { sort: { created_at: -1 }, limit: 50 });
      return { rows, tenants, events };
    });
    const companies = rows.map((r) => this.companyRow(r, tenants.get(r.tenant_id), Boolean(cfg)));
    const totals = {
      ...emptyCounts(),
      companies: tenants.size,
      connected: 0,
      companiesFailing: 0,
    };
    for (const co of companies) {
      if (co.connectSlug) totals.connected++;
      if (co.syncStatus === 'failed' || co.syncStatus === 'attention') totals.companiesFailing++;
      for (const k of Object.keys(totals) as (keyof SamConnectPeopleCounts)[]) if (k in co.people) totals[k] += co.people[k];
    }
    const lastSuccess =
      companies
        .map((c) => c.lastSuccessAt)
        .filter(Boolean)
        .sort()
        .pop() ?? null;
    const health = cfg ? await this.healthCheck(cfg) : null;
    return {
      configured: saved.source === 'console' && Boolean(saved.settings.url),
      enabled: Boolean(cfg),
      url: (saved.settings.url as string | undefined) ?? null,
      health: health ? { ok: health.ok, detail: health.detail, checkedAt: health.checkedAt } : null,
      totals,
      lastSuccessAt: lastSuccess,
      companies,
      events: events.map((e) => this.eventView(e, tenants.get(e.tenant_id))),
    };
  }

  private eventView(e: Doc, t: Doc | undefined): SamConnectEventView {
    return {
      id: e.id,
      tenantId: e.tenant_id ?? null,
      companyName: t?.name ?? null,
      kind: e.kind,
      ok: e.ok,
      detail: e.detail,
      counts: e.counts ?? null,
      durationMs: e.duration_ms ?? null,
      at: iso(e.created_at)!,
    };
  }

  async events(q: { tenantId?: string; failedOnly?: 'true' | 'false' }): Promise<SamConnectEventView[]> {
    return this.db.platform(async (tx) => {
      const rows = await tx.collection('sam_connect_events').find(
        {
          ...(q.tenantId ? { tenant_id: q.tenantId } : {}),
          ...(q.failedOnly === 'true' ? { ok: false } : {}),
        },
        { sort: { created_at: -1 }, limit: 200 },
      );
      const tenants = new Map(
        (
          await tx.collection('tenants').find(
            {
              id: {
                $in: [...new Set(rows.map((r) => r.tenant_id).filter(Boolean))],
              },
            },
            { projection: { name: 1 } },
          )
        ).map((t) => [t.id as string, t]),
      );
      return rows.map((r) => this.eventView(r, tenants.get(r.tenant_id)));
    });
  }

  /** People of one company and where each stands (names and emails only, never anything from SampConnect). */
  async people(tenantId: string): Promise<SamConnectPersonRow[]> {
    const rows = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId }, { sort: { status: 1, name: 1 } }));
    return rows.map((r) => ({
      membershipId: r.membership_id,
      name: r.name ?? '',
      email: r.email ?? '',
      level: r.level,
      status: r.status,
      outcome: r.outcome ?? null,
      error: r.last_error ?? null,
      syncedAt: iso(r.synced_at),
    }));
  }

  async company(tenantId: string): Promise<SamConnectCompanyRow> {
    const cfg = await this.integrations.samConnect();
    const [row, t] = await this.db.platform(async (tx) => [
      await tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }),
      await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1, slug: 1, status: 1 } }),
    ]);
    if (!t) throw Errors.notFound('Company');
    return this.companyRow(row ?? { tenant_id: tenantId, status: 'pending', people: {} }, t, Boolean(cfg));
  }

  /** Console: sync one company now. */
  async consoleSync(tenantId: string) {
    const status = await this.syncNow(tenantId);
    await this.db.platform((tx) =>
      this.audit.record(tx, {
        tenantId: null,
        action: 'platform.sam_connect_synced',
        resourceType: 'company',
        resourceId: tenantId,
        metadata: { status },
      }),
    );
    return this.company(tenantId);
  }

  /** Console: compare every company with SampConnect on the next passes of the worker. */
  async consoleSyncAll() {
    if (!(await this.integrations.samConnect())) throw Errors.badRequest('sam_connect_off', 'SampConnect is not set up. Add it in Console > Integrations.');
    await this.markAll();
    await this.db.platform(async (tx) => {
      await tx.collection('sam_connect_orgs').update({ status: { $ne: 'failed' } }, { $set: { next_attempt_at: new Date() } });
      await this.audit.record(tx, {
        tenantId: null,
        action: 'platform.sam_connect_sync_all',
        resourceType: 'platform_integration',
        resourceId: 'sam_connect',
      });
    });
    void this.tick();
    return { queued: true };
  }

  /** Console: what one company's people may use (the Super Workspace chooses within it). */
  async consoleSetAllowed(tenantId: string, allowed: SamConnectFeatures) {
    await this.db.platform(async (tx) => {
      const before = await tx.collection('sam_connect_orgs').findOne({ tenant_id: tenantId }, { projection: { allowed: 1 } });
      if (!before) throw Errors.notFound('SampConnect organization for this company');
      await tx.collection('sam_connect_orgs').updateOne({ tenant_id: tenantId }, { $set: { allowed } });
      await this.audit.record(tx, {
        tenantId: null,
        action: 'platform.sam_connect_allowed_changed',
        resourceType: 'company',
        resourceId: tenantId,
        changes: { before: samConnectFeaturesOf(before.allowed), after: allowed },
      });
    });
    this.activityCache.clear();
    await this.markDirty(tenantId, { now: true });
    void this.tick();
    return this.company(tenantId);
  }

  /** Console: switch SampConnect off (accounts deactivated, never deleted) or on again for one company. */
  async consoleSetDisabled(tenantId: string, disabled: boolean) {
    await this.markDirty(tenantId, { now: true });
    await this.db.platform(async (tx) => {
      await tx.collection('sam_connect_orgs').updateOne({ tenant_id: tenantId }, { $set: { disabled, attempts: 0 } });
      await this.audit.record(tx, {
        tenantId: null,
        action: disabled ? 'platform.sam_connect_disabled' : 'platform.sam_connect_enabled',
        resourceType: 'company',
        resourceId: tenantId,
      });
    });
    this.readyCache.delete(tenantId);
    void this.tick();
    return this.company(tenantId);
  }

  /** The address the Web Portal may show inside its pages (its Content Security Policy), or null. */
  async publicOrigin(): Promise<{ origin: string | null }> {
    const cfg = await this.integrations.samConnect();
    return { origin: cfg ? new URL(cfg.url).origin : null };
  }
}
