import { resolveMx } from 'node:dns/promises';
import { Inject, Injectable } from '@nestjs/common';
import {
  CENTRAL_GROUP, detectMailProvider, EMAIL_CONNECTIONS_SWITCH, emailDomain, explainMailError, MAIL_PROVIDERS, mailFromLine,
  type EmailConnectInput, type EmailConnectionResult, type EmailConnectionRow, type EmailConnectionsView, type MailProviderKey, type MailServer,
} from '@crew/contracts';
import { createTransport } from 'nodemailer';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { AuthzService } from '../../platform/authz/authz.service';
import { hasPermission, type Subject } from '../../platform/authz/policy';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { EMPLOYEE_FIELDS } from '../employees/employee-attrs';
import { displayName, fieldById } from '../employees/employee-view';
import { WorkspacePermissionsService } from '../workspace-permissions/workspace-permissions.service';
import { connectionTransport } from './email-connection-transport';
import { connectable } from './mail-setup.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const hint = (v: string) => (v.length <= 8 ? '••••' : `••••${v.slice(-4)}`);
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const MAX_ROWS = 2000;

/** Where a domain's mail is delivered (cached for an hour), so the provider is found without asking anyone. */
const mxCache = new Map<string, { at: number; hosts: string[] }>();
async function mxOf(domain: string): Promise<string[]> {
  if (!domain) return [];
  const hit = mxCache.get(domain);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.hosts;
  let hosts: string[] = [];
  try {
    hosts = await Promise.race([
      resolveMx(domain).then((r) => r.sort((a, b) => a.priority - b.priority).map((x) => x.exchange)),
      new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 3000).unref()),
    ]);
  } catch {
    hosts = [];
  }
  mxCache.set(domain, { at: Date.now(), hosts });
  return hosts;
}

/**
 * Email connections (1 December 2026, Kunal's spec). Every employee with a work email (from Add Employee) can have
 * their own mailbox connected by the Super Workspace, or by an HR Workspace the Super Workspace allowed (Workspace
 * Permissions switch "Connect employees' work email", off until switched on). The admin types the password and
 * SampCrew signs in once to prove it works: Connected, or Failed with the reason in plain words. Once connected, the
 * Mailer sends that person's emails to HR and their reporting manager from their own address.
 */
