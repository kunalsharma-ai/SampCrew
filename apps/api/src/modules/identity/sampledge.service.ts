import { Inject, Injectable } from '@nestjs/common';
import { safeNextPath } from '@crew/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField, encryptField, randomToken, sha256 } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { activeMembershipsOf } from './memberships';
import { type OidcClient, SsoService } from './sso.service';

const line = (max: number) => z.string().trim().max(max).regex(/^[^\r\n<>"]*$/);
const printable = (max: number) => z.string().min(1).max(max).regex(/^[\x21-\x7e]+$/);
const issuerUrl = z.string().trim().max(300).pipe(z.url({ protocol: /^https?$/ })).refine((v) => { if (!URL.canParse(v)) return true; const u = new URL(v); return !u.search && !u.hash && !u.username && !u.password; }, 'Enter the address without a password or extra parameters');
const button = z.object({ id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/), name: line(40).min(1) }).strict();
export const oidcSaveInput = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({
    enabled: z.boolean(), issuer: issuerUrl, clientId: printable(200), clientSecret: printable(500).optional(),
    buttons: z.array(button).max(12).refine((b) => new Set(b.map((x) => x.id)).size === b.length, 'A provider is listed twice'), newAccounts: z.enum(['off', 'approval', 'create']),
  }).strict(),
}).strict();
const person = z.object({ issuer: z.string().min(1).max(300), sub: z.string().min(1).max(255) });
export const identityFindInput = person.extend({ email: z.string().trim().toLowerCase().max(254).pipe(z.email()).nullable() }).strict();
export const identityStateInput = person.extend({ active: z.boolean(), at: z.iso.datetime() }).strict();
export type Person = z.infer<typeof person>;

interface Saved {
  rev: string; enabled: boolean; issuer: string; clientId: string; secretEnc: string; buttons: { id: string; name: string }[];
  lastTest: { at: string; ok: boolean; message: string } | null;
}
interface LoginRow {
  id: string; purpose: 'login' | 'link'; issuer: string; client_id: string; nonce: string; code_verifier_enc: string; return_to: string | null; button: string | null; binding_hash: string;
  user_id: string | null; session_id: string | null; invitation_id: string | null; sub: string | null; sid: string | null; email: string | null; id_token_enc: string | null;
  result: string | null; detail: string | null; finished_at: Date | null; created_at: Date; expires_at: Date;
}
interface LinkRow { id: string; user_id: string; issuer: string; sub: string; email: string | null; created_at: Date }
interface UserRow { id: string; email: string; full_name: string; status: string; password_hash: string | null; email_verified_at: Date | null }

/** Where a finished sign-in with a Sampledge account leads. */
export type SampledgeResult =
  | { kind: 'user'; userId: string; loginId: string; returnTo: string; joined: { slug: string } | null }
  | { kind: 'password'; linkToken: string; email: string; returnTo: string }
  | { kind: 'none'; registerUrl: string }
  | { kind: 'linked'; returnTo: string };

const SETTING = 'sampledgeAccount';
const MINUTES = 10;
const KEEP_DAYS = 30;
const TEST_SECONDS = 19;
const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
const PROFILE = '/settings/security';
const SUSPENDED = 'Your access is suspended. Contact your HR team.';
const PERSON_SUSPENDED = 'Your Sampledge account is suspended. Contact Sampledge support.';

class Refused extends Error {}

/**
 * One Sampledge account for every Samp application (docs/ops/sampledge-account.md): one connection for all of SampCrew,
 * set up from the Master Samp Console. SampCrew keeps its own accounts, passwords, roles and sessions; here is only which
 * Sampledge account belongs to which of them. Console admins are another table and are never looked at.
 * The login provider of a client company (SsoService) stays as it is and comes first.
 */
