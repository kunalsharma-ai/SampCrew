import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ACCESS_LEVEL_LABEL, CENTRAL_GROUP, COMM_GROUP_SUPER, commGroupLabel, detectMailProvider, effectiveMailPermissions, imapServerFor, isCommGroup, mailFromLine,
  normaliseMailPermissions, presetOf, PROVIDER_CAPABILITIES, providerName,
  type CommAccessGrant, type CommAccessView, type CommAccountInput, type CommAccountView, type CommActivityRow, type CommCheck, type CommDelegationView,
  type CommHealthRow, type CommImapInput, type CommImapView, type CommOverview, type CommPersonOption, type CommProblem, type CommSmtpInput, type CommSmtpView,
  type CommTestResult, type CommWizardInput, type MailPermission, type MailProviderKey,
} from '@crew/contracts';
import { createTransport } from 'nodemailer';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { memberIdentities } from '../communication/identity';
import { logActivity } from './comm-activity';
import { classifyMailError, CommCredentials, hint, OAuthExpiredError, type CommSecrets } from './comm-credentials';
import {
  accountGroups, assignGroupsFor, can, commActor, DELEGATION_COLUMN, delegationOf, groupNames, groupsWith, isEmployeeOfGroups, requireAdmin, requireSuper, scopeView,
  visibleAccountIds, type CommActor,
} from './comm-scope';
import { CommSyncService } from './comm-sync.service';
import type { commActivityQuery, commBulkAccessInput, commDelegationInput, commSmtpTestInput, commImapTestInput } from '@crew/contracts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const MAIL_ACTIONS: readonly MailPermission[] = ['view_inbox', 'read', 'send', 'reply', 'reply_all', 'forward', 'compose', 'edit_drafts', 'delete', 'download_attachments', 'manage_folders', 'view_sent', 'view_tracking'];

/** Problems of a connection, worst first, in plain words. */
function connectionProblems(kind: 'smtp' | 'imap', row: Doc): CommProblem[] {
  const out: CommProblem[] = [];
  if (row.status === 'suspended') out.push({ code: 'suspended', title: 'Suspended', fix: 'Nobody can use it until the Super Workspace activates it again.' });
  else if (row.status === 'disabled') out.push({ code: 'disabled', title: 'Switched off', fix: 'Press Activate to use it again.' });
  const check = row.last_check as CommCheck | null;
  if (row.health === 'failed' && check && !check.ok) out.push({ code: check.code ?? 'refused', title: check.title ?? 'The last check failed', fix: check.fix ?? 'Press Test to try again.' });
  if (row.health === 'unknown' && row.status === 'active') out.push({ code: 'never_tested', title: 'Not tested yet', fix: 'Press Test to check the sign-in.' });
  if (kind === 'smtp' && row.rate_limited_until && new Date(row.rate_limited_until as string) > new Date()) {
    out.push({ code: 'rate_limit', title: 'The provider is limiting sending for now', fix: `SampCrew tries again after ${new Date(row.rate_limited_until as string).toUTCString()}.` });
  }
  if (kind === 'imap') {
    const q = row.quota as { usedKb: number; limitKb: number | null } | null;
    if (q?.limitKb && q.usedKb / q.limitKb >= 0.9) out.push({ code: 'quota', title: `The mailbox is ${Math.round((q.usedKb / q.limitKb) * 100)}% full`, fix: 'Delete or archive emails, or ask your email admin for more space.' });
    const freq = ((row.sync_frequency_min as number) || 15) * 60_000;
    if (row.status === 'active' && row.health === 'ok' && row.last_sync_at && Date.now() - new Date(row.last_sync_at as string).getTime() > freq * 4 + 10 * 60_000) {
      out.push({ code: 'sync_late', title: 'Not synced for a while', fix: 'Press Sync now. If it keeps happening, check that the SampCrew API servers are running.' });
    }
  }
  return out;
}

interface Ctx {
  actor: CommActor;
  names: Map<string, string>;
  visible: string[] | null;
}

/**
 * Communication Settings (3 December 2026, Kunal): the central registry of SMTP and IMAP connections, email accounts,
 * workspace allocations, per-person email permissions and HR Workspace delegation, with tests, health and the activity
 * log. Every rule is checked here, on the server (see comm-scope.ts); the screens only hide what this refuses anyway.
 * Passwords and OAuth tokens are encrypted with the field key and never leave the server: views carry a hint only.
 */
