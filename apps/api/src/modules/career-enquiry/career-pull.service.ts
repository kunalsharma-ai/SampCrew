import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { CAREER_PULL_EVERY_MIN, careerPullBase, type CareerPullInput } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { AppError, Errors } from '../../platform/http/errors';
import { checkUrlShape, safeRequest } from '../integrations/safe-http';
import { CareerAccessService } from './career-access.service';
import type { Doc } from './career-common';
import { CareerSyncService } from './career-sync.service';

/** Applications on one page of the website's read API (it allows up to 500). */
const PAGE = 100;
/** Pages read in one run, so one run never goes on for ever (the next run carries on where this one stopped). */
const MAX_PAGES = 50;
/** An application submitted longer ago than this, fetched later, comes in quietly (no "new application" notices). */
const FRESH_MS = 24 * 3_600_000;
/** CVs fetched straight away when someone presses Fetch now; the rest follow from the queue within seconds. */
const FILES_NOW = 10;

export interface PullResult {
  ok: boolean;
  message: string;
  read: number;
  imported: number;
  alreadyHere: number;
  failed: number;
  at: string;
}

const s = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

/**
 * One application from the website's read API (GET /api/v1/sampforce/leads?type=careers), turned into the same
 * payload the website pushes to SampCrew, so both roads use one field mapping and one duplicate check (by the
 * website's application id). Fields with no place of their own travel in `extra` and show on the application.
 */
export function leadToPayload(l: Doc): Doc {
  const c = (l.contact ?? {}) as Doc;
  const other = (l.otherFields && typeof l.otherFields === 'object' ? l.otherFields : {}) as Doc;
  const extra = { ...(l.extraFields && typeof l.extraFields === 'object' ? l.extraFields : {}) } as Doc;
  for (const [k, v] of Object.entries(other)) {
    if (['position', 'role', 'location', 'linkedin'].includes(k)) continue;
    if (v !== null && typeof v !== 'object' && s(v)) extra[k] = v;
  }
  if (s(c.company) && !extra.currentCompany) extra.currentCompany = c.company;
  if (s(c.designation) && !extra.currentDesignation) extra.currentDesignation = c.designation;
  const careers = (l.careers ?? {}) as Doc;
  const cv = l.cv && typeof l.cv === 'object' && s((l.cv as Doc).url) ? { name: s((l.cv as Doc).name) || null, size: (l.cv as Doc).size ?? null, url: s((l.cv as Doc).url) } : null;
  return {
    source: 'website-read', externalId: s(l.id), appliedAt: s(l.createdAt) || null, type: 'application',
    name: s(c.name) || [s(c.firstName), s(c.lastName)].filter(Boolean).join(' '), email: s(c.email), phone: s(c.phone), countryCode: s(c.countryCode),
    department: s(careers.department), position: s(other.position) || s(other.role) || s(careers.department), experience: s(careers.experience),
    location: s(other.location) || s(c.country), message: s((l.enquiry as Doc | undefined)?.message), linkedin: s(other.linkedin),
    ...(Object.keys(extra).length ? { extra } : {}),
    cv,
  };
}

/**
 * Fetching applications from the website (read only). Runs every few minutes for each company that saved a website
 * read key, and when Super Workspace presses "Fetch now". The first run reads everything the website has ever
 * received; later runs read from the newest application already seen. Nothing is ever sent or changed on the website.
 */