@Injectable()
export class SampledgeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationService,
    private readonly sso: SsoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get web() { return this.config.WEB_PUBLIC_URL.replace(/\/$/, ''); }
  get redirectUri() { return `${this.web}/sso/sampledge/callback`; }
  private get registerUrl() { return this.config.SAMPLEDGE_REGISTER_URL; }

  // Settings, from the Master Console ---------------------------------------------------------------------------------

  private async saved(tx: PlatformTx): Promise<Saved | null> {
    const row = await tx.collection<{ value: Omit<Saved, 'secretEnc'>; secret_enc: string | null }>('platform_settings').findOne({ key: SETTING });
    return row?.secret_enc ? { ...row.value, secretEnc: row.secret_enc } : null;
  }
  /** The secret has a column of its own, where the change of the encryption key finds it (field-key-rotation.ts). */
  private async keep(tx: PlatformTx, { secretEnc: secret_enc, ...value }: Saved) {
    await tx.collection('platform_settings').upsert({ key: SETTING }, { key: SETTING, value, secret_enc }, { $set: { value, secret_enc } });
  }
  private async live(tx: PlatformTx): Promise<Saved | null> {
    const s = await this.saved(tx);
    return s?.enabled ? s : null;
  }
  private client(s: Saved): OidcClient {
    return { issuer: s.issuer, clientId: s.clientId, secret: decryptField(s.secretEnc, this.config.fieldKeys), redirectUri: this.redirectUri };
  }

  status() {
    return this.db.platform((tx) => this.read(tx));
  }

  private async read(tx: PlatformTx) {
    const s = await this.saved(tx);
    const recent = await tx.collection<LoginRow>('sampledge_logins').find({ finished_at: { $ne: null } }, { sort: { finished_at: -1 }, limit: 20 });
    return {
      version: s?.rev ?? 'none', live: !!s?.enabled, enabled: !!s?.enabled, source: s ? 'saved' as const : 'none' as const, locked: null,
      issuer: s?.issuer ?? null, clientId: s?.clientId ?? null, hasSecret: !!s, buttons: s?.buttons ?? [], buttonsFromServer: false,
      newAccounts: 'off' as const,
      newAccountChoices: [{ value: 'off' as const, label: 'No new accounts at sign-in', description: 'Someone without access is sent to the registration form on the Sampledge website.' }],
      redirectUris: [this.redirectUri], lastTest: s?.lastTest ?? null,
      recent: recent.map((r) => ({ at: new Date(r.finished_at!).toISOString(), email: r.email, button: r.button, result: r.result as 'signed-in' | 'refused', detail: r.detail })),
    };
  }

  save({ baseVersion, settings: n }: z.infer<typeof oidcSaveInput>) {
    return this.db.platform(async (tx) => {
      const now = await this.saved(tx);
      if ((now?.rev ?? 'none') !== baseVersion) return { outcome: 'conflict' as const, message: 'The sign-in settings were changed in the meantime.', status: await this.read(tx) };
      const fields: Record<string, string> = {};
      // Without this, someone could send the stored secret to a server of their own.
      const moved = !now || now.issuer !== n.issuer || now.clientId !== n.clientId;
      if (moved && !n.clientSecret) fields.clientSecret = now ? 'Enter the client secret again, because the server or client ID changed' : 'Enter the client secret';
      if (!n.issuer.startsWith('https://') && this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS !== 'true') fields.issuer = 'Use an address that starts with https://';
      if (n.newAccounts !== 'off') fields.newAccounts = 'SampCrew creates accounts from the registration form only';
      if (Object.keys(fields).length) return { outcome: 'refused' as const, message: 'The sign-in settings were not saved.', fields, status: await this.read(tx) };
      const next: Saved = {
        rev: randomUUID(), enabled: n.enabled, issuer: n.issuer, clientId: n.clientId, buttons: n.buttons,
        secretEnc: n.clientSecret ? encryptField(n.clientSecret, this.config.fieldKeys) : now!.secretEnc, lastTest: moved || n.clientSecret ? null : now!.lastTest,
      };
      await this.keep(tx, next);
      const changes: Record<string, unknown> = Object.fromEntries((['enabled', 'issuer', 'clientId', 'buttons'] as const).filter((k) => JSON.stringify(now?.[k]) !== JSON.stringify(next[k])).map((k) => [k, { from: now?.[k] ?? null, to: next[k] }]));
      if (n.clientSecret) changes.clientSecret = 'replaced';
      await this.audit.record(tx, { tenantId: null, action: 'platform.settings_updated', resourceType: 'platform_settings', resourceId: null, changes: { sampledgeAccount: changes } });
      return { outcome: 'applied' as const, status: await this.read(tx) };
    });
  }

  /** Reads the server's own description and keys, then tries a made-up code: the answer tells whether ID and secret are right. */
  async test() {
    const s = await this.db.platform((tx) => this.saved(tx));
    if (!s) return { ok: false, message: 'Save the settings first.', status: await this.status() };
    const check = async () => {
      const d = await this.sso.discover(s.issuer, true);
      await this.sso.keys(d, true);
      const r = await this.sso.token(this.client(s), d, randomToken(24), randomToken(48));
      const error = (() => { try { return (JSON.parse(r.body) as { error?: unknown }).error; } catch { return null; } })();
      if (error === 'invalid_grant') return { ok: true, message: 'The server answered, and accepts the client ID and secret.' };
      if (error === 'invalid_client' || error === 'unauthorized_client' || r.status === 401) return { ok: false, message: 'The server does not accept this client ID and secret.' };
      return { ok: false, message: `The server gave an unexpected answer (${r.status}).` };
    };
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<{ ok: boolean; message: string }>((done) => { timer = setTimeout(() => done({ ok: false, message: 'The server did not answer in time.' }), TEST_SECONDS * 1000); });
    const result = await Promise.race([check().catch((e: Error) => ({ ok: false, message: e.message.slice(0, 400) })), late]).finally(() => clearTimeout(timer));
    return this.db.platform(async (tx) => {
      const now = await this.saved(tx);
      // The test says nothing about settings saved while it ran.
      if (now?.rev === s.rev) await this.keep(tx, { ...now, lastTest: { at: new Date().toISOString(), ...result } });
      return { ...result, status: await this.read(tx) };
    });
  }

  // Signing in --------------------------------------------------------------------------------------------------------

  /** What the sign-in page shows. Nothing about it appears while this is off. */
  async offer() {
    const s = await this.db.platform((tx) => this.live(tx));
    return s ? { live: true, buttons: s.buttons, registerUrl: this.registerUrl } : { live: false, buttons: [], registerUrl: null };
  }

  /** The address to send the browser to, and a secret that only this browser keeps, in a cookie. */
  async start(input: { returnTo?: string; loginHint?: string; button?: string; invitation?: string }, forUser?: { userId: string; sessionId: string }) {
    const s = await this.db.platform((tx) => this.live(tx));
    if (!s) throw Errors.notFound('Signing in with a Sampledge account');
    const d = await this.sso.discover(s.issuer);
    const [state, nonce, verifier, binding] = [randomToken(32), randomToken(24), randomToken(48), randomToken(32)];
    const idp = s.buttons.find((b) => b.id === input.button)?.id ?? null;
    await this.db.platform(async (tx) => {
      await tx.collection('sampledge_logins').delete({ created_at: { $lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } });
      const invitation = input.invitation ? await tx.collection('invitations').findOne({ token_hash: sha256(input.invitation), accepted_at: null, revoked_at: null, expires_at: { $gt: new Date() } }) : null;
      if (input.invitation && !invitation) throw Errors.notFound('Invitation (it may have expired or already been used)');
      await tx.collection('sampledge_logins').insert({
        purpose: forUser ? 'link' : 'login', issuer: s.issuer, client_id: s.clientId, state_hash: sha256(state), binding_hash: sha256(binding), nonce, code_verifier_enc: encryptField(verifier, this.config.fieldKeys),
        return_to: forUser ? `${PROFILE}?sampledge=linked` : safeNextPath(input.returnTo), button: idp, user_id: forUser?.userId ?? null, session_id: forUser?.sessionId ?? null, invitation_id: invitation?.id ?? null,
        expires_at: new Date(Date.now() + MINUTES * 60_000),
      });
    });
    const url = new URL(d.authorization_endpoint);
    const params = {
      response_type: 'code', client_id: s.clientId, redirect_uri: this.redirectUri, scope: 'openid email profile', state, nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...(input.loginHint ? { login_hint: input.loginHint } : {}), ...(idp ? { kc_idp_hint: idp } : {}),
    };
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return { authorizationUrl: url.toString(), binding };
  }

  async callback(code: string, state: string, binding: string): Promise<SampledgeResult> {
    const { st, s } = await this.db.platform(async (tx) => ({
      // Once, and only in the browser that started: another one cannot even use it up.
      st: await tx.collection<LoginRow>('sampledge_logins').updateAndGet({ state_hash: sha256(state), binding_hash: sha256(binding), used_at: null, expires_at: { $gt: new Date() } }, { $set: { used_at: new Date() } }),
      s: await this.live(tx),
    }));
    if (!st) throw Errors.unauthorized('This sign-in has expired or was already used. Start again.');
    if (!s || s.issuer !== st.issuer || s.clientId !== st.client_id) return this.refuse(st, 'Signing in with a Sampledge account was changed or switched off in the meantime. Start again.');
    const r = await this.sso.redeem(this.client(s), code, decryptField(st.code_verifier_enc, this.config.fieldKeys), st.nonce).catch((e: Error) => ({ problem: e.message }));
    if ('problem' in r) return this.refuse(st, 'The sign-in with your Sampledge account did not complete. Start again.', r.problem);
    const sub = typeof r.claims.sub === 'string' ? r.claims.sub : '';
    if (!sub || sub.length > 255) return this.refuse(st, 'The sign-in with your Sampledge account did not complete. Start again.', 'the server did not say who signed in');
    const given = typeof r.claims.email === 'string' ? r.claims.email.trim().toLowerCase() : '';
    const email = given && (r.claims.email_verified === true || r.claims.email_verified === 'true') ? given : null;
    const facts = { sub, sid: typeof r.claims.sid === 'string' ? r.claims.sid : null, email, id_token_enc: encryptField(r.idToken, this.config.fieldKeys) };
    const row: LoginRow = { ...st, ...facts };
    try {
      return await this.once(async (tx) => {
        await tx.collection('sampledge_logins').updateOne({ id: st.id }, { $set: facts });
        return this.decide(tx, row);
      });
    } catch (e) {
      if (e instanceof Refused) return this.refuse(row, e.message);
      throw e;
    }
  }

  /** Two tabs finishing at the same moment give one link: the second finds the first one's. */
  private once<T>(fn: (tx: PlatformTx) => Promise<T>): Promise<T> {
    return this.db.platform(fn).catch((e: { code?: unknown }) => { if (e.code !== '23505') throw e; return this.db.platform(fn); });
  }

  private async refuse(st: LoginRow, message: string, detail = message): Promise<never> {
    await this.db.platform((tx) => tx.collection('sampledge_logins').updateOne({ id: st.id }, { $set: { result: 'refused', detail: detail.slice(0, 400), finished_at: new Date(), id_token_enc: null, email: st.email } }));
    throw Errors.forbiddenCode('sampledge_refused', message);
  }

  /** The table "Existing accounts" of the contract. Throws Refused with the words the person sees. */
  private async decide(tx: PlatformTx, st: LoginRow): Promise<SampledgeResult> {
    const who = { issuer: st.issuer, sub: st.sub! };
    if (await this.isBlocked(tx, who)) throw new Refused(PERSON_SUSPENDED);
    const link = await tx.collection<LinkRow>('sampledge_links').findOne(who);

    if (st.purpose === 'link') {
      // The person asked for this in their profile. They must still be signed in there.
      const session = await tx.collection('sessions').findOne({ id: st.session_id });
      if (!session || !(await tx.collection('sessions').exists({ family_id: session.family_id, revoked_at: null, expires_at: { $gt: new Date() } }))) throw new Refused('Your SampCrew session ended. Sign in and connect the account again.');
      if (link && link.user_id !== st.user_id) throw new Refused('This Sampledge account is already connected to another SampCrew account.');
      if (!link) await this.connect(tx, st, await this.userOf(tx, st.user_id!), 'profile');
      await this.finished(tx, st.id, 'Connected in the profile');
      return { kind: 'linked', returnTo: st.return_to! };
    }

    const invitation = st.invitation_id ? await this.invitation(tx, st.invitation_id) : null;
    if (st.invitation_id && !invitation) throw new Refused('This invitation has expired or was already used.');
    if (link) {
      if (invitation && invitation.user.id !== link.user_id) throw new Refused('Your Sampledge account is connected to another SampCrew account than the one invited. Choose a password on the invitation page instead.');
      return this.enter(tx, st, await this.userOf(tx, link.user_id), invitation);
    }
    if (invitation && st.email !== invitation.user.email) throw new Refused(`The invitation is for ${invitation.user.email}, and your Sampledge account has another email. Choose a password on the invitation page instead.`);
    if (!st.email) throw new Refused('The email of your Sampledge account is not confirmed yet. Confirm it there first, then sign in again.');
    const user = invitation?.user ?? (await tx.collection<UserRow>('users').findOne({ email: st.email }));
    if (!user) { await this.finished(tx, st.id, 'No account in SampCrew', 'refused'); return { kind: 'none', registerUrl: this.registerUrl }; }
    await this.mayEnter(tx, user, invitation);
    const other = await tx.collection<LinkRow>('sampledge_links').findOne({ user_id: user.id, issuer: st.issuer });
    if (other) throw new Refused('Your SampCrew account is connected to another Sampledge account. Sign in with your SampCrew password and change it in Settings, Security.');
    // An account with a password whose email nobody confirmed here may have been made by a stranger: ask once.
    if (user.password_hash && !user.email_verified_at) {
      const linkToken = randomToken(32);
      await tx.collection('sampledge_logins').updateOne({ id: st.id }, { $set: { link_hash: sha256(linkToken), user_id: user.id, expires_at: new Date(Date.now() + MINUTES * 60_000) } });
      return { kind: 'password', linkToken, email: user.email, returnTo: st.return_to! };
    }
    await this.connect(tx, st, user, 'same_email');
    return this.enter(tx, st, user, invitation);
  }

  /** The sign-in that waits for the SampCrew password, in the browser that started it. */
  async waiting(linkToken: string, binding: string) {
    const st = await this.db.platform((tx) => tx.collection<LoginRow>('sampledge_logins').findOne({ link_hash: sha256(linkToken), binding_hash: sha256(binding), finished_at: null, expires_at: { $gt: new Date() } }));
    if (!st) throw Errors.unauthorized('This sign-in has expired. Start again.');
    return { id: st.id, userId: st.user_id! };
  }

  /** The password was right: connect, and go on where the sign-in stopped. */
  async confirm(linkToken: string): Promise<SampledgeResult> {
    const st = await this.db.platform((tx) => tx.collection<LoginRow>('sampledge_logins').findOne({ link_hash: sha256(linkToken) }));
    if (!st) throw Errors.unauthorized('This sign-in has expired. Start again.');
    try {
      return await this.once(async (tx) => {
        if (!(await tx.collection('sampledge_logins').updateOne({ id: st.id, link_hash: sha256(linkToken) }, { $set: { link_hash: null } }))) throw Errors.unauthorized('This sign-in was already used. Start again.');
        if (!(await this.live(tx))) throw new Refused('Signing in with a Sampledge account was switched off in the meantime.');
        if (await this.isBlocked(tx, { issuer: st.issuer, sub: st.sub! })) throw new Refused(PERSON_SUSPENDED);
        const user = await this.userOf(tx, st.user_id!);
        const invitation = st.invitation_id ? await this.invitation(tx, st.invitation_id) : null;
        const taken = await tx.collection<LinkRow>('sampledge_links').findOne({ issuer: st.issuer, sub: st.sub! });
        const own = await tx.collection<LinkRow>('sampledge_links').findOne({ user_id: user.id, issuer: st.issuer });
        if ((taken && taken.user_id !== user.id) || (own && own.sub !== st.sub)) throw new Refused('One of the two accounts is already connected to another one.');
        await this.mayEnter(tx, user, invitation);
        if (!own) await this.connect(tx, st, user, 'password');
        return this.enter(tx, st, user, invitation);
      });
    } catch (e) {
      if (e instanceof Refused) return this.refuse(st, e.message);
      throw e;
    }
  }

  private async userOf(tx: PlatformTx, id: string): Promise<UserRow> {
    const user = await tx.collection<UserRow>('users').findOne({ id });
    if (!user) throw new Refused(SUSPENDED);
    return user;
  }

  private async invitation(tx: PlatformTx, id: string) {
    const i = await tx.collection('invitations').findOne({ id, accepted_at: null, revoked_at: null, expires_at: { $gt: new Date() } });
    const t = i && (await tx.collection('tenants').findOne({ id: i.tenant_id, status: 'active' }));
    const m = t && (await tx.collection('memberships').findOne({ id: i.membership_id, status: 'invited' }));
    const user = m && (await tx.collection<UserRow>('users').findOne({ id: m.user_id }));
    return user ? { id: i!.id as string, tenant: t!.id as string, slug: t!.slug as string, membership: m!.id as string, user } : null;
  }

  /** Nobody is connected who could not sign in anyway: suspended, or in a company with its own login provider. */
  private async mayEnter(tx: PlatformTx, user: UserRow, invitation: Awaited<ReturnType<SampledgeService['invitation']>>) {
    if (user.status !== 'active') throw new Refused(SUSPENDED);
    const places = invitation ? [{ tenant_id: invitation.tenant, membership_id: invitation.membership }] : await activeMembershipsOf(tx, user.id);
    if (!places.length) throw new Refused((await tx.collection('memberships').exists({ user_id: user.id, status: 'invited' })) ? 'You have an invitation to SampCrew. Open the link in that email first.' : 'Your account is not active in any workspace');
    for (const p of places) if (!(await this.sso.passwordBlocked(tx, p.tenant_id, p.membership_id))) return;
    throw new Refused('Your organisation signs in with single sign-on. Use "Sign in with single sign-on" and your work email.');
  }

  private async enter(tx: PlatformTx, st: LoginRow, user: UserRow, invitation: Awaited<ReturnType<SampledgeService['invitation']>>): Promise<SampledgeResult> {
    await this.mayEnter(tx, user, invitation);
    if (invitation) {
      await tx.collection('memberships').updateOne({ id: invitation.membership }, { $set: { status: 'active', joined_at: new Date() } });
      await tx.collection('invitations').updateOne({ id: invitation.id }, { $set: { accepted_at: new Date() } });
      await this.audit.record(tx, { tenantId: invitation.tenant, action: 'membership.activated', resourceType: 'membership', resourceId: invitation.membership, metadata: { via: 'invitation', signIn: 'sampledge' } });
      await this.outbox.publish(tx, invitation.tenant, 'membership.activated', { membershipId: invitation.membership, userId: user.id });
    }
    await tx.collection('sampledge_logins').updateOne({ id: st.id }, { $set: { user_id: user.id, expires_at: new Date(Date.now() + MINUTES * 60_000) } });
    return { kind: 'user', userId: user.id, loginId: st.id, returnTo: invitation ? '/?welcome=1' : st.return_to ?? '/', joined: invitation && { slug: invitation.slug } };
  }

  // Connecting and disconnecting ---------------------------------------------------------------------------------------

  private async connect(tx: PlatformTx, who: Person | LoginRow, user: UserRow, via: 'same_email' | 'password' | 'profile' | 'trial') {
    if (await tx.collection('sampledge_links').exists({ user_id: user.id, issuer: who.issuer })) throw new Refused('Your SampCrew account is connected to another Sampledge account. Disconnect that one first.');
    // A link to an identity server that is no longer used is worth nothing.
    await tx.collection('sampledge_links').delete({ user_id: user.id });
    const email = 'email' in who ? who.email : user.email;
    await tx.collection('sampledge_links').insert({ user_id: user.id, issuer: who.issuer, sub: who.sub!, email });
    if (email === user.email && !user.email_verified_at) await tx.collection('users').updateOne({ id: user.id }, { $set: { email_verified_at: new Date() } });
    await this.record(tx, user.id, 'auth.sampledge_linked', { via, email });
    if (via === 'trial') return;
    await this.notifications.queueEmail(tx, null, user.email, 'Your Sampledge account now opens SampCrew',
      `Hello ${user.full_name},\n\nYour SampCrew account was connected to your Sampledge account${email ? ` (${email})` : ''}. You can sign in with either. Your SampCrew password${user.password_hash ? '' : ', if you set one,'} keeps working.\n\nIf this was not you, sign in to SampCrew, open Settings, Security and disconnect it: ${this.web}${PROFILE}`, 'sampledge_linked');
  }

  private async record(tx: PlatformTx, userId: string, action: string, metadata: Record<string, unknown>) {
    const tenants = (await tx.collection<{ tenant_id: string }>('memberships').find({ user_id: userId }, { projection: { tenant_id: 1 } })).map((m) => m.tenant_id);
    for (const tenantId of tenants.length ? tenants : [null]) await this.audit.record(tx, { tenantId, action, resourceType: 'user', resourceId: userId, metadata });
  }

  /** For Settings, Security. */
  async mine(userId: string) {
    return this.db.platform(async (tx) => {
      const s = await this.live(tx);
      const link = s && (await tx.collection<LinkRow>('sampledge_links').findOne({ user_id: userId, issuer: s.issuer }));
      const user = await tx.collection<UserRow>('users').findOne({ id: userId }, { projection: { password_hash: 1 } });
      return { available: !!s, hasPassword: !!user?.password_hash, account: link ? { email: link.email, since: new Date(link.created_at).toISOString() } : null };
    });
  }

  async unlink(userId: string) {
    await this.db.platform(async (tx) => {
      if (!(await tx.collection('sampledge_links').delete({ user_id: userId }))) throw Errors.notFound('Connected Sampledge account');
      await this.record(tx, userId, 'auth.sampledge_unlinked', {});
    });
  }

  // Sessions ----------------------------------------------------------------------------------------------------------

  private isBlocked(tx: PlatformTx, who: Person) {
    return tx.collection('sampledge_people').exists({ issuer: who.issuer, sub: who.sub, active: false });
  }

  /** Called before every new session, whichever way the person signed in: someone suspended everywhere stays out. */
  async assertNotSuspended(tx: PlatformTx, userId: string) {
    const link = await tx.collection<LinkRow>('sampledge_links').findOne({ user_id: userId });
    if (link && (await this.isBlocked(tx, link))) throw Errors.forbidden(PERSON_SUSPENDED);
  }

  private async finished(tx: PlatformTx, loginId: string, detail: string | null = null, result = 'signed-in') {
    await tx.collection('sampledge_logins').updateOne({ id: loginId }, { $set: { result, detail, finished_at: new Date(), id_token_enc: null } });
  }

  /** Remembers that a session began with a Sampledge account: from a finished sign-in, or from the session it continues. */
  async began(tx: PlatformTx, s: { familyId: string; userId: string; expiresAt: Date }, from: { loginId?: string; sessionId?: string }) {
    const sessions = tx.collection<{ issuer: string; sub: string; sid: string | null; id_token_enc: string | null }>('sampledge_sessions');
    if (from.loginId) {
      const st = await tx.collection<LoginRow>('sampledge_logins').findOne({ id: from.loginId, user_id: s.userId, finished_at: null, expires_at: { $gt: new Date() } });
      if (!st) throw Errors.unauthorized('This sign-in has expired or was already used. Start again.');
      await sessions.delete({ expires_at: { $lt: new Date() } });
      await sessions.insert({ family_id: s.familyId, user_id: s.userId, issuer: st.issuer, sub: st.sub!, sid: st.sid, id_token_enc: st.id_token_enc, expires_at: s.expiresAt });
      await this.finished(tx, st.id);
    } else if (from.sessionId) {
      const before = await tx.collection('sessions').findOne({ id: from.sessionId }, { projection: { family_id: 1 } });
      const was = before && (await sessions.findOne({ family_id: before.family_id }));
      if (was) await sessions.insert({ family_id: s.familyId, user_id: s.userId, issuer: was.issuer, sub: was.sub, sid: was.sid, id_token_enc: was.id_token_enc, expires_at: s.expiresAt });
    }
  }

  /** Where to go after signing out of SampCrew, so that the Sampledge account is signed out too. Null for everyone else. */
  async logoutUrl(sessionId: string): Promise<{ url: string | null }> {
    const row = await this.db.platform(async (tx) => {
      const s = await this.live(tx);
      const session = s && (await tx.collection('sessions').findOne({ id: sessionId }, { projection: { family_id: 1 } }));
      const began = session && (await tx.collection<{ id_token_enc: string | null }>('sampledge_sessions').findOne({ family_id: session.family_id, issuer: s!.issuer }));
      return began?.id_token_enc ? { s: s!, token: decryptField(began.id_token_enc, this.config.fieldKeys) } : null;
    });
    if (!row) return { url: null };
    let timer: NodeJS.Timeout | undefined;
    // Signing out never waits for a server that is down.
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), 3000); });
    const d = await Promise.race([this.sso.discover(row.s.issuer).catch(() => null), late]).finally(() => clearTimeout(timer));
    if (!d?.end_session_endpoint || !/^https?:\/\//.test(d.end_session_endpoint)) return { url: null };
    const url = new URL(d.end_session_endpoint);
    for (const [k, v] of Object.entries({ id_token_hint: row.token, post_logout_redirect_uri: `${this.web}/login`, client_id: row.s.clientId })) url.searchParams.set(k, v);
    return { url: url.toString() };
  }

  private async end(tx: PlatformTx, filter: Record<string, unknown>, reason: string): Promise<number> {
    const live = await tx.collection<{ tenant_id: string | null; user_id: string }>('sessions').find({ ...filter, revoked_at: null }, { projection: { tenant_id: 1, user_id: 1 } });
    if (!live.length) return 0;
    await tx.collection('sessions').update({ ...filter, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: reason } });
    for (const key of new Set(live.filter((x) => x.tenant_id).map((x) => `${x.tenant_id} ${x.user_id}`))) {
      const [tenantId, userId] = key.split(' ') as [string, string];
      const m = await tx.collection('memberships').findOne({ tenant_id: tenantId, user_id: userId }, { projection: { id: 1 } });
      await this.audit.record(tx, { tenantId, action: 'auth.logout', resourceType: 'user', resourceId: userId, metadata: { reason } });
      // SampConnect ends the sessions SampCrew opened for this person, as after an ordinary sign-out.
      if (m) await this.outbox.publish(tx, tenantId, 'auth.logged_out', { userId, membershipId: m.id });
    }
    return live.length;
  }

  /** The identity server says a session ended there. Sent once, without a SampCrew session. */
  async backchannelLogout(token: string) {
    const s = await this.db.platform((tx) => this.saved(tx));
    const bad = () => Errors.badRequest('invalid_request', 'The logout token is not valid');
    if (!s) throw bad();
    const d = await this.sso.discover(s.issuer);
    // One minute, and one more for clocks that differ.
    const c = await this.sso.verifyToken(d, s.clientId, token, '60s').catch(() => { throw bad(); });
    const event = (c.events as Record<string, unknown> | undefined)?.[LOGOUT_EVENT];
    if (!event || typeof event !== 'object' || 'nonce' in c || typeof c.jti !== 'string' || !c.jti || c.jti.length > 200 || (typeof c.sid !== 'string' && typeof c.sub !== 'string')) throw bad();
    try {
      await this.db.platform(async (tx) => {
        await tx.collection('master_request_ids').insert({ jti: `logout:${c.jti}`, expires_at: new Date(Date.now() + 10 * 60_000) });
        const families = (await tx.collection<{ family_id: string }>('sampledge_sessions').find({ issuer: s.issuer, ...(typeof c.sid === 'string' ? { sid: c.sid } : { sub: c.sub }) })).map((x) => x.family_id);
        if (families.length) await this.end(tx, { family_id: { $in: families } }, 'sampledge_logout');
      });
    } catch (e) {
      if ((e as { code?: unknown }).code === '23505') throw bad();
      throw e;
    }
  }

  // For the Master Console --------------------------------------------------------------------------------------------

  private async ours(tx: PlatformTx, who: Person) {
    const s = await this.saved(tx);
    if (!s || s.issuer !== who.issuer) throw Errors.badRequest('unknown_issuer', 'SampCrew is not connected to this identity server');
  }

  /** The workspaces this person has, or would get by signing in. Changes nothing. */
  async find(v: z.infer<typeof identityFindInput>) {
    return this.db.platform(async (tx) => {
      await this.ours(tx, v);
      const link = await tx.collection<LinkRow>('sampledge_links').findOne({ issuer: v.issuer, sub: v.sub });
      const user = link ? await tx.collection<UserRow>('users').findOne({ id: link.user_id }) : v.email ? await tx.collection<UserRow>('users').findOne({ email: v.email }) : undefined;
      if (!user || (!link && (await tx.collection('sampledge_links').exists({ user_id: user.id, issuer: v.issuer })))) return { accounts: [] };
      const blocked = await this.isBlocked(tx, v);
      const members = await tx.collection<{ id: string; tenant_id: string; status: string }>('memberships').find({ user_id: user.id }, { limit: 50 });
      const tenants = new Map((await tx.collection<{ id: string; name: string; status: string; company_id: string }>('tenants').find({ id: { $in: members.map((m) => m.tenant_id) } })).map((t) => [t.id, t]));
      return {
        accounts: members.filter((m) => tenants.has(m.tenant_id)).map((m) => {
          const t = tenants.get(m.tenant_id)!;
          const open = !blocked && user.status === 'active' && m.status !== 'suspended' && t.status === 'active';
          return { id: m.id, client: { id: t.company_id, name: t.name }, status: open ? 'active' as const : 'suspended' as const, linked: !!link };
        }),
      };
    });
  }

  /** Suspends or reactivates a person everywhere. Kept even without an account here, so a later one does not open. */
  async state(v: z.infer<typeof identityStateInput>) {
    return this.once(async (tx) => {
      await this.ours(tx, v);
      const who = { issuer: v.issuer, sub: v.sub };
      const at = new Date(v.at);
      const link = await tx.collection<LinkRow>('sampledge_links').findOne(who);
      const before = await tx.collection<{ id: string; at: Date; active: boolean }>('sampledge_people').findOne(who);
      const answer = { ok: true as const, accounts: link ? 1 : 0 };
      if (before && new Date(before.at) > at) return answer;
      await tx.collection('sampledge_people').upsert(who, { ...who, active: v.active, at }, { $set: { active: v.active, at } });
      if (!v.active && link) await this.end(tx, { user_id: link.user_id }, 'sampledge_suspended');
      if ((before?.active ?? true) !== v.active) {
        await this.audit.record(tx, { tenantId: null, action: v.active ? 'platform.person_reactivated' : 'platform.person_suspended', resourceType: 'user', resourceId: link?.user_id ?? null, metadata: { sub: v.sub } });
        if (link) await this.record(tx, link.user_id, v.active ? 'auth.sampledge_reactivated' : 'auth.sampledge_suspended', {});
      }
      return answer;
    });
  }

  /** A website trial that came with the person's Sampledge account. */
  async forTrial(tx: PlatformTx, who: Person): Promise<'connect' | 'invite' | 'exists' | 'suspended'> {
    const s = await this.live(tx);
    if (!s || s.issuer !== who.issuer) return 'invite';
    if (await this.isBlocked(tx, who)) return 'suspended';
    return (await tx.collection('sampledge_links').exists({ issuer: who.issuer, sub: who.sub })) ? 'exists' : 'connect';
  }
  async connectOwner(tx: PlatformTx, who: Person, userId: string) {
    await this.connect(tx, who, await this.userOf(tx, userId), 'trial');
  }
  get startUrl() { return sampledgeUrls(this.config).startUrl; }
}

export const sampledgeUrls = (config: Pick<AppConfig, 'WEB_PUBLIC_URL' | 'API_PUBLIC_URL'>) => ({
  startUrl: `${config.WEB_PUBLIC_URL.replace(/\/$/, '')}/sso/sampledge`,
  backchannelUrl: `${config.API_PUBLIC_URL.replace(/\/$/, '')}/api/v1/auth/sampledge/backchannel-logout`,
});
