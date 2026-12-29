import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ACCESS_LEVEL_LABEL,
  type SamConnectAccessView,
  type SamConnectCompanyRow,
  type SamConnectConnectionResult,
  type SamConnectEventView,
  type SamConnectFeatures,
  type SamConnectLaunch,
  type SamConnectLevel,
  type SamConnectOverview,
  type SamConnectPeopleCounts,
  type SamConnectPersonRow,
  type SamConnectPersonStatus,
  type SamConnectStatusView,
  type SamConnectSyncStatus,
  samConnectFeaturesOf,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { type DomainEvent, OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { probeSamConnect, samConnectWebOrigin } from '../../platform/integrations/sam-connect-probe';
import { accessLevels } from '../employees/employee-view';
import { CONNECT_PEOPLE_BATCH, ConnectHttpError, type ConnectPersonInput, SamConnectClient } from './sam-connect.client';

/** What Console allows one company's people to use in SampConnect (a switch nobody set is on). */
export function samConnectCompanyFeatures(row: Doc | undefined | null): SamConnectFeatures {
  return samConnectFeaturesOf(row?.allowed);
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
/** Every company's people are compared with SampConnect this often (only changed people are sent; v2 section 6.2). */
const RECONCILE_MS = 60_000;
/** How long a worker owns a company it took (also: two API servers never sync the same company at once). */
const LEASE_MS = 3 * 60_000;
/** Companies synced per tick (v2: at most 25 organizations per tick). */
const PER_TICK = 25;
/**
 * The version of the organization call. 2: with emailProved (master prompt v2). A company last sent with an older
 * version is sent again once, so SampConnect can join an existing organization and put old doubles together.
 */
const ORG_VERSION = 2;
/** Console admins appear in each company's SampConnect under this id prefix (role guest). */
export const OPERATOR_PREFIX = 'operator:';
const E164 = /^\+[1-9]\d{6,14}$/;

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const backoff = (attempts: number, baseMs: number, maxMs: number) => Math.min(baseMs * 2 ** Math.max(0, attempts - 1), maxMs);
/** Organizations: 1, 2, 4 ... 60 minutes (v2 section 6.2). */
const orgBackoff = (attempts: number) => backoff(attempts, 60_000, 60 * 60_000);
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
  async markAll(opts: { retryFailed?: boolean } = {}) {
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
      // A new connection (or SampConnect switched on again): companies that failed to reach it try again at once,
      // except those SampConnect closed (they wait for someone to press Sync).
      if (opts.retryFailed) await orgs.update({ status: 'failed', last_error: { $not: /^Closed in SampConnect/ } }, { $set: { next_attempt_at: now, attempts: 0 } });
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
  private async desired(tenantId: string, orgActive: boolean, disabled: boolean, off: Set<string>, proved: Set<string>) {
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
        const employees = await tx.collection('employees').find({ membership_id: { $in: ids } }, { projection: { membership_id: 1, current_designation_id: 1, phone: 1 } });
        const phoneOf = new Map(employees.map((e) => [e.membership_id as string, String(e.phone ?? '').replace(/[\s()-]/g, '')]));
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
          const phone = phoneOf.get(m.id);
          const p: Omit<Desired, 'hash'> = {
            membershipId: m.id,
            externalUserId: m.user_id,
            email,
            // Only what SampCrew itself proved: an invitation or reset link, or single sign-on (never a guess).
            emailProved: proved.has(m.user_id as string),
            name: name.slice(0, 120),
            ...(phone && E164.test(phone) ? { phone } : {}),
            title: `${LEVEL_TITLE[level]}${designation ? ` · ${designation}` : ''}`.slice(0, 120),
            // Super Workspace runs the company, so it administers the organization; HR and Employee Workspaces are members.
            role: level === 'super' ? 'admin' : 'member',
            status: m.status === 'active' && orgActive && !disabled && !off.has(m.id) ? 'active' : 'deactivated',
            level,
          };
          const d = {
            ...p,
            hash: createHash('sha256')
              .update(JSON.stringify([p.email, p.emailProved, p.name, p.title, p.phone ?? null, p.role, p.status]))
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
      return finish('failed', { last_error: detail.slice(0, 1000), attempts }, { clean: false, retryInMs: orgBackoff(attempts) });
    };

    let data: Awaited<ReturnType<SamConnectService['desired']>>;
    try {
      const tenantStatus = await this.db.platform((tx) => tx.collection('tenants').findOne({ id: tenantId }, { projection: { status: 1 } }));
      if (!tenantStatus) return finish('failed', { last_error: 'The company no longer exists' }, { clean: true });
      // People the Super Workspace switched SampConnect off for (their account is deactivated, kept).
      const offRows = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId, off: true }, { projection: { membership_id: 1 } }));
      // Whose email SampCrew itself proved (read here: a workspace never sees this field).
      const proved = await this.db.platform(async (tx) => {
        const userIds = await tx.collection('memberships').distinct<string>('user_id', { tenant_id: tenantId });
        return new Set(await tx.collection('users').distinct<string>('id', { id: { $in: userIds }, email_verified_at: { $ne: null } }));
      });
      data = await this.desired(tenantId, tenantStatus.status === 'active', Boolean(row.disabled), new Set(offRows.map((r) => r.membership_id as string)), proved);
    } catch (e) {
      return failed(`Could not read the company's logins: ${(e as Error).message}`);
    }
    const { tenant, people, owner } = data;
    if (!owner) {
      const detail = 'The organisation has no owner yet: it needs an active Super Workspace login, which becomes its owner in SampConnect.';
      return finish('pending', { last_error: detail }, { clean: false, retryInMs: 10 * 60_000 });
    }
    if (row.disabled && !row.connect_tenant_id) return finish('disabled', { last_error: null }, { clean: true });

    // The organization (made once; renamed, suspended or reactivated with the company). Unchanged and already sent
    // with this version: skipped.
    const key = this.moduleKey(row);
    const orgBody = {
      name: String(tenant?.name ?? 'Company')
        .slice(0, 120)
        .padEnd(2, '.'),
      owner: { externalUserId: owner.externalUserId, email: owner.email, name: owner.name, emailProved: Boolean(owner.emailProved) },
      issueModuleKey: !key,
      status: (tenant?.status === 'active' && !row.disabled ? 'active' : 'suspended') as 'active' | 'suspended',
      features: samConnectCompanyFeatures(row),
    };
    // issueModuleKey is left out: asking for the key once must not make the next comparison send the organization again.
    const { issueModuleKey: _ask, ...orgSame } = orgBody;
    const orgHash = createHash('sha256').update(JSON.stringify([ORG_VERSION, orgSame])).digest('hex');
    if (!key || !row.connect_tenant_id || row.org_hash !== orgHash || (row.org_version ?? 0) < ORG_VERSION) {
      let org;
      try {
        org = await c.http.upsertOrg(c.cfg.partnerKey, tenantId, orgBody);
      } catch (e) {
        if (e instanceof ConnectHttpError && e.status === 409 && /archived|closed_by_sampconnect|closed/i.test(e.message)) {
          // Closed in SampConnect: shown in the Console, not retried until someone presses Sync.
          const detail = `Closed in SampConnect: ${e.message}`;
          await this.event(tenantId, 'organization', false, detail);
          return finish('failed', { last_error: detail.slice(0, 1000), attempts: (row.attempts ?? 0) + 1 }, { clean: true, retryInMs: 365 * 24 * 60 * 60_000 });
        }
        return failed(`Organization: ${(e as Error).message}`);
      }
      await this.db.platform((tx) =>
        tx.collection('sam_connect_orgs').updateOne(
          { id: row.id },
          {
            $set: {
              connect_tenant_id: org.tenantId,
              connect_slug: org.slug,
              org_hash: orgHash,
              org_version: ORG_VERSION,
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
      else if ((row.org_version ?? 0) < ORG_VERSION) await this.event(tenantId, 'organization', true, `Organization ${org.slug} sent again with proved emails (SampConnect joins an existing organization of the same owner)`);
      if (!key && !org.moduleKey) return failed('SampConnect did not return the launch key for this organization. Press Sync to ask again.');
    }
    // The plan dates (SampConnect runs reminders, grace and lock from them). 404 from an older SampConnect is tolerated.
    await this.sendPlan(row, tenantId, c).catch((e: Error) => this.log.warn(`Plan not sent for ${tenantId}: ${e.message}`));

    // People: only what changed since the last successful send, plus anyone who failed or left.
    const saved = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId }));
    const byMembership = new Map(saved.map((p) => [p.membership_id as string, p]));
    const wanted = new Set(people.map((p) => p.membershipId));
    const send: Desired[] = [];
    for (const p of people) {
      const prev = byMembership.get(p.membershipId);
      // Nobody is given a SampConnect account only to have it switched off.
      if ((!prev || (prev.status === 'pending' && !prev.connect_user_id)) && p.status !== 'active') continue;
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
            batch.map(({ externalUserId, email, emailProved, name, title, phone, role, status }) => ({
              externalUserId,
              email,
              emailProved: Boolean(emailProved),
              name,
              title,
              ...(phone ? { phone } : {}),
              role,
              status,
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

    // Console admins as guests, each with a direct chat with the company's Super Workspace (not counted in people).
    if (!httpError) await this.syncGuests(row, tenantId, people, c).catch((e: Error) => this.event(tenantId, 'guests', false, `Console admins not sent: ${e.message}`));

    const counts = await this.counts(tenantId);
    const detail = httpError
      ? httpError
      : send.length
        ? `${send.length} sent: ${tally.created} created, ${tally.linked} linked to existing accounts, ${tally.updated} updated, ${tally.deactivated} deactivated, ${tally.failed} failed`
        : 'Already in step';
    if (send.length || httpError) await this.event(tenantId, 'sync', !httpError && !tally.failed, detail, tally, Date.now() - started.getTime());
    if (httpError) {
      const attempts = (row.attempts ?? 0) + 1;
      return finish('failed', { people: counts, last_error: httpError.slice(0, 1000), attempts }, { clean: false, retryInMs: orgBackoff(attempts) });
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

  /** Sends the company's plan name and end dates when they changed (v2 section 9). */
  private async sendPlan(row: Doc, tenantId: string, c: { cfg: { partnerKey: string }; http: SamConnectClient }) {
    const plan = await this.db.tenant(
      async (tx) => {
        const sub = await tx.collection('subscriptions').findOne({}, { sort: { created_at: -1 } });
        if (!sub) return null;
        const p = sub.plan_id ? await tx.collection('plans').findOne({ id: sub.plan_id }, { projection: { name: 1 } }) : null;
        const end = sub.status === 'trialing' ? sub.trial_ends_on : sub.status === 'cancelled' || sub.cancel_at_period_end ? sub.current_period_end : sub.current_period_end;
        return { planName: String(p?.name ?? 'SampCrew').slice(0, 80), endsAt: end ? new Date(end).toISOString() : null };
      },
      { tenantId },
    );
    if (!plan) return;
    const hash = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
    if (row.plan_hash === hash) return;
    try {
      await c.http.setPlan(c.cfg.partnerKey, tenantId, plan);
    } catch (e) {
      // An older SampConnect without plan dates: nothing to do there.
      if (!(e instanceof ConnectHttpError && e.status === 404)) throw e;
    }
    await this.db.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ id: row.id }, { $set: { plan_hash: hash } }));
    await this.event(tenantId, 'plan', true, `Plan sent: ${plan.planName}, ${plan.endsAt ? `ends ${plan.endsAt.slice(0, 10)}` : 'no end date'}`);
  }

  /**
   * Every active Console admin is a guest in each ready company's SampConnect (operator:<id>, "<name> (SampCrew
   * Console)"), with a direct chat with the company's active Super Workspace logins; a disabled admin is deactivated.
   * Someone whose email is already a member of the company is not added twice. Guests take no seat and are not counted.
   */
  private async syncGuests(row: Doc, tenantId: string, people: Desired[], c: { cfg: { partnerKey: string }; http: SamConnectClient }) {
    const [admins, saved] = await this.db.platform(async (tx) => [
      await tx.collection('platform_admins').find({}, { projection: { email: 1, full_name: 1, status: 1 } }),
      await tx.collection('sam_connect_guests').find({ tenant_id: tenantId }),
    ]);
    const memberEmails = new Set(people.map((p) => p.email));
    const supers = people.filter((p) => p.level === 'super' && p.status === 'active').map((p) => p.externalUserId);
    const byAdmin = new Map(saved.map((g) => [g.admin_id as string, g]));
    const send: (ConnectPersonInput & { adminId: string; hash: string })[] = [];
    for (const a of admins) {
      const email = String(a.email ?? '').toLowerCase();
      if (!EMAIL.test(email) || memberEmails.has(email)) continue;
      const active = a.status === 'active' && row.disabled !== true;
      const name = `${String(a.full_name ?? '').trim() || email} (SampCrew Console)`.slice(0, 120);
      const p = { externalUserId: `${OPERATOR_PREFIX}${a.id}`, email, name, title: 'SampCrew Console', role: 'guest' as const, status: active ? ('active' as const) : ('deactivated' as const), dmWith: supers };
      const hash = createHash('sha256').update(JSON.stringify(p)).digest('hex');
      const prev = byAdmin.get(a.id);
      if (!prev && !active) continue;
      if (!prev || prev.hash !== hash || prev.status === 'failed' || prev.status === 'pending') send.push({ ...p, adminId: a.id, hash });
    }
    for (let i = 0; i < send.length; i += CONNECT_PEOPLE_BATCH) {
      const batch = send.slice(i, i + CONNECT_PEOPLE_BATCH);
      const { results } = await c.http.upsertPeople(
        c.cfg.partnerKey,
        tenantId,
        batch.map(({ adminId: _a, hash: _h, ...p }) => p),
      );
      const byExt = new Map(results.map((r) => [r.externalUserId, r]));
      await this.db.platform(async (tx) => {
        for (const g of batch) {
          const r = byExt.get(g.externalUserId);
          const failed = !r || r.outcome === 'failed';
          const set = {
            email: g.email,
            name: g.name,
            status: failed ? 'failed' : g.status === 'active' ? 'synced' : 'deactivated',
            last_error: failed ? (r?.error ?? 'SampConnect did not answer for this Console admin').slice(0, 500) : null,
            ...(failed ? {} : { hash: g.hash, synced_at: new Date(), connect_user_id: r?.userId ?? null }),
          };
          await tx.collection('sam_connect_guests').upsert({ tenant_id: tenantId, admin_id: g.adminId }, { tenant_id: tenantId, admin_id: g.adminId, ...set }, { $set: set });
        }
      });
    }
    const guests = await this.db.platform((tx) => tx.collection('sam_connect_guests').count({ tenant_id: tenantId, status: 'synced' }));
    await this.db.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ id: row.id }, { $set: { guests } }));
    if (send.length) await this.event(tenantId, 'guests', true, `${send.length} Console admin(s) sent as guests`);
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

  /** The chat state for the signed-in person (v2 section 6.3): OFF, PENDING, READY or FAILED, in plain words. */
  async status(): Promise<SamConnectStatusView> {
    const actor = requestContext.tenantActor();
    const cfg = await this.integrations.samConnect();
    const view = (state: SamConnectStatusView['state'], message: string | null, extra: Partial<SamConnectStatusView> = {}): SamConnectStatusView => ({
      state,
      message,
      account: null,
      origin: null,
      fullApp: false,
      on: state !== 'OFF',
      ready: state === 'READY',
      ...extra,
    });
    if (!cfg) return view('OFF', 'SampConnect is not set up on this SampCrew yet. Ask the Console to add it.');
    // One after the other: a transaction runs one command at a time.
    const [row, person] = await this.db.platform(async (tx) => [
      await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }),
      await tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: actor.membershipId }),
    ]);
    if (row?.disabled) return view('OFF', 'SampConnect is not given to your company.');
    if (person?.off) return view('OFF', 'Your Super Workspace has turned SampConnect off for you.');
    const origin = await this.frameOrigin();
    const extra = { origin, fullApp: samConnectCompanyFeatures(row).fullApp, account: person?.status === 'synced' ? { name: person.name ?? '', email: person.email ?? '' } : null };
    if (person?.status === 'failed') return view('FAILED', `Your SampConnect account could not be made: ${person.last_error ?? 'unknown reason'}`, extra);
    if (row?.status === 'failed' && !row.module_key_enc) return view('FAILED', `SampConnect is not ready for your company: ${row.last_error ?? 'unknown reason'}`, extra);
    if (!row?.module_key_enc || person?.status !== 'synced') return view('PENDING', "Your company's SampConnect is being set up. Opening it makes it now.", extra);
    return view('READY', null, extra);
  }

  /**
   * A one-minute, one-use address that opens SampConnect signed in as the person asking (v2 section 6.4, in this order):
   * not set up, colleague unavailable, not given, off for you, organization not ready (made now), this person (and the
   * colleague) synced now so the first click works, account failed, then SampConnect's launch.
   */
  async launch(input: { view: 'embed' | 'tab'; conversationId?: string; withUserId?: string; withMembershipId?: string }): Promise<SamConnectLaunch> {
    const actor = requestContext.tenantActor();
    const c = await this.client();
    if (!c) throw Errors.unavailable('SAMPCONNECT_OFF', 'SampConnect is not set up on this SampCrew yet. Ask the Console to add it.');
    if (input.withMembershipId) {
      const m = await this.db.tenant((tx) => tx.collection('memberships').findOne({ id: input.withMembershipId, status: 'active' }, { projection: { user_id: 1 } }), { tenantId: actor.tenantId });
      if (!m) throw Errors.forbiddenCode('SAMPCONNECT_PERSON_UNAVAILABLE', 'You cannot chat with this person in SampConnect.');
      input = { view: input.view, withUserId: m.user_id as string };
    }
    if (input.withUserId) {
      const colleague = input.withUserId === actor.userId ? null : await this.db.tenant((tx) => tx.collection('memberships').findOne({ user_id: input.withUserId, status: 'active' }, { projection: { id: 1 } }), { tenantId: actor.tenantId });
      const off = colleague ? await this.db.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: colleague.id, off: true }, { projection: { id: 1 } })) : null;
      if (!colleague || off) throw Errors.forbiddenCode('SAMPCONNECT_PERSON_UNAVAILABLE', 'You cannot chat with this person in SampConnect.');
    }
    const load = () =>
      this.db.platform(async (tx) => [
        await tx.collection('sam_connect_orgs').findOne({ tenant_id: actor.tenantId }),
        await tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, membership_id: actor.membershipId }),
      ]);
    let [row, person] = await load();
    if (row?.disabled) throw Errors.forbiddenCode('SAMPCONNECT_NOT_GIVEN', 'SampConnect is not given to your company.');
    if (person?.off) throw Errors.forbiddenCode('SAMPCONNECT_OFF_FOR_YOU', 'Your Super Workspace has turned SampConnect off for you.');
    if (input.view === 'tab' && !samConnectCompanyFeatures(row).fullApp) throw Errors.forbiddenCode('SAMPCONNECT_FULL_OFF', 'Full SampConnect is not given to your company. It still opens here.');
    // Someone added a moment ago, or a colleague not reached yet: sync now rather than make them wait.
    const colleagueSynced = input.withUserId ? await this.db.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: actor.tenantId, user_id: input.withUserId, status: 'synced' }, { projection: { id: 1 } })) : true;
    if (!row?.module_key_enc || person?.status !== 'synced' || !colleagueSynced) {
      await this.syncNow(actor.tenantId);
      [row, person] = await load();
    }
    const key = row ? this.moduleKey(row) : null;
    if (!key) throw Errors.unavailable('SAMPCONNECT_NOT_READY', `SampConnect is not ready for your company yet${row?.last_error ? `: ${row.last_error}` : '. Try again in a moment.'}`);
    if (person?.status === 'failed') throw Errors.unavailable('SAMPCONNECT_ACCOUNT_FAILED', `Your SampConnect account could not be made: ${person.last_error ?? 'unknown reason'}`);
    if (person?.status !== 'synced') throw Errors.unavailable('SAMPCONNECT_NOT_READY', 'Your SampConnect account is being made. Try again in a moment.');
    const open = (k: string) => c.http.launch(k, actor.userId, { view: input.view, conversationId: input.conversationId, withUser: input.withUserId });
    try {
      let t;
      try {
        t = await open(key);
      } catch (e) {
        if (!(e instanceof ConnectHttpError && e.status === 401)) throw e;
        // The launch key stopped working (renewed or lost in SampConnect): ask for a new one now and try once more.
        await this.db.platform((tx) => tx.collection('sam_connect_orgs').updateOne({ id: row!.id }, { $set: { module_key_enc: null } }));
        await this.syncNow(actor.tenantId);
        [row] = await load();
        const renewed = row ? this.moduleKey(row) : null;
        if (!renewed) throw e;
        t = await open(renewed);
      }
      return { url: t.url, origin: new URL(t.url).origin };
    } catch (e) {
      const detail = (e as Error).message;
      await this.event(actor.tenantId, 'launch', false, `Could not open SampConnect: ${detail}`);
      if (e instanceof ConnectHttpError && e.status === 401) await this.markDirty(actor.tenantId, { now: true });
      if (e instanceof ConnectHttpError && e.status === 404 && (input.conversationId || input.withUserId)) throw Errors.notFound('That SampConnect chat');
      throw Errors.unavailable('SAMPCONNECT_UNREACHABLE', `SampConnect could not be opened: ${detail}`);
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
    if (!c) throw Errors.unavailable('SAMPCONNECT_OFF', 'SampConnect is not set up on this SampCrew yet. Ask the Console to add it.');
    const key = await this.companyKey(tenantId);
    if (!key) throw Errors.unavailable('SAMPCONNECT_NOT_READY', "The company's SampConnect is not ready yet. Try again in a moment.");
    try {
      const t = await c.http.launch(key, externalUserId, { view, conversationId });
      return { url: t.url, origin: new URL(t.url).origin };
    } catch (e) {
      throw Errors.unavailable('SAMPCONNECT_UNREACHABLE', `SampConnect could not be opened: ${(e as Error).message}`);
    }
  }

  // ─── Super Workspace: SampConnect off or on per person or team (no connection options) ──────────────────────────

  async access(tenantId: string): Promise<SamConnectAccessView> {
    const saved = await this.db.platform((tx) => tx.collection('sam_connect_people').find({ tenant_id: tenantId }, { projection: { membership_id: 1, off: 1, status: 1 } }));
    const byMembership = new Map(saved.map((p) => [p.membership_id as string, p]));
    return this.db.tenant(
      async (tx) => {
        const memberships = await tx.collection('memberships').find({ status: 'active' }, { projection: { user_id: 1, department_id: 1 }, sort: { created_at: 1 } });
        const ids = memberships.map((m) => m.id as string);
        const levels = await accessLevels(tx, ids);
        const users = new Map((await (await tx.users()).find({ id: { $in: memberships.map((m) => m.user_id) } }, { projection: { email: 1, full_name: 1 } })).map((u) => [u.id as string, u]));
        const employees = await tx.collection('employees').find({ membership_id: { $in: ids } }, { projection: { membership_id: 1, current_department_id: 1 } });
        // The team is the employee record's department, else the login's own.
        const deptOf = new Map<string, string | null>(memberships.map((m) => [m.id as string, (m.department_id as string | null) ?? null]));
        for (const e of employees) if (e.current_department_id) deptOf.set(e.membership_id as string, e.current_department_id as string);
        const deptIds = [...new Set([...deptOf.values()].filter(Boolean))] as string[];
        const depts = new Map((deptIds.length ? await tx.collection('departments').find({ id: { $in: deptIds } }, { projection: { name: 1 } }) : []).map((d) => [d.id as string, d.name as string]));
        const people = memberships.flatMap((m) => {
          const u = users.get(m.user_id);
          if (!u) return [];
          const p = byMembership.get(m.id);
          const departmentId = deptOf.get(m.id) ?? null;
          return [
            {
              membershipId: m.id as string,
              userId: m.user_id as string,
              name: String(u.full_name ?? ''),
              email: String(u.email ?? ''),
              level: levels.get(m.id) ?? 'employee',
              departmentId,
              departmentName: departmentId ? (depts.get(departmentId) ?? null) : null,
              off: Boolean(p?.off),
              account: (p?.status as SamConnectPersonStatus | undefined) ?? null,
            },
          ];
        });
        const teams = [...depts.entries()]
          .map(([id, name]) => ({ id, name, people: people.filter((p) => p.departmentId === id).length, off: people.filter((p) => p.departmentId === id && p.off).length }))
          .sort((x, y) => x.name.localeCompare(y.name));
        return { people, teams };
      },
      { tenantId },
    );
  }

  async setAccess(tenantId: string, input: { membershipIds?: string[]; departmentIds?: string[]; off: boolean }): Promise<SamConnectAccessView> {
    const view = await this.access(tenantId);
    const chosen = new Set(input.membershipIds ?? []);
    const depts = new Set(input.departmentIds ?? []);
    const targets = view.people.filter((p) => chosen.has(p.membershipId) || (p.departmentId && depts.has(p.departmentId)));
    if (!targets.length) throw Errors.badRequest('nobody_chosen', 'Nobody in your company matches that choice.');
    await this.db.platform(async (tx) => {
      for (const p of targets)
        await tx.collection('sam_connect_people').upsert(
          { tenant_id: tenantId, membership_id: p.membershipId },
          { tenant_id: tenantId, membership_id: p.membershipId, user_id: p.userId, email: p.email, name: p.name, level: p.level, status: 'pending', off: input.off },
          { $set: { off: input.off } },
        );
      await this.audit.record(tx, {
        tenantId,
        action: input.off ? 'sam_connect.people_switched_off' : 'sam_connect.people_switched_on',
        resourceType: 'sam_connect',
        resourceId: tenantId,
        metadata: { people: targets.length, membershipIds: targets.map((p) => p.membershipId).slice(0, 200), departmentIds: [...depts] },
      });
    });
    await this.markDirty(tenantId, { now: true });
    void this.tick();
    return this.access(tenantId);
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
      guests: r.guests ?? 0,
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

  // ─── Console: the one connection code (v2 section 5.1) ──────────────────────────────────────────────────────────

  private webOrigins(): string[] {
    return [new URL(this.config.WEB_PUBLIC_URL).origin];
  }

  /** Saves the code (address + key, sealed), switches SampConnect on and tests it, which also sends SampCrew's address. */
  async saveConnection(connectionCode: string): Promise<SamConnectConnectionResult> {
    await this.integrations.save('sam_connect', { enabled: true, connectionCode });
    this.originCache = null;
    this.health = null;
    const result = await this.testConnection();
    if (result.ok) await this.markAll({ retryFailed: true });
    void this.tick();
    return result;
  }

  async testConnection(): Promise<SamConnectConnectionResult> {
    const saved = await this.integrations.resolve('sam_connect');
    if (!saved.settings.url || !saved.secrets.partnerKey) throw Errors.badRequest('SAMPCONNECT_OFF', 'Paste the connection code from SampConnect Console > Connected apps first.');
    const r = await this.integrations.test('sam_connect', { enabled: saved.enabled, url: saved.settings.url }, {});
    const detail = r.detail.replace(/ \(\d+ ms\)$/, '');
    this.originCache = null;
    await this.event(null, 'connection_test', r.ok, detail);
    return { ok: r.ok, detail, origins: this.webOrigins(), originsSent: r.ok && detail.includes('now opens inside') };
  }

  /** The global on/off (the connection stays saved). */
  async setGlobal(enabled: boolean) {
    const saved = await this.integrations.resolve('sam_connect');
    if (!saved.settings.url) throw Errors.badRequest('SAMPCONNECT_OFF', 'Paste the connection code from SampConnect Console > Connected apps first.');
    await this.integrations.save('sam_connect', { enabled, url: saved.settings.url });
    if (enabled) {
      await this.markAll({ retryFailed: true });
      void this.tick();
    }
    return this.overview();
  }

  private originCache: { at: number; hash: string; origin: string | null } | null = null;

  /**
   * SampConnect's web origin for the Web Portal's frame-src (webUrl from GET /v1/partner/me, cached up to 5 minutes).
   * Fails closed: null while SampConnect is off or does not answer, so no other origin can be framed.
   */
  async frameOrigin(): Promise<string | null> {
    const cfg = await this.integrations.samConnect();
    if (!cfg) return null;
    const hit = this.originCache;
    if (hit && hit.hash === cfg.hash && Date.now() - hit.at < (hit.origin ? 5 * 60_000 : 30_000)) return hit.origin;
    const origin = await samConnectWebOrigin(cfg.url, cfg.partnerKey, this.allowPrivate());
    this.originCache = { at: Date.now(), hash: cfg.hash, origin };
    return origin;
  }

  /** GET /public/sampconnect-frame (and the older /public/sam-connect/origin). */
  async publicOrigin(): Promise<{ origin: string | null }> {
    return { origin: await this.frameOrigin() };
  }

  /**
   * Console: opens SampConnect as the Console admin asking, a guest in this company's organization (made now if
   * needed), on the direct chat with the company's Super Workspace when there is one. Audited.
   */
  async consoleChat(tenantId: string): Promise<SamConnectLaunch> {
    const admin = requestContext.platformActor();
    const c = await this.client();
    if (!c) throw Errors.unavailable('SAMPCONNECT_OFF', 'SampConnect is not set up on this SampCrew yet.');
    let guest = await this.db.platform((tx) => tx.collection('sam_connect_guests').findOne({ tenant_id: tenantId, admin_id: admin.adminId }));
    if (guest?.status !== 'synced') {
      await this.syncNow(tenantId);
      guest = await this.db.platform((tx) => tx.collection('sam_connect_guests').findOne({ tenant_id: tenantId, admin_id: admin.adminId }));
    }
    const key = await this.companyKey(tenantId);
    if (!key) throw Errors.unavailable('SAMPCONNECT_NOT_READY', "This company's SampConnect is not ready yet.");
    if (guest?.status !== 'synced') throw Errors.unavailable('SAMPCONNECT_ACCOUNT_FAILED', guest?.last_error ? `You could not be added to this company's SampConnect: ${guest.last_error}` : 'Your email is already a member of this company, or you could not be added as a guest yet.');
    const owner = await this.db.platform((tx) => tx.collection('sam_connect_people').findOne({ tenant_id: tenantId, level: 'super', status: 'synced' }, { sort: { created_at: 1 }, projection: { user_id: 1 } }));
    try {
      const t = await c.http.launch(key, `${OPERATOR_PREFIX}${admin.adminId}`, { view: 'tab', ...(owner ? { withUser: owner.user_id as string } : {}) });
      await this.db.platform((tx) => this.audit.record(tx, { tenantId: null, action: 'platform.sam_connect_chat_opened', resourceType: 'company', resourceId: tenantId }));
      return { url: t.url, origin: new URL(t.url).origin };
    } catch (e) {
      throw Errors.unavailable('SAMPCONNECT_UNREACHABLE', `SampConnect could not be opened: ${(e as Error).message}`);
    }
  }
}
