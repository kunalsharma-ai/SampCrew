import { Inject, Injectable } from '@nestjs/common';
import { mongo } from '@crew/db';
import type { z } from 'zod';
import { ATTENTION_RANK, type AttentionLevel, type ConsoleAlerts, type HomeAction, type PlatformHome, type platformCreateTenantRequest } from '@crew/contracts';
import { actorName, humanAction } from '../home/home.service';
import { AuditService } from '../../platform/audit/audit.service';
import { hashPassword, randomToken, sha256 } from '../../platform/auth/crypto';
import { requestContext } from '../../platform/context/request-context';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { currentKeyId, fieldKeyStatus } from '../../platform/auth/field-key-rotation';
import { pingClamd } from '../../platform/storage/malware-scan';
import { countBy, ilike, MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { MailerService } from '../../platform/notify/mailer.service';
import { NotificationService } from '../../platform/notify/notification.service';
import { decodeCursor, page } from '../../platform/http/pagination';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { ConsoleNotifyService } from '../../platform/notify/console-notify.service';

/**
 * SAMPLEDGE Super Admin operations. Runs with the platform database role, so every method here is written
 * to touch only platform-level data (tenants, subscriptions, plans, health), never tenant HR data. Viewing a
 * tenant's workspace requires an approved support access grant (see supportView).
 */
/** Whether a new client gets its invitation by itself. On unless it was switched off in the Master Samp Console. */
export async function clientInvitationOn(tx: PlatformTx): Promise<boolean> {
  const row = await tx.collection<{ value: { enabled?: boolean } }>('platform_settings').findOne({ key: 'clientInvitation' });
  return row?.value?.enabled !== false;
}

/** A free trial asked for on a website: checks and records that belong in the transaction that creates the client. */
export interface TrialStart {
  source: string;
  /** Set by `before` when the person came with a Sampledge account: they open this address instead of choosing a password. */
  owner: { url: string; connect(tx: PlatformTx, userId: string): Promise<void> } | null;
  before(tx: PlatformTx): Promise<void>;
  after(tx: PlatformTx, made: { tenantId: string; companyId: string }): Promise<void>;
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly integrations: PlatformIntegrationsService,
    private readonly notifications: NotificationService,
    private readonly mailer: MailerService,
    private readonly settings: ConsoleSettingsService,
    private readonly consoleNotify: ConsoleNotifyService,
  ) {}

  async metrics() {
    return this.db.platform(async (tx) => {
      const all = await tx.collection<{ id: string; status: string; is_demo: boolean; created_at: Date }>('tenants').find({}, { projection: { status: 1, is_demo: 1, created_at: 1 } });
      const monthAgo = Date.now() - 30 * DAY;
      const tenants = {
        total: all.length,
        active: all.filter((t) => t.status === 'active').length,
        suspended: all.filter((t) => t.status === 'suspended').length,
        demo: all.filter((t) => t.is_demo).length,
        newLast30Days: all.filter((t) => t.created_at.getTime() > monthAgo).length,
      };
      const byId = new Map(all.map((t) => [t.id, t]));
      const subsAll = await tx.collection<SubRow>('subscriptions').find();
      const plans = new Map((await tx.collection<{ id: string; key: string; name: string; sort_order: number }>('plans').find()).map((p) => [p.id, p]));
      const real = subsAll.filter((x) => byId.has(x.tenant_id) && !byId.get(x.tenant_id)!.is_demo && plans.has(x.plan_id));
      const groups = new Map<string, { plan: string; status: string; tenants: number; seats: number; order: number }>();
      for (const x of real) {
        const p = plans.get(x.plan_id)!;
        const g = groups.get(`${p.key}|${x.status}`) ?? { plan: p.key, status: x.status, tenants: 0, seats: 0, order: p.sort_order };
        g.tenants += 1;
        g.seats += x.seats;
        groups.set(`${p.key}|${x.status}`, g);
      }
      const subs = [...groups.values()].sort((a, b) => a.order - b.order).map(({ order: _o, ...g }) => g);
      const cents = new Map<string, bigint>();
      for (const x of real.filter((r) => r.status === 'active')) cents.set(x.currency, (cents.get(x.currency) ?? 0n) + BigInt(x.seats) * toCents(x.unit_price));
      const mrr = [...cents].sort(([a], [b]) => cmp(a, b)).map(([currency, c]) => ({ currency, mrr: fromCents(c) }));
      const today = isoDay(new Date());
      const weekOut = isoDay(new Date(Date.now() + 7 * DAY));
      const trialsEnding = subsAll
        .filter((x) => x.status === 'trialing' && x.trial_ends_on && x.trial_ends_on <= weekOut && byId.has(x.tenant_id))
        .sort((a, b) => cmp(a.trial_ends_on!, b.trial_ends_on!))
        .slice(0, 20);
      const trialTenants = new Map((await tx.collection<{ id: string; name: string; slug: string }>('tenants').find({ id: { $in: trialsEnding.map((x) => x.tenant_id) } })).map((t) => [t.id, t]));
      const memberships = tx.collection('memberships');
      const members = { total: await memberships.count(), active: await memberships.count({ status: 'active' }) };
      const signups = Array.from({ length: 30 }, (_, i) => {
        const day = isoDay(new Date(Date.parse(today) - (29 - i) * DAY));
        return { day, count: all.filter((t) => isoDay(t.created_at) === day).length };
      });
      return {
        tenants, subscriptions: subs, mrrByCurrency: mrr,
        trialsEnding: trialsEnding.map((x) => ({ id: x.tenant_id, name: trialTenants.get(x.tenant_id)?.name, slug: trialTenants.get(x.tenant_id)?.slug, trialEndsOn: x.trial_ends_on })),
        members, signups, note: 'MRR counts active (non-trial, non-demo) subscriptions at list price.',
      };
    });
  }

  async tenants(q: { limit: number; cursor?: string; q?: string; status?: string }) {
    return this.db.platform(async (tx) => {
      const and: Record<string, unknown>[] = [];
      if (q.q) and.push({ $or: [{ name: ilike(q.q) }, { slug: ilike(q.q) }] });
      if (q.status) and.push({ status: q.status });
      const cursor = decodeCursor(q.cursor);
      if (cursor) {
        const at = new Date(cursor[0]);
        and.push({ $or: [{ created_at: { $lt: at } }, { created_at: at, id: { $lt: cursor[1] } }] });
      }
      const ts = await tx.collection<{ id: string; name: string; slug: string; status: string; region: string; country_code: string; is_demo: boolean; created_at: Date }>('tenants')
        .find(and.length ? { $and: and } : {}, { sort: { created_at: -1, id: -1 }, limit: q.limit + 1 });
      const ids = ts.map((t) => t.id);
      const subs = new Map((await tx.collection<SubRow>('subscriptions').find({ tenant_id: { $in: ids } })).map((x) => [x.tenant_id, x]));
      const plans = new Map((await tx.collection<{ id: string; key: string }>('plans').find()).map((p) => [p.id, p.key]));
      const active = await countBy(tx, 'memberships', 'tenant_id', ids, { status: 'active' });
      const rows = ts.map((t) => {
        const x = subs.get(t.id);
        return {
          id: t.id, name: t.name, slug: t.slug, status: t.status, region: t.region, countryCode: t.country_code, isDemo: t.is_demo, createdAt: t.created_at,
          plan: x ? plans.get(x.plan_id) ?? null : null, subscriptionStatus: x?.status ?? null, seats: x?.seats ?? null, trialEndsOn: x?.trial_ends_on ?? null,
          activeMembers: active.get(t.id) ?? 0,
        };
      });
      return page(rows, q.limit, (r) => r.createdAt.toISOString());
    });
  }

  async tenant(id: string) {
    return this.db.platform(async (tx) => {
      const t = await tx.collection<{
        id: string; name: string; slug: string; status: string; status_reason: string | null; region: string; country_code: string; timezone: string; currency: string;
        is_demo: boolean; require_mfa: boolean; created_at: Date;
      }>('tenants').findOne({ id });
      if (!t) throw Errors.notFound('Workspace');
      const x = await tx.collection<SubRow>('subscriptions').findOne({ tenant_id: id });
      const p = x ? await tx.collection<{ key: string; name: string }>('plans').findOne({ id: x.plan_id }) : undefined;
      const ms = await tx.collection<{ user_id: string; status: string }>('memberships').find({ tenant_id: id }, { projection: { user_id: 1, status: 1 } });
      const logins = (await tx.collection<{ last_login_at: Date | null }>('users').find({ id: { $in: ms.map((m) => m.user_id) } }, { projection: { last_login_at: 1 } }))
        .map((u) => u.last_login_at).filter((d): d is Date => d instanceof Date);
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const credits = (await tx.collection<{ quantity: string }>('usage_records').find({ tenant_id: id, metric: 'ai_credits', occurred_at: { $gte: monthStart } }, { projection: { quantity: 1 } }))
        .reduce((a, r) => a + Number(r.quantity), 0);
      const grantRows = await tx.collection<{ id: string; reason: string; status: string; duration_minutes: number; created_at: Date; expires_at: Date | null; platform_admin_id: string }>('support_access_grants')
        .find({ tenant_id: id }, { sort: { created_at: -1 }, limit: 20 });
      const emails = new Map((await tx.collection<{ id: string; email: string }>('platform_admins').find({ id: { $in: grantRows.map((g) => g.platform_admin_id) } })).map((a) => [a.id, a.email]));
      const hierarchy = await this.hierarchyOf(tx, id);
      return {
        hierarchy,
        id: t.id, name: t.name, slug: t.slug, status: t.status, statusReason: t.status_reason ?? null, region: t.region, countryCode: t.country_code, timezone: t.timezone, currency: t.currency,
        isDemo: t.is_demo, requireMfa: t.require_mfa, createdAt: t.created_at,
        subscription: {
          plan: p?.key ?? null, planName: p?.name ?? null, status: x?.status ?? null, billingCycle: x?.billing_cycle ?? null, seats: x?.seats ?? null, currency: x?.currency ?? null,
          unitPrice: x?.unit_price ?? null, trialEndsOn: x?.trial_ends_on ?? null, currentPeriodEnd: x?.current_period_end ?? null, currentPeriodStart: x?.current_period_start ?? null,
          cancelAtPeriodEnd: x?.cancel_at_period_end ?? null, featureOverrides: x?.feature_overrides ?? null, provider: x?.provider ?? null,
        },
        activeMembers: ms.filter((m) => m.status === 'active').length,
        pendingInvites: ms.filter((m) => m.status === 'invited').length,
        legalEntities: await tx.collection('legal_entities').count({ tenant_id: id, archived_at: null }),
        lastActivityAt: logins.length ? new Date(Math.max(...logins.map((d) => d.getTime()))) : null,
        aiCreditsThisMonth: credits,
        supportAccess: grantRows.map((g) => ({
          id: g.id, reason: g.reason, status: g.status, durationMinutes: g.duration_minutes, createdAt: g.created_at, expiresAt: g.expires_at ?? null, requestedBy: emails.get(g.platform_admin_id) ?? null,
        })),
      };
    });
  }

  /**
   * The company's four levels as the Console sees them: SAMPLEDGE runs it as Console Admin; who holds Super Workspace;
   * its HR Workspaces and their admins; and how many people are on each level (each person once, at their highest).
   * Names of Super Workspace people only (no HR data).
   */
  private async hierarchyOf(tx: PlatformTx, tenantId: string) {
    const roles = await tx.collection<{ id: string; key: string }>('roles').find({ tenant_id: tenantId, is_system: true, key: { $in: ['super_workspace', 'hr_workspace', 'employee_workspace'] } }, { projection: { key: 1 } });
    const idOf = new Map(roles.map((r) => [r.key, r.id]));
    const live = await tx.collection<{ id: string; user_id: string }>('memberships').find({ tenant_id: tenantId, status: { $ne: 'suspended' } }, { projection: { user_id: 1 } });
    const liveIds = live.map((m) => m.id);
    const rows = await tx.collection<{ membership_id: string; role_id: string; constraints?: { hrWorkspaceIds?: string[] } }>('role_assignments')
      .find({ tenant_id: tenantId, membership_id: { $in: liveIds }, role_id: { $in: [idOf.get('super_workspace'), idOf.get('hr_workspace')].filter(Boolean) } });
    const supers = new Set(rows.filter((r) => r.role_id === idOf.get('super_workspace')).map((r) => r.membership_id));
    const hrRows = rows.filter((r) => r.role_id === idOf.get('hr_workspace') && !supers.has(r.membership_id));
    const hr = new Set(hrRows.map((r) => r.membership_id));
    const userOf = new Map(live.map((m) => [m.id, m.user_id]));
    const users = new Map((await tx.collection<{ id: string; full_name: string }>('users').find({ id: { $in: [...supers].map((m) => userOf.get(m)!) } }, { projection: { full_name: 1 } })).map((u) => [u.id, u]));
    const spaces = await tx.collection<{ id: string; name: string; status: string }>('hr_workspaces').find({ tenant_id: tenantId, status: { $ne: 'archived' } }, { projection: { name: 1, status: 1 }, sort: { name: 1 } });
    const people = await countBy(tx, 'employees', 'hr_workspace_id', spaces.map((w) => w.id), { tenant_id: tenantId, status: { $ne: 'exited' } });
    return {
      consoleAdmin: 'SAMPLEDGE',
      superWorkspace: [...supers].map((m) => users.get(userOf.get(m)!)).filter(Boolean).map((u) => ({ name: u!.full_name })),
      hrWorkspaces: spaces.map((w) => ({ id: w.id, name: w.name, status: w.status, admins: hrRows.filter((r) => r.constraints?.hrWorkspaceIds?.includes(w.id)).length, people: people.get(w.id) ?? 0 })),
      counts: { super: supers.size, hr: hr.size, companyHr: hrRows.filter((r) => !r.constraints?.hrWorkspaceIds?.length).length, employee: liveIds.length - supers.size - hr.size },
    };
  }

  /**
   * Sales-assisted onboarding. The owner gets in one of two ways: an invitation email with a link to choose their
   * own password, or a temporary password set here that they replace at their first sign-in. When email delivery
   * is not connected the invitation link is returned to the console so SAMPLEDGE can hand it over; without it the
   * owner would have no way to set a password at all.
   */
  async createTenant(input: z.infer<typeof platformCreateTenantRequest>, extra: { companyId?: string | null; company?: Record<string, unknown>; trial?: TrialStart } = {}) {
    const token = randomToken(32);
    const temporary = input.ownerAccess === 'password' && input.ownerPassword ? await hashPassword(input.ownerPassword) : null;
    const serverReady = await this.mailer.isConfigured();
    const web = this.config.WEB_PUBLIC_URL;
    return this.db.platform(async (tx) => {
      const automatic = await clientInvitationOn(tx);
      const mailReady = serverReady && automatic;
      await extra.trial?.before(tx);
      const invitation = { client_invitation: true, ...(automatic ? {} : { status: 'skipped', last_error: 'The invitation to new clients is switched off' }) };
      try {
        const t = await mongo.provisionTenantMongo(tx, {
          name: input.companyName,
          slug: input.slug,
          countryCode: input.countryCode,
          currency: input.currency,
          timezone: input.timezone,
          owner: { email: input.ownerEmail, fullName: input.ownerName, passwordHash: temporary, mustChangePassword: true },
          plan: { key: input.planKey, seats: input.seats, billingCycle: extra.trial ? 'monthly' : 'annual', trialDays: input.trialDays },
          companyId: extra.companyId ?? null,
          company: extra.company,
        });
        const inviteDays = (await this.settings.read(tx)).userDefaults.inviteExpiryDays;
        const footer = `SampCrew by SAMPLEDGE. You received this because ${extra.trial ? 'you asked for a free trial of SampCrew' : 'SAMPLEDGE set up a SampCrew workspace for your company'}.`;
        let ownerInviteUrl: string | undefined;
        if (t.existingUser) {
          // An existing account keeps its own password; nobody else can set it.
          await this.notifications.queueEmail(tx, t.tenantId, input.ownerEmail, `${input.companyName} is ready on SampCrew`,
            `SAMPLEDGE set up the ${input.companyName} workspace on SampCrew with you as its owner.\n\nSign in at ${web}/login with your existing SampCrew password and choose ${input.companyName}.`, 'workspace_ready', footer, invitation);
        } else if (temporary) {
          // The password itself is never emailed: SAMPLEDGE hands it over.
          await this.notifications.queueEmail(tx, t.tenantId, input.ownerEmail, `${input.companyName} is ready on SampCrew`,
            `SAMPLEDGE set up the ${input.companyName} workspace on SampCrew with you as its owner.\n\nSign in at ${web}/login with this email and the temporary password SAMPLEDGE gave you. You will choose your own password the first time you sign in.`, 'workspace_ready', footer, invitation);
        } else if (extra.trial?.owner) {
          await extra.trial.owner.connect(tx, t.ownerUserId);
          await tx.collection('memberships').updateOne({ id: t.ownerMembershipId }, { $set: { status: 'active', joined_at: new Date() } });
          await this.outbox.publish(tx, t.tenantId, 'membership.activated', { membershipId: t.ownerMembershipId, userId: t.ownerUserId });
          await this.notifications.queueEmail(tx, t.tenantId, input.ownerEmail, `${input.companyName} is ready on SampCrew`,
            `Your ${input.trialDays}-day free trial of SampCrew is ready, with the workspace ${input.companyName} and you as its owner.\n\nOpen it with your Sampledge account, without another password: ${extra.trial.owner.url}`, 'workspace_ready', footer, invitation);
        } else {
          await tx.collection('invitations').insert({
            tenant_id: t.tenantId, membership_id: t.ownerMembershipId, email: input.ownerEmail, token_hash: sha256(token), expires_at: new Date(Date.now() + inviteDays * DAY),
          });
          const url = `${web}/accept-invite?token=${token}`;
          await this.notifications.queueEmail(tx, t.tenantId, input.ownerEmail, `Set your password for ${input.companyName} on SampCrew`,
            `${extra.trial ? `Your ${input.trialDays}-day free trial of SampCrew is ready, with the workspace ${input.companyName} and you as its owner.` : `SAMPLEDGE set up the ${input.companyName} workspace on SampCrew with you as its owner.`}\n\nSet your password and sign in: ${url}\n\nThe link expires in ${inviteDays} days.`, 'invitation', footer, invitation);
          // Shown to the console when the email cannot go out (no SMTP yet) or outside production.
          if (!mailReady || !this.config.isProductionLike) ownerInviteUrl = url;
        }
        await this.audit.record(tx, { tenantId: t.tenantId, action: 'tenant.created', resourceType: 'tenant', resourceId: t.tenantId, metadata: { via: extra.trial ? 'website_trial' : 'platform_console', plan: input.planKey, ...(extra.trial ? { source: extra.trial.source, trialDays: input.trialDays } : {}) } });
        await this.audit.record(tx, {
          tenantId: null, action: 'platform.tenant_created', resourceType: 'tenant', resourceId: t.tenantId,
          metadata: { slug: input.slug, plan: input.planKey, ownerAccess: t.existingUser ? 'existing_account' : temporary ? 'temporary_password' : 'invitation', ...(extra.trial ? { trialFrom: extra.trial.source } : {}) },
        });
        await this.outbox.publish(tx, t.tenantId, 'tenant.created', { tenantId: t.tenantId });
        await this.consoleNotify.emit(tx, extra.companyId
          ? { category: 'workspaces', kind: 'workspace.created', title: `New Super Workspace: ${input.companyName}`, body: `Added to an existing company by ${requestContext.platformActor().label.replace(/^SAMPLEDGE /, '')}`, href: '/clients/:company/workspaces', tenantId: t.tenantId, entityType: 'tenant', entityId: t.tenantId }
          : { category: 'clients', kind: 'company.created', title: `New company: ${input.companyName}`, body: extra.trial ? `Free trial of ${input.trialDays} days, started from ${extra.trial.source}` : `Created in the Console on the ${input.planKey} plan`, href: '/clients/:company', tenantId: t.tenantId, entityType: 'tenant', entityId: t.tenantId });
        const companyId = (await tx.collection<{ company_id: string }>('tenants').findOne({ id: t.tenantId }, { projection: { company_id: 1 } }))?.company_id ?? null;
        await extra.trial?.after(tx, { tenantId: t.tenantId, companyId: companyId! });
        return {
          tenantId: t.tenantId,
          companyId,
          ownerInviteUrl,
          ownerAlreadyHadAccount: t.existingUser,
          ownerAccess: t.existingUser ? ('existing_account' as const) : temporary ? ('temporary_password' as const) : ('invitation' as const),
          emailDelivery: mailReady ? ('queued' as const) : ('not_configured' as const),
        };
      } catch (e) {
        if (e instanceof mongo.SlugTakenError) throw Errors.conflict('slug_taken', e.message);
        if (e instanceof mongo.CompanyNotFoundError) throw Errors.notFound('Company');
        throw e;
      }
    });
  }

  async setStatus(id: string, status: 'active' | 'suspended', reason: string) {
    return this.db.platform(async (tx) => {
      if (!(await tx.collection('tenants').exists({ id }))) throw Errors.notFound('Workspace');
      await tx.collection('tenants').updateOne({ id }, { $set: { status, status_reason: reason } });
      if (status === 'suspended') await tx.collection('sessions').update({ tenant_id: id, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'tenant_suspended' } });
      await this.audit.record(tx, { tenantId: id, action: `tenant.${status === 'active' ? 'reactivated' : 'suspended'}`, resourceType: 'tenant', resourceId: id, metadata: { reason, by: 'SAMPLEDGE' } });
      await this.audit.record(tx, { tenantId: null, action: `platform.tenant_${status === 'active' ? 'reactivated' : 'suspended'}`, resourceType: 'tenant', resourceId: id, metadata: { reason } });
      const t = await tx.collection<{ name: string }>('tenants').findOne({ id }, { projection: { name: 1 } });
      await this.consoleNotify.emit(tx, {
        category: 'workspaces', kind: `workspace.${status === 'active' ? 'activated' : 'suspended'}`, priority: status === 'active' ? 'normal' : 'high',
        title: `Workspace ${status === 'active' ? 'activated' : 'suspended'}: ${t?.name ?? id}`, body: reason, href: '/clients/:company/workspaces', tenantId: id, entityType: 'tenant', entityId: id,
      });
      return { id, status };
    });
  }

  async overrideSubscription(id: string, input: {
    planKey?: string; status?: string; seats?: number; trialEndsOn?: string | null; featureOverrides?: Record<string, boolean | number>;
    billingCycle?: string; unitPrice?: string; currentPeriodEnd?: string; cancelAtPeriodEnd?: boolean; limits?: Partial<Record<string, number | null>>;
  }) {
    return this.db.platform(async (tx) => {
      const subscriptions = tx.collection<{ id: string; feature_overrides: Record<string, boolean | number>; current_period_start: string }>('subscriptions');
      if (!(await subscriptions.lock({ tenant_id: id }))) throw Errors.notFound('Subscription');
      const sub = (await subscriptions.findOne({ tenant_id: id }))!;
      const set: Record<string, unknown> = {};
      if (input.planKey) {
        const plan = await tx.collection<{ id: string }>('plans').findOne({ key: input.planKey });
        if (!plan) throw Errors.badRequest('unknown_plan', 'Unknown plan');
        set.plan_id = plan.id;
      }
      if (input.status) set.status = input.status;
      if (input.seats) set.seats = input.seats;
      if (input.trialEndsOn !== undefined) set.trial_ends_on = input.trialEndsOn;
      if (input.billingCycle) set.billing_cycle = input.billingCycle;
      if (input.unitPrice) set.unit_price = input.unitPrice;
      if (input.cancelAtPeriodEnd !== undefined) set.cancel_at_period_end = input.cancelAtPeriodEnd;
      if (input.currentPeriodEnd) {
        if (input.currentPeriodEnd <= sub.current_period_start) throw Errors.badRequest('period_end_before_start', `The period end must be after the period start (${sub.current_period_start}).`);
        set.current_period_end = input.currentPeriodEnd;
      }
      if (input.limits && !input.featureOverrides) {
        // Limits live with the module switches; merge so neither overwrites the other.
        const next = { ...(sub.feature_overrides ?? {}) };
        for (const [k, v] of Object.entries(input.limits)) {
          if (v === null || v === undefined) delete next[k];
          else next[k] = v;
        }
        set.feature_overrides = next;
      }
      if (input.featureOverrides) {
        const known = new Set(await tx.collection('features').distinct<string>('key'));
        const unknown = Object.keys(input.featureOverrides).filter((k) => !known.has(k));
        if (unknown.length) throw Errors.badRequest('unknown_feature', `Unknown feature: ${unknown.join(', ')}`);
        set.feature_overrides = input.featureOverrides;
      }
      if (!Object.keys(set).length) return { ok: true };
      await subscriptions.updateOne({ tenant_id: id }, { $set: set });
      await this.audit.record(tx, { tenantId: id, action: 'subscription.overridden', resourceType: 'subscription', resourceId: sub.id, changes: input, metadata: { by: 'SAMPLEDGE' } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.subscription_overridden', resourceType: 'tenant', resourceId: id, changes: input });
      return { ok: true };
    });
  }

  async setPrice(planKey: string, input: { currency: string; monthly: string; annualPerMonth: string }, within?: PlatformTx) {
    const change = async (tx: PlatformTx) => {
      const plan = await tx.collection<{ id: string }>('plans').findOne({ key: planKey });
      if (!plan) throw Errors.notFound('Plan');
      const price = { monthly_per_seat: input.monthly, annual_per_seat_month: input.annualPerMonth };
      await tx.collection('plan_prices').upsert({ plan_id: plan.id, currency: input.currency }, { plan_id: plan.id, currency: input.currency, ...price }, { $set: price });
      await this.audit.record(tx, { tenantId: null, action: 'platform.plan_price_changed', resourceType: 'plan', resourceId: planKey, changes: input });
      return { ok: true, note: 'New prices apply to new subscriptions and plan changes. Existing subscriptions keep their price until renewal.' };
    };
    return within ? change(within) : this.db.platform(change);
  }

  async health() {
    const scanner = await this.integrations.scanningUrl();
    const services = await this.integrations.workspaceStatus();
    const offsite = await this.integrations.resolve('backups');
    const [replication, pitr] = await Promise.all([this.replication(), this.pointInTimeBackups()]);
    const started = Date.now();
    return this.db.platform(async (tx) => {
      const db = tx.database;
      await db.command({ ping: 1 });
      const latencyMs = Date.now() - started;
      const outboxEvents = tx.collection<{ occurred_at: Date }>('outbox_events');
      const oldest = await outboxEvents.findOne({ published_at: null }, { sort: { occurred_at: 1 }, projection: { occurred_at: 1 } });
      const outbox = {
        pending: await outboxEvents.count({ published_at: null }),
        retrying: await outboxEvents.count({ published_at: null, attempts: { $gt: 0 } }),
        oldestPendingSeconds: oldest ? Math.round((Date.now() - oldest.occurred_at.getTime()) / 1000) : null,
      };
      const applied = new Set((await db.collection<{ _id: string }>(mongo.MIGRATIONS_COLLECTION).find({}, { session: tx.session }).toArray()).map((m) => String(m._id)));
      const chain = await mongo.verifyAuditChain(db, null);
      const runs = tx.collection<BackupRun>('backup_runs');
      const lastRun = await runs.findOne({}, { sort: { finished_at: -1 } });
      const lastOk = lastRun?.status === 'ok' ? lastRun : await runs.findOne({ status: 'ok' }, { sort: { finished_at: -1 } });
      return {
        api: { status: 'ok', uptimeSeconds: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576) },
        database: { status: 'ok', latencyMs, ...(await databaseStats(tx)) },
        replication,
        backups: {
          archives: {
            last: lastRun ? backupRunView(lastRun) : null,
            lastSuccessAt: lastOk?.finished_at.toISOString() ?? null,
            lastSuccessHoursAgo: lastOk ? Math.round((Date.now() - lastOk.finished_at.getTime()) / 360_000) / 10 : null,
          },
          pointInTime: pitr,
        },
        migrations: { applied: applied.size, pending: mongo.MONGO_MIGRATIONS.map((m) => m.name).filter((n) => !applied.has(n)) },
        outbox,
        platformAuditChain: { checked: chain.checked, intact: chain.firstBrokenSeq === null },
        fieldEncryption: await this.fieldEncryption(),
        uploadScanning: scanner ? { configured: true, reachable: await pingClamd(scanner) } : { configured: false, reachable: false },
        integrations: services.map((s) => ({ key: s.key, name: s.name, on: s.on })),
        notConfigured: [
          ...(this.config.REDIS_URL ? [] : ['Redis (rate limits shared by several API servers)']),
          ...services.filter((s) => !s.on).map((s) => `${s.name} (Console > Integrations)`),
          ...(!offsite.enabled || (lastRun && lastRun.offsite === 'off') ? ['Off-site backups (Console > Integrations)'] : []),
          ...(pitr ? [] : ['Point-in-time backups (the pbm service, or your cluster\'s own continuous backup)']),
          'Object storage (files are on the API server\'s disk)',
          'Error tracking (Sentry)',
        ],
      };
    });
  }

  /**
   * The replica set as this API sees it: each member's state and replication lag, and how many hours of changes the
   * oplog holds (a member that is down longer than that needs a full resync). Null on a server that refuses the
   * readings (some managed hosts).
   */
  private async replication(): Promise<ReplicationView | null> {
    try {
      const admin = await this.db.serverDatabase('admin');
      const rs = (await admin.command({ replSetGetStatus: 1 })) as {
        set: string;
        members: Array<{ name: string; stateStr: string; health: number; optimeDate?: Date }>;
      };
      const primary = rs.members.find((m) => m.stateStr === 'PRIMARY');
      let oplogHours: number | null = null;
      try {
        const oplog = (await this.db.serverDatabase('local')).collection<{ ts: { getHighBits(): number } }>('oplog.rs');
        const [first] = await oplog.find({}, { projection: { ts: 1 } }).sort({ $natural: 1 }).limit(1).toArray();
        const [last] = await oplog.find({}, { projection: { ts: 1 } }).sort({ $natural: -1 }).limit(1).toArray();
        if (first && last) oplogHours = Math.round((last.ts.getHighBits() - first.ts.getHighBits()) / 360) / 10;
      } catch {
        /* not allowed for this user */
      }
      return {
        set: rs.set,
        members: rs.members.map((m) => ({
          name: m.name,
          state: m.stateStr,
          healthy: m.health === 1,
          lagSeconds: primary?.optimeDate && m.optimeDate ? Math.max(0, Math.round((primary.optimeDate.getTime() - m.optimeDate.getTime()) / 1000)) : null,
        })),
        oplogHours,
      };
    } catch {
      return null;
    }
  }

  /**
   * Point-in-time backups from Percona Backup for MongoDB (the bundled database's "pbm" service), read from PBM's own
   * status collections, which the migration job lets the API read (crewBackupStatus role). Null when PBM is not in use.
   */
  private async pointInTimeBackups(): Promise<PointInTimeView | null> {
    try {
      const admin = await this.db.serverDatabase('admin');
      const [base] = await admin
        .collection<{ name: string; status: string; last_write_ts?: { getHighBits(): number }; size?: number }>('pbmBackups')
        .find({ status: 'done' }, { projection: { name: 1, status: 1, last_write_ts: 1, size: 1 } })
        .sort({ start_ts: -1 })
        .limit(1)
        .toArray();
      const [chunk] = await admin.collection<{ end_ts: { getHighBits(): number } }>('pbmPITRChunks').find({}, { projection: { end_ts: 1 } }).sort({ end_ts: -1 }).limit(1).toArray();
      const agents = await admin.collection<{ n: string; e?: string; hb: { getHighBits(): number }; stors?: { ok: boolean; e?: string } }>('pbmAgents').find({}).toArray();
      if (!base && !agents.length) return null;
      const now = Date.now() / 1000;
      const agentOk = agents.some((a) => now - a.hb.getHighBits() < 120 && !a.e && a.stors?.ok !== false);
      const baseAt = base?.last_write_ts?.getHighBits() ?? null;
      const coveredUntil = Math.max(chunk?.end_ts.getHighBits() ?? 0, baseAt ?? 0) || null;
      return {
        agentOk,
        agentError: agents.map((a) => a.e || a.stors?.e).find(Boolean) ?? null,
        lastBaseBackupAt: baseAt ? new Date(baseAt * 1000).toISOString() : null,
        lastBaseBackupBytes: base?.size ?? null,
        restorableUntil: coveredUntil ? new Date(coveredUntil * 1000).toISOString() : null,
        minutesBehind: coveredUntil ? Math.round((now - coveredUntil) / 60) : null,
      };
    } catch {
      return null;
    }
  }

  /** Which key encrypts new values, and how many stored values still need the re-encryption job. */
  private async fieldEncryption() {
    const status = await fieldKeyStatus(this.db, this.config.fieldKeys);
    return {
      keyId: currentKeyId(this.config.fieldKeys),
      previousKeys: this.config.fieldKeys.split(',').length - 1,
      olderValues: status.reduce((a, r) => a + r.pending, 0),
    };
  }

  /**
   * The Console bell: the current system alerts, each marked new unless this admin has seen it with the same count.
   * Alerts are worked out live from health and pending requests, so one disappears once its cause is fixed.
   */
  async alerts(): Promise<ConsoleAlerts> {
    const [{ alerts }, seen] = await Promise.all([this.home(), this.seenAlerts()]);
    const items = alerts.map((a) => ({ ...a, seen: seen.has(alertId(a)) }));
    return { items, unseen: items.filter((a) => !a.seen).length };
  }

  /** Marks every current alert seen for this admin (resolved ones drop off the list, so it never grows). */
  async markAlertsSeen(): Promise<ConsoleAlerts> {
    const { alerts } = await this.home();
    const adminId = requestContext.platformActor().adminId;
    await this.db.platform((tx) => tx.collection('platform_admins').updateOne({ id: adminId }, { $set: { seen_alerts: alerts.map(alertId), updated_at: new Date() } }));
    return { items: alerts.map((a) => ({ ...a, seen: true })), unseen: 0 };
  }

  private async seenAlerts(): Promise<Set<string>> {
    const adminId = requestContext.platformActor().adminId;
    const a = await this.db.platform((tx) => tx.collection('platform_admins').findOne({ id: adminId }, { projection: { seen_alerts: 1 } }));
    return new Set((a?.seen_alerts as string[] | undefined) ?? []);
  }

  /**
   * The Console's Home: customers, workspaces at every level and users (counts only, never employee records), workspaces
   * that need attention, system alerts worked out from health and pending requests, and recent administrative events.
   */
  async home(): Promise<PlatformHome> {
    const health = await this.health();
    return this.db.platform(async (tx) => {
      const now = Date.now();
      const dayStart = new Date(new Date().toISOString().slice(0, 10));
      const tenants = await tx.collection<{ id: string; name: string; status: string; is_demo: boolean; created_at: Date }>('tenants').find({}, { projection: { name: 1, status: 1, is_demo: 1, created_at: 1 } });
      const names = new Map(tenants.map((t) => [t.id, t.name]));
      const real = tenants.filter((t) => !t.is_demo);
      const subs = await tx.collection<{ tenant_id: string; status: string; trial_ends_on: string | null }>('subscriptions').find({}, { projection: { tenant_id: 1, status: 1, trial_ends_on: 1 } });
      const recentUsers = new Set(await tx.collection('sessions').distinct<string>('tenant_id', { created_at: { $gte: new Date(now - 30 * DAY) } }));
      const activeToday = (await tx.collection('sessions').distinct<string>('user_id', { $or: [{ created_at: { $gte: dayStart } }, { rotated_at: { $gte: dayStart } }] })).length;
      const integrationErrors = await tx.collection<{ tenant_id: string; provider?: string; status: string }>('integration_connections').find({ status: 'error' }, { projection: { tenant_id: 1, provider: 1 } });
      const planRequests = await tx.collection('plan_requests').count({ status: 'pending' });
      const supportPending = await tx.collection('support_access_grants').count({ status: 'pending' });
      const weekOut = isoDay(new Date(now + 3 * DAY));

      const attention: PlatformHome['health']['attention'] = [];
      for (const t of tenants.filter((x) => x.status === 'suspended')) attention.push({ id: t.id, name: t.name, reason: 'Suspended', level: 'warning' });
      for (const x of subs.filter((y) => y.status === 'past_due')) attention.push({ id: x.tenant_id, name: names.get(x.tenant_id) ?? 'Workspace', reason: 'Invoice overdue', level: 'warning' });
      for (const x of subs.filter((y) => y.status === 'trialing' && y.trial_ends_on && y.trial_ends_on <= weekOut)) attention.push({ id: x.tenant_id, name: names.get(x.tenant_id) ?? 'Workspace', reason: `Trial ends ${x.trial_ends_on}`, level: 'attention' });
      for (const c of integrationErrors) attention.push({ id: c.tenant_id, name: names.get(c.tenant_id) ?? 'Workspace', reason: `Integration error${c.provider ? `: ${c.provider}` : ''}`, level: 'warning' });
      for (const t of real.filter((x) => x.status === 'active' && !recentUsers.has(x.id) && x.created_at.getTime() < now - 30 * DAY)) attention.push({ id: t.id, name: t.name, reason: 'Nobody signed in for 30 days', level: 'info' });

      const alerts: HomeAction[] = [];
      if (health.migrations.pending.length) alerts.push({ key: 'migrations', level: 'critical', count: health.migrations.pending.length, title: `${health.migrations.pending.length} database migration(s) not applied`, detail: health.migrations.pending.slice(0, 3).join(', '), href: '/health', cta: 'Open health' });
      if (!health.platformAuditChain.intact) alerts.push({ key: 'audit-chain', level: 'critical', count: null, title: 'The platform audit trail failed its integrity check', detail: null, href: '/health', cta: 'Open health' });
      if ((health.outbox.oldestPendingSeconds ?? 0) > 600) alerts.push({ key: 'outbox', level: 'warning', count: health.outbox.pending, title: `${health.outbox.pending} background events waiting`, detail: `Oldest waiting ${Math.round((health.outbox.oldestPendingSeconds ?? 0) / 60)} minutes`, href: '/health', cta: 'Open health' });
      const lastBackup = health.backups.archives.lastSuccessHoursAgo;
      if (lastBackup === null || lastBackup > 26) alerts.push({ key: 'backups', level: 'warning', count: null, title: lastBackup === null ? 'No successful backup recorded' : `Last good backup ${lastBackup} hours ago`, detail: null, href: '/health', cta: 'Open health' });
      if (health.uploadScanning.configured && !health.uploadScanning.reachable) alerts.push({ key: 'scanner', level: 'warning', count: null, title: 'The upload virus scanner is not answering', detail: null, href: '/health', cta: 'Open health' });
      if (integrationErrors.length) alerts.push({ key: 'integrations', level: 'warning', count: integrationErrors.length, title: `${integrationErrors.length} workspace integration(s) disconnected with an error`, detail: null, href: '/tenants', cta: 'View workspaces' });
      if (planRequests) alerts.push({ key: 'plan-requests', level: 'attention', count: planRequests, title: `${planRequests} plan change request(s) waiting`, detail: null, href: '/plans', cta: 'Review' });
      if (supportPending) alerts.push({ key: 'support', level: 'info', count: supportPending, title: `${supportPending} support access request(s) waiting for customers`, detail: null, href: '/tenants', cta: 'View' });
      const created = tenants.filter((t) => t.created_at.getTime() > now - DAY);
      if (created.length) alerts.push({ key: 'new-workspaces', level: 'info', count: created.length, title: created.length === 1 ? `New Super Workspace: ${created[0]!.name}` : `${created.length} new Super Workspaces today`, detail: null, href: created.length === 1 ? `/tenants/${created[0]!.id}` : '/tenants', cta: 'Open' });
      alerts.sort((a, b) => ATTENTION_RANK[b.level] - ATTENTION_RANK[a.level]);

      // Administrative and security events across the platform; never the content of HR records.
      const interesting = /^(platform\.|tenant\.|hr_workspace\.|employees?\.import|import\.|role|access|member\.access|membership\.(invited|removed)|authz\.denied|delegation\.denied|sso\.|mfa\.|auth\.(locked|password_reset)|support_access\.|subscription\.|integration\.)/;
      const events = (await tx.collection('audit_events').find({ created_at: { $gte: new Date(now - 14 * DAY) } }, { sort: { created_at: -1 }, limit: 400, projection: { action: 1, actor_label: 1, created_at: 1, tenant_id: 1 } }))
        .filter((e) => interesting.test(String(e.action))).slice(0, 15);
      const levelOf = (a: string): AttentionLevel => (/denied|locked|failed|broken/.test(a) ? 'warning' : /suspend|deleted|removed/.test(a) ? 'attention' : 'normal');

      const memberships = tx.collection('memberships');
      const today = isoDay(new Date());
      return {
        generatedAt: new Date().toISOString(),
        overview: {
          customers: real.length,
          superWorkspaces: tenants.length,
          hrWorkspaces: await tx.collection('hr_workspaces').count({ status: { $ne: 'archived' } }),
          employeeWorkspaces: await tx.collection('employees').count({ status: { $ne: 'exited' }, membership_id: { $ne: null } }),
          activeUsers: await memberships.count({ status: 'active' }),
          activeToday,
          newWorkspaces: tenants.filter((t) => t.created_at.getTime() > now - 30 * DAY).length,
          suspended: tenants.filter((t) => t.status === 'suspended').length,
          demo: tenants.length - real.length,
          pendingActions: planRequests + supportPending + attention.filter((a) => a.level !== 'info').length,
        },
        health: {
          active: real.filter((t) => t.status === 'active' && recentUsers.has(t.id)).length,
          inactive: real.filter((t) => t.status === 'active' && !recentUsers.has(t.id)).length,
          trialing: subs.filter((x) => x.status === 'trialing').length,
          pastDue: subs.filter((x) => x.status === 'past_due').length,
          recent: [...tenants].sort((a, b) => b.created_at.getTime() - a.created_at.getTime()).slice(0, 5).map((t) => ({ id: t.id, name: t.name, createdAt: t.created_at.toISOString(), status: t.status })),
          attention: attention.slice(0, 12),
          integrations: health.integrations,
        },
        alerts,
        activity: events.map((e) => ({ at: (e.created_at as Date).toISOString(), action: e.action as string, title: humanAction(e.action as string), workspace: e.tenant_id ? (names.get(e.tenant_id) ?? null) : null, // People inside a customer workspace are not named on the Console Home; platform admins and the system are.
        actor: e.tenant_id ? null : actorName(e.actor_label), level: levelOf(e.action as string) })),
        signups: Array.from({ length: 30 }, (_, i) => {
          const day = isoDay(new Date(Date.parse(today) - (29 - i) * DAY));
          return { day, count: tenants.filter((t) => isoDay(t.created_at) === day).length };
        }),
      };
    });
  }

  async platformAudit(limit = 100) {
    return this.db.platform(async (tx) =>
      (await tx.collection('audit_events').find({ tenant_id: null }, { sort: { chain_seq: -1 }, limit })).map((e) => ({
        id: String(e.id), actorType: e.actor_type, actorLabel: e.actor_label ?? null, action: e.action, resourceType: e.resource_type ?? null, resourceId: e.resource_id ?? null,
        changes: e.changes ?? null, metadata: e.metadata ?? null, ip: e.ip ?? null, createdAt: e.created_at,
      })),
    );
  }

  async requestSupportAccess(tenantId: string, reason: string, durationMinutes: number) {
    const a = requestContext.platformActor();
    return this.db.platform(async (tx) => {
      if (!(await tx.collection('tenants').exists({ id: tenantId }))) throw Errors.notFound('Workspace');
      const g = await tx.collection<{ id: string }>('support_access_grants').insert({ tenant_id: tenantId, platform_admin_id: a.adminId, reason, duration_minutes: durationMinutes });
      await this.audit.record(tx, { tenantId, action: 'support_access.requested', resourceType: 'support_access_grant', resourceId: g.id, metadata: { reason, durationMinutes, by: a.label } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.support_access_requested', resourceType: 'tenant', resourceId: tenantId, metadata: { reason } });
      return { id: g.id, status: 'pending', note: 'A workspace owner or admin must approve this in SampCrew under Settings > Support access.' };
    });
  }

  /** Read-only workspace snapshot, available only during an approved and unexpired support grant. */
  async supportView(tenantId: string) {
    const a = requestContext.platformActor();
    const grant = await this.db.platform((tx) =>
      tx.collection<{ id: string }>('support_access_grants').findOne(
        { tenant_id: tenantId, platform_admin_id: a.adminId, status: 'approved', expires_at: { $gt: new Date() } },
        { sort: { expires_at: -1 } },
      ),
    );
    if (!grant) throw Errors.forbidden('No approved support access for this workspace. Request access and wait for the customer to approve it.');
    // Read through the tenant role so RLS still applies, exactly as for a tenant user.
    return this.db.tenant(
      async (tx) => {
        await this.audit.record(tx, { tenantId, action: 'support_access.viewed', resourceType: 'tenant', resourceId: tenantId, metadata: { grantId: grant.id, by: a.label } });
        const overview = {
          legalEntities: await tx.collection('legal_entities').count({ archived_at: null }),
          locations: await tx.collection('locations').count({ archived_at: null }),
          departments: await tx.collection('departments').count({ archived_at: null }),
          activeMembers: await tx.collection('memberships').count({ status: 'active' }),
        };
        const recentAudit = (await tx.collection('audit_events').find({}, { sort: { chain_seq: -1 }, limit: 25 }))
          .map((e) => ({ action: e.action, actorLabel: e.actor_label ?? null, createdAt: e.created_at }));
        const roleRows = await tx.collection<{ id: string; name: string }>('roles').find({ key: { $in: ['super_workspace', 'hr_workspace', 'employee_workspace'] }, is_system: true }, { projection: { name: 1 } });
        const held = await countBy(tx, 'role_assignments', 'role_id', roleRows.map((r) => r.id));
        const byName = new Map<string, number>();
        for (const r of roleRows) byName.set(r.name, (byName.get(r.name) ?? 0) + (held.get(r.id) ?? 0));
        const roles = [...byName].map(([name, members]) => ({ name, members })).sort((x, y) => y.members - x.members);
        return { grantId: grant.id, overview, roles, recentAudit };
      },
      { tenantId },
    );
  }

  admins() {
    return this.db.platform(async (tx) =>
      (await tx.collection('platform_admins').find({}, { sort: { email: 1 } })).map((a) => ({
        id: a.id, email: a.email, fullName: a.full_name, role: a.role, mfaEnabled: a.two_step_login === true, status: a.status, lastLoginAt: a.last_login_at ?? null,
        mustChangePassword: a.must_change_password === true, locked: !!a.locked_until && (a.locked_until as Date) > new Date(),
      })),
    );
  }

  async createAdmin(input: { email: string; fullName: string; role: string; password: string }) {
    const hash = await hashPassword(input.password);
    return this.db.platform(async (tx) => {
      if (await tx.collection('platform_admins').exists({ email: input.email })) throw Errors.conflict('admin_exists', 'An admin with this email exists');
      await this.requireRole(tx, input.role);
      // The password was chosen by someone else, so the new admin picks their own at first sign-in.
      const r = await tx.collection<{ id: string }>('platform_admins').insert({ email: input.email, full_name: input.fullName, role: input.role, password_hash: hash, must_change_password: true });
      await this.audit.record(tx, { tenantId: null, action: 'platform.admin_created', resourceType: 'platform_admin', resourceId: r.id, changes: { email: input.email, role: input.role } });
      return { id: r.id };
    });
  }

  /** A role an admin can be given: a built-in role or a custom one that is not archived. */
  private async requireRole(tx: PlatformTx, key: string) {
    const row = await tx.collection<{ archived_at: Date | null }>('platform_roles').findOne({ key });
    if (!row || row.archived_at) throw Errors.badRequest('unknown_role', 'Pick one of the Console roles');
  }

  /**
   * Changes another admin's name, role or status. Nobody changes their own role or status (so a Super admin cannot
   * lock themselves out by mistake), and the last active Super admin cannot be demoted or disabled. Disabling signs
   * the admin out everywhere at once.
   */
  async updateAdmin(id: string, input: { fullName?: string; role?: string; status?: 'active' | 'disabled' }) {
    const actor = requestContext.platformActor();
    return this.db.platform(async (tx) => {
      const admins = tx.collection<AdminRecord>('platform_admins');
      const target = await admins.findOne({ id });
      if (!target) throw Errors.notFound('Admin');
      if (id === actor.adminId && ((input.role && input.role !== target.role) || (input.status && input.status !== target.status))) {
        throw Errors.conflict('own_account', 'You cannot change your own role or status. Ask another Super admin.');
      }
      const role = input.role ?? target.role;
      const status = input.status ?? target.status;
      if (input.role && input.role !== target.role) await this.requireRole(tx, input.role);
      if (target.role === 'super_admin' && target.status === 'active' && (role !== 'super_admin' || status !== 'active')) await this.keepOneSuperAdmin(tx, id);
      const changes: Record<string, unknown> = {};
      if (input.fullName !== undefined && input.fullName !== target.full_name) changes.full_name = input.fullName;
      if (role !== target.role) changes.role = role;
      if (status !== target.status) changes.status = status;
      if (!Object.keys(changes).length) return this.adminView(target);
      await admins.updateOne({ id }, { $set: changes });
      // A new role or a disabled account takes effect now, not when the current tokens run out.
      if (changes.role || status === 'disabled') await this.revokeSessions(tx, id);
      const action = changes.status ? (status === 'disabled' ? 'platform.admin_disabled' : 'platform.admin_enabled') : 'platform.admin_updated';
      await this.audit.record(tx, { tenantId: null, action, resourceType: 'platform_admin', resourceId: id, changes: { ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { from: (target as unknown as Record<string, unknown>)[k] ?? null, to: v }])), email: target.email } });
      return this.adminView({ ...target, ...changes } as AdminRecord);
    });
  }

  /**
   * Gives another admin a temporary password (forgotten password): clears a lockout, signs them out everywhere and
   * makes them choose a new password at their next sign-in. Two-step verification stays as it was.
   */
  async resetAdminPassword(id: string, password: string) {
    const actor = requestContext.platformActor();
    if (id === actor.adminId) throw Errors.conflict('own_account', 'Change your own password from your account menu instead.');
    const hash = await hashPassword(password);
    return this.db.platform(async (tx) => {
      const admins = tx.collection<AdminRecord>('platform_admins');
      const target = await admins.findOne({ id });
      if (!target) throw Errors.notFound('Admin');
      await admins.updateOne({ id }, { $set: { password_hash: hash, must_change_password: true, failed_login_count: 0, locked_until: null } });
      await this.revokeSessions(tx, id);
      await this.audit.record(tx, { tenantId: null, action: 'platform.admin_password_reset', resourceType: 'platform_admin', resourceId: id, changes: { email: target.email } });
      return { ok: true };
    });
  }

  /**
   * Removes another admin's two-step verification (lost or replaced phone). They sign in with their password and set
   * it up again before they can do anything in the console.
   */
  async resetAdminMfa(id: string) {
    const actor = requestContext.platformActor();
    if (id === actor.adminId) throw Errors.conflict('own_account', 'Ask another Super admin to reset your two-step verification.');
    return this.db.platform(async (tx) => {
      const admins = tx.collection<AdminRecord>('platform_admins');
      const target = await admins.findOne({ id });
      if (!target) throw Errors.notFound('Admin');
      await admins.updateOne({ id }, { $set: { mfa_enabled: false, two_step_login: false, mfa_secret_enc: null, failed_login_count: 0, locked_until: null } });
      await this.revokeSessions(tx, id);
      await this.audit.record(tx, { tenantId: null, action: 'platform.admin_mfa_reset', resourceType: 'platform_admin', resourceId: id, changes: { email: target.email } });
      return { ok: true };
    });
  }

  /** Clears a sign-in lockout (five wrong passwords or codes) before its 15 minutes are up. */
  async unlockAdmin(id: string) {
    return this.db.platform(async (tx) => {
      const admins = tx.collection<AdminRecord>('platform_admins');
      const target = await admins.findOne({ id });
      if (!target) throw Errors.notFound('Admin');
      await admins.updateOne({ id }, { $set: { failed_login_count: 0, locked_until: null } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.admin_unlocked', resourceType: 'platform_admin', resourceId: id, changes: { email: target.email } });
      return { ok: true };
    });
  }

  /**
   * Refuses a change that would leave no active Super admin. The remaining ones are locked first, so two Super admins
   * demoting each other at the same moment conflict and the second sees the first's change.
   */
  private async keepOneSuperAdmin(tx: PlatformTx, leavingId: string) {
    const admins = tx.collection<AdminRecord>('platform_admins');
    const others = await admins.find({ role: 'super_admin', status: 'active', id: { $ne: leavingId } }, { projection: { id: 1 } });
    for (const o of others) await admins.lock({ id: o.id, role: 'super_admin', status: 'active' });
    const still = await admins.count({ role: 'super_admin', status: 'active', id: { $ne: leavingId } });
    if (!still) throw Errors.conflict('last_super_admin', 'This is the last active Super admin. Make someone else a Super admin first.');
  }

  private async revokeSessions(tx: PlatformTx, adminId: string) {
    await tx.collection('platform_sessions').update({ admin_id: adminId, revoked_at: null }, { $set: { revoked_at: new Date() } });
  }

  private adminView(a: AdminRecord) {
    return { id: a.id, email: a.email, fullName: a.full_name, role: a.role, status: a.status, mfaEnabled: a.two_step_login === true };
  }
}

interface BackupRun {
  started_at: Date; finished_at: Date; status: 'ok' | 'failed'; encrypted: boolean; db_file: string | null; db_bytes: number | null;
  files_file: string | null; files_bytes: number | null; offsite: 'off' | 'copied' | 'failed'; error: string | null; offsite_error: string | null;
}

interface ReplicationView {
  set: string;
  members: Array<{ name: string; state: string; healthy: boolean; lagSeconds: number | null }>;
  oplogHours: number | null;
}

interface PointInTimeView {
  agentOk: boolean;
  agentError: string | null;
  lastBaseBackupAt: string | null;
  lastBaseBackupBytes: number | null;
  restorableUntil: string | null;
  minutesBehind: number | null;
}

function backupRunView(r: BackupRun) {
  return {
    at: r.finished_at.toISOString(),
    status: r.status,
    encrypted: r.encrypted,
    database: r.db_file ? { file: r.db_file, size: prettyBytes(r.db_bytes ?? 0) } : null,
    files: r.files_file ? { file: r.files_file, size: prettyBytes(r.files_bytes ?? 0) } : null,
    offsite: r.offsite,
    error: r.error ?? r.offsite_error ?? null,
  };
}

interface AdminRecord { id: string; email: string; full_name: string; role: string; status: 'active' | 'disabled'; mfa_enabled: boolean; two_step_login?: boolean | null }

const DAY = 86_400_000;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

interface SubRow {
  tenant_id: string; plan_id: string; status: string; seats: number; currency: string; unit_price: string; billing_cycle: string;
  trial_ends_on: string | null; current_period_start: string; current_period_end: string; cancel_at_period_end: boolean;
  feature_overrides: Record<string, boolean | number>; provider: string;
}

/** A decimal string such as "12.5" or "-3.10" as whole cents. */
function toCents(v: string): bigint {
  const neg = v.startsWith('-');
  const [w = '0', f = ''] = v.replace(/^[-+]/, '').split('.');
  const c = BigInt(w) * 100n + BigInt((f + '00').slice(0, 2));
  return neg ? -c : c;
}

function fromCents(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}

/** Size on disk and open connections, worded like the Console expects. Either reading may be refused by a managed host. */
async function databaseStats(tx: PlatformTx): Promise<{ size: string; connections: number }> {
  let size = 'unknown size';
  let connections = 0;
  try {
    const st = (await tx.database.command({ dbStats: 1 })) as { storageSize?: number; indexSize?: number; totalSize?: number };
    size = prettyBytes(st.totalSize ?? (st.storageSize ?? 0) + (st.indexSize ?? 0));
  } catch {
    /* not allowed for this user */
  }
  try {
    const ss = (await tx.database.admin().command({ serverStatus: 1, repl: 0, metrics: 0, locks: 0 })) as { connections?: { current?: number } };
    connections = ss.connections?.current ?? 0;
  } catch {
    /* not allowed for this user */
  }
  return { size, connections };
}

function prettyBytes(n: number): string {
  const units = ['bytes', 'kB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 10_240 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${Math.round(n)} ${units[i]}`;
}

/** An alert as seen: its key and count, so the same alert with a new count shows as new again. */
const alertId = (a: { key: string; count: number | null }) => `${a.key}:${a.count ?? ''}`;
