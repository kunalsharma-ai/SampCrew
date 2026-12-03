import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_HUB_SHARE, HUB_ACCESS_LABEL, HUB_BUILD_LABEL, HUB_CATEGORIES, hubAccessAllowed, hubActions, hubCategoryName, type HubAccess, type HubAction, type HubCatalogueItem,
  type HubConnectInput, type HubConnectionView, type HubField, type HubLogView, type HubProviderDef, type HubShare, SLACK_WEBHOOK_RE, UNLIMITED_HUB,
} from '@crew/contracts';
import type { z } from 'zod';
import type { hubCallInput, hubMessageInput, hubShareInput, hubTestInput, hubUpdateInput } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField, randomToken, sha256 } from '../../platform/auth/crypto';
import { AuthzService } from '../../platform/authz/authz.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { AppError, Errors } from '../../platform/http/errors';
import { membershipNames } from '../integrations/common';
import { ConnectionsService } from '../integrations/connections.service';
import { checkUrlShape } from '../integrations/safe-http';
import { type CompanyHubAccess, HubAccessService } from './hub-access.service';
import { build, type BuiltRequest, customApi, describe, send, type Values } from './hub-http';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

export interface HubActor { level: 'super' | 'hr' | 'employee'; membershipId: string; /** HR Workspaces the person runs; null: company-wide HR. */ hrWorkspaceIds: string[] | null }
export interface TestResult { ok: boolean; message: string; status: number | null; durationMs: number }

const hint = (v: string) => (v.length <= 8 ? '••••' : `••••${v.slice(-4)}`);
const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
const INBOUND_PREFIX = 'crewin_';

/**
 * API & Integrations for one company. Only that company's Super Workspace connects, tests, edits and disconnects
 * (the controller requires integrations:manage, a tenant permission no Console admin can hold). HR Workspace and
 * Employee Workspace people use connections shared with them, through SampCrew, without ever seeing a credential.
 */