@Injectable()
export class CareerPullService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('CareerPull');
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private readonly running = new Set<string>();

  constructor(
    private readonly db: DatabaseService,
    private readonly access: CareerAccessService,
    private readonly audit: AuditService,
    private readonly sync: CareerSyncService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true' || this.config.CREW_ENV === 'test') return;
    this.timer = setInterval(() => void this.runDue().catch((err: Error) => this.logger.error(`Career fetch tick failed: ${err.message}`)), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Every company whose last fetch is older than CAREER_PULL_EVERY_MIN. Exposed for tests. */
  async runDue(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      const before = new Date(Date.now() - CAREER_PULL_EVERY_MIN * 60_000);
      const due = await this.db.platform((tx) => tx.collection('career_integrations').find(
        { enabled: true, pull_enabled: true, pull_key_enc: { $ne: null }, $or: [{ last_pull_at: null }, { last_pull_at: { $lt: before } }] },
        { projection: { tenant_id: 1 }, limit: 50 },
      ));
      for (const d of due) await this.pull(d.tenant_id as string, { manual: false }).catch((err: Error) => this.logger.warn(`Career fetch for ${d.tenant_id} failed: ${err.message}`));
      return due.length;
    } finally {
      this.ticking = false;
    }
  }

  // Settings (Super Workspace) -------------------------------------------------------------------------------------

  async save(input: CareerPullInput) {
    if (input.baseUrl) {
      const problem = checkUrlShape(input.baseUrl, this.allowPrivate);
      if (problem) throw Errors.validation([{ path: 'baseUrl', message: problem }]);
    }
    return this.db.tenant(async (tx) => {
      const a = await this.access.actor(tx);
      this.access.requireSuper(a);
      const table = tx.collection('career_integrations');
      const i = await table.findOne({});
      if (!i) throw Errors.conflict('integration_missing', 'Save the website details first');
      const set: Doc = { pull_enabled: input.enabled, pull_base_url: input.baseUrl ? input.baseUrl.replace(/\/+$/, '') : null };
      if (input.apiKey === null) Object.assign(set, { pull_key_enc: null, pull_key_hint: null, pull_since: null, last_pull: null });
      else if (input.apiKey) Object.assign(set, { pull_key_enc: encryptField(input.apiKey, this.config.fieldKeys), pull_key_hint: `…${input.apiKey.slice(-4)}`, pull_key_saved_at: new Date() });
      if (!input.apiKey && input.apiKey !== null && !i.pull_key_enc && input.enabled) throw Errors.validation([{ path: 'apiKey', message: 'Paste the website read key (it starts with sfk_)' }]);
      await table.updateOne({ id: i.id }, { $set: set });
      await this.audit.record(tx, {
        action: input.apiKey === null ? 'career_integration.pull_key_removed' : input.apiKey ? 'career_integration.pull_key_saved' : 'career_integration.pull_saved',
        resourceType: 'career_integration', resourceId: i.id, changes: { pull_enabled: input.enabled, pull_base_url: set.pull_base_url },
      });
      return { saved: true };
    });
  }

  /** Super Workspace's "Fetch now". */
  async fetchNow(): Promise<PullResult> {
    const tenantId = await this.db.tenant(async (tx) => {
      const a = await this.access.actor(tx);
      if (a.level !== 'super') throw Errors.forbiddenCode('career_super_only', 'Only Super Workspace fetches applications from the website');
      return requestContext.tenantActor().tenantId;
    });
    return this.pull(tenantId, { manual: true });
  }

  // The work -------------------------------------------------------------------------------------------------------

  private async get(url: string, key: string) {
    const r = await safeRequest('GET', url, undefined, { accept: 'application/json', authorization: `Bearer ${key}`, 'user-agent': 'SampCrew-CareerEnquiry/1.1' }, { allowPrivate: this.allowPrivate, timeoutMs: 30_000, maxBytes: 12_000_000 });
    let body: Doc = {};
    try { body = JSON.parse(r.body) as Doc; } catch { /* not JSON: handled below */ }
    return { status: r.status, body };
  }

  /** Plain words for what the website answered. */
  private explain(status: number, body: Doc): string {
    const said = typeof body.error === 'string' ? ` The website said: “${body.error.slice(0, 200)}”` : '';
    if (status === 401) return `The website did not accept the read key (401). Make a new key in the website super admin (System > Sampforce) with the careers:read right and paste it here.${said}`;
    if (status === 403) return `The website key has no careers:read right, or cannot be used from SampCrew’s server address (403). Make a key with the careers:read right and no IP limit.${said}`;
    if (status === 404) return 'The website has no read API at this address (404). Check the website address in Career Integration.';
    if (status === 429) return 'The website asked SampCrew to slow down (429). SampCrew tries again in a few minutes.';
    return `The website answered ${status}.${said}`;
  }

  async pull(tenantId: string, opts: { manual: boolean }): Promise<PullResult> {
    if (this.running.has(tenantId)) return { ok: false, message: 'Already fetching from the website. Give it a moment.', read: 0, imported: 0, alreadyHere: 0, failed: 0, at: new Date().toISOString() };
    this.running.add(tenantId);
    try {
      return await this.pullOnce(tenantId, opts);
    } finally {
      this.running.delete(tenantId);
    }
  }

  private async pullOnce(tenantId: string, opts: { manual: boolean }): Promise<PullResult> {
    const i = await this.db.tenant((tx) => tx.collection('career_integrations').findOne({}), { tenantId });
    const at = new Date();
    const result: PullResult = { ok: false, message: '', read: 0, imported: 0, alreadyHere: 0, failed: 0, at: at.toISOString() };
    if (!i) throw Errors.conflict('integration_missing', 'Save the website details first');
    if (!i.pull_key_enc) throw Errors.conflict('pull_key_missing', 'Paste the website read key in Settings > Career Integration first');
    if (!i.enabled) throw Errors.conflict('integration_paused', 'Receiving applications is paused in Settings > Career Integration');
    const key = decryptField(i.pull_key_enc as string, this.config.fieldKeys);
    const base = (i.pull_base_url as string | null) || careerPullBase(i.website_url as string);
    const firstRun = !i.pull_since;
    const fresh: string[] = [];
    let since = (i.pull_since as Date | null) ?? null;
    let cursor: string | null = null;
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const q = new URLSearchParams({ type: 'careers', order: 'asc', limit: String(PAGE) });
        if (cursor) q.set('cursor', cursor);
        else if (i.pull_since) q.set('since', new Date(i.pull_since as Date).toISOString());
        const r = await this.get(`${base}/leads?${q}`, key);
        if (r.status < 200 || r.status >= 300 || r.body.ok === false || !Array.isArray(r.body.data)) {
          throw Object.assign(new Error(r.status >= 200 && r.status < 300 ? 'The website answered, but not with a list of applications. Check the website address.' : this.explain(r.status, r.body)), { statusCode: r.status });
        }
        for (const lead of r.body.data as Doc[]) {
          if (lead.type && lead.type !== 'careers') continue;
          result.read++;
          const payload = leadToPayload(lead);
          const created = Date.parse(s(lead.createdAt));
          if (Number.isFinite(created) && (!since || created > since.getTime())) since = new Date(created);
          const outcome = await this.take(tenantId, i.id as string, payload);
          if (outcome === 'failed') result.failed++;
          else if (outcome === 'duplicate') result.alreadyHere++;
          else {
            result.imported++;
            const quiet = firstRun || !Number.isFinite(created) || at.getTime() - created > FRESH_MS;
            await this.sync.afterReceive(tenantId, outcome, { quiet, runFiles: false }).catch((err: Error) => this.logger.warn(`After-receive failed: ${err.message}`));
            fresh.push(outcome);
          }
        }
        cursor = typeof r.body.nextCursor === 'string' && r.body.hasMore ? r.body.nextCursor : null;
        if (!cursor) break;
      }
      result.ok = true;
      result.message = result.imported
        ? `${result.imported} new application${result.imported === 1 ? '' : 's'} fetched from the website${result.alreadyHere ? `, ${result.alreadyHere} already in SampCrew` : ''}${result.failed ? `, ${result.failed} could not be saved (see the sync log)` : ''}.`
        : result.read
          ? `All ${result.read} application${result.read === 1 ? ' is' : 's are'} already in SampCrew${result.failed ? `, ${result.failed} could not be saved (see the sync log)` : ''}.`
          : firstRun ? 'Connected. The website has no job applications yet.' : 'No new applications on the website.';
    } catch (err) {
      result.ok = false;
      result.message = err instanceof AppError ? err.message : (err as Error).message || 'Could not reach the website';
      if (!/^The website/.test(result.message) && !(err as { statusCode?: number }).statusCode) result.message = `Could not reach the website: ${result.message}`;
    }
    await this.db.tenant(async (tx) => {
      await tx.collection('career_integrations').updateOne({ id: i.id }, {
        $set: {
          last_pull_at: at, last_pull: { ...result }, ...(since ? { pull_since: since } : {}),
          ...(result.ok ? { last_pull_ok_at: at } : { last_error: `Fetching from the website: ${result.message}`.slice(0, 500), last_error_at: at }),
          ...(result.imported ? { last_received_at: at } : {}),
        },
        $inc: { pulled_count: result.imported },
      });
      if (opts.manual || result.imported || !result.ok) {
        await this.audit.record(tx, { tenantId, action: 'career_integration.fetched', resourceType: 'career_integration', resourceId: i.id, metadata: { ...result, manual: opts.manual } });
      }
    }, { tenantId });
    // CVs: a handful now when someone is waiting, the rest from the queue (every 10 seconds).
    if (opts.manual) {
      const jobs = await this.db.tenant((tx) => tx.collection('career_sync_jobs').find({ application_id: { $in: fresh.slice(0, FILES_NOW) }, direction: 'cv', status: 'pending' }, { projection: { _id: 1 } }), { tenantId });
      for (const j of jobs) await this.sync.runJob(tenantId, j.id as string).catch(() => undefined);
    }
    return result;
  }

  /** Saves one fetched application through the same path a pushed one takes. Returns the new application id. */
  private async take(tenantId: string, integrationId: string, payload: Doc): Promise<string | 'duplicate' | 'failed'> {
    const externalId = s(payload.externalId).slice(0, 120) || null;
    if (externalId) {
      const known = await this.db.tenant((tx) => tx.collection('career_applications').exists({ integration_id: integrationId, $or: [{ external_id: externalId }, { other_external_ids: externalId }] }), { tenantId });
      if (known) return 'duplicate';
      // A fetched application that already failed once is not tried again on every run (Retry in the sync log does).
      const failed = await this.db.tenant((tx) => tx.collection('career_sync_jobs').exists({ integration_id: integrationId, direction: 'inbound', external_id: externalId, status: 'failed' }), { tenantId });
      if (failed) return 'failed';
    }
    const jobId = await this.db.tenant(async (tx) => (await tx.collection('career_sync_jobs').insert({
      direction: 'inbound', via: 'fetch', integration_id: integrationId, external_id: externalId, payload, status: 'running', attempts: 1, locked_until: new Date(Date.now() + 60_000),
    })).id as string, { tenantId });
    try {
      const r = await this.db.tenant((tx) => this.sync.process(tx, tenantId, integrationId, payload, jobId), { tenantId });
      return r.fresh ? r.applicationId : 'duplicate';
    } catch (err) {
      await this.sync.failJob(tenantId, jobId, err as Error, err instanceof AppError && err.getStatus() < 500, { quiet: true });
      return 'failed';
    }
  }

  /** Settings view of the fetch. */
  static view(i: Doc | null) {
    if (!i) return null;
    return {
      hasKey: !!i.pull_key_enc, keyHint: i.pull_key_hint ?? null, enabled: !!i.pull_enabled, baseUrl: (i.pull_base_url as string | null) ?? careerPullBase(i.website_url as string),
      customBaseUrl: !!i.pull_base_url, lastPullAt: i.last_pull_at ?? null, lastPull: (i.last_pull as PullResult | null) ?? null, pulledCount: (i.pulled_count as number | undefined) ?? 0,
      everyMinutes: CAREER_PULL_EVERY_MIN,
    };
  }
}
