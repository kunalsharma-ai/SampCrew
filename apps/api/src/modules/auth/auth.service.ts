import { randomUUID } from 'node:crypto';
import { FeatureFlowService } from '../access-sync/feature-flow.service';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DELETE_CONFIRMATION_TTL_MS, SESSION_HOURS, effectiveSections, employeeDefaults, workspaceMenuOf, type LoginResponse, type MeResponse, type SignupRequest, type TokenPair } from '@crew/contracts';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { ConsoleNotifyService } from '../../platform/notify/console-notify.service';
import { mongo } from '@crew/db';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField, hashPassword, randomToken, sha256, verifyPassword } from '../../platform/auth/crypto';
import { idleLimit, isIdle } from '../../platform/auth/idle';
import { generateMfaSecret, mfaUri, verifyTotp } from '../../platform/auth/mfa';
import { TokenService } from '../../platform/auth/token.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { effectivePermissions } from '../../platform/authz/policy';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { EntitlementsService } from '../../platform/entitlements/entitlements.service';
import { OutboxService } from '../../platform/events/outbox.service';
import { AppError, Errors, minutesLeft } from '../../platform/http/errors';
import { activeMembershipsOf } from '../identity/memberships';
import { type SampledgeResult, SampledgeService } from '../identity/sampledge.service';
import { SsoService, type SsoResult } from '../identity/sso.service';
import { displayName } from '../employees/employee-view';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

type Client = 'web' | 'mobile' | 'api';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  password_hash: string | null;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  /** Two-step sign-in the person turned on themselves in Settings > Security (off by default, Kunal 21 December 2026). */
  two_step_login?: boolean | null;
  status: string;
  locked_until: Date | null;
  must_change_password: boolean;
  email_verified_at?: Date | null;
}

