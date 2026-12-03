import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  imapServerFor, MAIL_PROVIDERS, OAUTH_PROVIDER_LABEL, OAUTH_PROVIDERS,
  type CommOAuthAppView, type CommOAuthGrantView, type CommOAuthProvider, type MailProviderKey,
} from '@crew/contracts';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { logActivity } from './comm-activity';
import { CommCredentials, hint, OAUTH_ENDPOINTS } from './comm-credentials';
import { commActor, requireSuper } from './comm-scope';
import type { commOAuthAppInput } from '@crew/contracts';

/** The payload of an ID token (straight from the provider's token endpoint over TLS, so not verified again here). */
function idClaims(idToken: string | undefined): { email?: string; preferred_username?: string; upn?: string; name?: string } {
  if (!idToken) return {};
  try {
    return JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * "Sign in with Google / Microsoft" for the connection wizard. The company enters its own OAuth client (Google Cloud
 * or Microsoft Entra app) once under Communication Settings > OAuth apps: the keys live in the database, encrypted,
 * like every other key (never in .env). The wizard then sends the person to the provider (PKCE + state), the provider
 * sends them back to the Web Portal, which hands the code to the API; the refresh token is kept encrypted and both
 * the SMTP and the IMAP connection sign in with XOAUTH2 using short-lived access tokens.
 */
@Injectable()
export class CommOAuthService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly creds: CommCredentials,
  ) {}

  get redirectUri() {
    return `${this.config.WEB_PUBLIC_URL.replace(/\/+$/, '')}/communication-settings/oauth`;
  }

  apps(): Promise<CommOAuthAppView[]> {
    return this.db.tenant(async (tx) => {
      const a = await commActor(tx);
      const rows = await tx.collection('comm_oauth_apps').find({});
      return OAUTH_PROVIDERS.map((p) => {
        const r = rows.find((x) => x.provider === p);
        // HR people see whether it is set up (to offer the button), never the client id.
        const show = a.level === 'super';
        return {
          provider: p, label: OAUTH_PROVIDER_LABEL[p], configured: Boolean(r?.client_id && r.secrets_enc),
          clientId: show ? ((r?.client_id as string | undefined) ?? null) : null, secretHint: show ? ((r?.secret_hint as string | undefined) ?? null) : null,
          directory: show ? ((r?.directory as string | undefined) ?? null) : null, redirectUri: this.redirectUri, updatedAt: r?.updated_at ? new Date(r.updated_at as string).toISOString() : null,
        };
      });
    });
  }

  async saveApp(input: z.infer<typeof commOAuthAppInput>): Promise<CommOAuthAppView[]> {
    await this.db.tenant(async (tx) => {
      requireSuper(await commActor(tx), 'Only the Super Workspace enters OAuth app keys');
      const before = await tx.collection('comm_oauth_apps').findOne({ provider: input.provider });
      const secret = input.clientSecret || (before ? (this.creds.secrets(before) as { clientSecret?: string }).clientSecret : undefined);
      if (!secret) throw Errors.validation([{ path: 'clientSecret', message: 'Paste the client secret' }]);
      const values = { provider: input.provider, client_id: input.clientId, directory: input.provider === 'microsoft' ? input.directory : null, secrets_enc: this.creds.seal({ clientSecret: secret } as never), secret_hint: hint(secret), updated_by: requestContext.tenantActor().membershipId };
      if (before) await tx.collection('comm_oauth_apps').updateOne({ id: before.id }, { $set: values });
      else await tx.collection('comm_oauth_apps').insert(values);
      await this.audit.record(tx, { action: 'comms.oauth_app_saved', resourceType: 'comm_oauth_app', resourceId: input.provider, changes: { clientId: input.clientId, directory: values.directory, secretChanged: Boolean(input.clientSecret) } });
      await logActivity(tx, { kind: 'config', event: 'oauth_app_saved', summary: `${OAUTH_PROVIDER_LABEL[input.provider]} sign-in keys saved`, actor: { membershipId: requestContext.tenantActor().membershipId, name: requestContext.tenantActor().label } });
    });
    return this.apps();
  }

  async removeApp(provider: CommOAuthProvider): Promise<CommOAuthAppView[]> {
    await this.db.tenant(async (tx) => {
      requireSuper(await commActor(tx), 'Only the Super Workspace removes OAuth app keys');
      await tx.collection('comm_oauth_apps').delete({ provider });
      await this.audit.record(tx, { action: 'comms.oauth_app_removed', resourceType: 'comm_oauth_app', resourceId: provider });
      await logActivity(tx, { kind: 'config', event: 'oauth_app_removed', summary: `${OAUTH_PROVIDER_LABEL[provider]} sign-in keys removed: its connections need a password or a new sign-in`, actor: { membershipId: requestContext.tenantActor().membershipId, name: requestContext.tenantActor().label } });
    });
    return this.apps();
  }

  /** Step 2 of the wizard: where to send the person to sign in. */
  async start(provider: CommOAuthProvider, loginHint?: string): Promise<{ url: string; state: string }> {
    const tenantId = requestContext.tenantActor().tenantId;
    const app = await this.creds.oauthApp(tenantId, provider);
    if (!app?.clientId || !app.clientSecret) {
      throw Errors.badRequest('oauth_not_configured', `${OAUTH_PROVIDER_LABEL[provider]} sign-in is not set up yet. The Super Workspace adds the app keys under Communication Settings > OAuth apps (or use a password / app password instead).`);
    }
    const state = randomBytes(24).toString('base64url');
    const { verifier, challenge } = CommCredentials.pkce();
    await this.db.tenant(async (tx) => {
      const a = await commActor(tx);
      if (a.level === 'employee' || (a.level === 'hr' && !a.abilities.manageSmtp && !a.abilities.manageImap && !a.abilities.connectOwn)) throw Errors.forbiddenCode('comms_not_delegated', 'Your HR Workspace may not connect email accounts.');
      await tx.collection('comm_oauth_grants').delete({ expires_at: { $lt: new Date() } });
      await tx.collection('comm_oauth_grants').insert({ provider, state, status: 'pending', membership_id: a.membershipId, secrets_enc: this.creds.seal({ verifier } as never), expires_at: new Date(Date.now() + 15 * 60_000) });
    });
    const e = OAUTH_ENDPOINTS[provider];
    const params = new URLSearchParams({
      client_id: app.clientId, redirect_uri: this.redirectUri, response_type: 'code', scope: e.scope, state, code_challenge: challenge, code_challenge_method: 'S256',
      ...(provider === 'google' ? { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' } : { prompt: 'select_account', response_mode: 'query' }),
      ...(loginHint ? { login_hint: loginHint } : {}),
    });
    return { url: `${e.authorize(app.directory)}?${params.toString()}`, state };
  }

  /** The provider sent the person back: swap the code for tokens and keep the refresh token for the wizard. */
  async complete(state: string, code: string): Promise<CommOAuthGrantView> {
    const tenantId = requestContext.tenantActor().tenantId;
    const grant = await this.db.tenant((tx) => tx.collection('comm_oauth_grants').findOne({ state, status: 'pending', membership_id: requestContext.tenantActor().membershipId }));
    if (!grant || new Date(grant.expires_at as string) < new Date()) throw Errors.badRequest('oauth_state', 'This sign-in link expired or was already used. Start the connection again.');
    const provider = grant.provider as CommOAuthProvider;
    const app = await this.creds.oauthApp(tenantId, provider);
    if (!app) throw Errors.badRequest('oauth_not_configured', 'The OAuth app keys were removed meanwhile.');
    const verifier = (this.creds.secrets(grant) as { verifier?: string }).verifier ?? '';
    const res = await fetch(OAUTH_ENDPOINTS[provider].token(app.directory), {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15_000),
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri, client_id: app.clientId, client_secret: app.clientSecret, code_verifier: verifier }),
    });
    const json = (await res.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; access_token?: string; error?: string; error_description?: string };
    if (!res.ok || !json.access_token) throw Errors.badRequest('oauth_refused', `${OAUTH_PROVIDER_LABEL[provider]} did not accept the sign-in: ${json.error_description ?? json.error ?? res.status}`);
    if (!json.refresh_token) throw Errors.badRequest('oauth_no_refresh', `${OAUTH_PROVIDER_LABEL[provider]} did not allow offline access. Sign in again and accept every permission asked for.`);
    const claims = idClaims(json.id_token);
    const email = String(claims.email ?? claims.preferred_username ?? claims.upn ?? '').toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw Errors.badRequest('oauth_no_email', 'The provider did not say which email address signed in. Try again, or use a password.');
    await this.db.tenant(async (tx) => {
      await tx.collection('comm_oauth_grants').updateOne({ id: grant.id }, { $set: { status: 'granted', email, display_name: claims.name ?? '', secrets_enc: this.creds.seal({ refreshToken: json.refresh_token }), expires_at: new Date(Date.now() + 60 * 60_000) } });
      await this.audit.record(tx, { action: 'comms.oauth_signed_in', resourceType: 'comm_oauth_grant', resourceId: grant.id as string, metadata: { provider, email } });
    });
    const mail: MailProviderKey = provider === 'google' ? 'google' : 'microsoft365';
    const smtp = MAIL_PROVIDERS[mail].server!;
    return { id: grant.id as string, provider, email, displayName: claims.name ?? '', smtp: { host: smtp.host, port: smtp.port, security: smtp.security }, imap: imapServerFor(mail, smtp)! };
  }
}
