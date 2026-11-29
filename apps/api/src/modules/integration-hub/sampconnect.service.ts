import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { decryptField, sha256 } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { type DomainEvent, OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { postJson } from '../integrations/safe-http';
import { HubAccessService } from './hub-access.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** The Sampledge-Signature header SampConnect expects: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">. */
export function sampledgeSignature(secret: string, body: string, now = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

/** Checks a Sampledge-Signature header (5 minutes either way). */
export function verifySampledgeSignature(secret: string, body: string, header: string | undefined, now = Date.now()): 'ok' | 'missing' | 'stale' | 'mismatch' {
  const m = /^t=(\d+),v1=([0-9a-f]{64})/.exec(header ?? '');
  if (!m) return 'missing';
  if (Math.abs(now / 1000 - Number(m[1])) > 300) return 'stale';
  const expected = createHmac('sha256', secret).update(`${m[1]}.${body}`).digest();
  const got = Buffer.from(m[2]!, 'hex');
  return got.length === expected.length && timingSafeEqual(got, expected) ? 'ok' : 'mismatch';
}

/** SampCrew events SampConnect understands (its "sampcrew" module catalogue). */
const EVENTS = ['employee.created', 'leave.requested', 'leave.approved', 'helpdesk.case_created'] as const;

/**
 * SampConnect, Sampledge's own chat (like Teams), as each company connects it in API & Integrations:
 *  - out: leave requests and decisions, new joiners (directory sync and onboarding chat) and HR cases are posted to
 *    {SampConnect}/api/v1/integration/events, signed, idempotent by event id, private to the people named;
 *  - in: SampConnect checks SampCrew with GET {SampCrew address}/connect/health and sends signed actions (approval
 *    decisions, tasks) to POST {SampCrew address}/connect/actions. Each is checked and kept in the connection's log.
 */
@Injectable()
export class SampConnectService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly access: HubAccessService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    for (const type of EVENTS) this.outbox.subscribe(type, (e) => this.onEvent(e));
  }

  private allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  private secrets(c: Doc): Record<string, string> {
    try {
      return c.credentials_enc ? (JSON.parse(decryptField(c.credentials_enc, this.config.fieldKeys)) as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  private person(e: Doc | null | undefined): { externalUserId: string; email?: string; name?: string } | undefined {
    if (!e) return undefined;
    const name = `${e.preferred_name ?? e.first_name ?? ''} ${e.last_name ?? ''}`.trim();
    const email = (e.work_email ?? e.personal_email) as string | undefined;
    return email ? { externalUserId: e.id as string, email, ...(name ? { name } : {}) } : { externalUserId: e.id as string, ...(name ? { name } : {}) };
  }

  private recordUrl(path: string) {
    return `${(this.config.WEB_PUBLIC_URL ?? '').replace(/\/+$/, '')}${path}`;
  }

  /** Builds the SampConnect event for a SampCrew event, or null when there is nothing to send. */
  async eventFor(tx: TenantTx, e: DomainEvent): Promise<Doc | null> {
    const p = e.payload as Doc;
    const employee = p.employeeId ? await tx.collection('employees').findOne({ id: p.employeeId }) : null;
    const who = this.person(employee);
    const manager = employee?.current_manager_employee_id ? this.person(await tx.collection('employees').findOne({ id: employee.current_manager_employee_id })) : undefined;
    const fullName = who?.name ?? 'Employee';
    const valid = (x: Doc | undefined) => !!x && (!!x.email || !!x.externalUserId);
    const base = { eventId: `sampcrew:${e.id}`, occurredAt: e.occurredAt };
    if (e.type === 'employee.created' && employee) {
      return { ...base, type: 'employee.synced', record: { type: 'employee', id: employee.id, title: fullName, url: this.recordUrl(`/employees/${employee.id}`) }, people: [who].filter(valid), summary: 'Employee synced', data: {} };
    }
    if ((e.type === 'leave.requested' || e.type === 'leave.approved') && p.leaveRequestId) {
      const r = await tx.collection('leave_requests').findOne({ id: p.leaveRequestId });
      if (!r) return null;
      const title = `Leave: ${fullName}, ${r.start_date}${r.end_date && r.end_date !== r.start_date ? ` to ${r.end_date}` : ''}`.slice(0, 160);
      const record = { type: 'leave_request', id: r.id, title, url: this.recordUrl(`/leave`) };
      if (e.type === 'leave.requested') {
        return { ...base, type: 'leave.requested', record, actor: valid(who) ? who : undefined, people: [manager].filter(valid), summary: `${fullName} applied for ${r.days ?? ''} day(s) of leave`.replace('  ', ' '), data: { from: `${r.start_date}T00:00:00.000Z`, to: `${r.end_date ?? r.start_date}T00:00:00.000Z` } };
      }
      return { ...base, type: 'leave.decided', record, people: [who].filter(valid), summary: 'Leave approved', data: { status: 'approved' } };
    }
    if (e.type === 'helpdesk.case_created' && p.caseId) {
      const k = await tx.collection('helpdesk_cases').findOne({ id: p.caseId });
      if (!k || k.confidential) return null;
      return { ...base, type: 'hr.case.opened', record: { type: 'hr_case', id: k.id, title: `HR case ${k.number ?? ''}`.trim(), url: this.recordUrl(`/helpdesk/${k.id}`) }, actor: valid(who) ? who : undefined, people: [who].filter(valid), summary: String(k.subject ?? 'HR case').slice(0, 1000), data: { topic: String(k.subject ?? '').slice(0, 200) } };
    }
    return null;
  }

  async onEvent(e: DomainEvent): Promise<void> {
    if (!e.tenantId) return;
    const work = await this.db.tenant(async (tx) => {
      const conns = await tx.collection('integration_connections').find({ provider: 'sampconnect', status: 'active', created_at: { $lte: new Date(e.occurredAt) } });
      if (!conns.length) return [];
      const acc = await this.access.forTenant(tx);
      const p = acc.providers.find((x) => x.def.key === 'sampconnect');
      if (!p || !(p.access === 'included' || p.access === 'granted') || p.restricted.includes('events')) return [];
      const ev = await this.eventFor(tx, e);
      return ev ? conns.map((c) => ({ c, ev })) : [];
    }, { tenantId: e.tenantId });
    for (const { c, ev } of work) await this.deliver(e.tenantId, c, ev);
  }

  /** Sends one event to SampConnect and logs it. Never throws: a failure is kept in the log and on the connection. */
  async deliver(tenantId: string, c: Doc, ev: Doc): Promise<{ ok: boolean; status: number | null; detail: string }> {
    const s = this.secrets(c);
    const base = String(c.settings?.connectUrl ?? '').replace(/\/+$/, '');
    const body = JSON.stringify(ev);
    let ok = false; let status: number | null = null; let detail = ''; const started = Date.now();
    try {
      const res = await postJson(`${base}/api/v1/integration/events`, body, { authorization: `Bearer ${s.apiKey ?? ''}`, 'sampledge-signature': sampledgeSignature(s.signingSecret ?? '', body), 'user-agent': 'SampCrew/1.0' }, { allowPrivate: this.allowPrivate(), timeoutMs: 10_000 });
      status = res.status; ok = res.status >= 200 && res.status < 300;
      detail = ok ? `${ev.type} sent (${ev.record?.title ?? ''})` : `${ev.type}: SampConnect answered HTTP ${res.status} ${res.body.slice(0, 200)}`;
    } catch (err) {
      detail = `${ev.type}: could not reach SampConnect: ${(err as Error).message}`;
    }
    await this.db.tenant(async (tx) => {
      await tx.collection('integration_logs').insert({ connection_id: c.id, action: 'event', ok, detail: detail.slice(0, 1000), status_code: status, duration_ms: Date.now() - started, metered: true, actor_level: 'system' });
      await tx.collection('integration_connections').updateOne({ id: c.id }, { $set: ok ? { last_used_at: new Date(), status_reason: null } : { status_reason: detail.slice(0, 500) } });
    }, { tenantId });
    return { ok, status, detail };
  }

  // Inbound -----------------------------------------------------------------------------------------------------------

  /** The connection a call to SampCrew's address is for, checked by its Bearer key. */
  async inboundConnection(id: string, authorization: string | undefined, providers: string[]): Promise<Doc> {
    const key = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1];
    if (!/^[0-9a-f-]{36}$/.test(id) || !key) throw Errors.unauthorized('Send the key SampCrew gave you as Authorization: Bearer <key>');
    const c = await this.db.platform((tx) => tx.collection('integration_connections').findOne({ id, provider: { $in: providers }, status: { $in: ['active', 'error'] } }));
    const hash = Buffer.from(sha256(key));
    const want = Buffer.from(String(c?.inbound_key_hash ?? '0'.repeat(64)));
    if (!c || want.length !== hash.length || !timingSafeEqual(want, hash)) throw Errors.unauthorized('This key does not match. Copy it again from SampCrew > API & Integrations.');
    const acc = await this.access.forCompany(c.tenant_id);
    const p = acc.providers.find((x) => x.def.key === c.provider);
    if (!p || !(p.access === 'included' || p.access === 'granted') || p.restricted.includes('inbound')) throw Errors.forbiddenCode('integration_not_available', 'This integration is not available for the company now.');
    return c;
  }

  async logInbound(c: Doc, action: string, ok: boolean, detail: string, status: number) {
    await this.db.tenant(async (tx) => {
      await tx.collection('integration_logs').insert({ connection_id: c.id, action, ok, detail: detail.slice(0, 1000), status_code: status, metered: true, actor_level: 'system' });
      if (ok) await tx.collection('integration_connections').updateOne({ id: c.id }, { $set: { last_used_at: new Date() } });
    }, { tenantId: c.tenant_id });
  }

  async health(id: string, authorization: string | undefined) {
    const c = await this.inboundConnection(id, authorization, ['sampconnect']);
    const t = await this.db.tenant((tx) => tx.collection('tenants').findOne({}, { projection: { name: 1 } }), { tenantId: c.tenant_id });
    await this.logInbound(c, 'health', true, 'SampConnect checked the connection', 200);
    return { ok: true, module: 'sampcrew', company: t?.name ?? null };
  }

  async action(id: string, authorization: string | undefined, signature: string | undefined, raw: Buffer | undefined, body: Doc) {
    const c = await this.inboundConnection(id, authorization, ['sampconnect']);
    const secret = this.secrets(c).signingSecret ?? '';
    const check = verifySampledgeSignature(secret, raw?.toString('utf8') ?? '', signature);
    if (check !== 'ok') {
      await this.logInbound(c, 'action', false, `Refused: signature ${check}`, 401);
      throw Errors.unauthorized(check === 'stale' ? 'The signature is too old (check the server clock)' : 'The Sampledge-Signature does not match the signing secret');
    }
    const type = String(body?.type ?? 'unknown').slice(0, 60);
    const rec = body?.data?.record as Doc | undefined;
    const decision = body?.data?.decision ?? body?.data?.status;
    const detail = `${type}${rec ? ` on ${rec.type} ${rec.id}` : ''}${decision ? `: ${decision}` : ''}`;
    await this.logInbound(c, `action ${type}`.slice(0, 60), true, detail, 200);
    return { ok: true, received: type };
  }

  /** A post to a company's incoming webhook. */
  async incoming(id: string, authorization: string | undefined, raw: Buffer | undefined, body: unknown) {
    const c = await this.inboundConnection(id, authorization, ['incoming_webhook', 'website_form']);
    const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body as object).slice(0, 10) : [];
    const size = raw?.length ?? 0;
    const detail = `Received ${size} bytes${keys.length ? ` with ${keys.join(', ')}` : ''}`;
    await this.logInbound(c, 'inbound', true, detail, 200);
    return { received: true };
  }
}