@Injectable()
export class EmailConnectionsService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly authz: AuthzService,
    private readonly platform: PlatformIntegrationsService,
    private readonly permissions: WorkspacePermissionsService,
  ) {}

  private get allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  private isSuper(s: Subject) {
    return s.grants.some((g) => g.roleKey === 'super_workspace') && hasPermission(s, 'hierarchy:manage').allowed;
  }

  /** The employees the caller may connect: everyone for the Super Workspace, their own people for an HR Workspace. */
  private async scope(tx: TenantTx): Promise<Record<string, unknown>> {
    return { ...(await this.authz.filter('mail:connect', EMPLOYEE_FIELDS, tx)), status: { $ne: 'exited' } };
  }

  private async employee(tx: TenantTx, employeeId: string): Promise<Doc> {
    const e = await tx.collection('employees').findOne({ $and: [{ id: employeeId }, await this.scope(tx)] });
    if (!e) throw Errors.notFound('Employee');
    return e;
  }

  /** The provider and server for an address: a server already used for this domain in the company comes first. */
  private async serverFor(tx: TenantTx, email: string): Promise<{ provider: MailProviderKey; server: MailServer | null }> {
    const domain = emailDomain(email);
    const same = await tx.collection('email_connections').findOne({ email: { $regex: `@${domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }, status: 'connected' }, { sort: { updated_at: -1 } });
    if (same) return { provider: same.provider as MailProviderKey, server: { host: same.host as string, port: same.port as number, security: same.security as MailServer['security'] } };
    return detectMailProvider(email, await mxOf(domain));
  }

  private async rows(tx: TenantTx, employees: Doc[]): Promise<EmailConnectionRow[]> {
    if (!employees.length) return [];
    const ids = employees.map((e) => e.id as string);
    const [connections, departments, designations, spaces] = await Promise.all([
      tx.collection('email_connections').find({ employee_id: { $in: ids } }),
      fieldById(tx, 'departments', employees.map((e) => e.current_department_id)),
      fieldById(tx, 'designations', employees.map((e) => e.current_designation_id)),
      fieldById(tx, 'hr_workspaces', employees.map((e) => e.hr_workspace_id)),
    ]);
    const byEmployee = new Map(connections.map((c) => [c.employee_id as string, c]));
    const guesses = new Map<string, { provider: MailProviderKey; server: MailServer | null }>();
    for (const e of employees) {
      const email = (e.work_email as string | null) ?? null;
      if (!email || byEmployee.has(e.id)) continue;
      const domain = emailDomain(email);
      if (!guesses.has(domain)) guesses.set(domain, await this.serverFor(tx, email));
    }
    return employees.map((e) => {
      const c = byEmployee.get(e.id as string);
      const email = (e.work_email as string | null) ?? null;
      const emailChanged = Boolean(c && email && String(c.email).toLowerCase() !== email.toLowerCase());
      const guess = email ? guesses.get(emailDomain(email)) : undefined;
      const provider = (c?.provider as MailProviderKey | undefined) ?? guess?.provider ?? null;
      const status: EmailConnectionRow['status'] = !email ? 'no_email' : !c || emailChanged ? 'not_connected' : c.status === 'connected' ? 'connected' : 'failed';
      const check = c?.last_check as Doc | undefined;
      return {
        employeeId: e.id, membershipId: e.membership_id ?? null, name: displayName(e as never), employeeCode: e.employee_code ?? null,
        designation: designations.get(e.current_designation_id) ?? null, department: departments.get(e.current_department_id) ?? null,
        hrWorkspace: spaces.get(e.hr_workspace_id) ?? null, email, status, provider, providerName: provider ? MAIL_PROVIDERS[provider].name : null,
        server: c ? { host: c.host, port: c.port, security: c.security } : guess?.server ?? null,
        username: c?.username ?? null, passwordHint: c?.secret_hint ?? null, emailChanged,
        lastCheck: check ? { at: check.at, ok: Boolean(check.ok), title: check.title ?? null, fix: check.fix ?? null, raw: check.raw ?? null } : null,
        connectedAt: iso(c?.connected_at), connectedBy: c?.connected_by_name ?? null, lastSentAt: iso(c?.last_sent_at),
      };
    });
  }

  /** The list: every employee in the caller's reach with their work email and connection status. */
  list(query: { q?: string; status?: EmailConnectionRow['status']; hrWorkspaceId?: string } = {}): Promise<EmailConnectionsView> {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const filter: Doc[] = [await this.scope(tx)];
      if (query.hrWorkspaceId) filter.push({ hr_workspace_id: query.hrWorkspaceId === CENTRAL_GROUP ? null : query.hrWorkspaceId });
      if (query.q) {
        const re = { $regex: query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.push({ $or: [{ first_name: re }, { last_name: re }, { preferred_name: re }, { work_email: re }, { employee_code: re }] });
      }
      const employees = await tx.collection('employees').find({ $and: filter }, { sort: { first_name: 1, last_name: 1 }, limit: MAX_ROWS });
      const all = await this.rows(tx, employees);
      const summary = {
        total: all.length, connected: all.filter((r) => r.status === 'connected').length, failed: all.filter((r) => r.status === 'failed').length,
        notConnected: all.filter((r) => r.status === 'not_connected').length, noEmail: all.filter((r) => r.status === 'no_email').length,
      };
      const canAllowHr = this.isSuper(s);
      const spaces = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { sort: { name: 1 }, projection: { name: 1 } });
      let hrAccess: EmailConnectionsView['hrAccess'] = [];
      if (canAllowHr) {
        const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace' });
        const on = (id: string) => Boolean((saved.find((r) => r.subject_id === id)?.permissions as Record<string, boolean> | undefined)?.[EMAIL_CONNECTIONS_SWITCH]);
        hrAccess = [{ groupId: CENTRAL_GROUP, name: 'Company HR team (central)', allowed: on(CENTRAL_GROUP) }, ...spaces.map((w) => ({ groupId: w.id as string, name: w.name as string, allowed: on(w.id as string) }))];
      }
      const company = await tx.collection('tenant_mail_settings').findOne({ enabled: true }, { projection: { _id: 1 } });
      return {
        rows: query.status ? all.filter((r) => r.status === query.status) : all, summary, canAllowHr, hrAccess,
        companyRoute: company ? 'company' : (await this.platform.email()) ? 'sampcrew' : 'none',
        hrWorkspaces: spaces.map((w) => ({ id: w.id as string, name: w.name as string })),
      };
    });
  }

  /** Signs in to the mailbox (and optionally sends a test email): ok, or the reason in plain words. */
  private async check(row: Doc, sendTo?: string, fromName?: string): Promise<{ ok: boolean; title: string | null; fix: string | null; raw: string | null; message: string }> {
    try {
      const options = await connectable(connectionTransport(row, this.config), this.allowPrivate);
      const t = createTransport({ ...options, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
      try {
        await t.verify();
        if (sendTo) {
          await t.sendMail({
            from: mailFromLine(fromName ?? '', row.email as string), to: sendTo, subject: 'SampCrew: your work email is connected',
            text: `This is a test email from SampCrew, sent from ${row.email as string}.\n\nIf you can read it, emails to your HR manager and reporting manager (such as approved-request emails) now go out from this mailbox.`,
          });
        }
      } finally {
        t.close();
      }
      return { ok: true, title: null, fix: null, raw: null, message: sendTo ? `Connected. A test email was sent from ${row.email as string} to ${sendTo}.` : `Connected. SampCrew signed in to ${row.email as string}.` };
    } catch (e) {
      const raw = String((e as Error).message ?? e).slice(0, 500);
      const p = explainMailError(raw, row.provider as MailProviderKey);
      return { ok: false, title: p.title, fix: p.fix, raw, message: `${p.title}. ${p.fix}` };
    }
  }

  private async saveCheck(tx: TenantTx, id: string, r: { ok: boolean; title: string | null; fix: string | null; raw: string | null }, extra: Doc = {}) {
    await tx.collection('email_connections').updateOne({ id }, {
      $set: { status: r.ok ? 'connected' : 'failed', last_check: { at: new Date().toISOString(), ok: r.ok, title: r.title, fix: r.fix, raw: r.raw }, ...extra },
    });
  }

  private async rowOf(tx: TenantTx, employeeId: string) {
    return (await this.rows(tx, [await this.employee(tx, employeeId)]))[0]!;
  }

  /** Connect: saves the encrypted password, signs in once, and says Connected or Failed (and why). */
  async connect(employeeId: string, input: EmailConnectInput): Promise<EmailConnectionResult> {
    const actor = requestContext.tenantActor();
    if (this.config.isProductionLike && input.server?.security === 'none') throw Errors.validation([{ path: 'server.security', message: 'Use STARTTLS or TLS: the password would otherwise cross the network unencrypted' }]);
    // Saved first (its own transaction), checked outside it: a slow mail server never holds a database transaction.
    const saved = await this.db.tenant(async (tx) => {
      const e = await this.employee(tx, employeeId);
      const email = e.work_email as string | null;
      if (!email) throw Errors.badRequest('no_work_email', `${displayName(e as never)} has no work email yet. Add it in the employee record first.`);
      const before = await tx.collection('email_connections').findOne({ employee_id: employeeId });
      const sameEmail = before && String(before.email).toLowerCase() === email.toLowerCase();
      const oldPassword = before?.secrets_enc && sameEmail ? (JSON.parse(decryptField(before.secrets_enc as string, this.config.fieldKeys)) as { password?: string }).password : undefined;
      const password = input.password?.length ? input.password : oldPassword;
      if (!password) throw Errors.validation([{ path: 'password', message: 'Type the mailbox password (or app password)' }]);
      const found = input.server ? { provider: (before?.provider as MailProviderKey | undefined) ?? 'custom' as const, server: input.server } : sameEmail && before ? { provider: before.provider as MailProviderKey, server: { host: before.host, port: before.port, security: before.security } as MailServer } : await this.serverFor(tx, email);
      if (!found.server) {
        throw Errors.badRequest('server_needed', `SampCrew could not find the mail server for ${emailDomain(email)}. Open "Mail server" and type the outgoing (SMTP) server your IT team gives you.`);
      }
      const values = {
        email, provider: input.server && found.provider === 'custom' ? detectMailProvider(email).provider : found.provider,
        host: found.server.host, port: found.server.port, security: found.server.security,
        username: input.username?.trim() || (sameEmail && before?.username ? before.username : email),
        secrets_enc: encryptField(JSON.stringify({ password }), this.config.fieldKeys), secret_hint: hint(password),
        connected_by: actor.membershipId, connected_by_name: actor.label,
      };
      const row = before ? (await tx.collection('email_connections').updateAndGet({ id: before.id }, { $set: values }))! : await tx.collection('email_connections').insert({ ...values, employee_id: employeeId, status: 'failed' });
      await this.audit.record(tx, {
        action: 'email_connection.saved', resourceType: 'employee', resourceId: employeeId,
        changes: { email, provider: values.provider, host: values.host, port: values.port, passwordChanged: password !== oldPassword }, metadata: { name: displayName(e as never) },
      });
      return { row, name: displayName(e as never) };
    });
    const result = await this.check(saved.row);
    return this.db.tenant(async (tx) => {
      await this.saveCheck(tx, saved.row.id as string, result, result.ok ? { connected_at: new Date() } : {});
      await this.audit.record(tx, { action: result.ok ? 'email_connection.connected' : 'email_connection.failed', resourceType: 'employee', resourceId: employeeId, metadata: { email: saved.row.email, reason: result.title } });
      return { row: await this.rowOf(tx, employeeId), ok: result.ok, message: result.message };
    });
  }

  /** Check again (and, with an address, send a real test email from the person's mailbox). */
  async test(employeeId: string, sendTo?: string): Promise<EmailConnectionResult> {
    const { row, name } = await this.db.tenant(async (tx) => {
      const e = await this.employee(tx, employeeId);
      const c = await tx.collection('email_connections').findOne({ employee_id: employeeId });
      if (!c) throw Errors.badRequest('not_connected', 'Connect this mailbox first: type its password and press Connect.');
      if (e.work_email && String(c.email).toLowerCase() !== String(e.work_email).toLowerCase()) throw Errors.badRequest('email_changed', `The work email changed to ${e.work_email as string}. Type the password of the new mailbox and press Connect.`);
      return { row: c, name: displayName(e as never) };
    });
    const target = sendTo === '' ? (row.email as string) : sendTo;
    const result = await this.check(row, target, name);
    return this.db.tenant(async (tx) => {
      await this.saveCheck(tx, row.id as string, result, result.ok && row.status !== 'connected' ? { connected_at: new Date() } : {});
      await this.audit.record(tx, { action: 'email_connection.tested', resourceType: 'employee', resourceId: employeeId, metadata: { ok: result.ok, sendTo: target ?? null } });
      return { row: await this.rowOf(tx, employeeId), ok: result.ok, message: result.message };
    });
  }

  /** Check all: signs in to every saved mailbox in reach again, five at a time. */
  async checkAll(): Promise<EmailConnectionsView & { checked: number }> {
    const saved = await this.db.tenant(async (tx) => {
      const ids = (await tx.collection('employees').find(await this.scope(tx), { projection: { work_email: 1 }, limit: MAX_ROWS }));
      const email = new Map(ids.map((e) => [e.id as string, String(e.work_email ?? '').toLowerCase()]));
      return (await tx.collection('email_connections').find({ employee_id: { $in: [...email.keys()] } })).filter((c) => email.get(c.employee_id) === String(c.email).toLowerCase());
    });
    const results: { id: string; r: Awaited<ReturnType<EmailConnectionsService['check']>> }[] = [];
    for (let i = 0; i < saved.length; i += 5) {
      results.push(...(await Promise.all(saved.slice(i, i + 5).map(async (c) => ({ id: c.id as string, r: await this.check(c) })))));
    }
    await this.db.tenant(async (tx) => {
      for (const { id, r } of results) await this.saveCheck(tx, id, r);
      await this.audit.record(tx, { action: 'email_connection.checked_all', resourceType: 'tenant', resourceId: requestContext.tenantActor().tenantId, metadata: { checked: results.length, ok: results.filter((x) => x.r.ok).length } });
    });
    return { ...(await this.list()), checked: results.length };
  }

  /** Disconnect: the password is deleted; the person's emails go out from the company's address again. */
  disconnect(employeeId: string) {
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, employeeId);
      const removed = await tx.collection('email_connections').delete({ employee_id: employeeId });
      if (removed) await this.audit.record(tx, { action: 'email_connection.removed', resourceType: 'employee', resourceId: employeeId, metadata: { name: displayName(e as never) } });
      return this.rowOf(tx, employeeId);
    });
  }

  /** Super Workspace: let one HR Workspace (or the company HR team) connect its employees' work email, or stop it. */
  async setHrAccess(groupId: string, allowed: boolean) {
    const s = await this.db.tenant((tx) => this.authz.subject(tx));
    if (!this.isSuper(s)) throw Errors.forbidden('Only the Super Workspace decides whether an HR Workspace may connect email');
    await this.permissions.save({ level: 'hr', groupId, permissions: { [EMAIL_CONNECTIONS_SWITCH]: allowed } });
    return this.list();
  }
}