/** Refreshing with a token rotated this recently is a race between tabs, not a replay. */
const REUSE_GRACE_MS = 60_000;

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authz: AuthzService,
    private readonly entitlements: EntitlementsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly sso: SsoService,
    private readonly consoleSettings: ConsoleSettingsService,
    private readonly consoleNotify: ConsoleNotifyService,
    private readonly sampledge: SampledgeService,
  ) {}

  // ---------------------------------------------------------------------------
  // Sign up: creates a tenant, its owner and a trial subscription
  // ---------------------------------------------------------------------------
  async signup(input: SignupRequest, client: Client): Promise<TokenPair & { tenantId: string }> {
    const passwordHash = await hashPassword(input.password);
    const result = await this.db.platform(async (tx) => {
      if (await tx.collection('users').exists({ email: input.email })) {
        throw Errors.conflict('account_exists', 'An account with this email already exists. Sign in to create another workspace.');
      }
      try {
        // Plan and trial length for self sign-up are Console > Settings > Workspace defaults.
        const defaults = (await this.consoleSettings.read(tx)).workspaceDefaults;
        const planKey = defaults.defaultPlan ?? 'professional';
        const t = await mongo.provisionTenantMongo(tx, {
          name: input.companyName,
          slug: input.slug,
          countryCode: input.countryCode,
          currency: input.currency,
          timezone: input.timezone,
          registrationIp: requestContext.get()?.ip ?? null,
          owner: { email: input.email, fullName: input.fullName, passwordHash },
          plan: { key: planKey, seats: 10, billingCycle: 'monthly', trialDays: defaults.trialDays },
        });
        await this.audit.record(tx, { tenantId: t.tenantId, action: 'tenant.created', resourceType: 'tenant', resourceId: t.tenantId, metadata: { via: 'self_signup', plan: planKey, trialDays: defaults.trialDays } });
        await this.consoleNotify.emit(tx, { category: 'clients', kind: 'company.created', title: `New company signed up: ${input.companyName}`, body: `Self sign-up, ${defaults.trialDays}-day trial of ${planKey}`, href: '/clients/:company', tenantId: t.tenantId, entityType: 'tenant', entityId: t.tenantId });
        await this.outbox.publish(tx, t.tenantId, 'tenant.created', { tenantId: t.tenantId, ownerUserId: t.ownerUserId });
        const pair = await this.issueSession(tx, { userId: t.ownerUserId, tenantId: t.tenantId, membershipId: t.ownerMembershipId, mfa: false, client });
        return { ...pair, tenantId: t.tenantId };
      } catch (e) {
        if (e instanceof mongo.SlugTakenError) throw Errors.conflict('slug_taken', e.message);
        throw e;
      }
    });
    return result;
  }

  // ---------------------------------------------------------------------------
  // Login: password -> (MFA) -> (tenant picker) -> session
  // ---------------------------------------------------------------------------
  async login(email: string, password: string, tenantSlug: string | undefined, client: Client, remember = true): Promise<LoginResponse> {
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ email }));
    if (user?.locked_until && user.locked_until > new Date()) throw Errors.lockedOut(user.locked_until);
    const ok = await verifyPassword(user?.password_hash ?? null, password);
    if (!user || !ok || user.status !== 'active') {
      const lockedUntil = user ? await this.recordFailedLogin(user.id) : null;
      throw Errors.unauthorized(lockedUntil ? `Email or password is incorrect. After too many wrong attempts sign-in is locked: try again after ${minutesLeft(lockedUntil)}.` : 'Email or password is incorrect');
    }
    await this.db.platform((tx) => tx.collection('users').updateOne({ id: user.id }, { $set: { failed_login_count: 0, locked_until: null } }));

    // Email and password are the whole sign-in unless the person turned on two-step sign-in in Settings > Security
    // (Kunal, 21 December 2026: never required at the start, an option to add later). Old enrolments from before
    // 30 November 2026 (mfa_enabled without two_step_login) are not asked for.
    if (user.two_step_login === true && user.mfa_secret_enc) {
      return { status: 'mfa_required', mfaToken: await this.tokens.signStep({ sub: user.id, purpose: 'mfa', tenantSlug, mfa: false, client, remember }) };
    }
    return this.afterPrimaryAuth(user.id, tenantSlug, true, client, remember);
  }

  async verifyMfa(mfaToken: string, code: string): Promise<LoginResponse> {
    const step = await this.tokens.verifyStep(mfaToken, 'mfa').catch(() => {
      throw Errors.unauthorized('The verification step expired. Sign in again.');
    });
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: step.sub }));
    if (!user?.mfa_secret_enc || user.two_step_login !== true) throw Errors.unauthorized();
    if (user.locked_until && user.locked_until > new Date()) throw Errors.lockedOut(user.locked_until);
    if (!verifyTotp(decryptField(user.mfa_secret_enc, this.config.fieldKeys), code)) {
      await this.recordFailedLogin(user.id);
      throw Errors.unauthorized('That code is not valid. Check your authenticator app and try again.');
    }
    return this.afterPrimaryAuth(user.id, step.tenantSlug, true, (step.client as Client) ?? 'web', step.remember, step.via);
  }

  async selectTenant(selectToken: string, tenantId: string): Promise<LoginResponse> {
    const step = await this.tokens.verifyStep(selectToken, 'select_tenant').catch(() => {
      throw Errors.unauthorized('The sign-in step expired. Sign in again.');
    });
    const memberships = await this.activeMemberships(step.sub);
    const m = memberships.find((x) => x.tenant_id === tenantId);
    if (!m) throw Errors.forbidden('You are not a member of that workspace');
    const pair = await this.db.platform((tx) => this.issueSession(tx, { userId: step.sub, tenantId, membershipId: m.membership_id, mfa: step.mfa ?? false, client: (step.client as Client) ?? 'web', remember: step.remember, via: step.via }));
    return { status: 'ok', ...pair };
  }

  /** The workspaces a sign-in step may choose from, for a page that only holds its token. */
  async workspaces(selectToken: string) {
    const step = await this.tokens.verifyStep(selectToken, 'select_tenant').catch(() => {
      throw Errors.unauthorized('The sign-in step expired. Sign in again.');
    });
    const out: { id: string; name: string; slug: string }[] = [];
    await this.db.platform(async (tx) => {
      for (const m of await activeMembershipsOf(tx, step.sub)) if (!(await this.sso.passwordBlocked(tx, m.tenant_id, m.membership_id))) out.push({ id: m.tenant_id, name: m.name, slug: m.slug });
    });
    return { tenants: out };
  }

  // ---------------------------------------------------------------------------
  // Sampledge account (modules/identity/sampledge.service.ts decides who it is; the sign-in goes on here as always)
  // ---------------------------------------------------------------------------
  async sampledgeCallback(code: string, state: string, binding: string) {
    return this.sampledgeResult(await this.sampledge.callback(code, state, binding));
  }

  /** The one time someone proves with their SampCrew password that the account with this email is theirs. */
  async sampledgePassword(linkToken: string, password: string, binding: string) {
    const waiting = await this.sampledge.waiting(linkToken, binding);
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: waiting.userId }));
    if (user?.locked_until && user.locked_until > new Date()) throw Errors.lockedOut(user.locked_until);
    if (!user || !(await verifyPassword(user.password_hash, password))) {
      const lockedUntil = user ? await this.recordFailedLogin(user.id) : null;
      throw Errors.badRequest('wrong_password', lockedUntil ? `That password is not correct. After too many wrong attempts sign-in is locked: try again after ${minutesLeft(lockedUntil)}.` : 'That password is not correct');
    }
    await this.db.platform((tx) => tx.collection('users').updateOne({ id: user.id }, { $set: { failed_login_count: 0, locked_until: null } }));
    return this.sampledgeResult(await this.sampledge.confirm(linkToken));
  }

  private async sampledgeResult(r: SampledgeResult) {
    if (r.kind === 'none') return { status: 'no_access' as const, registerUrl: r.registerUrl };
    if (r.kind === 'linked') return { status: 'linked' as const, returnTo: r.returnTo };
    if (r.kind === 'password') return { status: 'password_needed' as const, linkToken: r.linkToken, email: r.email, returnTo: r.returnTo };
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: r.userId }));
    const step = user?.two_step_login === true && user.mfa_secret_enc
      ? { status: 'mfa_required' as const, mfaToken: await this.tokens.signStep({ sub: r.userId, purpose: 'mfa', tenantSlug: r.joined?.slug, mfa: false, client: 'web', via: r.loginId }) }
      : await this.afterPrimaryAuth(r.userId, r.joined?.slug, true, 'web', true, r.loginId);
    return { ...step, returnTo: r.returnTo };
  }

  sampledgeAccount() {
    return this.sampledge.mine(requestContext.tenantActor().userId);
  }

  /** Connects another Sampledge account from the profile. The password is asked for, as an open browser is no proof. */
  async sampledgeConnect(password: string | undefined) {
    const actor = requestContext.tenantActor();
    if (actor.apiKey) throw Errors.forbidden('API keys cannot connect an account');
    if ((await this.sampledge.mine(actor.userId)).hasPassword) await this.checkOwnPassword(password ?? '', { what: 'connection', failedAction: 'auth.sampledge_link_failed', nothing: 'Nothing was connected.' });
    return this.sampledge.start({}, { userId: actor.userId, sessionId: actor.sessionId });
  }

  async sampledgeDisconnect(password: string) {
    await this.checkOwnPassword(password, { what: 'disconnection', failedAction: 'auth.sampledge_unlink_failed', nothing: 'The Sampledge account is still connected.' });
    await this.sampledge.unlink(requestContext.tenantActor().userId);
  }

  /**
   * A login HR created with a temporary password: the person chooses their own password before any session is
   * issued. The step token carries what was already proven (password, and MFA if it was asked for).
   */
  async setInitialPassword(changeToken: string, newPassword: string): Promise<LoginResponse> {
    const step = await this.tokens.verifyStep(changeToken, 'password_change').catch(() => {
      throw Errors.unauthorized('The sign-in step expired. Sign in again with your temporary password.');
    });
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: step.sub }));
    if (!user || user.status !== 'active' || !user.must_change_password) throw Errors.unauthorized('Sign in again.');
    if (await verifyPassword(user.password_hash, newPassword)) throw Errors.badRequest('same_password', 'Choose a password different from the temporary one');
    const hash = await hashPassword(newPassword);
    await this.db.platform(async (tx) => {
      await tx.collection('users').updateOne({ id: user.id }, { $set: { password_hash: hash, must_change_password: false, email_verified_at: user.email_verified_at ?? new Date() } });
      await this.audit.record(tx, { tenantId: null, action: 'auth.initial_password_set', resourceType: 'user', resourceId: user.id });
    });
    return this.afterPrimaryAuth(user.id, step.tenantSlug, step.mfa ?? false, (step.client as Client) ?? 'web', step.remember);
  }

  private async afterPrimaryAuth(userId: string, tenantSlug: string | undefined, mfa: boolean, client: Client, remember = true, via?: string): Promise<LoginResponse> {
    const pending = await this.db.platform((tx) => tx.collection('users').findOne({ id: userId }, { projection: { must_change_password: 1 } }));
    // Someone who came with a Sampledge account used no password, so a temporary one waits until it is used.
    if (pending?.must_change_password && !via) {
      return { status: 'password_change_required', changeToken: await this.tokens.signStep({ sub: userId, purpose: 'password_change', tenantSlug, mfa, client, remember }) };
    }
    const all = await this.activeMemberships(userId);
    if (!all.length) throw Errors.forbidden('Your account is not active in any workspace');
    // Workspaces that require single sign-on take members (other than owners) through their identity provider instead.
    const blocked = new Set<string>();
    await this.db.platform(async (tx) => {
      for (const m of all) if (await this.sso.passwordBlocked(tx, m.tenant_id, m.membership_id)) blocked.add(m.tenant_id);
    });
    const memberships = all.filter((m) => !blocked.has(m.tenant_id));
    if (!memberships.length || (tenantSlug && all.some((m) => m.slug === tenantSlug && blocked.has(m.tenant_id)))) {
      throw new AppError(HttpStatus.FORBIDDEN, 'sso_required', 'Your organisation signs in with single sign-on. Use "Sign in with single sign-on" and your work email.');
    }
    let chosen = tenantSlug ? memberships.find((m) => m.slug === tenantSlug) : memberships.length === 1 ? memberships[0] : undefined;
    if (tenantSlug && !chosen) throw Errors.forbidden('You are not a member of that workspace');
    if (!chosen) {
      return {
        status: 'select_tenant',
        tenants: memberships.map((m) => ({ id: m.tenant_id, name: m.name, slug: m.slug })),
        selectToken: await this.tokens.signStep({ sub: userId, purpose: 'select_tenant', mfa, client, remember, via }),
      };
    }
    const pair = await this.db.platform((tx) => this.issueSession(tx, { userId, tenantId: chosen!.tenant_id, membershipId: chosen!.membership_id, mfa, client, remember, via }));
    return { status: 'ok', ...pair };
  }

  private activeMemberships(userId: string) {
    return this.db.platform((tx) => activeMembershipsOf(tx, userId));
  }

  /** Counts a wrong password or code; returns when the lock ends if this attempt locked the account. */
  private async recordFailedLogin(userId: string): Promise<Date | null> {
    return this.db.platform(async (tx) => {
      const users = tx.collection('users');
      const u = await users.findOne({ id: userId }, { projection: { failed_login_count: 1 } });
      const count = ((u?.failed_login_count as number) ?? 0) + 1;
      const lockedUntil = count >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await users.updateOne({ id: userId }, { $set: { failed_login_count: count, ...(lockedUntil ? { locked_until: lockedUntil } : {}) } });
      await this.audit.record(tx, { tenantId: null, action: 'auth.login_failed', resourceType: 'user', resourceId: userId });
      return lockedUntil;
    });
  }

  /** Finishes an OpenID Connect sign-in: a session for a member, a hand-off for the mobile app, or an owner's test result. */
  async ssoCallback(code: string, state: string) {
    return this.ssoResult(await this.sso.callback(code, state));
  }

  /** Finishes a SAML sign-in from the identity provider's HTTP-POST response. */
  async ssoSamlCallback(samlResponse: string, relayState: string) {
    return this.ssoResult(await this.sso.samlCallback(samlResponse, relayState));
  }

  /** The mobile app collects its session with the one-time code and the verifier behind the challenge it started with. */
  async ssoExchange(code: string, verifier: string): Promise<LoginResponse> {
    const h = await this.sso.exchange(code, verifier);
    return this.ssoSession({ ...h, client: 'mobile' });
  }

  private async ssoResult(r: SsoResult): Promise<LoginResponse | { status: 'sso_test_passed'; email: string } | { status: 'mobile_handoff'; redirectTo: string }> {
    if (r.kind === 'test') return { status: 'sso_test_passed', email: r.email };
    if (r.kind === 'handoff') return { status: 'mobile_handoff', redirectTo: r.redirectTo };
    return this.ssoSession(r);
  }

  private async ssoSession(r: { userId: string; tenantId: string; membershipId: string; mfa: boolean; client: Client }): Promise<LoginResponse> {
    const pair = await this.db.platform(async (tx) => {
      const p = await this.issueSession(tx, { userId: r.userId, tenantId: r.tenantId, membershipId: r.membershipId, mfa: r.mfa, client: r.client });
      await this.audit.record(tx, { tenantId: r.tenantId, action: 'auth.sso_login', resourceType: 'membership', resourceId: r.membershipId, metadata: { mfaAtProvider: r.mfa, client: r.client } });
      return p;
    });
    return { status: 'ok', ...pair };
  }

  /** Creates a session row (refresh token stored as a hash) and returns a signed access token. */
  private async issueSession(
    tx: PlatformTx,
    s: { userId: string; tenantId: string; membershipId: string; mfa: boolean; client: Client; familyId?: string; lastActiveAt?: Date | null; remember?: boolean; familyExpiresAt?: Date | null; /** A finished Sampledge sign-in, or the session this one continues. */ via?: string; continues?: string },
  ): Promise<TokenPair> {
    await this.sampledge.assertNotSuspended(tx, s.userId);
    // SAMPLEDGE can switch the Web Portal or the mobile app off for a workspace (Console > Features & permissions > Apps).
    if (s.client === 'web' || s.client === 'mobile') {
      const apps = await tx.collection('tenant_access_controls').findOne({ tenant_id: s.tenantId });
      if (apps && !(s.client === 'web' ? apps.web_portal_enabled : apps.mobile_app_enabled)) throw Errors.appSwitchedOff(s.client);
    }
    const refreshToken = randomToken(32);
    const ctx = requestContext.get();
    // The authenticator is retired (Kunal, 30 November 2026): every session counts as fully verified.
    const mfa = true;
    const remember = s.remember !== false;
    // Web Portal: one day from sign-in, kept across refreshes (the family's end never moves). The phone app keeps
    // its longer sign-in.
    const familyExpiresAt = s.client === 'web' ? s.familyExpiresAt ?? new Date(Date.now() + SESSION_HOURS * 3_600_000) : new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const session = await tx.collection('sessions').insert({
      user_id: s.userId,
      tenant_id: s.tenantId,
      refresh_token_hash: sha256(refreshToken),
      family_id: s.familyId ?? randomUUID(),
      mfa_verified: mfa,
      client: s.client,
      remember,
      family_expires_at: familyExpiresAt,
      ip: ctx?.ip ?? null,
      user_agent: ctx?.userAgent?.slice(0, 400) ?? null,
      expires_at: familyExpiresAt,
      // When the person last used SampCrew (issue #89): a refreshed token keeps the time, so a page that only polls in
      // the background never resets the automatic sign-out clock.
      last_active_at: s.lastActiveAt ?? new Date(),
    });
    if (s.via || s.continues) await this.sampledge.began(tx, { familyId: session.family_id, userId: s.userId, expiresAt: familyExpiresAt }, { loginId: s.via, sessionId: s.continues });
    if (!s.familyId) {
      await tx.collection('users').updateOne({ id: s.userId }, { $set: { last_login_at: new Date() } });
      await tx.collection('memberships').updateOne({ id: s.membershipId, joined_at: null }, { $set: { joined_at: new Date() } });
      await this.audit.record(tx, { tenantId: s.tenantId, action: 'auth.login', resourceType: 'session', resourceId: session!.id, metadata: { client: s.client, remember, ...(s.via ? { via: 'sampledge' } : {}) } });
    }
    const accessToken = await this.tokens.signAccess({ sub: s.userId, tid: s.tenantId, mid: s.membershipId, sid: session!.id, mfa });
    return { accessToken, refreshToken, expiresIn: this.tokens.accessTtl, sessionExpiresAt: familyExpiresAt.toISOString(), remember };
  }

  /**
   * Rotates the refresh token. Presenting an already-rotated token means it was stolen or replayed, so the
   * whole session family is revoked.
   */
  async refresh(refreshToken: string): Promise<TokenPair> {
    return this.db.platform(async (tx) => {
      const s = await tx
        .collection<{ id: string; user_id: string; tenant_id: string; family_id: string; mfa_verified: boolean; client: Client; expires_at: Date; rotated_at: Date | null; revoked_at: Date | null }>('sessions')
        .findOne({ refresh_token_hash: sha256(refreshToken) });
      if (!s) throw Errors.unauthorized();
      if (s.rotated_at) {
        // Two tabs (or a page and its prefetches in another server process) refreshing with the same token a moment
        // apart is not theft: within a short grace the second one gets its own fresh token in the same session.
        if (Date.now() - new Date(s.rotated_at).getTime() < REUSE_GRACE_MS) {
          const family = await tx.collection('sessions').findOne({ family_id: s.family_id, revoked_at: null }, { projection: { id: 1 } });
          const famEnd = (s as { family_expires_at?: Date | null }).family_expires_at ?? s.expires_at;
          if (family && famEnd > new Date()) {
            const mm = (await activeMembershipsOf(tx, s.user_id)).find((x) => x.tenant_id === s.tenant_id && x.user_active);
            if (mm) return this.issueSession(tx, { userId: s.user_id, tenantId: s.tenant_id, membershipId: mm.membership_id, mfa: true, client: s.client, familyId: s.family_id, lastActiveAt: (s as { last_active_at?: Date | null }).last_active_at ?? null, remember: (s as { remember?: boolean }).remember, familyExpiresAt: famEnd });
          }
        }
        // The phone app (Remember me) sent this token, the server rotated it, and the answer never reached the phone
        // (the app was closed or lost signal mid-request). The phone still holds this token and its successor was never
        // used: that is a lost reply, not theft, so the successor is replaced instead of signing the person out
        // (Kunal, 4 December 2026: the app kept asking for the password).
        const lost = await this.lostMobileReply(tx, s);
        if (lost) return lost;
        await tx.collection('sessions').update({ family_id: s.family_id, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'refresh_token_reuse' } });
        await this.audit.record(tx, { tenantId: s.tenant_id, action: 'auth.refresh_reuse_detected', resourceType: 'session', resourceId: s.id });
        // Commit the revocation, then reject.
        return null;
      }
      if (s.revoked_at || s.expires_at < new Date()) throw Errors.unauthorized('Your session has ended. Sign in again.');
      const m = (await activeMembershipsOf(tx, s.user_id)).find((x) => x.tenant_id === s.tenant_id && x.user_active);
      if (!m) throw Errors.unauthorized('Your access to this workspace has changed. Sign in again.');
      // Marking it rotated in this transaction means a second refresh with the same token conflicts and is retried,
      // then sees rotated_at and is treated as reuse (the row lock did this in PostgreSQL).
      await tx.collection('sessions').updateOne({ id: s.id }, { $set: { rotated_at: new Date(), revoked_at: new Date(), revoked_reason: 'rotated' } });
      const remember = (s as { remember?: boolean }).remember !== false;
      // "Remember me" sessions are never signed out for being idle within their day (Kunal, 30 November 2026).
      const idle = remember ? null : await idleLimit(tx, s.tenant_id, s.client);
      const lastActive = (s as { last_active_at?: Date | null }).last_active_at ?? null;
      if (idle && isIdle(lastActive, idle)) {
        await tx.collection('sessions').update({ family_id: s.family_id, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'idle_timeout' } });
        await this.audit.record(tx, { tenantId: s.tenant_id, action: 'auth.idle_timeout', resourceType: 'session', resourceId: s.id, metadata: { idleMinutes: idle } });
        return 'idle' as const;
      }
      return this.issueSession(tx, { userId: s.user_id, tenantId: s.tenant_id, membershipId: m.membership_id, mfa: true, client: s.client, familyId: s.family_id, lastActiveAt: lastActive, remember, familyExpiresAt: (s as { family_expires_at?: Date | null }).family_expires_at ?? s.expires_at });
    }).then((r) => {
      if (r === 'idle') throw Errors.sessionIdle();
      if (!r) throw Errors.unauthorized('This session was revoked for your security. Sign in again.');
      return r;
    });
  }

  /**
   * A rotated phone-app refresh token presented again, whose direct successor is the family's only live session and
   * was never refreshed: the phone never got the successor. Replaces it with a fresh session in the same family (same
   * sign-in end). Only for "Remember me" phone sessions, within the family's lifetime.
   */
  private async lostMobileReply(tx: PlatformTx, s: { id: string; user_id: string; tenant_id: string; family_id: string; client: Client; rotated_at: Date | null }): Promise<TokenPair | null> {
    if (s.client !== 'mobile' || !s.rotated_at || (s as { remember?: boolean }).remember === false) return null;
    const live = await tx.collection('sessions').find({ family_id: s.family_id, revoked_at: null }, { limit: 2 });
    if (live.length !== 1) return null;
    const head = live[0]!;
    const famEnd = ((head.family_expires_at as Date | null | undefined) ?? (head.expires_at as Date)) as Date;
    if (!(famEnd > new Date()) || head.rotated_at) return null;
    // The successor was issued in the same refresh that rotated this token (a few seconds apart at most).
    if (Math.abs(new Date(head.created_at as Date).getTime() - new Date(s.rotated_at).getTime()) > 10_000) return null;
    const m = (await activeMembershipsOf(tx, s.user_id)).find((x) => x.tenant_id === s.tenant_id && x.user_active);
    if (!m) return null;
    await tx.collection('sessions').updateOne({ id: head.id }, { $set: { revoked_at: new Date(), revoked_reason: 'lost_reply' } });
    await this.audit.record(tx, { tenantId: s.tenant_id, action: 'auth.refresh_lost_reply', resourceType: 'session', resourceId: s.id, metadata: { client: s.client } });
    return this.issueSession(tx, { userId: s.user_id, tenantId: s.tenant_id, membershipId: m.membership_id, mfa: true, client: s.client, familyId: s.family_id, lastActiveAt: (head.last_active_at as Date | null | undefined) ?? null, remember: true, familyExpiresAt: famEnd });
  }

  /** The person used SampCrew (clicked, typed, opened a page): resets their automatic sign-out clock (issue #89). */
  async activity(): Promise<void> {
    const actor = requestContext.tenantActor();
    await this.db.platform(async (tx) => {
      const current = await tx.collection('sessions').findOne({ id: actor.sessionId }, { projection: { family_id: 1 } });
      if (current) await tx.collection('sessions').update({ family_id: current.family_id, revoked_at: null }, { $set: { last_active_at: new Date() } });
    });
  }

  async logout(): Promise<void> {
    const actor = requestContext.tenantActor();
    await this.db.platform(async (tx) => {
      const current = await tx.collection('sessions').findOne({ id: actor.sessionId }, { projection: { family_id: 1 } });
      if (current) await tx.collection('sessions').update({ family_id: current.family_id, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'logout' } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.logout', resourceType: 'session', resourceId: actor.sessionId });
      // SampConnect ends the sessions SampCrew opened for this person (apps/api/src/modules/sam-connect).
      await this.outbox.publish(tx, actor.tenantId, 'auth.logged_out', { userId: actor.userId, membershipId: actor.membershipId });
    });
  }

  async switchTenant(tenantId: string): Promise<TokenPair> {
    const actor = requestContext.tenantActor();
    const memberships = await this.activeMemberships(actor.userId);
    const target = memberships.find((m) => m.tenant_id === tenantId);
    if (!target) throw Errors.forbidden('You are not a member of that workspace');
    return this.db.platform((tx) => this.issueSession(tx, { userId: actor.userId, tenantId, membershipId: target.membership_id, mfa: actor.mfa, client: 'web', continues: actor.sessionId }));
  }

  // ---------------------------------------------------------------------------
  // Current user
  // ---------------------------------------------------------------------------
  async me(): Promise<MeResponse> {
    const actor = requestContext.tenantActor();
    const data = await this.db.tenant(async (tx) => {
      const user = await (await tx.users()).findOne({ id: actor.userId });
      const tenant = await tx.collection('tenants').findOne({});
      const membership = await tx.collection('memberships').findOne({ id: actor.membershipId });
      const roleIds = (await tx.collection('role_assignments').find({ membership_id: actor.membershipId })).map((a) => a.role_id);
      const roles = (await tx.collection('roles').find({ id: { $in: roleIds }, key: { $in: ['super_workspace', 'hr_workspace', 'employee_workspace'] }, is_system: true }, { sort: { name: 1 } })).map((r) => ({ key: r.key as string, name: r.name as string }));
      const subject = await this.authz.subject(tx);
      const ent = await this.entitlements.current(tx);
      const controls = await tx.collection('tenant_access_controls').findOne({});
      const workMode = await tx.collection('work_mode_settings').findOne({}, { projection: { location_tracking: 1 } });
      const employee = await tx.collection('employees').findOne({ membership_id: actor.membershipId }, { projection: { _id: 1, photo_updated_at: 1, hr_workspace_id: 1, first_name: 1, last_name: 1, preferred_name: 1 } });
      // Levels: HR Workspaces this person runs (a limited grant names them), and whether they run the company.
      const hrIds = [...new Set(subject.grants.flatMap((g) => g.constraints.hrWorkspaceIds ?? []))];
      const spaces = await tx.collection('hr_workspaces').find({ id: { $in: [...hrIds, ...(employee?.hr_workspace_id ? [employee.hr_workspace_id] : [])] }, status: { $ne: 'archived' } }, { projection: { name: 1, status: 1 }, sort: { name: 1 } });
      // The access level: Super Workspace, HR Workspace for the whole company, or HR Workspace for named HR Workspaces.
      const isSuper = subject.grants.some((g) => g.roleKey === 'super_workspace');
      const companyHr = !isSuper && subject.grants.some((g) => g.roleKey === 'hr_workspace' && !g.constraints.hrWorkspaceIds?.length);
      const own = employee?.hr_workspace_id ? spaces.find((w) => w.id === employee.hr_workspace_id) : undefined;
      const levels = {
        super: isSuper,
        hrWorkspaces: spaces.filter((w) => hrIds.includes(w.id as string)).map((w) => ({ id: w.id as string, name: w.name as string, status: w.status as string })),
        companyHr,
        employee: Boolean(employee),
        ownHrWorkspace: own ? { id: own.id as string, name: own.name as string } : null,
        leadsTeam: await tx.collection('memberships').exists({ manager_membership_id: actor.membershipId, status: 'active' }),
      };
      // Candidate CRM: Super Workspace always; an HR Workspace while Super Workspace has switched it on for it.
      const crmGrants = subject.grants.filter((g) => g.permission === 'candidates:read' && ['super_workspace', 'hr_workspace'].includes(g.roleKey ?? ''));
      let candidateCrm = crmGrants.some((g) => g.roleKey === 'super_workspace');
      if (!candidateCrm && crmGrants.length) {
        const keys = [...new Set(crmGrants.flatMap((g) => (g.constraints.hrWorkspaceIds?.length ? g.constraints.hrWorkspaceIds : ['central'])))];
        const live = new Set(await tx.collection('hr_workspaces').distinct<string>('id', { id: { $in: keys }, status: 'active' }));
        candidateCrm = (await tx.collection('candidate_crm_access').find({ key: { $in: keys }, enabled: true }, { projection: { key: 1 } })).some((r) => r.key === 'central' || live.has(r.key));
      }
      // Website Enquiries (Career Enquiry): on for HR Workspaces by default, with its own switch per HR Workspace
      // (Settings > Career Integration); off only where Super Workspace switched it off.
      let careerEnquiry = crmGrants.some((g) => g.roleKey === 'super_workspace');
      if (!careerEnquiry && crmGrants.length) {
        const keys = [...new Set(crmGrants.flatMap((g) => (g.constraints.hrWorkspaceIds?.length ? g.constraints.hrWorkspaceIds : ['central'])))];
        const live = new Set(await tx.collection('hr_workspaces').distinct<string>('id', { id: { $in: keys }, status: 'active' }));
        const off = new Set((await tx.collection('career_access').find({ key: { $in: keys }, enabled: false }, { projection: { key: 1 } })).map((r) => r.key as string));
        careerEnquiry = keys.some((k) => (k === 'central' || live.has(k)) && !off.has(k));
      }
      // Employee Workspace sections (30 November 2026): the predefined set plus what the Super Workspace added for this
      // person, minus what it removed. An Employee Workspace's menu, and an HR Workspace person's My Day, show these.
      const company = await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { employee_default_sections: 1, employee_menu_extra: 1, employee_menu_hidden: 1, hr_menu_off: 1 } });
      const mine = await tx.collection('member_module_assignments').findOne({ membership_id: actor.membershipId }, { projection: { added_sections: 1, removed_sections: 1 } });
      const sections = effectiveSections(employeeDefaults(company?.employee_default_sections as string[] | null | undefined), (mine?.added_sections ?? []) as string[], (mine?.removed_sections ?? []) as string[]);
      // Menu management (issue #102): the tabs the Super Workspace opened to Employee Workspaces or closed to HR Workspaces.
      const menu = workspaceMenuOf(company);
      const labels = await FeatureFlowService.labelsIn(tx);
      return { labels, user, tenant, membership, roles, subject, ent, employee, levels, candidateCrm, careerEnquiry, sections, menu, locationTracking: ((workMode?.location_tracking as string | undefined) ?? 'punch') as 'off' | 'punch' | 'real_time', disabledPermissions: (controls?.disabled_permissions as string[]) ?? [] };
    });
    // Workspace switcher: only this user's own active workspaces.
    const { tenants, located } = await this.db.platform(async (tx) => {
      const tenants = (await activeMembershipsOf(tx, actor.userId)).map((m) => ({ id: m.tenant_id, name: m.name, slug: m.slug }));
      // Whether this sign-in already has its location (or a refusal) recorded, so the browser asks only once (issue #86).
      const current = await tx.collection('sessions').findOne({ id: actor.sessionId }, { projection: { family_id: 1 } });
      const located = !current || (await tx.collection('sessions').exists({ family_id: current.family_id, located_at: { $ne: null } }));
      return { tenants, located };
    });
    return {
      // Someone with an employee record is greeted by that record's name, so a name HR corrects on the profile shows on
      // Home, in the top bar and on the phone at once (the login keeps the name it was created with).
      user: { id: data.user!.id, email: data.user!.email, fullName: (data.employee?.first_name ? displayName(data.employee as never) : '') || data.user!.full_name, mfaEnabled: data.user!.two_step_login === true },
      tenant: { id: data.tenant!.id, name: data.tenant!.name, slug: data.tenant!.slug, isDemo: data.tenant!.is_demo, status: data.tenant!.status, timezone: data.tenant!.timezone, currency: data.tenant!.currency, locale: data.tenant!.locale, setupCompletedAt: data.tenant!.setup_completed_at?.toISOString() ?? null, locationTracking: data.locationTracking },
      membership: { id: data.membership!.id, status: data.membership!.status, roles: data.roles },
      permissions: effectivePermissions(data.subject),
      features: [...data.ent.features].sort(),
      featureBlocks: data.ent.blocked,
      disabledPermissions: data.disabledPermissions,
      limits: data.ent.limits,
      subscription: data.ent.planKey ? { plan: data.ent.planKey, status: data.ent.status!, trialEndsOn: data.ent.trialEndsOn, locked: data.ent.locked } : null,
      session: { mfa: actor.mfa, locationPending: data.locationTracking !== 'off' && !located, idleMinutes: (data.tenant!.session_idle_minutes as number | null | undefined) || null },
      client: actor.client ?? 'web',
      tenants,
      employee: data.employee ? { id: data.employee.id, photoUpdatedAt: data.employee.photo_updated_at?.toISOString() ?? null, firstName: data.employee.first_name as string, lastName: (data.employee.last_name as string | null | undefined) ?? null } : null,
      levels: data.levels,
      candidateCrm: data.candidateCrm,
      careerEnquiry: data.careerEnquiry,
      sections: data.sections,
      menu: data.menu,
      labels: data.labels,
      deleteAreas: [...(data.subject.deleteAreas ?? [])].sort(),
    };
  }

  async sessions() {
    const actor = requestContext.tenantActor();
    const now = new Date();
    const rows = await this.db.platform((tx) =>
      tx.collection('sessions').find({ user_id: actor.userId, tenant_id: actor.tenantId, revoked_at: null, expires_at: { $gt: now } }, { sort: { created_at: -1 } }),
    );
    return rows.map((r) => ({ id: r.id, client: r.client, ip: r.ip ?? null, userAgent: r.user_agent ?? null, createdAt: r.created_at, expiresAt: r.expires_at, current: r.id === actor.sessionId }));
  }

  /**
   * Recent sign-ins in this workspace, newest first. Each sign-in is one session family (a refresh replaces the row
   * but not the sign-in), so the time is when the person signed in and the status is that of its latest row. Never
   * includes tokens.
   */
  async signIns() {
    const actor = requestContext.tenantActor();
    const now = new Date();
    const rows = await this.db.platform((tx) =>
      tx.collection('sessions').find(
        { user_id: actor.userId, tenant_id: actor.tenantId },
        { sort: { created_at: -1 }, limit: 400, projection: { id: 1, family_id: 1, client: 1, ip: 1, user_agent: 1, created_at: 1, expires_at: 1, revoked_at: 1, revoked_reason: 1 } },
      ),
    );
    const currentFamily = (rows.find((r) => r.id === actor.sessionId)?.family_id as string | undefined) ?? actor.sessionId;
    const families = new Map<string, Record<string, unknown>[]>();
    for (const r of rows) {
      const key = (r.family_id as string | undefined) ?? (r.id as string);
      families.set(key, [...(families.get(key) ?? []), r]);
    }
    const list = [...families.entries()].slice(0, 20).map(([family, group]) => {
      const latest = group[0]!;
      const first = group[group.length - 1]!;
      const ended = latest.revoked_at && latest.revoked_reason !== 'rotated' ? (latest.revoked_at as Date) : null;
      return {
        id: family,
        client: latest.client as string,
        ip: (first.ip as string | null) ?? null,
        userAgent: (first.user_agent as string | null) ?? null,
        at: first.created_at as Date,
        current: family === currentFamily,
        status: latest.revoked_at ? 'signed_out' : (latest.expires_at as Date) <= now ? 'expired' : 'active',
        endedAt: ended,
      };
    });
    const current = list.find((r) => r.current) ?? null;
    // The previous sign-in: the latest one other than this one.
    return { current, previous: list.find((r) => !r.current) ?? null, signIns: list };
  }

  async signOutOthers() {
    const actor = requestContext.tenantActor();
    return this.db.platform(async (tx) => {
      const n = await tx.collection('sessions').update(
        { user_id: actor.userId, tenant_id: actor.tenantId, revoked_at: null, id: { $ne: actor.sessionId } },
        { $set: { revoked_at: new Date(), revoked_reason: 'user_signed_out_others' } },
      );
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.other_sessions_revoked', resourceType: 'user', resourceId: actor.userId, metadata: { count: n } });
      return { signedOut: n };
    });
  }

  async revokeSession(sessionId: string) {
    const actor = requestContext.tenantActor();
    await this.db.platform(async (tx) => {
      const n = await tx.collection('sessions').updateOne({ id: sessionId, user_id: actor.userId, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'user_revoked' } });
      if (!n) throw Errors.notFound('Session');
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.session_revoked', resourceType: 'session', resourceId: sessionId });
    });
  }

  // ---------------------------------------------------------------------------
  // MFA enrolment
  // ---------------------------------------------------------------------------
  async mfaSetup(): Promise<{ secret: string; otpauthUri: string }> {
    const actor = requestContext.tenantActor();
    return this.db.platform(async (tx) => {
      const user = await tx.collection('users').findOne({ id: actor.userId });
      if (user!.two_step_login === true) throw Errors.conflict('mfa_already_enabled', 'Two-step sign-in is already on');
      const secret = generateMfaSecret();
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { mfa_secret_enc: encryptField(secret, this.config.fieldKeys) } });
      return { secret, otpauthUri: mfaUri(user!.email, secret) };
    });
  }

  /** Confirms enrolment with a first code and upgrades the current session to MFA-verified. */
  async mfaEnable(code: string): Promise<TokenPair> {
    const actor = requestContext.tenantActor();
    return this.db.platform(async (tx) => {
      const user = await tx.collection('users').findOne({ id: actor.userId });
      if (!user?.mfa_secret_enc) throw Errors.badRequest('mfa_not_started', 'Start MFA setup first');
      if (!verifyTotp(decryptField(user.mfa_secret_enc, this.config.fieldKeys), code)) throw Errors.badRequest('invalid_code', 'That code is not valid');
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { mfa_enabled: true, two_step_login: true } });
      await tx.collection('sessions').updateOne({ id: actor.sessionId }, { $set: { revoked_at: new Date(), revoked_reason: 'mfa_upgraded' } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.mfa_enabled', resourceType: 'user', resourceId: actor.userId });
      return this.issueSession(tx, { userId: actor.userId, tenantId: actor.tenantId, membershipId: actor.membershipId, mfa: true, client: actor.client ?? 'web', continues: actor.sessionId });
    });
  }

  /** Turns two-step sign-in off again; needs the person's own password. They stay signed in. */
  async mfaDisable(password: string): Promise<{ twoStepLogin: false }> {
    const actor = requestContext.tenantActor();
    await this.checkOwnPassword(password, { what: 'two-step', failedAction: 'auth.mfa_disable_failed', nothing: 'Two-step sign-in is still on.' });
    await this.db.platform(async (tx) => {
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { mfa_enabled: false, two_step_login: false, mfa_secret_enc: null } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.mfa_disabled', resourceType: 'user', resourceId: actor.userId });
    });
    return { twoStepLogin: false };
  }

  /**
   * Step-up for a signed-in person who already uses an authenticator app but whose session is not MFA-verified
   * (signed in with single sign-on, from an invitation, or before turning MFA on elsewhere). A valid code replaces
   * the session with an MFA-verified one, so actions that need MFA (billing, payroll, roles) go through without
   * signing out. Wrong codes count towards the same lock as sign-in.
   */
  async mfaStepUp(code: string): Promise<TokenPair> {
    const actor = requestContext.tenantActor();
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: actor.userId }));
    if (!user?.mfa_enabled || !user.mfa_secret_enc) throw Errors.badRequest('mfa_not_enabled', 'Turn on two-step verification first');
    if (user.locked_until && user.locked_until > new Date()) throw Errors.lockedOut(user.locked_until);
    if (!verifyTotp(decryptField(user.mfa_secret_enc, this.config.fieldKeys), code)) {
      await this.recordFailedLogin(user.id);
      throw Errors.badRequest('invalid_code', 'That code is not valid. Check your authenticator app and try again.');
    }
    return this.db.platform(async (tx) => {
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { failed_login_count: 0 } });
      await tx.collection('sessions').updateOne({ id: actor.sessionId }, { $set: { revoked_at: new Date(), revoked_reason: 'mfa_step_up' } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.mfa_step_up', resourceType: 'user', resourceId: actor.userId });
      return this.issueSession(tx, { userId: actor.userId, tenantId: actor.tenantId, membershipId: actor.membershipId, mfa: true, client: actor.client ?? 'web', continues: actor.sessionId });
    });
  }

  /**
   * Password-confirmed deletion: checks the person's own password and lets this session run ONE delete in the next
   * two minutes (the delete check in AuthGuard uses it up). A wrong password counts toward the account lock, like at
   * sign-in. People who sign in only with single sign-on have no SampCrew password: they set one first.
   */
  async confirmDelete(password: string) {
    const actor = requestContext.tenantActor();
    await this.checkOwnPassword(password, { what: 'delete', failedAction: 'delete.password_failed', nothing: 'Nothing was deleted.' });
    const until = new Date(Date.now() + DELETE_CONFIRMATION_TTL_MS);
    await this.db.platform(async (tx) => {
      await tx.collection('sessions').updateOne({ id: actor.sessionId }, { $set: { delete_confirmed_until: until } });
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { failed_login_count: 0 } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'delete.password_confirmed', resourceType: 'session', resourceId: actor.sessionId });
    });
    return { confirmedUntil: until.toISOString() };
  }

  /**
   * Checks the signed-in person's own password before a serious change (deletes; publishing the mobile app, 4 December
   * 2026). A wrong password counts toward the account lock, like at sign-in, and is audited as `failedAction`.
   */
  async checkOwnPassword(password: string, o: { what: string; failedAction: string; nothing: string }) {
    const actor = requestContext.tenantActor();
    if (actor.apiKey) throw Errors.forbidden(`API keys cannot confirm a ${o.what}`);
    const user = await this.db.platform((tx) => tx.collection<UserRow>('users').findOne({ id: actor.userId }));
    if (!user) throw Errors.unauthorized();
    if (user.locked_until && user.locked_until > new Date()) throw Errors.lockedOut(user.locked_until);
    if (!user.password_hash) throw Errors.badRequest('password_not_set', `Your account signs in with single sign-on and has no SampCrew password yet. Set one with "Forgot password" on the sign-in page, then try the ${o.what} again.`);
    if (!(await verifyPassword(user.password_hash, password))) {
      await this.recordFailedLogin(user.id);
      await this.db.tenant((tx) => this.audit.record(tx, { action: o.failedAction, resourceType: 'user', resourceId: actor.userId })).catch(() => undefined);
      throw Errors.badRequest('wrong_password', `That password is not correct. ${o.nothing}`);
    }
    await this.db.platform((tx) => tx.collection('users').updateOne({ id: actor.userId }, { $set: { failed_login_count: 0 } }));
  }

  async changePassword(currentPassword: string, newPassword: string) {
    const actor = requestContext.tenantActor();
    const user = await this.db.platform((tx) => tx.collection('users').findOne({ id: actor.userId }));
    if (!(await verifyPassword(user?.password_hash ?? null, currentPassword))) throw Errors.badRequest('wrong_password', 'Your current password is incorrect');
    const hash = await hashPassword(newPassword);
    await this.db.platform(async (tx) => {
      await tx.collection('users').updateOne({ id: actor.userId }, { $set: { password_hash: hash, must_change_password: false } });
      // Sign out every other session.
      await tx.collection('sessions').update({ user_id: actor.userId, id: { $ne: actor.sessionId }, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'password_changed' } });
      await this.audit.record(tx, { tenantId: actor.tenantId, action: 'auth.password_changed', resourceType: 'user', resourceId: actor.userId });
    });
  }

  // ---------------------------------------------------------------------------
  // Invitations
  // ---------------------------------------------------------------------------
  async invitationPreview(token: string) {
    const inv = await this.findInvitation(token);
    return { email: inv.email, tenantName: inv.tenant_name, fullName: inv.full_name, existingAccount: inv.has_password };
  }

  async acceptInvitation(token: string, fullName: string, password: string, client: Client): Promise<TokenPair> {
    const inv = await this.findInvitation(token);
    let newHash: string | null = null;
    if (inv.has_password) {
      const user = await this.db.platform((tx) => tx.collection('users').findOne({ id: inv.user_id }));
      if (!(await verifyPassword(user!.password_hash, password))) throw Errors.unauthorized('You already have a SampCrew account. Enter its password to join this workspace.');
    } else {
      newHash = await hashPassword(password);
    }
    return this.db.platform(async (tx) => {
      if (newHash) await tx.collection('users').updateOne({ id: inv.user_id }, { $set: { password_hash: newHash, full_name: fullName, email_verified_at: new Date() } });
      await tx.collection('memberships').updateOne({ id: inv.membership_id }, { $set: { status: 'active', joined_at: new Date() } });
      await tx.collection('invitations').updateOne({ id: inv.id }, { $set: { accepted_at: new Date() } });
      await this.audit.record(tx, { tenantId: inv.tenant_id, action: 'membership.activated', resourceType: 'membership', resourceId: inv.membership_id, metadata: { via: 'invitation' } });
      await this.outbox.publish(tx, inv.tenant_id, 'membership.activated', { membershipId: inv.membership_id, userId: inv.user_id });
      return this.issueSession(tx, { userId: inv.user_id, tenantId: inv.tenant_id, membershipId: inv.membership_id, mfa: false, client });
    });
  }

  private async findInvitation(token: string) {
    const inv = await this.db.platform(async (tx) => {
      const i = await tx.collection('invitations').findOne({ token_hash: sha256(token), accepted_at: null, revoked_at: null, expires_at: { $gt: new Date() } });
      const t = i && (await tx.collection('tenants').findOne({ id: i.tenant_id, status: 'active' }));
      const m = t && (await tx.collection('memberships').findOne({ id: i.membership_id, status: 'invited' }));
      const u = m && (await tx.collection('users').findOne({ id: m.user_id }));
      if (!u) return undefined;
      return { id: i!.id as string, tenant_id: i!.tenant_id as string, membership_id: i!.membership_id as string, email: i!.email as string, tenant_name: t!.name as string, full_name: u.full_name as string, user_id: u.id as string, has_password: !!u.password_hash };
    });
    if (!inv) throw Errors.notFound('Invitation (it may have expired or already been used)');
    return inv;
  }
}