@Injectable()
export class HubService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: HubAccessService,
    private readonly audit: AuditService,
    private readonly authz: AuthzService,
    private readonly slack: ConnectionsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  private apiBase() {
    return this.config.API_PUBLIC_URL.replace(/\/+$/, '');
  }

  inboundUrl(c: Doc): string | null {
    if (c.provider === 'sampconnect') return `${this.apiBase()}/api/v1/hub-in/sampconnect/${c.id}`;
    if (c.provider === 'incoming_webhook' || c.provider === 'website_form') return `${this.apiBase()}/api/v1/hub-in/${c.id}`;
    return null;
  }

  // Who is asking ---------------------------------------------------------------------------------------------------

  async actor(tx: TenantTx): Promise<HubActor> {
    const s = await this.authz.subject(tx);
    const membershipId = requestContext.tenantActor().membershipId;
    if (s.grants.some((g) => g.roleKey === 'super_workspace')) return { level: 'super', membershipId, hrWorkspaceIds: null };
    const hr = s.grants.filter((g) => g.roleKey === 'hr_workspace');
    if (hr.length) {
      const ids = new Set<string>();
      let companyWide = false;
      for (const g of hr) {
        const list = g.constraints.hrWorkspaceIds ?? [];
        if (!list.length) companyWide = true;
        list.forEach((id) => ids.add(id));
      }
      return { level: 'hr', membershipId, hrWorkspaceIds: companyWide ? null : [...ids] };
    }
    return { level: 'employee', membershipId, hrWorkspaceIds: [] };
  }

  /** How far a person may use a connection: none, use (messages and read-only calls) or full (every call). */
  shareFor(share: HubShare, a: HubActor): 'none' | 'use' | 'full' {
    if (a.level === 'super') return 'full';
    if (a.level === 'hr') {
      if (share.hr === 'off') return 'none';
      if (share.hrWorkspaceIds !== null) {
        // Company-wide HR people are not inside any one HR Workspace: a list limits the connection to those workspaces.
        if (a.hrWorkspaceIds === null || !a.hrWorkspaceIds.some((id) => share.hrWorkspaceIds!.includes(id))) return 'none';
      }
      return share.hr;
    }
    return share.employee === 'use' ? 'use' : 'none';
  }

  // Values ----------------------------------------------------------------------------------------------------------

  private secretsOf(c: Doc): Values {
    if (!c.credentials_enc) return {};
    try {
      return JSON.parse(decryptField(c.credentials_enc, this.config.fieldKeys)) as Values;
    } catch {
      return {};
    }
  }

  private valuesOf(c: Doc): Values {
    return { ...Object.fromEntries(Object.entries(c.settings ?? {}).map(([k, v]) => [k, String(v ?? '')])), ...this.secretsOf(c) };
  }

  /**
   * Checks the values typed for a provider and splits them into settings and secrets. A secret left empty keeps
   * `saved`'s value; null removes it. Unknown fields are refused.
   */
  private parseValues(def: HubProviderDef, input: Record<string, string | number | null>, saved: Values = {}, partial = false): { settings: Record<string, string>; secrets: Values } {
    const issues: { path: string; message: string }[] = [];
    const known = new Map(def.fields.map((f) => [f.key, f]));
    for (const k of Object.keys(input)) if (!known.has(k)) issues.push({ path: `values.${k}`, message: 'Not a field of this integration' });
    const settings: Record<string, string> = {};
    const secrets: Values = {};
    for (const f of def.fields) {
      const raw = input[f.key];
      let v: string | undefined = raw === null ? undefined : raw === undefined || raw === '' ? (partial || f.kind === 'secret' ? saved[f.key] : undefined) : String(raw).trim();
      if (raw === undefined && v === undefined && f.default !== undefined) v = f.default;
      if (raw === null && f.kind !== 'secret' && partial) v = undefined;
      if (v === undefined || v === '') {
        if (this.required(def, f, input, saved)) issues.push({ path: `values.${f.key}`, message: `Enter ${f.label.toLowerCase()}` });
        continue;
      }
      if (f.kind === 'url' || (f.kind === 'secret' && /url|webhook/i.test(f.key) && /^https?:/i.test(v))) {
        const problem = checkUrlShape(v, this.allowPrivate);
        if (problem) issues.push({ path: `values.${f.key}`, message: problem });
      }
      if (f.kind === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) issues.push({ path: `values.${f.key}`, message: 'Enter an email address' });
      if (f.kind === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) issues.push({ path: `values.${f.key}`, message: 'Enter a number' });
      if (f.kind === 'select' && f.options && !f.options.some((o) => o.value === v)) issues.push({ path: `values.${f.key}`, message: 'Choose one of the options' });
      if (v.length > 4000) issues.push({ path: `values.${f.key}`, message: 'Too long' });
      if (f.kind === 'secret') secrets[f.key] = v;
      else settings[f.key] = v;
    }
    if (def.key === 'slack' && secrets.webhookUrl && !SLACK_WEBHOOK_RE.test(secrets.webhookUrl)) issues.push({ path: 'values.webhookUrl', message: 'Paste the incoming webhook URL Slack gave you (it starts with https://hooks.slack.com/services/)' });
    if (issues.length) throw Errors.validation(issues);
    // SampConnect's API lives under /api; accept the address with or without it.
    if (def.key === 'sampconnect' && settings.connectUrl) settings.connectUrl = settings.connectUrl.replace(/\/+$/, '').replace(/\/api$/, '');
    return { settings, secrets };
  }

  private required(def: HubProviderDef, f: HubField, input: Record<string, string | number | null>, saved: Values): boolean {
    if (def.key === 'custom_api') {
      const auth = String(input.authType ?? saved.authType ?? 'bearer');
      if (f.key === 'secret') return auth !== 'none';
      if (f.key === 'username') return auth === 'basic';
      if (f.key === 'authName') return false;
      return f.key === 'baseUrl' || f.key === 'authType';
    }
    return !!f.required;
  }

  // Testing ---------------------------------------------------------------------------------------------------------

  /** Slack calls go to a local stand-in in development and tests (the config refuses that elsewhere). */
  private rewrite(r: BuiltRequest): BuiltRequest {
    const base = this.config.SLACK_WEBHOOK_BASE_URL;
    return base && r.url.startsWith('https://hooks.slack.com') ? { ...r, url: r.url.replace('https://hooks.slack.com', base.replace(/\/$/, '')) } : r;
  }

  async runTest(def: HubProviderDef, values: Values): Promise<TestResult> {
    const started = Date.now();
    if (def.build === 'page') return { ok: false, message: `${def.name} is set up on its own page.`, status: null, durationMs: 0 };
    if (def.key === 'incoming_webhook') return { ok: true, message: 'Ready. SampCrew makes the address and key when you save; the first call shows in the log.', status: null, durationMs: 0 };
    let req: BuiltRequest;
    let reachOnly = false;
    try {
      if (def.key === 'custom_api') {
        const c = customApi(values);
        const path = (values.testPath ?? '').trim();
        if (path && !path.startsWith('/')) return { ok: false, message: 'The test path starts with /, relative to the API address.', status: null, durationMs: 0 };
        const u = new URL(`${c.base}${path}`);
        for (const [k, v] of Object.entries(c.query)) u.searchParams.set(k, v);
        req = { method: values.testMethod === 'POST' ? 'POST' : 'GET', url: u.toString(), headers: { 'user-agent': 'SampCrew/1.0', accept: 'application/json', ...c.headers }, ...(values.testMethod === 'POST' ? { body: values.testBody || '{}' } : {}) };
        if (req.body) req.headers['content-type'] = 'application/json';
        reachOnly = !path;
      } else if (def.test) {
        req = build(def, def.test, { ...values, text: 'SampCrew connection test', now: new Date().toISOString() }, true);
      } else if (def.api) {
        req = build(def, { method: 'GET', url: def.api.base }, values, true);
        reachOnly = true;
      } else {
        return { ok: true, message: 'Saved. This integration has no test request.', status: null, durationMs: 0 };
      }
    } catch (err) {
      return { ok: false, message: `The details do not make a valid address: ${(err as Error).message}`, status: null, durationMs: 0 };
    }
    try {
      const res = await send(this.rewrite(req), { allowPrivate: this.allowPrivate });
      const ok = def.test?.okStatus ? def.test.okStatus.includes(res.status) : res.status >= 200 && res.status < 300;
      if (res.status === 401 || res.status === 403) return { ok: false, message: `${def.name} refused these details (HTTP ${res.status}). Check the key or token and its permissions.`, status: res.status, durationMs: res.durationMs };
      if (reachOnly) {
        const reached = res.status < 500;
        return { ok: reached, message: reached ? `${def.name} answered (HTTP ${res.status}) and did not refuse the details. Your first real call confirms the access.` : `${def.name} answered with an error: ${describe(res, values)}`, status: res.status, durationMs: res.durationMs };
      }
      if (def.key === 'telegram' && ok && /"ok":false/.test(res.body)) return { ok: false, message: describe(res, values), status: res.status, durationMs: res.durationMs };
      return ok
        ? { ok: true, message: `Connected: ${def.name} answered in ${res.durationMs} ms.`, status: res.status, durationMs: res.durationMs }
        : { ok: false, message: `${def.name} did not accept the test: ${describe(res, values)}`, status: res.status, durationMs: res.durationMs };
    } catch (err) {
      return { ok: false, message: `Could not reach ${def.name}: ${(err as Error).message}`, status: null, durationMs: Date.now() - started };
    }
  }

  // Catalogue -------------------------------------------------------------------------------------------------------

  private async pageStatus(tx: TenantTx): Promise<Record<string, boolean | null>> {
    const safe = async (fn: () => Promise<boolean>) => { try { return await fn(); } catch { return null; } };
    return {
      mail: await safe(() => tx.collection('comm_smtp_connections').exists({ is_default: true, status: 'active' })),
      sso: await safe(() => tx.collection('sso_connections').exists({ status: 'active' })),
      career: await safe(async () => Boolean(await tx.collection('career_integrations').findOne({ enabled: true, api_key_hash: { $ne: null } }))),
      devices: await safe(() => tx.collection('attendance_devices').exists({ archived_at: null })),
      api_keys: await safe(() => tx.collection('api_keys').exists({ revoked_at: null })),
      webhooks: await safe(() => tx.collection('webhook_endpoints').exists({ status: 'active' })),
      mfa: await safe(async () => Boolean((await tx.collection('tenants').findOne({}, { projection: { require_mfa: 1 } }))?.require_mfa)),
    };
  }

  private item(p: CompanyHubAccess['providers'][number], connected: number, pageOn: boolean | null | undefined): HubCatalogueItem {
    const d = p.def;
    return {
      key: d.key, name: d.name, category: d.category, categoryName: hubCategoryName(d.category), description: d.description, build: d.build, buildLabel: HUB_BUILD_LABEL[d.build],
      manageHref: d.manageHref ?? null, docsUrl: d.docsUrl ?? null, fields: [...d.fields], steps: [...d.steps], actions: hubActions(d), tags: [...(d.tags ?? [])],
      access: p.access, accessLabel: HUB_ACCESS_LABEL[p.access], restricted: p.restricted, connected, ...(d.build === 'page' ? { pageOn: pageOn ?? null } : {}), custom: !!d.custom,
      toLabel: d.message?.needsTo ? d.message.toLabel ?? 'Send to' : null,
    };
  }

  async catalogue() {
    return this.db.tenant(async (tx) => {
      const acc = await this.access.forTenant(tx);
      const rows = await tx.collection('integration_connections').find({ status: { $ne: 'disconnected' } }, { projection: { provider: 1 } });
      const counts = new Map<string, number>();
      for (const r of rows) counts.set(r.provider as string, (counts.get(r.provider as string) ?? 0) + 1);
      const pages = await this.pageStatus(tx);
      const items = acc.providers.filter((p) => p.access !== 'withdrawn' || counts.get(p.def.key)).map((p) => this.item(p, counts.get(p.def.key) ?? 0, p.def.pageStatus ? pages[p.def.pageStatus] : undefined));
      const used = await this.monthUsage(tx);
      return {
        categories: HUB_CATEGORIES.map((c) => ({ ...c, count: items.filter((i) => i.category === c.key).length })),
        items,
        limits: { maxConnections: acc.maxConnections, connections: rows.length, monthlyCalls: acc.monthlyCalls, callsThisMonth: used },
        planKey: acc.planKey,
      };
    });
  }

  private async monthUsage(tx: TenantTx): Promise<number> {
    return tx.collection('integration_logs').count({ metered: true, created_at: { $gte: monthStart() } });
  }

  // Connections -----------------------------------------------------------------------------------------------------

  private async view(tx: TenantTx, c: Doc, acc: CompanyHubAccess, names: Map<string, { name: string }>): Promise<HubConnectionView> {
    const p = acc.providers.find((x) => x.def.key === c.provider);
    const def = p?.def;
    const [usage] = await tx.collection('integration_logs').aggregate<{ calls: number; errors: number }>([
      { $match: { connection_id: c.id, metered: true, created_at: { $gte: monthStart() } } },
      { $group: { _id: null, calls: { $sum: 1 }, errors: { $sum: { $cond: ['$ok', 0, 1] } } } },
    ]);
    const secretKeys = def ? def.fields.filter((f) => f.kind === 'secret').map((f) => f.key) : Object.keys(c.secret_hints ?? {});
    const extra: Record<string, string | null> = {};
    if (c.provider === 'sampconnect') {
      extra.sampcrewAddress = this.inboundUrl(c);
      extra.sampcrewKeyHint = c.inbound_key_hint ?? null;
    }
    return {
      id: c.id, provider: c.provider, providerName: def?.name ?? c.provider, category: def?.category ?? 'custom', build: def?.build ?? 'connector', name: c.name,
      status: c.status, statusReason: c.status_reason ?? null, settings: c.settings ?? {},
      secrets: Object.fromEntries(secretKeys.map((k) => [k, (c.secret_hints ?? {})[k] ?? (c.provider === 'slack' && k === 'webhookUrl' ? c.display?.webhook ?? null : null)])),
      share: { ...DEFAULT_HUB_SHARE, ...(c.share ?? {}) }, actions: def ? hubActions(def).filter((a) => !p!.restricted.includes(a)) : [],
      lastTest: c.last_test ?? null, lastUsedAt: c.last_used_at ?? null, createdAt: c.created_at, createdBy: names.get(c.created_by_membership_id)?.name ?? null,
      usageThisMonth: { calls: usage?.calls ?? 0, errors: usage?.errors ?? 0 }, inboundUrl: this.inboundUrl(c), extra, access: p?.access ?? 'withdrawn',
    };
  }

  async list(includeDisconnected = true) {
    return this.db.tenant(async (tx) => {
      const acc = await this.access.forTenant(tx);
      const rows = (await tx.collection('integration_connections').find(includeDisconnected ? {} : { status: { $ne: 'disconnected' } })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      const names = await membershipNames(tx, rows.map((r) => r.created_by_membership_id));
      const out: HubConnectionView[] = [];
      for (const r of rows) out.push(await this.view(tx, r, acc, names));
      return out;
    });
  }

  async get(id: string) {
    return this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c) throw Errors.notFound('Connection');
      const acc = await this.access.forTenant(tx);
      return this.view(tx, c, acc, await membershipNames(tx, [c.created_by_membership_id]));
    });
  }

  private async allowed(tx: TenantTx, key: string): Promise<{ def: HubProviderDef; acc: CompanyHubAccess; p: CompanyHubAccess['providers'][number] }> {
    const acc = await this.access.forTenant(tx);
    const p = acc.providers.find((x) => x.def.key === key);
    if (!p) throw Errors.notFound('Integration');
    if (!hubAccessAllowed(p.access)) throw this.notAllowed(p.def, p.access);
    return { def: p.def, acc, p };
  }

  private notAllowed(def: HubProviderDef, a: HubAccess) {
    const why = a === 'addon' ? 'is a paid add-on. Ask SampCrew Support to add it to your subscription.' : a === 'not_in_plan' ? 'is not in your plan. Upgrade, or ask SampCrew Support to add it.' : a === 'blocked' ? 'is not available for your company.' : 'is no longer offered.';
    return Errors.forbiddenCode('integration_not_available', `${def.name} ${why}`);
  }

  async test(input: z.infer<typeof hubTestInput>): Promise<TestResult> {
    const { def, saved, connection } = await this.db.tenant(async (tx) => {
      const { def } = await this.allowed(tx, input.provider);
      const c = input.connectionId ? await tx.collection('integration_connections').findOne({ id: input.connectionId, provider: input.provider }) : null;
      if (input.connectionId && !c) throw Errors.notFound('Connection');
      return { def, saved: c ? this.valuesOf(c) : {}, connection: c };
    });
    const { settings, secrets } = this.parseValues(def, input.values, saved, Boolean(connection));
    const result = await this.runTest(def, { ...settings, ...secrets });
    if (connection) await this.recordTest(connection.id, result, 'test');
    return result;
  }

  private async recordTest(id: string, r: TestResult, action: string) {
    const actor = requestContext.tenantActor();
    await this.db.tenant(async (tx) => {
      const lastTest = { ok: r.ok, message: r.message.slice(0, 500), at: new Date().toISOString(), status: r.status };
      await tx.collection('integration_connections').updateOne({ id }, { $set: { last_test: lastTest, ...(r.ok ? { status: 'active', status_reason: null, verified_at: new Date() } : {}), updated_at: new Date() } });
      await tx.collection('integration_logs').insert({ connection_id: id, action, ok: r.ok, detail: r.message.slice(0, 1000), duration_ms: r.durationMs, status_code: r.status, membership_id: actor.membershipId, actor_level: 'super' });
    });
  }

  async testSaved(id: string): Promise<TestResult> {
    const { def, values } = await this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c || c.status === 'disconnected') throw Errors.notFound('Connection');
      const { def } = await this.allowed(tx, c.provider);
      return { def, values: this.valuesOf(c) };
    });
    if (def.key === 'slack') {
      try {
        const r = await this.slack.testSlack(id);
        return { ok: true, message: `Test message posted to Slack in ${r.durationMs} ms.`, status: 200, durationMs: r.durationMs };
      } catch (err) {
        return { ok: false, message: (err as Error).message, status: null, durationMs: 0 };
      }
    }
    const r = await this.runTest(def, values);
    await this.recordTest(id, r, 'test');
    if (!r.ok) await this.db.tenant((tx) => tx.collection('integration_connections').updateOne({ id }, { $set: { status: 'error', status_reason: r.message.slice(0, 500) } }));
    return r;
  }

  async connect(input: HubConnectInput): Promise<{ id: string; test: TestResult; inboundKey?: string; inboundUrl?: string | null }> {
    const actor = requestContext.tenantActor();
    const { def } = await this.db.tenant(async (tx) => {
      const r = await this.allowed(tx, input.provider);
      if (r.def.build === 'page') throw Errors.badRequest('set_up_on_page', `${r.def.name} is set up on its own page: ${r.def.manageHref}`);
      const count = await tx.collection('integration_connections').count({ status: { $ne: 'disconnected' } });
      if (r.acc.maxConnections !== UNLIMITED_HUB && count >= r.acc.maxConnections) {
        throw Errors.conflict('connection_limit', `Your plan allows ${r.acc.maxConnections} connected integrations and you have ${count}. Disconnect one, or ask SampCrew Support for a higher limit.`);
      }
      return r;
    });
    const { settings, secrets } = this.parseValues(def, input.values);
    if (def.key === 'slack') {
      const made = await this.slack.connectSlack({ name: input.name, webhookUrl: secrets.webhookUrl! });
      await this.db.tenant((tx) => tx.collection('integration_connections').updateOne({ id: made.id }, { $set: { secret_hints: { webhookUrl: hint(secrets.webhookUrl!) }, share: input.share ?? DEFAULT_HUB_SHARE, last_test: { ok: true, message: 'Confirmation message accepted by Slack', at: new Date().toISOString(), status: 200 } } }));
      return { id: made.id, test: { ok: true, message: 'Slack accepted the confirmation message.', status: 200, durationMs: 0 } };
    }
    const test = await this.runTest(def, { ...settings, ...secrets });
    if (!test.ok) throw Errors.badRequest('connection_test_failed', `${test.message} Nothing was saved.`);
    const inboundKey = def.inbound ? `${INBOUND_PREFIX}${randomToken(24)}` : undefined;
    const id = await this.db.tenant(async (tx) => {
      const c = (await tx.collection('integration_connections').insert({
        provider: def.key, name: input.name, settings, credentials_enc: Object.keys(secrets).length ? encryptField(JSON.stringify(secrets), this.config.fieldKeys) : '',
        secret_hints: Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, hint(v)])), share: input.share ?? DEFAULT_HUB_SHARE,
        display: {}, verified_at: new Date(), last_test: { ok: true, message: test.message.slice(0, 500), at: new Date().toISOString(), status: test.status },
        inbound_key_hash: inboundKey ? sha256(inboundKey) : null, inbound_key_hint: inboundKey ? hint(inboundKey) : null,
        created_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId,
      })) as { id: string };
      await tx.collection('integration_logs').insert({ connection_id: c.id, action: 'connect', ok: true, detail: test.message.slice(0, 1000), duration_ms: test.durationMs, status_code: test.status, membership_id: actor.membershipId, actor_level: 'super' });
      await this.audit.record(tx, { action: 'integration.connected', resourceType: 'integration_connection', resourceId: c.id, metadata: { provider: def.key, name: input.name } });
      return c.id;
    });
    return { id, test, ...(inboundKey ? { inboundKey, inboundUrl: this.inboundUrl({ id, provider: def.key }) } : {}) };
  }

  /** Edit or reconnect: new values are tested before they are saved; secrets left empty keep the saved ones. */
  async update(id: string, input: z.infer<typeof hubUpdateInput>) {
    const actor = requestContext.tenantActor();
    const { c, def } = await this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c) throw Errors.notFound('Connection');
      return { c, def: (await this.allowed(tx, c.provider)).def };
    });
    if (def.key === 'slack' && input.values) throw Errors.badRequest('slack_reconnect', 'To change a Slack channel, connect the new channel and disconnect this one.');
    let patch: Doc = {};
    let test: TestResult | null = null;
    if (input.values) {
      const reconnect = c.status === 'disconnected';
      const { settings, secrets } = this.parseValues(def, input.values, reconnect ? {} : this.valuesOf(c), !reconnect);
      test = await this.runTest(def, { ...settings, ...secrets });
      if (!test.ok) throw Errors.badRequest('connection_test_failed', `${test.message} Nothing was changed.`);
      patch = {
        settings, credentials_enc: Object.keys(secrets).length ? encryptField(JSON.stringify(secrets), this.config.fieldKeys) : '',
        secret_hints: Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, hint(v)])), status: 'active', status_reason: null, disconnected_at: null, verified_at: new Date(),
        last_test: { ok: true, message: test.message.slice(0, 500), at: new Date().toISOString(), status: test.status },
      };
      if (reconnect) {
        const limitOk = await this.db.tenant(async (tx) => {
          const acc = await this.access.forTenant(tx);
          const count = await tx.collection('integration_connections').count({ status: { $ne: 'disconnected' } });
          return acc.maxConnections === UNLIMITED_HUB || count < acc.maxConnections;
        });
        if (!limitOk) throw Errors.conflict('connection_limit', 'Your plan\'s connection limit is reached. Disconnect another integration first.');
      }
    }
    if (input.name) patch.name = input.name;
    let inboundKey: string | undefined;
    if (c.status === 'disconnected' && input.values && def.inbound) {
      inboundKey = `${INBOUND_PREFIX}${randomToken(24)}`;
      patch.inbound_key_hash = sha256(inboundKey);
      patch.inbound_key_hint = hint(inboundKey);
    }
    await this.db.tenant(async (tx) => {
      await tx.collection('integration_connections').updateOne({ id }, { $set: { ...patch, updated_by_membership_id: actor.membershipId, updated_at: new Date() } });
      await tx.collection('integration_logs').insert({ connection_id: id, action: c.status === 'disconnected' && input.values ? 'reconnect' : 'edit', ok: true, detail: input.values ? 'Details changed and tested' : 'Renamed', membership_id: actor.membershipId, actor_level: 'super' });
      await this.audit.record(tx, { action: c.status === 'disconnected' && input.values ? 'integration.reconnected' : 'integration.updated', resourceType: 'integration_connection', resourceId: id, metadata: { provider: c.provider, fields: Object.keys(input.values ?? {}), name: input.name ?? null } });
    });
    return { ...(await this.get(id)), test, ...(inboundKey ? { inboundKey } : {}) };
  }

  async setShare(id: string, share: z.infer<typeof hubShareInput>) {
    await this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c || c.status === 'disconnected') throw Errors.notFound('Connection');
      if (share.hrWorkspaceIds?.length) {
        const known = new Set(await tx.collection('hr_workspaces').distinct<string>('id', { id: { $in: share.hrWorkspaceIds }, status: { $ne: 'archived' } }));
        if (share.hrWorkspaceIds.some((x) => !known.has(x))) throw Errors.badRequest('unknown_hr_workspace', 'One of these HR Workspaces no longer exists');
      }
      await tx.collection('integration_connections').updateOne({ id }, { $set: { share, updated_at: new Date() } });
      await this.audit.record(tx, { action: 'integration.shared', resourceType: 'integration_connection', resourceId: id, metadata: { from: c.share ?? DEFAULT_HUB_SHARE, to: share } });
    });
    return this.get(id);
  }

  /** Rotates the key an incoming webhook (or SampConnect) uses to call SampCrew. Shown once. */
  async rotateInboundKey(id: string) {
    const key = `${INBOUND_PREFIX}${randomToken(24)}`;
    await this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c || c.status === 'disconnected' || !this.inboundUrl(c)) throw Errors.notFound('Connection');
      await tx.collection('integration_connections').updateOne({ id }, { $set: { inbound_key_hash: sha256(key), inbound_key_hint: hint(key), updated_at: new Date() } });
      await this.audit.record(tx, { action: 'integration.inbound_key_rotated', resourceType: 'integration_connection', resourceId: id, metadata: { provider: c.provider } });
    });
    return { inboundKey: key };
  }

  async disconnect(id: string) {
    const c = await this.db.tenant((tx) => tx.collection('integration_connections').findOne({ id }));
    if (!c || c.status === 'disconnected') throw Errors.notFound('Connection');
    if (c.provider === 'slack') {
      await this.slack.disconnect(id);
      await this.db.tenant((tx) => tx.collection('integration_connections').updateOne({ id }, { $set: { disconnected_at: new Date(), secret_hints: {} } }));
      return { ok: true };
    }
    const actor = requestContext.tenantActor();
    await this.db.tenant(async (tx) => {
      // The credentials are wiped, not just hidden. The row stays so the history and a reconnect remain.
      await tx.collection('integration_connections').updateOne({ id }, { $set: { status: 'disconnected', credentials_enc: '', secret_hints: {}, inbound_key_hash: null, inbound_key_hint: null, disconnected_at: new Date(), updated_at: new Date() } });
      await tx.collection('integration_logs').insert({ connection_id: id, action: 'disconnect', ok: true, detail: 'Disconnected; stored details deleted', membership_id: actor.membershipId, actor_level: 'super' });
      await this.audit.record(tx, { action: 'integration.disconnected', resourceType: 'integration_connection', resourceId: id, metadata: { provider: c.provider, name: c.name } });
    });
    return { ok: true };
  }

  // Activity and usage ----------------------------------------------------------------------------------------------

  async activity(q: { connectionId?: string; failedOnly?: boolean }) {
    return this.db.tenant(async (tx) => {
      const filter: Doc = {};
      if (q.connectionId) filter.connection_id = q.connectionId;
      if (q.failedOnly) filter.ok = false;
      const logs = await tx.collection('integration_logs').find(filter, { sort: { created_at: -1 }, limit: 200 });
      const conns = new Map((await tx.collection('integration_connections').find({ id: { $in: [...new Set(logs.map((l) => l.connection_id))] } }, { projection: { name: 1, provider: 1 } })).map((c) => [c.id as string, c]));
      const names = await membershipNames(tx, logs.map((l) => l.membership_id));
      return logs.map((l): HubLogView => ({
        id: l.id, connectionId: l.connection_id, connectionName: conns.get(l.connection_id)?.name ?? '', provider: conns.get(l.connection_id)?.provider ?? '', action: l.action, ok: l.ok,
        detail: l.detail ?? null, statusCode: l.status_code ?? null, durationMs: l.duration_ms ?? null, by: l.membership_id ? names.get(l.membership_id)?.name ?? null : l.actor_level === 'system' ? 'SampCrew' : null,
        level: l.actor_level ?? null, createdAt: l.created_at,
      }));
    });
  }

  async usage() {
    return this.db.tenant(async (tx) => {
      const acc = await this.access.forTenant(tx);
      const since = new Date(Date.now() - 30 * 86_400_000);
      const days = await tx.collection('integration_logs').aggregate<{ id: string; calls: number; errors: number }>([
        { $match: { metered: true, created_at: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at' } }, calls: { $sum: 1 }, errors: { $sum: { $cond: ['$ok', 0, 1] } } } },
        { $sort: { _id: 1 } },
      ]);
      const per = await tx.collection('integration_logs').aggregate<{ id: string; calls: number; errors: number }>([
        { $match: { metered: true, created_at: { $gte: monthStart() } } },
        { $group: { _id: '$connection_id', calls: { $sum: 1 }, errors: { $sum: { $cond: ['$ok', 0, 1] } } } },
      ]);
      const conns = new Map((await tx.collection('integration_connections').find({ id: { $in: per.map((p) => p.id) } }, { projection: { name: 1, provider: 1 } })).map((c) => [c.id as string, c]));
      return {
        monthlyCalls: acc.monthlyCalls, callsThisMonth: per.reduce((n, p) => n + p.calls, 0), maxConnections: acc.maxConnections,
        connections: await tx.collection('integration_connections').count({ status: { $ne: 'disconnected' } }),
        days: days.map((d) => ({ day: d.id, calls: d.calls, errors: d.errors })),
        byConnection: per.map((p) => ({ connectionId: p.id, name: conns.get(p.id)?.name ?? '', provider: conns.get(p.id)?.provider ?? '', calls: p.calls, errors: p.errors })).sort((a, b) => b.calls - a.calls),
      };
    });
  }

  // Using a connection (Super, and HR/Employee Workspace when shared) -----------------------------------------------

  /** Connections the signed-in person may use, without any credential or setting. */
  async shared() {
    return this.db.tenant(async (tx) => {
      const a = await this.actor(tx);
      const acc = await this.access.forTenant(tx);
      const rows = await tx.collection('integration_connections').find({ status: { $in: ['active', 'error'] } }, { projection: { name: 1, provider: 1, status: 1, share: 1, last_used_at: 1 } });
      return {
        level: a.level,
        items: rows
          .map((c) => ({ c, how: this.shareFor({ ...DEFAULT_HUB_SHARE, ...(c.share ?? {}) }, a), p: acc.providers.find((x) => x.def.key === c.provider) }))
          .filter((x) => x.how !== 'none' && x.p && hubAccessAllowed(x.p.access))
          .map(({ c, how, p }) => ({
            id: c.id as string, name: c.name as string, provider: c.provider as string, providerName: p!.def.name, status: c.status as string, can: how,
            actions: hubActions(p!.def).filter((x) => (x === 'message' || x === 'call') && !p!.restricted.includes(x)), toLabel: p!.def.message?.needsTo ? p!.def.message.toLabel ?? 'Send to' : null,
          }))
          .sort((x, y) => x.name.localeCompare(y.name)),
      };
    });
  }

  private async prepareUse(id: string, action: HubAction, method: string) {
    return this.db.tenant(async (tx) => {
      const c = await tx.collection('integration_connections').findOne({ id });
      if (!c || c.status === 'disconnected' || c.status === 'paused') throw Errors.notFound('Connection');
      const a = await this.actor(tx);
      const how = this.shareFor({ ...DEFAULT_HUB_SHARE, ...(c.share ?? {}) }, a);
      if (how === 'none') throw Errors.notFound('Connection');
      if (how === 'use' && method !== 'GET' && action === 'call') throw Errors.forbiddenCode('read_only_share', 'This integration is shared with you for reading only. Your Super Workspace can allow more.');
      const acc = await this.access.forTenant(tx);
      const p = acc.providers.find((x) => x.def.key === c.provider);
      if (!p || !hubAccessAllowed(p.access)) throw this.notAllowed(p?.def ?? ({ name: c.name } as HubProviderDef), p?.access ?? 'withdrawn');
      if (p.restricted.includes(action)) throw Errors.forbiddenCode('integration_action_off', `${p.def.name}: ${action === 'call' ? 'API calls' : 'sending messages'} are switched off for your company by SampCrew.`);
      if (acc.monthlyCalls !== UNLIMITED_HUB && (await this.monthUsage(tx)) >= acc.monthlyCalls) {
        throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'api_limit_reached', `Your company has used its ${acc.monthlyCalls} integration calls for this month. Ask SampCrew Support for a higher limit.`);
      }
      return { c, def: p.def, a, values: this.valuesOf(c) };
    });
  }

  private async logUse(id: string, a: HubActor | null, action: string, ok: boolean, detail: string, status: number | null, durationMs: number) {
    await this.db.tenant(async (tx) => {
      await tx.collection('integration_logs').insert({ connection_id: id, action, ok, detail: detail.slice(0, 1000), duration_ms: durationMs, status_code: status, metered: true, membership_id: a?.membershipId ?? null, actor_level: a?.level ?? 'system' });
      await tx.collection('integration_connections').updateOne({ id }, { $set: { last_used_at: new Date() } });
    });
  }

  async call(id: string, input: z.infer<typeof hubCallInput>) {
    const { c, def, a, values } = await this.prepareUse(id, 'call', input.method);
    let base: string; let headers: Record<string, string>; let query: Record<string, string> = {};
    if (def.key === 'custom_api') ({ base, headers, query } = customApi(values));
    else if (def.api) {
      const b = build(def, { method: input.method, url: def.api.base }, values, true);
      base = b.url.replace(/\/+$/, ''); headers = b.headers;
      // build() put the query auth on the base address; keep it for the joined address.
      const u = new URL(base); query = Object.fromEntries(u.searchParams); u.search = ''; base = u.toString().replace(/\/+$/, '');
    } else throw Errors.badRequest('no_api', `${def.name} cannot be called through the relay.`);
    const target = new URL(`${base}${input.path}`);
    if (!target.toString().startsWith(base)) throw Errors.validation([{ path: 'path', message: 'The path must stay inside the API address' }]);
    for (const [k, v] of Object.entries(query)) if (!target.searchParams.has(k)) target.searchParams.set(k, v);
    const body = input.body === undefined ? undefined : typeof input.body === 'string' ? input.body : JSON.stringify(input.body);
    const req: BuiltRequest = { method: input.method, url: target.toString(), headers: { 'user-agent': 'SampCrew/1.0', accept: 'application/json', ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body };
    const started = Date.now();
    try {
      const res = await send(req, { allowPrivate: this.allowPrivate, maxBytes: 64_000 });
      const ok = res.status >= 200 && res.status < 300;
      await this.logUse(c.id, a, `call ${input.method} ${input.path.split('?')[0]!.slice(0, 40)}`, ok, describe(res, values), res.status, res.durationMs);
      let parsed: unknown = res.body;
      try { parsed = JSON.parse(res.body); } catch { /* keep text */ }
      let out = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
      for (const v of Object.values(values)) if (v && v.length >= 6) out = out.split(v).join('••••');
      return { ok, status: res.status, durationMs: res.durationMs, body: typeof parsed === 'string' ? out : JSON.parse(out) };
    } catch (err) {
      await this.logUse(c.id, a, `call ${input.method}`, false, (err as Error).message, null, Date.now() - started);
      throw Errors.badRequest('integration_unreachable', `Could not reach ${def.name}: ${(err as Error).message}`);
    }
  }

  async message(id: string, input: z.infer<typeof hubMessageInput>) {
    const { c, def, a, values } = await this.prepareUse(id, 'message', 'POST');
    if (!def.message) throw Errors.badRequest('no_messages', `${def.name} does not send messages.`);
    if (def.message.needsTo && !input.to) throw Errors.validation([{ path: 'to', message: `Enter ${(def.message.toLabel ?? 'the recipient').toLowerCase()}` }]);
    if (input.to && !/^\+?[0-9 -]{6,20}$/.test(input.to)) throw Errors.validation([{ path: 'to', message: 'Enter a phone number with its country code' }]);
    const started = Date.now();
    if (def.key === 'slack') {
      try {
        const r = await this.slack.post(c.id, input.text, 'post');
        await this.logUse(c.id, a, 'message', true, 'Message accepted by Slack', 200, r.durationMs);
        return { ok: true, durationMs: r.durationMs };
      } catch (err) {
        await this.logUse(c.id, a, 'message', false, (err as Error).message, null, Date.now() - started);
        throw Errors.badRequest('message_failed', (err as Error).message);
      }
    }
    const req = this.rewrite(build(def, { ...def.message, url: def.message.url || '{{webhookUrl}}' }, { ...values, text: input.text, to: (input.to ?? '').replace(/[\s-]/g, ''), now: new Date().toISOString() }, !!def.api && !def.message.url.startsWith('{{webhookUrl')));
    try {
      const res = await send(req, { allowPrivate: this.allowPrivate });
      const ok = res.status >= 200 && res.status < 300;
      await this.logUse(c.id, a, 'message', ok, ok ? `Accepted by ${def.name}` : describe(res, values), res.status, res.durationMs);
      if (!ok) throw Errors.badRequest('message_failed', `${def.name} did not accept the message: ${describe(res, values)}`);
      return { ok: true, durationMs: res.durationMs };
    } catch (err) {
      if (err instanceof AppError) throw err;
      await this.logUse(c.id, a, 'message', false, (err as Error).message, null, Date.now() - started);
      throw Errors.badRequest('message_failed', `Could not reach ${def.name}: ${(err as Error).message}`);
    }
  }

  // For other parts of SampCrew ---------------------------------------------------------------------------------------

  /** The values of the company's active connection of a provider, if it may be used now (e.g. its own Claude key). */
  async runtimeValues(tx: TenantTx, provider: string, action: HubAction): Promise<{ id: string; values: Values } | null> {
    const c = await tx.collection('integration_connections').findOne({ provider, status: 'active' }, { sort: { created_at: 1 } });
    if (!c) return null;
    const acc = await this.access.forTenant(tx);
    const p = acc.providers.find((x) => x.def.key === provider);
    if (!p || !hubAccessAllowed(p.access) || p.restricted.includes(action)) return null;
    return { id: c.id, values: this.valuesOf(c) };
  }
}