@Injectable()
export class CommAdminService {
  private readonly logger = new Logger('CommunicationSettings');

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly creds: CommCredentials,
    private readonly sync: CommSyncService,
    private readonly platform: PlatformIntegrationsService,
  ) {}

  private me() {
    const a = requestContext.tenantActor();
    return { membershipId: a.membershipId, name: a.label };
  }

  private async ctx(tx: TenantTx, admin = true): Promise<Ctx> {
    const actor = await commActor(tx);
    if (admin) requireAdmin(actor);
    return { actor, names: await groupNames(tx), visible: await visibleAccountIds(tx, actor) };
  }

  private label(c: Ctx, id: string) {
    return commGroupLabel(id, c.names);
  }

  private noPlainSecurity(security: string, path: string) {
    if (this.config.isProductionLike && security === 'none') throw Errors.validation([{ path, message: 'Use STARTTLS or TLS: the password would otherwise cross the network unencrypted' }]);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------------------------------------------

  private async usage(tx: TenantTx, c: Ctx, field: 'smtp_connection_id' | 'imap_connection_id', ids: string[]) {
    const accounts = ids.length ? await tx.collection('comm_accounts').find({ [field]: { $in: ids } }, { projection: { email: 1, name: 1, owner_group: 1, [field]: 1 } }) : [];
    const accIds = accounts.map((a) => a.id as string);
    const [alloc, access] = await Promise.all([
      accIds.length ? tx.collection('comm_allocations').find({ account_id: { $in: accIds } }, { projection: { account_id: 1, group_id: 1 } }) : [],
      accIds.length ? tx.collection('comm_access').find({ account_id: { $in: accIds }, status: 'active' }, { projection: { account_id: 1, membership_id: 1 } }) : [],
    ]);
    const ids2 = await memberIdentities(tx, access.map((a) => a.membership_id));
    const out = new Map<string, { accounts: { id: string; email: string; name: string }[]; workspaces: string[]; hrCount: number; employeeCount: number }>();
    for (const id of ids) {
      const mine = accounts.filter((a) => a[field] === id);
      const mineIds = new Set(mine.map((a) => a.id as string));
      const groups = new Set([...mine.map((a) => a.owner_group as string), ...alloc.filter((x) => mineIds.has(x.account_id)).map((x) => x.group_id as string)]);
      const people = access.filter((x) => mineIds.has(x.account_id)).map((x) => ids2.get(x.membership_id)?.level);
      out.set(id, {
        accounts: mine.map((a) => ({ id: a.id as string, email: a.email as string, name: a.name as string })),
        workspaces: [...groups].map((g) => this.label(c, g)),
        hrCount: people.filter((l) => l === 'hr').length,
        employeeCount: people.filter((l) => l === 'employee').length,
      });
    }
    return out;
  }

  private async smtpViews(tx: TenantTx, c: Ctx, rows: Doc[]): Promise<CommSmtpView[]> {
    const use = await this.usage(tx, c, 'smtp_connection_id', rows.map((r) => r.id as string));
    const since = new Date(Date.now() - 86_400_000);
    const sent = rows.length ? await tx.collection('comm_activity').aggregate([
      { $match: { tenant_id: tx.tenantId, kind: 'smtp', event: 'sent', created_at: { $gte: since }, connection_id: { $in: rows.map((r) => r.id) } } },
      { $group: { _id: '$connection_id', n: { $sum: 1 } } },
    ]) : [];
    const sentBy = new Map(sent.map((s) => [s.id as string, s.n as number]));
    return rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, displayName: r.display_name ?? '', provider: r.provider, providerName: providerName(r.provider), host: r.host, port: r.port,
      security: r.security, authMethod: r.auth_method, username: r.username ?? '', passwordHint: r.auth_method === 'oauth2' ? (r.secrets_enc ? `Signed in with ${r.oauth_provider === 'google' ? 'Google' : 'Microsoft'}` : null) : (r.secret_hint ?? null),
      replyTo: r.reply_to ?? '', ownerGroup: r.owner_group, ownerGroupName: this.label(c, r.owner_group), status: r.status, health: r.health, isDefault: Boolean(r.is_default),
      lastCheck: (r.last_check as CommCheck | null) ?? null, problems: connectionProblems('smtp', r), lastSentAt: iso(r.last_sent_at), rateLimitedUntil: iso(r.rate_limited_until),
      sentToday: sentBy.get(r.id as string) ?? 0, ...(use.get(r.id as string) ?? { accounts: [], workspaces: [], hrCount: 0, employeeCount: 0 }),
      createdAt: iso(r.created_at)!, createdBy: r.created_by_name ?? null, updatedAt: iso(r.updated_at)!, canEdit: can(c.actor, 'manageSmtp', r.owner_group),
    }));
  }

  private async imapViews(tx: TenantTx, c: Ctx, rows: Doc[]): Promise<CommImapView[]> {
    const use = await this.usage(tx, c, 'imap_connection_id', rows.map((r) => r.id as string));
    const counts = new Map<string, number>();
    for (const r of rows) {
      const accIds = (use.get(r.id as string)?.accounts ?? []).map((a) => a.id);
      counts.set(r.id as string, accIds.length ? await tx.collection('comm_messages').count({ account_id: { $in: accIds }, deleted: false }) : 0);
    }
    return rows.map((r) => {
      const q = r.quota as { usedKb: number; limitKb: number | null } | null;
      return {
        id: r.id, name: r.name, email: r.email, provider: r.provider, providerName: providerName(r.provider), host: r.host, port: r.port, security: r.security,
        authMethod: r.auth_method, username: r.username ?? '', passwordHint: r.auth_method === 'oauth2' ? (r.secrets_enc ? `Signed in with ${r.oauth_provider === 'google' ? 'Google' : 'Microsoft'}` : null) : (r.secret_hint ?? null),
        ownerGroup: r.owner_group, ownerGroupName: this.label(c, r.owner_group), status: r.status, health: r.health, lastCheck: (r.last_check as CommCheck | null) ?? null,
        problems: connectionProblems('imap', r), syncFrequencyMin: r.sync_frequency_min ?? 15, syncSent: r.sync_sent !== false, syncStatus: r.sync_status ?? 'idle',
        lastSyncAt: iso(r.last_sync_at), nextSyncAt: iso(r.next_sync_at), lastReceivedAt: iso(r.last_received_at),
        folders: ((r.folders as Doc[] | undefined) ?? []).map((f) => ({ path: f.path, specialUse: f.specialUse ?? null, messages: f.messages ?? 0 })),
        quota: q ? { usedKb: q.usedKb, limitKb: q.limitKb, percent: q.limitKb ? Math.round((q.usedKb / q.limitKb) * 100) : null } : null,
        capabilities: r.capabilities ?? [], messageCount: counts.get(r.id as string) ?? 0,
        ...(use.get(r.id as string) ?? { accounts: [], workspaces: [], hrCount: 0, employeeCount: 0 }),
        createdAt: iso(r.created_at)!, createdBy: r.created_by_name ?? null, updatedAt: iso(r.updated_at)!, canEdit: can(c.actor, 'manageImap', r.owner_group),
      };
    });
  }

  private async accessViews(tx: TenantTx, c: Ctx, rows: Doc[], accounts: Map<string, Doc>): Promise<CommAccessView[]> {
    const ids = await memberIdentities(tx, rows.map((r) => r.membership_id));
    const out: CommAccessView[] = [];
    for (const r of rows) {
      const who = ids.get(r.membership_id as string);
      const acc = accounts.get(r.account_id as string);
      let canChange = c.actor.level === 'super';
      if (!canChange && acc && who?.level === 'employee') {
        const groups = await assignGroupsFor(tx, c.actor, acc, 'changeEmployeePermissions');
        canChange = Boolean(groups?.length) && (await isEmployeeOfGroups(tx, r.membership_id as string, groups!));
      }
      const perms = normaliseMailPermissions(r.permissions ?? []);
      out.push({
        id: r.id, accountId: r.account_id, membershipId: r.membership_id, name: who?.name ?? 'Unknown person', email: who?.email ?? null, level: who?.level ?? 'employee',
        levelLabel: ACCESS_LEVEL_LABEL[`${who?.level ?? 'employee'}_workspace` as keyof typeof ACCESS_LEVEL_LABEL], workspace: who?.workspace ?? null,
        permissions: perms, effective: effectiveMailPermissions(perms, Boolean(r.read_only)), readOnly: Boolean(r.read_only), preset: presetOf(perms, Boolean(r.read_only)),
        isDefaultSender: Boolean(r.is_default_sender), status: r.status, grantedBy: r.granted_by_name ?? null, grantedAt: iso(r.updated_at ?? r.created_at)!, canChange,
      });
    }
    return out;
  }

  private async accountViews(tx: TenantTx, c: Ctx, rows: Doc[]): Promise<CommAccountView[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id as string);
    const [smtp, imap, alloc, access] = await Promise.all([
      tx.collection('comm_smtp_connections').find({ id: { $in: rows.map((r) => r.smtp_connection_id).filter(Boolean) } }),
      tx.collection('comm_imap_connections').find({ id: { $in: rows.map((r) => r.imap_connection_id).filter(Boolean) } }),
      tx.collection('comm_allocations').find({ account_id: { $in: ids } }),
      tx.collection('comm_access').find({ account_id: { $in: ids } }, { sort: { created_at: 1 } }),
    ]);
    const byId = new Map(rows.map((r) => [r.id as string, r]));
    const accessViews = await this.accessViews(tx, c, access, byId);
    const out: CommAccountView[] = [];
    for (const r of rows) {
      const s = smtp.find((x) => x.id === r.smtp_connection_id);
      const i = imap.find((x) => x.id === r.imap_connection_id);
      const groups = alloc.filter((a) => a.account_id === r.id).map((a) => a.group_id as string);
      const problems: CommProblem[] = [];
      if (r.status !== 'active') problems.push({ code: r.status, title: r.status === 'suspended' ? 'Suspended' : 'Switched off', fix: 'Nobody can send or read with it until it is activated again.' });
      if (!s && !i) problems.push({ code: 'no_connection', title: 'No SMTP or IMAP connection', fix: 'Add an SMTP connection to send and an IMAP connection to receive.' });
      for (const p of s ? connectionProblems('smtp', s) : []) problems.push({ ...p, title: `Sending: ${p.title}` });
      for (const p of i ? connectionProblems('imap', i) : []) problems.push({ ...p, title: `Receiving: ${p.title}` });
      const assignGroups = await assignGroupsFor(tx, c.actor, r, 'assignEmployees');
      out.push({
        id: r.id, name: r.name, email: r.email, displayName: r.display_name ?? '', provider: r.provider, providerName: providerName(r.provider), sharing: r.sharing, status: r.status,
        ownerGroup: r.owner_group, ownerGroupName: this.label(c, r.owner_group),
        smtp: s ? { id: s.id, name: s.name, status: s.status, health: s.health, isDefault: Boolean(s.is_default) } : null,
        imap: i ? { id: i.id, name: i.name, status: i.status, health: i.health, lastSyncAt: iso(i.last_sync_at) } : null,
        groups: groups.map((g) => ({ id: g, name: this.label(c, g) })),
        access: accessViews.filter((a) => a.accountId === r.id),
        problems, capabilities: PROVIDER_CAPABILITIES[r.provider as MailProviderKey] ?? PROVIDER_CAPABILITIES.custom,
        createdAt: iso(r.created_at)!, createdBy: r.created_by_name ?? null,
        canEdit: can(c.actor, 'manageSmtp', r.owner_group) || can(c.actor, 'manageImap', r.owner_group),
        canAssign: assignGroups === null || assignGroups.length > 0,
      });
    }
    return out;
  }

  /** Connections the actor sees: owned by their groups (with any ability) or used by an account they see. */
  private async connectionFilter(tx: TenantTx, c: Ctx, field: 'smtp_connection_id' | 'imap_connection_id'): Promise<Doc> {
    if (c.actor.level === 'super') return {};
    const groups = c.actor.groups.filter((g) => Object.values(c.actor.perGroup.get(g) ?? {}).some(Boolean));
    const linked = c.visible?.length ? await tx.collection('comm_accounts').distinct<string>(field, { id: { $in: c.visible } }) : [];
    return { $or: [{ owner_group: { $in: groups } }, { id: { $in: linked.filter(Boolean) } }] };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Overview, health, activity
  // ---------------------------------------------------------------------------------------------------------------

  overview(): Promise<CommOverview> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const accFilter = c.visible === null ? {} : { id: { $in: c.visible } };
      const accounts = await tx.collection('comm_accounts').find(accFilter);
      const views = await this.accountViews(tx, c, accounts);
      const smtp = await tx.collection('comm_smtp_connections').find(await this.connectionFilter(tx, c, 'smtp_connection_id'));
      const imap = await tx.collection('comm_imap_connections').find(await this.connectionFilter(tx, c, 'imap_connection_id'));
      const conns = [...smtp.map((r) => ({ kind: 'smtp' as const, r })), ...imap.map((r) => ({ kind: 'imap' as const, r }))];
      const access = views.flatMap((v) => v.access.filter((a) => a.status === 'active'));
      const attention: CommOverview['attention'] = [];
      for (const { kind, r } of conns) {
        const p = connectionProblems(kind, r).find((x) => x.code !== 'never_tested' || r.status === 'active');
        if (p) attention.push({ kind, id: r.id, name: r.name, email: r.email, problem: p });
      }
      for (const v of views) if (v.problems.some((p) => p.code === 'no_connection')) attention.push({ kind: 'account', id: v.id, name: v.name, email: v.email, problem: v.problems[0]! });
      const groupIds = c.actor.level === 'super' ? [...c.names.keys()] : c.actor.groups;
      const byWorkspace = groupIds.map((g) => {
        const accs = views.filter((v) => v.ownerGroup === g || v.groups.some((x) => x.id === g));
        return { id: g, name: this.label(c, g), accounts: accs.length, people: new Set(accs.flatMap((a) => a.access.filter((x) => x.status === 'active').map((x) => x.membershipId))).size, failed: accs.filter((a) => a.problems.some((p) => !['never_tested'].includes(p.code))).length };
      }).filter((w) => w.accounts || w.id === COMM_GROUP_SUPER || w.id === CENTRAL_GROUP);
      const prov = new Map<MailProviderKey, number>();
      for (const v of views) prov.set(v.provider, (prov.get(v.provider) ?? 0) + 1);
      const since = new Date(Date.now() - 14 * 86_400_000);
      const act = await tx.collection('comm_activity').aggregate([
        { $match: { tenant_id: tx.tenantId, created_at: { $gte: since }, event: { $in: ['sent', 'send_failed'] }, ...(c.visible === null ? {} : { account_id: { $in: c.visible } }) } },
        { $group: { _id: { d: { $dateToString: { format: '%Y-%m-%d', date: '$created_at' } }, e: '$event' }, n: { $sum: 1 } } },
      ]);
      const received = await tx.collection('comm_messages').aggregate([
        { $match: { tenant_id: tx.tenantId, direction: 'in', sent_at: { $gte: since }, ...(c.visible === null ? {} : { account_id: { $in: c.visible } }) } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$sent_at' } }, n: { $sum: 1 } } },
      ]);
      const traffic: CommOverview['traffic'] = [];
      for (let i = 13; i >= 0; i--) {
        const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
        const pick = (e: string) => (act.find((a) => (a.id as Doc)?.d === day && (a.id as Doc)?.e === e)?.n as number | undefined) ?? 0;
        traffic.push({ day, sent: pick('sent'), failed: pick('send_failed'), received: (received.find((r) => r.id === day)?.n as number | undefined) ?? 0 });
      }
      const def = await tx.collection('comm_smtp_connections').findOne({ is_default: true, status: 'active' });
      const migrated = await tx.collection('comm_activity').findOne({ event: 'migrated' }, { sort: { created_at: -1 } });
      const mig = migrated?.detail ? (JSON.parse(migrated.detail as string) as { smtp: number; accounts: number }) : null;
      return {
        scope: scopeView(c.actor, c.names),
        totals: {
          accounts: views.length, smtp: smtp.length, imap: imap.length,
          active: conns.filter((x) => x.r.status === 'active' && x.r.health !== 'failed').length,
          inactive: conns.filter((x) => x.r.status !== 'active').length,
          failed: conns.filter((x) => x.r.health === 'failed').length,
          hrAssigned: new Set(access.filter((a) => a.level === 'hr').map((a) => a.membershipId)).size,
          employeeAssigned: new Set(access.filter((a) => a.level === 'employee').map((a) => a.membershipId)).size,
          allocations: views.reduce((n, v) => n + v.groups.length, 0),
          attention: attention.length,
          readOnly: access.filter((a) => a.readOnly).length,
        },
        byWorkspace,
        byProvider: [...prov.entries()].map(([provider, count]) => ({ provider, name: providerName(provider), count })).sort((a, b) => b.count - a.count),
        traffic,
        attention: attention.slice(0, 50),
        companyRoute: def ? { kind: 'account', email: def.email as string, name: def.name as string } : (await this.platform.email()) ? { kind: 'sampcrew', email: null, name: null } : { kind: 'none', email: null, name: null },
        migrated: migrated && mig ? { at: iso(migrated.created_at)!, smtp: mig.smtp, accounts: mig.accounts } : null,
      };
    });
  }

  health(): Promise<CommHealthRow[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      if (c.actor.level !== 'super' && !c.actor.abilities.viewActivity && !c.actor.abilities.manageSmtp && !c.actor.abilities.manageImap) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not see connection health. Ask your Super Workspace.');
      const smtp = await tx.collection('comm_smtp_connections').find(await this.connectionFilter(tx, c, 'smtp_connection_id'), { sort: { name: 1 } });
      const imap = await tx.collection('comm_imap_connections').find(await this.connectionFilter(tx, c, 'imap_connection_id'), { sort: { name: 1 } });
      const row = (kind: 'smtp' | 'imap', r: Doc): CommHealthRow => {
        const q = r.quota as { usedKb: number; limitKb: number | null } | null;
        return {
          kind, id: r.id, name: r.name, email: r.email, provider: providerName(r.provider), status: r.status, health: r.health, authMethod: r.auth_method,
          lastCheck: (r.last_check as CommCheck | null) ?? null, lastSuccessAt: iso(r.last_success_at), lastSentAt: iso(r.last_sent_at), lastReceivedAt: iso(r.last_received_at),
          lastSyncAt: iso(r.last_sync_at), problems: connectionProblems(kind, r),
          quota: q ? { usedKb: q.usedKb, limitKb: q.limitKb, percent: q.limitKb ? Math.round((q.usedKb / q.limitKb) * 100) : null } : null,
          canEdit: can(c.actor, kind === 'smtp' ? 'manageSmtp' : 'manageImap', r.owner_group),
        };
      };
      return [...smtp.map((r) => row('smtp', r)), ...imap.map((r) => row('imap', r))];
    });
  }

  activity(q: z.infer<typeof commActivityQuery>): Promise<{ rows: CommActivityRow[]; next: string | null; queue: { id: string; to: string; subject: string; status: string; at: string; via: string | null; from: string | null; error: string | null }[] }> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      let groups: string[] | null = null;
      if (c.actor.level !== 'super') {
        groups = groupsWith(c.actor, 'viewActivity');
        if (!groups?.length) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not see email activity. Ask your Super Workspace to allow View email activity.');
      }
      const filter: Doc = {
        ...(groups ? { groups: { $in: groups } } : {}),
        ...(q.accountId ? { account_id: q.accountId } : {}),
        ...(q.kind ? { kind: q.kind } : {}),
        ...(q.outcome ? { outcome: q.outcome } : {}),
        ...(q.before ? { created_at: { $lt: new Date(q.before) } } : {}),
      };
      const rows = await tx.collection('comm_activity').find(filter, { sort: { created_at: -1 }, limit: q.limit + 1 });
      const page = rows.slice(0, q.limit);
      // The company's outgoing queue (newest first, no bodies): what SampCrew tried to send and how it went.
      const queue = c.actor.level === 'super' || groups?.includes(CENTRAL_GROUP)
        ? await this.db.platform((p) => p.collection('email_messages').find({ tenant_id: tx.tenantId }, { sort: { created_at: -1 }, limit: 25, projection: { to_email: 1, subject: 1, status: 1, created_at: 1, sent_at: 1, last_error: 1, sent_via: 1, sent_from: 1 } }))
        : [];
      return {
        rows: page.map((r) => ({
          id: r.id, at: iso(r.created_at)!, kind: r.kind, event: r.event, outcome: r.outcome, summary: r.summary, accountEmail: r.account_email ?? null,
          connectionName: r.connection_name ?? null, actor: r.actor_name ?? null, detail: r.detail ?? null,
        })),
        next: rows.length > q.limit ? iso(page.at(-1)!.created_at) : null,
        queue: queue.map((m) => ({ id: m.id, to: m.to_email, subject: m.subject, status: m.status === 'cancelled' ? 'skipped' : m.status, at: iso(m.sent_at ?? m.created_at)!, via: m.sent_via ?? null, from: m.sent_from ?? null, error: m.last_error ?? null })),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // SMTP
  // ---------------------------------------------------------------------------------------------------------------

  listSmtp(): Promise<CommSmtpView[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return this.smtpViews(tx, c, await tx.collection('comm_smtp_connections').find(await this.connectionFilter(tx, c, 'smtp_connection_id'), { sort: { is_default: -1, name: 1 } }));
    });
  }

  /** The workspace a new record belongs to: the one asked for (when allowed), else the actor's own. */
  private ownerFor(c: Ctx, wanted: string | undefined, ability: 'manageSmtp' | 'manageImap' | 'connectOwn'): string {
    if (c.actor.level === 'super') {
      const g = wanted ?? COMM_GROUP_SUPER;
      if (!c.names.has(g)) throw Errors.validation([{ path: 'ownerGroup', message: 'Choose a workspace that exists' }]);
      return g;
    }
    const allowed = groupsWith(c.actor, ability) ?? [];
    const g = wanted ?? allowed[0];
    if (!g || !allowed.includes(g)) {
      throw Errors.forbiddenCode('comms_not_delegated', ability === 'manageImap' ? 'Your Super Workspace has not allowed your HR Workspace to manage IMAP connections.' : 'Your Super Workspace has not allowed your HR Workspace to manage SMTP connections.');
    }
    return g;
  }

  private async smtpRow(tx: TenantTx, c: Ctx, id: string, edit: boolean): Promise<Doc> {
    const row = await tx.collection('comm_smtp_connections').findOne({ $and: [{ id }, await this.connectionFilter(tx, c, 'smtp_connection_id')] });
    if (!row) throw Errors.notFound('SMTP connection');
    if (edit && !can(c.actor, 'manageSmtp', row.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not change this SMTP connection.');
    return row;
  }

  private async setDefault(tx: TenantTx, id: string) {
    await tx.collection('comm_smtp_connections').update({ is_default: true, id: { $ne: id } }, { $set: { is_default: false } });
    await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { is_default: true } });
  }

  async createSmtp(input: CommSmtpInput): Promise<CommSmtpView> {
    this.noPlainSecurity(input.security, 'security');
    const id = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const owner = this.ownerFor(c, input.ownerGroup, 'manageSmtp');
      if (input.isDefault) requireSuper(c.actor, 'Only the Super Workspace chooses the company’s default sending account');
      if (input.username && !input.password) throw Errors.validation([{ path: 'password', message: 'Type the password (or app password) for this sign-in' }]);
      const me = this.me();
      const row = await tx.collection('comm_smtp_connections').insert({
        name: input.name, email: input.email, display_name: input.displayName, provider: input.provider, host: input.host, port: input.port, security: input.security,
        auth_method: 'password', username: input.password ? (input.username || input.email) : input.username, secrets_enc: input.password ? this.creds.seal({ password: input.password }) : '', secret_hint: input.password ? hint(input.password) : null,
        reply_to: input.replyTo, owner_group: owner, status: 'active', health: 'unknown', is_default: false, created_by: me.membershipId, created_by_name: me.name, updated_by: me.membershipId,
      });
      if (input.isDefault) await this.setDefault(tx, row.id as string);
      await this.audit.record(tx, { action: 'comms.smtp_created', resourceType: 'comm_smtp_connection', resourceId: row.id as string, changes: { name: input.name, email: input.email, host: input.host, port: input.port, owner } });
      await logActivity(tx, { kind: 'config', event: 'smtp_created', summary: `SMTP connection "${input.name}" (${input.email}) added`, connection: { id: row.id as string, name: input.name, owner_group: owner }, actor: me });
      return row.id as string;
    });
    await this.testSmtp(id);
    return this.oneSmtp(id);
  }

  private oneSmtp(id: string): Promise<CommSmtpView> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return (await this.smtpViews(tx, c, [await this.smtpRow(tx, c, id, false)]))[0]!;
    });
  }

  async updateSmtp(id: string, input: CommSmtpInput): Promise<CommSmtpView> {
    this.noPlainSecurity(input.security, 'security');
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const before = await this.smtpRow(tx, c, id, true);
      const owner = input.ownerGroup && input.ownerGroup !== before.owner_group ? this.ownerFor(c, input.ownerGroup, 'manageSmtp') : before.owner_group;
      if (input.isDefault !== undefined && input.isDefault !== Boolean(before.is_default)) requireSuper(c.actor, 'Only the Super Workspace chooses the company’s default sending account');
      const old = this.creds.secrets(before);
      const set: Doc = {
        name: input.name, email: input.email, display_name: input.displayName, provider: input.provider, host: input.host, port: input.port, security: input.security,
        reply_to: input.replyTo, owner_group: owner, updated_by: this.me().membershipId, health: 'unknown',
      };
      if (before.auth_method !== 'oauth2') {
        set.username = input.password || old.password ? (input.username || input.email) : input.username;
        if (input.password) Object.assign(set, { secrets_enc: this.creds.seal({ password: input.password }), secret_hint: hint(input.password) });
        else if (!old.password && input.username) throw Errors.validation([{ path: 'password', message: 'Type the password (or app password) for this sign-in' }]);
      }
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: set });
      if (input.isDefault === true) await this.setDefault(tx, id);
      if (input.isDefault === false) await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { is_default: false } });
      const plain = (r: Doc) => ({ name: r.name, email: r.email, host: r.host, port: r.port, security: r.security, username: r.username, owner: r.owner_group, replyTo: r.reply_to });
      await this.audit.record(tx, { action: 'comms.smtp_changed', resourceType: 'comm_smtp_connection', resourceId: id, changes: { before: plain(before), after: plain({ ...before, ...set }), passwordChanged: Boolean(input.password) } });
      await logActivity(tx, { kind: 'config', event: 'smtp_changed', summary: `SMTP connection "${input.name}" changed${input.password ? ' (new password)' : ''}`, connection: { id, name: input.name, owner_group: owner }, actor: this.me() });
    });
    this.creds.forget(id);
    await this.testSmtp(id);
    return this.oneSmtp(id);
  }

  /** Signs in (verify) and, given an address, sends a real test email. The result is saved on the connection. */
  async testSmtp(id: string, sendTo?: string): Promise<CommTestResult & { connection: CommSmtpView }> {
    const row = await this.db.tenant(async (tx) => this.smtpRow(tx, await this.ctx(tx), id, false));
    const result = await this.smtpCheck(row, undefined, sendTo);
    await this.db.tenant(async (tx) => {
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { last_check: result.check, health: result.ok ? 'ok' : 'failed', ...(result.ok ? { last_success_at: new Date(), rate_limited_until: null } : {}), ...(result.ok && sendTo ? { last_sent_at: new Date() } : {}) } });
      await logActivity(tx, { kind: 'smtp', event: result.ok ? 'test_ok' : 'test_failed', outcome: result.ok ? 'ok' : 'failed', summary: result.ok ? `Test passed${sendTo ? `, test email sent to ${sendTo}` : ''}` : `Test failed: ${result.check.title}`, detail: result.check.raw, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
      await this.audit.record(tx, { action: 'comms.smtp_tested', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { ok: result.ok, sendTo: sendTo ?? null } });
    });
    return { ...result, connection: await this.oneSmtp(id) };
  }

  /** Wizard step 5 before saving: test settings typed in the form (the password is used once). */
  async testSmtpSettings(input: z.infer<typeof commSmtpTestInput> & { oauthGrantId?: string }): Promise<CommTestResult> {
    this.noPlainSecurity(input.security, 'security');
    const row: Doc = { host: input.host, port: input.port, security: input.security, username: input.password ? (input.username || input.email) : input.username, email: input.email, provider: input.provider, display_name: input.displayName, auth_method: 'password' };
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      if (c.actor.level !== 'super' && !c.actor.abilities.manageSmtp && !c.actor.abilities.connectOwn) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not set up SMTP connections.');
      if (input.oauthGrantId) Object.assign(row, await this.grantRow(tx, input.oauthGrantId, 'comm_smtp_connections'));
    });
    return this.smtpCheck(row, input.password, input.sendTo || undefined);
  }

  private async smtpCheck(row: Doc, plainPassword?: string, sendTo?: string): Promise<CommTestResult> {
    const at = new Date().toISOString();
    try {
      const t = createTransport(await this.creds.smtpOptions(row, plainPassword));
      try {
        await t.verify();
        if (sendTo) {
          await t.sendMail({
            from: mailFromLine(row.display_name ?? '', row.email as string), to: sendTo, subject: 'SampCrew: SMTP connection test',
            text: `This is a test email from SampCrew Communication Settings, sent through ${row.host as string}:${row.port as number} from ${row.email as string}.\n\nIf you can read it, this account can send from SampCrew.`,
          });
        }
      } finally {
        t.close();
      }
      return { ok: true, message: sendTo ? `Connected. A test email was sent from ${row.email as string} to ${sendTo}.` : `Connected. SampCrew signed in to ${row.host as string} as ${(row.username as string) || (row.email as string)}.`, check: { at, ok: true, title: null, fix: null, raw: null, code: null } };
    } catch (e) {
      const raw = e instanceof OAuthExpiredError ? e.message : String((e as Error).message ?? e).slice(0, 500);
      const p = classifyMailError(raw, row.provider as MailProviderKey);
      return { ok: false, message: `${p.title}. ${p.fix}`, check: { at, ok: false, title: p.title, fix: p.fix, raw, code: p.code } };
    }
  }

  async setSmtpStatus(id: string, status: 'active' | 'disabled' | 'suspended'): Promise<CommSmtpView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.smtpRow(tx, c, id, true);
      if (status === 'suspended' || row.status === 'suspended') requireSuper(c.actor, 'Only the Super Workspace suspends a connection or lifts a suspension');
      await tx.collection('comm_smtp_connections').updateOne({ id }, { $set: { status, ...(status !== 'active' ? { is_default: false } : {}) } });
      await this.audit.record(tx, { action: 'comms.smtp_status', resourceType: 'comm_smtp_connection', resourceId: id, changes: { from: row.status, to: status } });
      await logActivity(tx, { kind: 'config', event: `smtp_${status}`, summary: `SMTP connection "${row.name as string}" ${status === 'active' ? 'activated' : status === 'disabled' ? 'switched off' : 'suspended'}`, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
    });
    return this.oneSmtp(id);
  }

  async makeDefaultSmtp(id: string): Promise<CommSmtpView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      requireSuper(c.actor, 'Only the Super Workspace chooses the company’s default sending account');
      const row = await this.smtpRow(tx, c, id, true);
      if (row.status !== 'active') throw Errors.badRequest('not_active', 'Activate this connection first.');
      await this.setDefault(tx, id);
      await this.audit.record(tx, { action: 'comms.default_sender', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { email: row.email } });
      await logActivity(tx, { kind: 'config', event: 'default_changed', summary: `Default sending account is now ${row.email as string}`, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
    });
    return this.oneSmtp(id);
  }

  async deleteSmtp(id: string): Promise<{ deleted: true }> {
    const row = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.smtpRow(tx, c, id, true);
      await tx.collection('comm_accounts').update({ smtp_connection_id: id }, { $set: { smtp_connection_id: null } });
      await tx.collection('comm_smtp_connections').delete({ id });
      await this.audit.record(tx, { action: 'comms.smtp_deleted', resourceType: 'comm_smtp_connection', resourceId: id, metadata: { name: row.name, email: row.email } });
      await logActivity(tx, { kind: 'config', event: 'smtp_deleted', summary: `SMTP connection "${row.name as string}" deleted; its saved sign-in was erased`, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
      return row;
    });
    await this.revokeToken(row);
    this.creds.forget(id);
    return { deleted: true };
  }

  /** Google: the refresh token is revoked at Google too. Microsoft has no such endpoint: deleting it here ends it for SampCrew. */
  private async revokeToken(row: Doc) {
    if (row.auth_method !== 'oauth2' || row.oauth_provider !== 'google') return;
    const token = this.creds.secrets(row).refreshToken;
    if (!token) return;
    const { OAUTH_ENDPOINTS } = await import('./comm-credentials');
    await fetch(`${OAUTH_ENDPOINTS.google.revoke}?token=${encodeURIComponent(token)}`, { method: 'POST', signal: AbortSignal.timeout(10_000) }).catch((e: Error) => this.logger.warn(`Token revoke at Google failed: ${e.message}`));
  }

  // ---------------------------------------------------------------------------------------------------------------
  // IMAP
  // ---------------------------------------------------------------------------------------------------------------

  listImap(): Promise<CommImapView[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return this.imapViews(tx, c, await tx.collection('comm_imap_connections').find(await this.connectionFilter(tx, c, 'imap_connection_id'), { sort: { name: 1 } }));
    });
  }

  private async imapRow(tx: TenantTx, c: Ctx, id: string, edit: boolean): Promise<Doc> {
    const row = await tx.collection('comm_imap_connections').findOne({ $and: [{ id }, await this.connectionFilter(tx, c, 'imap_connection_id')] });
    if (!row) throw Errors.notFound('IMAP connection');
    if (edit && !can(c.actor, 'manageImap', row.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not change this IMAP connection.');
    return row;
  }

  private oneImap(id: string): Promise<CommImapView> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return (await this.imapViews(tx, c, [await this.imapRow(tx, c, id, false)]))[0]!;
    });
  }

  async createImap(input: CommImapInput): Promise<CommImapView> {
    this.noPlainSecurity(input.security, 'security');
    const id = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const owner = this.ownerFor(c, input.ownerGroup, 'manageImap');
      if (!input.password) throw Errors.validation([{ path: 'password', message: 'Type the password (or app password) of this mailbox' }]);
      const me = this.me();
      const row = await tx.collection('comm_imap_connections').insert({
        name: input.name, email: input.email, provider: input.provider, host: input.host, port: input.port, security: input.security, auth_method: 'password',
        username: input.username || input.email, secrets_enc: this.creds.seal({ password: input.password }), secret_hint: hint(input.password), owner_group: owner,
        status: 'active', health: 'unknown', sync_frequency_min: input.syncFrequencyMin, sync_sent: input.syncSent, next_sync_at: new Date(),
        created_by: me.membershipId, created_by_name: me.name, updated_by: me.membershipId,
      });
      await this.audit.record(tx, { action: 'comms.imap_created', resourceType: 'comm_imap_connection', resourceId: row.id as string, changes: { name: input.name, email: input.email, host: input.host, port: input.port, owner } });
      await logActivity(tx, { kind: 'config', event: 'imap_created', summary: `IMAP connection "${input.name}" (${input.email}) added`, connection: { id: row.id as string, name: input.name, owner_group: owner }, actor: me });
      return row.id as string;
    });
    await this.testImap(id);
    return this.oneImap(id);
  }

  async updateImap(id: string, input: CommImapInput): Promise<CommImapView> {
    this.noPlainSecurity(input.security, 'security');
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const before = await this.imapRow(tx, c, id, true);
      const owner = input.ownerGroup && input.ownerGroup !== before.owner_group ? this.ownerFor(c, input.ownerGroup, 'manageImap') : before.owner_group;
      const set: Doc = {
        name: input.name, email: input.email, provider: input.provider, host: input.host, port: input.port, security: input.security, owner_group: owner,
        sync_frequency_min: input.syncFrequencyMin, sync_sent: input.syncSent, updated_by: this.me().membershipId, health: 'unknown', next_sync_at: new Date(), sync_failures: 0,
      };
      // Another server or mailbox: start the folders again (emails already stored are matched by Message-ID).
      if (input.host !== before.host || input.email !== before.email) set.folder_state = {};
      if (before.auth_method !== 'oauth2') {
        set.username = input.username || input.email;
        if (input.password) Object.assign(set, { secrets_enc: this.creds.seal({ password: input.password }), secret_hint: hint(input.password) });
      }
      await tx.collection('comm_imap_connections').updateOne({ id }, { $set: set });
      const plain = (r: Doc) => ({ name: r.name, email: r.email, host: r.host, port: r.port, security: r.security, username: r.username, owner: r.owner_group, every: r.sync_frequency_min });
      await this.audit.record(tx, { action: 'comms.imap_changed', resourceType: 'comm_imap_connection', resourceId: id, changes: { before: plain(before), after: plain({ ...before, ...set }), passwordChanged: Boolean(input.password) } });
      await logActivity(tx, { kind: 'config', event: 'imap_changed', summary: `IMAP connection "${input.name}" changed${input.password ? ' (new password)' : ''}`, connection: { id, name: input.name, owner_group: owner }, actor: this.me() });
    });
    this.creds.forget(id);
    await this.testImap(id);
    return this.oneImap(id);
  }

  async testImap(id: string): Promise<CommTestResult & { connection: CommImapView }> {
    const row = await this.db.tenant(async (tx) => this.imapRow(tx, await this.ctx(tx), id, false));
    const result = await this.sync.test(row);
    await this.db.tenant(async (tx) => {
      await tx.collection('comm_imap_connections').updateOne({ id }, { $set: { last_check: result.check, health: result.ok ? 'ok' : 'failed', ...(result.ok ? { last_success_at: new Date(), capabilities: result.capabilities ?? [] } : {}) } });
      await logActivity(tx, { kind: 'imap', event: result.ok ? 'test_ok' : 'test_failed', outcome: result.ok ? 'ok' : 'failed', summary: result.ok ? 'Test passed' : `Test failed: ${result.check.title}`, detail: result.check.raw, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
      await this.audit.record(tx, { action: 'comms.imap_tested', resourceType: 'comm_imap_connection', resourceId: id, metadata: { ok: result.ok } });
    });
    return { ...result, connection: await this.oneImap(id) };
  }

  async testImapSettings(input: z.infer<typeof commImapTestInput> & { oauthGrantId?: string }): Promise<CommTestResult> {
    this.noPlainSecurity(input.security, 'security');
    const row: Doc = { host: input.host, port: input.port, security: input.security, username: input.username || input.email, email: input.email, provider: input.provider, auth_method: 'password' };
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      if (c.actor.level !== 'super' && !c.actor.abilities.manageImap && !c.actor.abilities.connectOwn) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not set up IMAP connections.');
      if (input.oauthGrantId) Object.assign(row, await this.grantRow(tx, input.oauthGrantId, 'comm_imap_connections'));
    });
    return this.sync.test(row, input.password);
  }

  async syncImapNow(id: string) {
    const row = await this.db.tenant(async (tx) => this.imapRow(tx, await this.ctx(tx), id, false));
    if (row.status !== 'active') throw Errors.badRequest('not_active', 'Activate this connection first.');
    const r = await this.sync.sync(row.tenant_id as string, id, { reason: 'manual', actor: { membershipId: this.me().membershipId, name: this.me().name } });
    return { ...r, connection: await this.oneImap(id) };
  }

  async setImapStatus(id: string, status: 'active' | 'disabled' | 'suspended'): Promise<CommImapView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.imapRow(tx, c, id, true);
      if (status === 'suspended' || row.status === 'suspended') requireSuper(c.actor, 'Only the Super Workspace suspends a connection or lifts a suspension');
      await tx.collection('comm_imap_connections').updateOne({ id }, { $set: { status, ...(status === 'active' ? { next_sync_at: new Date(), sync_failures: 0 } : {}) } });
      await this.audit.record(tx, { action: 'comms.imap_status', resourceType: 'comm_imap_connection', resourceId: id, changes: { from: row.status, to: status } });
      await logActivity(tx, { kind: 'config', event: `imap_${status}`, summary: `IMAP connection "${row.name as string}" ${status === 'active' ? 'activated' : status === 'disabled' ? 'switched off' : 'suspended'}`, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
    });
    return this.oneImap(id);
  }

  async deleteImap(id: string): Promise<{ deleted: true }> {
    const row = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.imapRow(tx, c, id, true);
      await tx.collection('comm_accounts').update({ imap_connection_id: id }, { $set: { imap_connection_id: null } });
      await tx.collection('comm_imap_connections').delete({ id });
      await this.audit.record(tx, { action: 'comms.imap_deleted', resourceType: 'comm_imap_connection', resourceId: id, metadata: { name: row.name, email: row.email } });
      await logActivity(tx, { kind: 'config', event: 'imap_deleted', summary: `IMAP connection "${row.name as string}" deleted; its saved sign-in was erased`, connection: { id, name: row.name, owner_group: row.owner_group }, actor: this.me() });
      return row;
    });
    await this.revokeToken(row);
    this.creds.forget(id);
    return { deleted: true };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Email accounts and allocation
  // ---------------------------------------------------------------------------------------------------------------

  listAccounts(): Promise<CommAccountView[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return this.accountViews(tx, c, await tx.collection('comm_accounts').find(c.visible === null ? {} : { id: { $in: c.visible } }, { sort: { name: 1 } }));
    });
  }

  private async accountRow(tx: TenantTx, c: Ctx, id: string): Promise<Doc> {
    if (c.visible !== null && !c.visible.includes(id)) throw Errors.notFound('Email account');
    const row = await tx.collection('comm_accounts').findOne({ id });
    if (!row) throw Errors.notFound('Email account');
    return row;
  }

  private oneAccount(id: string): Promise<CommAccountView> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      return (await this.accountViews(tx, c, [await this.accountRow(tx, c, id)]))[0]!;
    });
  }

  /** The SMTP / IMAP connection an account may use: one the actor can see and that belongs to a group they manage. */
  private async linkable(tx: TenantTx, c: Ctx, table: 'comm_smtp_connections' | 'comm_imap_connections', id: string | null, owner: string): Promise<Doc | null> {
    if (!id) return null;
    const row = await tx.collection(table).findOne({ id });
    if (!row) throw Errors.validation([{ path: table === 'comm_smtp_connections' ? 'smtpConnectionId' : 'imapConnectionId', message: 'That connection no longer exists' }]);
    if (c.actor.level !== 'super' && row.owner_group !== owner) throw Errors.forbiddenCode('comms_not_delegated', 'Use a connection of your own HR Workspace.');
    return row;
  }

  async createAccount(input: CommAccountInput): Promise<CommAccountView> {
    const id = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const owner = this.ownerFor(c, input.ownerGroup, input.smtpConnectionId ? 'manageSmtp' : 'manageImap');
      if (!input.smtpConnectionId && !input.imapConnectionId) throw Errors.validation([{ path: 'smtpConnectionId', message: 'Choose an SMTP connection, an IMAP connection, or both' }]);
      const smtp = await this.linkable(tx, c, 'comm_smtp_connections', input.smtpConnectionId, owner);
      await this.linkable(tx, c, 'comm_imap_connections', input.imapConnectionId, owner);
      if (await tx.collection('comm_accounts').exists({ email: input.email })) throw Errors.conflict('account_exists', `${input.email} is already an email account here. Open it and change its connections or access instead.`);
      const me = this.me();
      const row = await tx.collection('comm_accounts').insert({
        name: input.name ?? input.email, email: input.email, display_name: input.displayName || (smtp?.display_name as string | undefined) || '', provider: (smtp?.provider as string | undefined) ?? detectMailProvider(input.email).provider,
        smtp_connection_id: input.smtpConnectionId, imap_connection_id: input.imapConnectionId, sharing: input.sharing, owner_group: owner, status: 'active', created_by: me.membershipId, created_by_name: me.name,
      });
      await tx.collection('comm_allocations').insert({ account_id: row.id, group_id: owner, allocated_by: me.membershipId });
      await this.audit.record(tx, { action: 'comms.account_created', resourceType: 'comm_account', resourceId: row.id as string, changes: { email: input.email, smtp: input.smtpConnectionId, imap: input.imapConnectionId, owner, sharing: input.sharing } });
      await logActivity(tx, { kind: 'config', event: 'account_created', summary: `Email account ${input.email} added`, account: { id: row.id as string, email: input.email, owner_group: owner }, actor: me });
      return row.id as string;
    });
    return this.oneAccount(id);
  }

  async updateAccount(id: string, input: CommAccountInput): Promise<CommAccountView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const before = await this.accountRow(tx, c, id);
      if (!can(c.actor, 'manageSmtp', before.owner_group) && !can(c.actor, 'manageImap', before.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not change this email account.');
      const owner = input.ownerGroup && input.ownerGroup !== before.owner_group ? (requireSuper(c.actor, 'Only the Super Workspace moves an account to another workspace'), this.ownerFor(c, input.ownerGroup, 'manageSmtp')) : before.owner_group;
      await this.linkable(tx, c, 'comm_smtp_connections', input.smtpConnectionId, owner);
      await this.linkable(tx, c, 'comm_imap_connections', input.imapConnectionId, owner);
      if (input.email !== before.email && (await tx.collection('comm_accounts').exists({ email: input.email, id: { $ne: id } }))) throw Errors.conflict('account_exists', `${input.email} is already another email account.`);
      if (input.sharing === 'private' && (await tx.collection('comm_access').count({ account_id: id, status: 'active' })) > 1) throw Errors.badRequest('too_many_people', 'Several people use this account. Revoke all but one before making it private.');
      const set = { name: input.name ?? before.name, email: input.email, display_name: input.displayName, smtp_connection_id: input.smtpConnectionId, imap_connection_id: input.imapConnectionId, sharing: input.sharing, owner_group: owner };
      await tx.collection('comm_accounts').updateOne({ id }, { $set: set });
      if (owner !== before.owner_group) await tx.collection('comm_allocations').upsert({ account_id: id, group_id: owner }, { account_id: id, group_id: owner, allocated_by: this.me().membershipId });
      await this.audit.record(tx, { action: 'comms.account_changed', resourceType: 'comm_account', resourceId: id, changes: { before: { email: before.email, smtp: before.smtp_connection_id, imap: before.imap_connection_id, sharing: before.sharing, owner: before.owner_group }, after: { email: set.email, smtp: set.smtp_connection_id, imap: set.imap_connection_id, sharing: set.sharing, owner } } });
      await logActivity(tx, { kind: 'config', event: 'account_changed', summary: `Email account ${input.email} changed${owner !== before.owner_group ? ` and moved to ${this.label(c, owner)}` : ''}`, account: { id, email: input.email, owner_group: owner }, actor: this.me() });
    });
    return this.oneAccount(id);
  }

  async setAccountStatus(id: string, status: 'active' | 'disabled' | 'suspended'): Promise<CommAccountView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.accountRow(tx, c, id);
      if (status === 'suspended' || row.status === 'suspended') requireSuper(c.actor, 'Only the Super Workspace suspends an email account or lifts a suspension');
      else if (!can(c.actor, 'manageSmtp', row.owner_group) && !can(c.actor, 'manageImap', row.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not switch this account on or off.');
      await tx.collection('comm_accounts').updateOne({ id }, { $set: { status } });
      await this.audit.record(tx, { action: 'comms.account_status', resourceType: 'comm_account', resourceId: id, changes: { from: row.status, to: status } });
      await logActivity(tx, { kind: 'config', event: `account_${status}`, outcome: status === 'active' ? 'ok' : 'info', summary: `Email account ${row.email as string} ${status === 'active' ? 'activated' : status === 'disabled' ? 'switched off' : 'suspended'}: ${status === 'active' ? 'people with access can use it again' : 'nobody can send or read with it now'}`, account: { id, email: row.email, owner_group: row.owner_group }, actor: this.me() });
    });
    return this.oneAccount(id);
  }

  async deleteAccount(id: string, withConnections: boolean): Promise<{ deleted: true }> {
    const removed = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const row = await this.accountRow(tx, c, id);
      if (!can(c.actor, 'manageSmtp', row.owner_group) && !can(c.actor, 'manageImap', row.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not delete this account.');
      for (const t of ['comm_messages', 'comm_drafts', 'comm_access', 'comm_allocations']) await tx.collection(t).delete({ account_id: id });
      await tx.collection('comm_accounts').delete({ id });
      const conns: Doc[] = [];
      if (withConnections) {
        for (const [table, field] of [['comm_smtp_connections', 'smtp_connection_id'], ['comm_imap_connections', 'imap_connection_id']] as const) {
          const cid = row[field] as string | null;
          if (!cid || (await tx.collection('comm_accounts').exists({ [field]: cid }))) continue;
          const conn = await tx.collection(table).findOne({ id: cid });
          if (conn && can(c.actor, table === 'comm_smtp_connections' ? 'manageSmtp' : 'manageImap', conn.owner_group)) {
            await tx.collection(table).delete({ id: cid });
            conns.push(conn);
          }
        }
      }
      await this.audit.record(tx, { action: 'comms.account_deleted', resourceType: 'comm_account', resourceId: id, metadata: { email: row.email, connectionsDeleted: conns.length } });
      await logActivity(tx, { kind: 'config', event: 'account_deleted', summary: `Email account ${row.email as string} deleted with its synced emails and access${conns.length ? `, and ${conns.length} connection(s)` : ''}`, account: { id, email: row.email, owner_group: row.owner_group }, actor: this.me() });
      return conns;
    });
    for (const conn of removed) {
      await this.revokeToken(conn);
      this.creds.forget(conn.id as string);
    }
    return { deleted: true };
  }

  /** Super Workspace: which workspaces may use an account (the owner always stays). */
  async setAllocations(id: string, groups: string[]): Promise<CommAccountView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      requireSuper(c.actor, 'Only the Super Workspace allocates email accounts to workspaces');
      const row = await this.accountRow(tx, c, id);
      const wanted = [...new Set([row.owner_group as string, ...groups])];
      for (const g of wanted) if (!isCommGroup(g) || !c.names.has(g)) throw Errors.validation([{ path: 'groups', message: 'Choose workspaces that exist' }]);
      const before = await tx.collection('comm_allocations').distinct<string>('group_id', { account_id: id });
      await tx.collection('comm_allocations').delete({ account_id: id, group_id: { $nin: wanted } });
      for (const g of wanted.filter((x) => !before.includes(x))) await tx.collection('comm_allocations').insert({ account_id: id, group_id: g, allocated_by: this.me().membershipId });
      await this.audit.record(tx, { action: 'comms.allocation_changed', resourceType: 'comm_account', resourceId: id, changes: { before, after: wanted } });
      const removed = before.filter((g) => !wanted.includes(g));
      await logActivity(tx, { kind: 'access', event: 'allocation_changed', summary: `${row.email as string} now belongs to ${wanted.map((g) => this.label(c, g)).join(', ')}${removed.length ? ` (removed from ${removed.map((g) => this.label(c, g)).join(', ')})` : ''}`, account: { id, email: row.email, owner_group: row.owner_group }, actor: this.me() });
    });
    return this.oneAccount(id);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Access (who may do what with an account)
  // ---------------------------------------------------------------------------------------------------------------

  /** People the actor may give access to: everyone for the Super Workspace, their Employee Workspace people for HR. */
  people(q?: string): Promise<CommPersonOption[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const groups = c.actor.level === 'super' ? null : [...new Set([...(groupsWith(c.actor, 'assignEmployees') ?? []), ...(groupsWith(c.actor, 'changeEmployeePermissions') ?? [])])];
      const filter: Doc = { status: { $ne: 'exited' }, membership_id: { $ne: null } };
      if (groups && !groups.includes(CENTRAL_GROUP)) filter.hr_workspace_id = { $in: groups };
      if (q) {
        const re = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.$or = [{ first_name: re }, { last_name: re }, { preferred_name: re }, { work_email: re }, { employee_code: re }];
      }
      const employees = await tx.collection('employees').find(filter, { projection: { membership_id: 1 }, sort: { first_name: 1 }, limit: 500 });
      const ids = await memberIdentities(tx, employees.map((e) => e.membership_id));
      if (c.actor.level === 'super' && !q) {
        // Super Workspace and HR people without an employee record can be given access too.
        const members = await tx.collection('memberships').find({ status: 'active' }, { projection: { _id: 1 }, limit: 2000 });
        for (const [k, v] of await memberIdentities(tx, members.map((m) => m.id).filter((m) => !ids.has(m as string)))) ids.set(k, v);
      }
      return [...ids.entries()]
        .filter(([, v]) => !groups || v.level === 'employee')
        .map(([membershipId, v]) => ({ membershipId, name: v.name, email: v.email, level: v.level, levelLabel: ACCESS_LEVEL_LABEL[`${v.level}_workspace` as keyof typeof ACCESS_LEVEL_LABEL], workspace: v.workspace ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  /** Every rule for giving or changing one person's access, in one place. */
  private async checkGrant(tx: TenantTx, c: Ctx, account: Doc, membershipId: string, perms: MailPermission[], existing: Doc | null): Promise<void> {
    if (!(await tx.collection('memberships').exists({ id: membershipId, status: 'active' }))) throw Errors.validation([{ path: 'membershipId', message: 'That person is not an active member' }]);
    if (c.actor.level !== 'super') {
      const ability = existing && existing.status === 'active' ? 'changeEmployeePermissions' : 'assignEmployees';
      const groups = await assignGroupsFor(tx, c.actor, account, ability);
      const self = membershipId === c.actor.membershipId;
      if (self) {
        // Connect own email: an HR person may give themselves access to an account of their own group.
        if (!(c.actor.abilities.connectOwn && c.actor.groups.includes(account.owner_group as string))) throw Errors.forbiddenCode('comms_not_delegated', 'Ask your Super Workspace to give you access to this account.');
      } else {
        if (!groups?.length) throw Errors.forbiddenCode('comms_not_delegated', ability === 'assignEmployees' ? 'Your HR Workspace may not assign this account to people.' : 'Your HR Workspace may not change email permissions.');
        if (!(await isEmployeeOfGroups(tx, membershipId, groups))) throw Errors.forbiddenCode('outside_hr_workspace', 'You can give access only to Employee Workspace people of your own HR Workspace.');
      }
      if (perms.includes('manage_smtp') && !can(c.actor, 'manageSmtp', account.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Only someone who manages SMTP for this workspace can hand out Manage SMTP.');
      if (perms.includes('manage_imap') && !can(c.actor, 'manageImap', account.owner_group)) throw Errors.forbiddenCode('comms_not_delegated', 'Only someone who manages IMAP for this workspace can hand out Manage IMAP.');
    }
    if (account.sharing === 'private' && (!existing || existing.status !== 'active')) {
      if (await tx.collection('comm_access').exists({ account_id: account.id, status: 'active', membership_id: { $ne: membershipId } })) {
        throw Errors.badRequest('private_account', `${account.email as string} is private: only one person may use it. Make it shared first, or revoke the other person.`);
      }
    }
  }

  private async writeGrant(tx: TenantTx, c: Ctx, account: Doc, g: CommAccessGrant): Promise<'granted' | 'changed' | 'same'> {
    const perms = normaliseMailPermissions(g.permissions);
    const existing = await tx.collection('comm_access').findOne({ account_id: account.id, membership_id: g.membershipId });
    await this.checkGrant(tx, c, account, g.membershipId, perms, existing ?? null);
    const me = this.me();
    const values = { permissions: perms, read_only: g.readOnly, is_default_sender: g.isDefaultSender && !g.readOnly && (perms.includes('send') || perms.includes('reply')), status: 'active', granted_by: me.membershipId, granted_by_name: me.name, revoked_at: null, revoked_by: null };
    if (values.is_default_sender) await tx.collection('comm_access').update({ membership_id: g.membershipId, is_default_sender: true, account_id: { $ne: account.id } }, { $set: { is_default_sender: false } });
    const ids = await memberIdentities(tx, [g.membershipId]);
    const who = ids.get(g.membershipId)?.name ?? 'Someone';
    const effective = effectiveMailPermissions(perms, g.readOnly);
    const before = existing ? { permissions: existing.permissions, readOnly: existing.read_only, status: existing.status, defaultSender: existing.is_default_sender } : null;
    const after = { permissions: perms, readOnly: g.readOnly, status: 'active', defaultSender: values.is_default_sender };
    if (existing && JSON.stringify(before) === JSON.stringify(after)) return 'same';
    if (existing) await tx.collection('comm_access').updateOne({ id: existing.id }, { $set: values });
    else await tx.collection('comm_access').insert({ account_id: account.id, membership_id: g.membershipId, ...values });
    const kind = existing && existing.status === 'active' ? 'changed' : 'granted';
    await this.audit.record(tx, { action: kind === 'granted' ? 'comms.access_granted' : 'comms.access_changed', resourceType: 'comm_account', resourceId: account.id as string, changes: { person: g.membershipId, before, after }, metadata: { email: account.email, name: who } });
    await logActivity(tx, {
      kind: 'access', event: kind === 'granted' ? 'access_granted' : 'permission_changed',
      summary: `${who}: ${g.readOnly ? 'Read-Only Email Access' : presetOf(perms, false) === 'custom' ? effective.join(', ') : presetOf(perms, false).replace(/_/g, ' ')} on ${account.email as string}${kind === 'granted' ? ' (given)' : ' (changed)'}`,
      account: { id: account.id, email: account.email, owner_group: account.owner_group }, actor: me,
    });
    return kind;
  }

  async grantAccess(accountId: string, g: CommAccessGrant): Promise<CommAccountView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const account = await this.accountRow(tx, c, accountId);
      await this.writeGrant(tx, c, account, g);
    });
    return this.oneAccount(accountId);
  }

  async bulkGrant(accountId: string, input: z.infer<typeof commBulkAccessInput>): Promise<CommAccountView & { granted: number; changed: number }> {
    const counts = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const account = await this.accountRow(tx, c, accountId);
      if (account.sharing === 'private' && input.membershipIds.length > 1) throw Errors.badRequest('private_account', 'This account is private: give it to one person, or make it shared first.');
      const out = { granted: 0, changed: 0 };
      for (const membershipId of input.membershipIds) {
        const r = await this.writeGrant(tx, c, account, { membershipId, permissions: input.permissions, readOnly: input.readOnly, isDefaultSender: false });
        if (r === 'granted') out.granted++;
        if (r === 'changed') out.changed++;
      }
      return out;
    });
    return { ...(await this.oneAccount(accountId)), ...counts };
  }

  async revokeAccess(accountId: string, membershipId: string): Promise<CommAccountView> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const account = await this.accountRow(tx, c, accountId);
      const existing = await tx.collection('comm_access').findOne({ account_id: accountId, membership_id: membershipId, status: 'active' });
      if (!existing) throw Errors.notFound('Access');
      if (c.actor.level !== 'super') {
        const groups = await assignGroupsFor(tx, c.actor, account, 'changeEmployeePermissions');
        const self = membershipId === c.actor.membershipId && c.actor.abilities.connectOwn;
        if (!self && (!groups?.length || !(await isEmployeeOfGroups(tx, membershipId, groups)))) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not revoke this access.');
      }
      const me = this.me();
      await tx.collection('comm_access').updateOne({ id: existing.id }, { $set: { status: 'revoked', is_default_sender: false, revoked_at: new Date(), revoked_by: me.membershipId } });
      await tx.collection('comm_drafts').delete({ account_id: accountId, membership_id: membershipId });
      const who = (await memberIdentities(tx, [membershipId])).get(membershipId)?.name ?? 'Someone';
      await this.audit.record(tx, { action: 'comms.access_revoked', resourceType: 'comm_account', resourceId: accountId, changes: { person: membershipId, before: { permissions: existing.permissions, readOnly: existing.read_only } }, metadata: { email: account.email, name: who } });
      await logActivity(tx, { kind: 'access', event: 'access_revoked', summary: `${who} no longer has access to ${account.email as string}`, account: { id: accountId, email: account.email, owner_group: account.owner_group }, actor: me });
    });
    return this.oneAccount(accountId);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Delegation to HR Workspaces
  // ---------------------------------------------------------------------------------------------------------------

  delegations(): Promise<CommDelegationView[]> {
    return this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      requireSuper(c.actor, 'Only the Super Workspace decides what each HR Workspace may do with email');
      const rows = await tx.collection('comm_delegations').find({});
      const groups = [...c.names.keys()].filter((g) => g !== COMM_GROUP_SUPER);
      const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
      const assignments = hrRole ? await tx.collection('role_assignments').find({ role_id: hrRole.id }, { projection: { constraints: 1 } }) : [];
      const out: CommDelegationView[] = [];
      for (const g of groups) {
        const r = rows.find((x) => x.group_id === g);
        const people = assignments.filter((a) => {
          const named = (a.constraints?.hrWorkspaceIds ?? []) as string[];
          return g === CENTRAL_GROUP ? !named.length : named.includes(g);
        }).length;
        out.push({
          groupId: g, name: this.label(c, g), ...delegationOf(r), people,
          accounts: (await tx.collection('comm_accounts').count({ owner_group: g })) + (await tx.collection('comm_allocations').count({ group_id: g, account_id: { $nin: await tx.collection('comm_accounts').distinct<string>('id', { owner_group: g }) } })),
          updatedAt: iso(r?.updated_at), updatedBy: r?.updated_by_name ?? null,
        });
      }
      return out;
    });
  }

  async setDelegation(input: z.infer<typeof commDelegationInput>): Promise<CommDelegationView[]> {
    await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      requireSuper(c.actor, 'Only the Super Workspace decides what each HR Workspace may do with email');
      if (input.groupId === COMM_GROUP_SUPER || !c.names.has(input.groupId)) throw Errors.validation([{ path: 'groupId', message: 'Choose an HR Workspace' }]);
      const before = delegationOf(await tx.collection('comm_delegations').findOne({ group_id: input.groupId }));
      const values = Object.fromEntries(Object.entries(DELEGATION_COLUMN).map(([k, col]) => [col, Boolean(input[k as keyof typeof input])]));
      await tx.collection('comm_delegations').upsert({ group_id: input.groupId }, { group_id: input.groupId, ...values, updated_by: this.me().membershipId, updated_by_name: this.me().name }, { $set: { ...values, updated_by: this.me().membershipId, updated_by_name: this.me().name } });
      const { groupId, ...after } = input;
      await this.audit.record(tx, { action: 'comms.delegation_changed', resourceType: 'hr_workspace', resourceId: groupId, changes: { before, after } });
      const on = Object.entries(after).filter(([, v]) => v).map(([k]) => k);
      await logActivity(tx, { kind: 'access', event: 'delegation_changed', summary: `${this.label(c, groupId)} may now: ${on.length ? on.join(', ') : 'nothing in Communication Settings'}`, connection: null, account: null, actor: this.me() });
    });
    return this.delegations();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The wizard
  // ---------------------------------------------------------------------------------------------------------------

  /** The saved OAuth sign-in (wizard), as the fields a connection needs. Only the person who signed in may use it. */
  private async grantRow(tx: TenantTx, grantId: string, _table: string): Promise<Doc> {
    const g = await tx.collection('comm_oauth_grants').findOne({ id: grantId, membership_id: this.me().membershipId, status: 'granted' });
    if (!g || new Date(g.expires_at as string) < new Date()) throw Errors.badRequest('oauth_expired', 'The sign-in with the provider expired. Press Sign in again.');
    const s = this.creds.secrets(g) as CommSecrets;
    return { id: `grant-${grantId}`, tenant_id: tx.tenantId, auth_method: 'oauth2', oauth_provider: g.provider, secrets_enc: this.creds.seal({ refreshToken: s.refreshToken }), username: g.email, email: g.email };
  }

  async wizard(input: CommWizardInput): Promise<{ account: CommAccountView; smtp: CommTestResult | null; imap: CommTestResult | null; message: string }> {
    if (input.smtp) this.noPlainSecurity(input.smtp.security, 'smtp.security');
    if (input.imap) this.noPlainSecurity(input.imap.security, 'imap.security');
    if (!input.smtp && !input.imap) throw Errors.validation([{ path: 'smtp', message: 'Set up sending (SMTP), receiving (IMAP), or both' }]);
    // 1. Who may do this, and with which workspace.
    const prep = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      let owner: string;
      let ownOnly = false;
      if (c.actor.level === 'super') owner = this.ownerFor(c, input.ownerGroup, 'manageSmtp');
      else {
        const needs = [input.smtp ? 'manageSmtp' : null, input.imap ? 'manageImap' : null].filter(Boolean) as ('manageSmtp' | 'manageImap')[];
        const full = c.actor.groups.filter((g) => needs.every((n) => c.actor.perGroup.get(g)?.[n]));
        if (input.ownerGroup ? full.includes(input.ownerGroup) : full.length) owner = input.ownerGroup ?? full[0]!;
        else {
          // Connect own email: only the person's own address, only for themselves.
          const own = c.actor.groups.filter((g) => c.actor.perGroup.get(g)?.connectOwn);
          if (!own.length) throw Errors.forbiddenCode('comms_not_delegated', 'Your Super Workspace has not allowed your HR Workspace to connect email accounts.');
          const mine = await memberIdentities(tx, [c.actor.membershipId]);
          const myEmails = [mine.get(c.actor.membershipId)?.email].filter(Boolean).map((e) => String(e).toLowerCase());
          if (!myEmails.includes(input.email)) throw Errors.forbiddenCode('own_email_only', `You may connect only your own email address${myEmails[0] ? ` (${myEmails[0]})` : ''}.`);
          owner = input.ownerGroup && own.includes(input.ownerGroup) ? input.ownerGroup : own[0]!;
          ownOnly = true;
        }
      }
      if (input.isDefault) requireSuper(c.actor, 'Only the Super Workspace chooses the company’s default sending account');
      if (await tx.collection('comm_accounts').exists({ email: input.email })) throw Errors.conflict('account_exists', `${input.email} is already connected. Open it under Connected Email Accounts to change it.`);
      const allowedGroups = c.actor.level === 'super' ? [...c.names.keys()] : c.actor.groups;
      for (const g of input.groups) if (!allowedGroups.includes(g)) throw Errors.forbiddenCode('comms_not_delegated', 'You can allocate the account only to your own workspaces.');
      if (ownOnly && input.access.some((a) => a.membershipId !== c.actor.membershipId)) throw Errors.forbiddenCode('own_email_only', 'Your own email account is for you: ask your Super Workspace to share it with others.');
      const oauth = input.oauthGrantId ? await this.grantRow(tx, input.oauthGrantId, '') : null;
      return { owner, oauth, ownOnly };
    });
    // 2. Test both before anything is saved (activation needs both to pass).
    const base = { email: input.email, provider: input.provider, display_name: input.displayName };
    const smtpRow: Doc | null = input.smtp ? { ...base, host: input.smtp.host, port: input.smtp.port, security: input.smtp.security, username: input.smtp.password ? (input.smtp.username || input.email) : input.smtp.username, auth_method: 'password', ...(prep.oauth ?? {}) } : null;
    const imapRow: Doc | null = input.imap ? { ...base, host: input.imap.host, port: input.imap.port, security: input.imap.security, username: input.imap.username || input.email, auth_method: 'password', ...(prep.oauth ?? {}) } : null;
    if (!prep.oauth) {
      if (input.smtp && input.smtp.username && !input.smtp.password) throw Errors.validation([{ path: 'smtp.password', message: 'Type the password (or app password) for sending' }]);
      if (input.imap && !input.imap.password) throw Errors.validation([{ path: 'imap.password', message: 'Type the password (or app password) for receiving' }]);
    }
    const smtpTest = smtpRow ? await this.smtpCheck(smtpRow, input.smtp?.password) : null;
    const imapTest = imapRow ? await this.sync.test(imapRow, input.imap?.password) : null;
    if (input.activate && ((smtpTest && !smtpTest.ok) || (imapTest && !imapTest.ok))) {
      const which = smtpTest && !smtpTest.ok ? `Sending (SMTP): ${smtpTest.message}` : `Receiving (IMAP): ${imapTest!.message}`;
      throw Errors.badRequest('test_failed', `Nothing was saved. ${which}`);
    }
    // 3. Save: connections, account, workspaces, people. One transaction.
    const status = input.activate ? 'active' : 'disabled';
    const accountId = await this.db.tenant(async (tx) => {
      const c = await this.ctx(tx);
      const me = this.me();
      const secretsFor = (password?: string) => (prep.oauth ? { auth_method: 'oauth2', oauth_provider: prep.oauth.oauth_provider, secrets_enc: prep.oauth.secrets_enc, secret_hint: null } : { auth_method: 'password', secrets_enc: password ? this.creds.seal({ password }) : '', secret_hint: password ? hint(password) : null });
      const name = input.name ?? input.email;
      let smtpId: string | null = null;
      let imapId: string | null = null;
      if (input.smtp && smtpTest) {
        const r = await tx.collection('comm_smtp_connections').insert({
          name: `${name} (sending)`, email: input.email, display_name: input.displayName, provider: input.provider, host: input.smtp.host, port: input.smtp.port, security: input.smtp.security,
          username: (prep.oauth?.username as string | undefined) ?? (input.smtp.password ? (input.smtp.username || input.email) : input.smtp.username), ...secretsFor(input.smtp.password), reply_to: '', owner_group: prep.owner, status,
          health: smtpTest.ok ? 'ok' : 'failed', last_check: smtpTest.check, last_success_at: smtpTest.ok ? new Date() : null, is_default: false, created_by: me.membershipId, created_by_name: me.name, updated_by: me.membershipId,
        });
        smtpId = r.id as string;
        if (input.isDefault && input.activate) await this.setDefault(tx, smtpId);
      }
      if (input.imap && imapTest) {
        const r = await tx.collection('comm_imap_connections').insert({
          name: `${name} (receiving)`, email: input.email, provider: input.provider, host: input.imap.host, port: input.imap.port, security: input.imap.security,
          username: (prep.oauth?.username as string | undefined) ?? (input.imap.username || input.email), ...secretsFor(input.imap.password), owner_group: prep.owner, status,
          health: imapTest.ok ? 'ok' : 'failed', last_check: imapTest.check, last_success_at: imapTest.ok ? new Date() : null, capabilities: imapTest.capabilities ?? [],
          sync_frequency_min: input.imap.syncFrequencyMin, sync_sent: true, next_sync_at: new Date(), created_by: me.membershipId, created_by_name: me.name, updated_by: me.membershipId,
        });
        imapId = r.id as string;
      }
      const account = await tx.collection('comm_accounts').insert({
        name, email: input.email, display_name: input.displayName, provider: input.provider, smtp_connection_id: smtpId, imap_connection_id: imapId,
        sharing: prep.ownOnly ? 'private' : input.sharing, owner_group: prep.owner, status, created_by: me.membershipId, created_by_name: me.name,
      });
      for (const g of new Set([prep.owner, ...input.groups])) await tx.collection('comm_allocations').insert({ account_id: account.id, group_id: g, allocated_by: me.membershipId });
      const grants = prep.ownOnly && !input.access.length ? [{ membershipId: me.membershipId, permissions: [...MAIL_ACTIONS], readOnly: false, isDefaultSender: true }] : input.access;
      if (account.sharing === 'private' && grants.length > 1) throw Errors.badRequest('private_account', 'A private account is for one person. Make it shared to give it to several people.');
      for (const g of grants) await this.writeGrant(tx, c, account, g);
      if (input.oauthGrantId) await tx.collection('comm_oauth_grants').delete({ id: input.oauthGrantId });
      await this.audit.record(tx, { action: 'comms.account_connected', resourceType: 'comm_account', resourceId: account.id as string, changes: { email: input.email, provider: input.provider, smtp: Boolean(smtpId), imap: Boolean(imapId), oauth: Boolean(prep.oauth), owner: prep.owner, groups: input.groups, people: grants.length, activated: input.activate } });
      await logActivity(tx, { kind: 'config', event: 'account_connected', outcome: 'ok', summary: `${input.email} connected with the wizard (${[smtpId ? 'sending' : null, imapId ? 'receiving' : null].filter(Boolean).join(' and ')}${prep.oauth ? `, signed in with ${prep.oauth.oauth_provider === 'google' ? 'Google' : 'Microsoft'}` : ''})${input.activate ? '' : ', saved switched off'}`, account: { id: account.id as string, email: input.email, owner_group: prep.owner }, actor: me });
      return account.id as string;
    });
    // 4. First sync right away (in the background: the screen does not wait for a large mailbox).
    const created = await this.db.tenant((tx) => tx.collection('comm_accounts').findOne({ id: accountId }));
    if (created?.imap_connection_id && input.activate) void this.sync.sync(requestContext.tenantActor().tenantId, created.imap_connection_id as string, { reason: 'created' }).catch(() => undefined);
    return {
      account: await this.oneAccount(accountId), smtp: smtpTest, imap: imapTest,
      message: input.activate ? `${input.email} is connected and active.` : `${input.email} is saved, switched off. Activate it when you are ready.`,
    };
  }

  /** Provider defaults for the wizard: servers found from the address (domain, then MX records). */
  async discover(email: string) {
    const { resolveMx } = await import('node:dns/promises');
    const domain = email.split('@')[1] ?? '';
    let mx: string[] = [];
    try {
      mx = await Promise.race([resolveMx(domain).then((r) => r.sort((a, b) => a.priority - b.priority).map((x) => x.exchange)), new Promise<string[]>((r) => setTimeout(() => r([]), 3000).unref())]);
    } catch {
      mx = [];
    }
    const found = detectMailProvider(email, mx);
    return { provider: found.provider, providerName: providerName(found.provider), smtp: found.server, imap: imapServerFor(found.provider, found.server), capabilities: PROVIDER_CAPABILITIES[found.provider] };
  }
}
