import { Inject, Injectable } from '@nestjs/common';
import { DELETE_CONFIRMATION_TTL_MS, SESSION_HOURS } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField, hashPassword, randomToken, sha256, verifyPassword } from '../../platform/auth/crypto';
import { generateMfaSecret, mfaUri, verifyTotp } from '../../platform/auth/mfa';
import { TokenService } from '../../platform/auth/token.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx as Tx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { ConsoleNotifyService } from '../../platform/notify/console-notify.service';

interface AdminRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  password_hash: string;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  status: string;
  locked_until: Date | null;
  must_change_password: boolean | null;
  /** Two-step sign-in the admin turned on themselves in Console > Settings (off by default, Kunal 21 December 2026). */
  two_step_login?: boolean | null;
}

/** Authentication for SAMPLEDGE staff. Separate table, signing key and sessions from tenant users. */
@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly settings: ConsoleSettingsService,
    private readonly consoleNotify: ConsoleNotifyService,
  ) {}

  async login(email: string, password: string, remember = true, code?: string) {
    const admin = await this.db.platform((tx) => tx.collection<AdminRow>('platform_admins').findOne({ email }));
    if (admin?.locked_until && admin.locked_until > new Date()) throw Errors.lockedOut(admin.locked_until);
    const ok = await verifyPassword(admin?.password_hash ?? null, password);
    if (!admin || !ok || admin.status !== 'active') {
      if (admin) await this.failed(admin.id);
      // A wrong address is recorded too (Security > Sign-in history), with the address as typed, so guessing shows up.
      else await this.db.platform((tx) => this.audit.record(tx, { tenantId: null, action: 'platform.login_failed', resourceType: 'platform_admin', resourceId: null, metadata: { email: email.slice(0, 120), unknownEmail: true } }));
      throw Errors.unauthorized('Email or password is incorrect');
    }
    // Email and password are the whole sign-in unless the admin turned on two-step sign-in in Console > Settings
    // (Kunal, 21 December 2026: never required at the start, an option to add later). Old enrolments from before
    // 30 November 2026 (mfa_enabled without two_step_login) are not asked for.
    if (admin.two_step_login === true && admin.mfa_secret_enc) {
      if (!code) return { status: 'mfa_required' as const };
      if (!verifyTotp(decryptField(admin.mfa_secret_enc, this.config.fieldKeys), code)) {
        await this.failed(admin.id);
        throw Errors.unauthorized('That code is not right. Check your authenticator app and try again.');
      }
    }
    const mfa = true;
    return this.db.platform(async (tx) => {
      await tx.collection('platform_admins').updateOne({ id: admin.id }, { $set: { failed_login_count: 0, locked_until: null, last_login_at: new Date() } });
      const pair = await this.issue(tx, admin, mfa, { remember });
      await this.audit.record(tx, { tenantId: null, action: 'platform.login', resourceType: 'platform_admin', resourceId: admin.id, metadata: { remember } });
      return { status: 'ok' as const, ...pair, mfaEnrolmentRequired: false, passwordChangeRequired: admin.must_change_password === true };
    });
  }

  /**
   * A normal session for an admin who was opened from the Master Samp Console (modules/master/launch.service.ts). They
   * signed in there, in two steps, so nothing more is asked. The session has this admin's own role and ends like any other.
   */
  async openFromMaster(tx: Tx, adminId: string, openedBy: string) {
    const admin = await tx.collection<AdminRow>('platform_admins').findOne({ id: adminId, status: 'active' });
    if (!admin) return null;
    await tx.collection('platform_admins').updateOne({ id: admin.id }, { $set: { last_login_at: new Date() } });
    const pair = await this.issue(tx, admin, true, { remember: false, openedBy });
    await this.audit.record(tx, { tenantId: null, action: 'platform.login', resourceType: 'platform_admin', resourceId: admin.id, metadata: { mfa: true, openedFrom: 'Master Console', openedBy } });
    return pair;
  }

  private async failed(id: string) {
    await this.db.platform(async (tx) => {
      // How many tries and how long a lockout lasts are Console > Settings > Security choices.
      const { security } = await this.settings.read(tx);
      const admins = tx.collection<{ failed_login_count: number; email: string; locked_until: Date | null }>('platform_admins');
      const a = await admins.updateAndGet({ id }, { $inc: { failed_login_count: 1 } });
      const count = a?.failed_login_count ?? 0;
      await this.audit.record(tx, { tenantId: null, action: 'platform.login_failed', resourceType: 'platform_admin', resourceId: id, metadata: { attempt: count } });
      if (count >= security.lockoutAttempts && !(a?.locked_until && a.locked_until > new Date())) {
        await admins.updateOne({ id }, { $set: { locked_until: new Date(Date.now() + security.lockoutMinutes * 60_000) } });
        await this.audit.record(tx, { tenantId: null, action: 'platform.admin_locked', resourceType: 'platform_admin', resourceId: id, metadata: { attempts: count, minutes: security.lockoutMinutes } });
        await this.consoleNotify.emit(tx, {
          category: 'security', kind: 'security.admin_locked', priority: 'urgent', title: `Console sign-in locked for ${a?.email ?? 'an admin'}`,
          body: `${count} wrong passwords or codes in a row. Locked for ${security.lockoutMinutes} minutes.`, href: '/security?tab=logins', entityType: 'platform_admin', entityId: id,
        });
      }
    });
  }

  /** A Console session lasts one day from sign-in (Kunal, 30 November 2026); refreshing never moves the end. */
  private async issue(tx: Tx, admin: Pick<AdminRow, 'id' | 'role'>, _mfa: boolean, opts: { remember?: boolean; until?: Date; openedBy?: string | null } = {}) {
    const refreshToken = randomToken(32);
    const ctx = requestContext.get();
    const mfa = true;
    const remember = opts.remember !== false;
    const until = opts.until ?? new Date(Date.now() + SESSION_HOURS * 3_600_000);
    const s = await tx.collection<{ id: string }>('platform_sessions').insert({
      admin_id: admin.id, refresh_token_hash: sha256(refreshToken), mfa_verified: mfa, remember, opened_by: opts.openedBy ?? null,
      ip: ctx?.ip ?? null, user_agent: ctx?.userAgent?.slice(0, 400) ?? null, expires_at: until,
    });
    const accessToken = await this.tokens.signPlatform({ sub: admin.id, role: admin.role, sid: s.id, mfa });
    return { accessToken, refreshToken, expiresIn: this.tokens.accessTtl, sessionExpiresAt: until.toISOString(), remember };
  }

  async refresh(refreshToken: string) {
    return this.db.platform(async (tx) => {
      const sessions = tx.collection<{ id: string; admin_id: string; mfa_verified: boolean; revoked_at: Date | null; expires_at: Date; remember?: boolean; rotated_at?: Date | null; opened_by?: string | null }>('platform_sessions');
      const s = await sessions.findOne({ refresh_token_hash: sha256(refreshToken) });
      if (!s || s.revoked_at || s.expires_at <= new Date()) throw Errors.unauthorized();
      const a = await tx.collection<AdminRow>('platform_admins').findOne({ id: s.admin_id });
      if (!a || a.status !== 'active') throw Errors.unauthorized();
      // Revoking only an unrevoked session makes a second use of the same token lose the race.
      if (!(await sessions.update({ id: s.id, revoked_at: null }, { $set: { revoked_at: new Date() } }, { limit: 1 }))) throw Errors.unauthorized();
      return this.issue(tx, { id: s.admin_id, role: a.role }, true, { remember: s.remember, until: s.expires_at, openedBy: s.opened_by });
    });
  }

  async logout() {
    const a = requestContext.platformActor();
    await this.db.platform((tx) => tx.collection('platform_sessions').updateOne({ id: a.sessionId }, { $set: { revoked_at: new Date() } }));
  }

  async me() {
    const a = requestContext.platformActor();
    const r = await this.db.platform((tx) => tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }));
    const session = await this.db.platform((tx) => tx.collection<{ opened_by: string | null }>('platform_sessions').findOne({ id: a.sessionId }, { projection: { opened_by: 1 } }));
    const roleName = r ? (await this.db.platform((tx) => tx.collection<{ name: string }>('platform_roles').findOne({ key: r.role })))?.name ?? r.role : null;
    const row = r ? { id: r.id, email: r.email, fullName: r.full_name, role: r.role, roleName, permissions: [...a.permissions], mfaEnabled: r.two_step_login === true, twoStepLogin: r.two_step_login === true, mustChangePassword: r.must_change_password === true && !session?.opened_by } : undefined;
    return { ...row, session: { mfa: a.mfa, id: a.sessionId } };
  }

  async mfaSetup() {
    const a = requestContext.platformActor();
    return this.db.platform(async (tx) => {
      const admin = (await tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }))!;
      if (admin.two_step_login === true) throw Errors.conflict('mfa_already_enabled', 'Two-step sign-in is already on');
      const secret = generateMfaSecret();
      await tx.collection('platform_admins').updateOne({ id: a.adminId }, { $set: { mfa_secret_enc: encryptField(secret, this.config.fieldKeys) } });
      return { secret, otpauthUri: mfaUri(admin.email, secret, 'SampCrew Console (SAMPLEDGE)') };
    });
  }

  async mfaEnable(code: string) {
    const a = requestContext.platformActor();
    return this.db.platform(async (tx) => {
      const admin = (await tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }))!;
      if (!admin.mfa_secret_enc) throw Errors.badRequest('mfa_not_started', 'Start MFA setup first');
      if (!verifyTotp(decryptField(admin.mfa_secret_enc, this.config.fieldKeys), code)) throw Errors.badRequest('invalid_code', 'That code is not valid');
      await tx.collection('platform_admins').updateOne({ id: a.adminId }, { $set: { mfa_enabled: true, two_step_login: true } });
      await tx.collection('platform_sessions').updateOne({ id: a.sessionId }, { $set: { revoked_at: new Date() } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.mfa_enabled', resourceType: 'platform_admin', resourceId: a.adminId });
      return this.issue(tx, { id: a.adminId, role: admin.role }, true);
    });
  }

  /** Turns two-step sign-in off again for the signed-in admin; needs their password. Other sessions stay signed in. */
  async mfaDisable(password: string) {
    const a = requestContext.platformActor();
    const admin = await this.db.platform((tx) => tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }));
    if (!admin) throw Errors.unauthorized();
    if (admin.locked_until && admin.locked_until > new Date()) throw Errors.lockedOut(admin.locked_until);
    if (!(await verifyPassword(admin.password_hash, password))) {
      await this.failed(admin.id);
      throw Errors.badRequest('wrong_password', 'That password is not correct. Two-step sign-in is still on.');
    }
    await this.db.platform(async (tx) => {
      await tx.collection('platform_admins').updateOne({ id: a.adminId }, { $set: { mfa_enabled: false, two_step_login: false, mfa_secret_enc: null, failed_login_count: 0 } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.mfa_disabled', resourceType: 'platform_admin', resourceId: a.adminId });
    });
    return { twoStepLogin: false };
  }

  /**
   * The signed-in admin changes their own password (also how a temporary one is replaced). Needs the current password
   * and an MFA-verified session; every other console session of theirs is signed out.
   */
  /** Password-confirmed deletion in the Console: the admin's password lets this session run ONE delete in two minutes. */
  async confirmDelete(password: string) {
    const a = requestContext.platformActor();
    const admin = await this.db.platform((tx) => tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }));
    if (!admin) throw Errors.unauthorized();
    if (admin.locked_until && admin.locked_until > new Date()) throw Errors.lockedOut(admin.locked_until);
    if (!(await verifyPassword(admin.password_hash, password))) {
      await this.failed(admin.id);
      await this.db.platform((tx) => this.audit.record(tx, { tenantId: null, action: 'delete.password_failed', resourceType: 'platform_admin', resourceId: admin.id })).catch(() => undefined);
      throw Errors.badRequest('wrong_password', 'That password is not correct. Nothing was deleted.');
    }
    const until = new Date(Date.now() + DELETE_CONFIRMATION_TTL_MS);
    await this.db.platform(async (tx) => {
      await tx.collection('platform_sessions').updateOne({ id: a.sessionId }, { $set: { delete_confirmed_until: until } });
      await tx.collection('platform_admins').updateOne({ id: admin.id }, { $set: { failed_login_count: 0 } });
      await this.audit.record(tx, { tenantId: null, action: 'delete.password_confirmed', resourceType: 'platform_session', resourceId: a.sessionId });
    });
    return { confirmedUntil: until.toISOString() };
  }

  async changePassword(currentPassword: string, newPassword: string) {
    const a = requestContext.platformActor();
    const admin = await this.db.platform((tx) => tx.collection<AdminRow>('platform_admins').findOne({ id: a.adminId }));
    if (!admin || !(await verifyPassword(admin.password_hash, currentPassword))) {
      if (admin) await this.failed(admin.id);
      throw Errors.badRequest('wrong_password', 'Your current password is not right');
    }
    if (await verifyPassword(admin.password_hash, newPassword)) throw Errors.badRequest('same_password', 'Choose a password you have not just used');
    const hash = await hashPassword(newPassword);
    await this.db.platform(async (tx) => {
      await tx.collection('platform_admins').updateOne({ id: a.adminId }, { $set: { password_hash: hash, must_change_password: false, failed_login_count: 0 } });
      await tx.collection('platform_sessions').update({ admin_id: a.adminId, revoked_at: null, id: { $ne: a.sessionId } }, { $set: { revoked_at: new Date() } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.password_changed', resourceType: 'platform_admin', resourceId: a.adminId, metadata: { wasTemporary: admin.must_change_password === true } });
    });
  }
}
