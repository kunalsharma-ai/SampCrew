import { createHash, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { explainMailError, type CommOAuthProvider, type CommProblem, type MailProviderKey } from '@crew/contracts';
import type { ImapFlowOptions } from 'imapflow';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { decryptField, encryptField } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { isPrivateAddress } from '../integrations/safe-http';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** What a connection's secrets_enc holds: a password, or an OAuth refresh token. Never leaves the server. */
export interface CommSecrets { password?: string; refreshToken?: string }

export const hint = (v: string) => (v.length <= 8 ? '••••' : `••••${v.slice(-4)}`);

/**
 * The providers' OAuth addresses. A test points them at a stand-in server (they are not settings: a company never
 * changes where Google or Microsoft sign people in).
 */
export const OAUTH_ENDPOINTS: Record<CommOAuthProvider, { authorize: (dir: string) => string; token: (dir: string) => string; revoke: string | null; scope: string }> = {
  google: {
    authorize: () => 'https://accounts.google.com/o/oauth2/v2/auth',
    token: () => 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke',
    scope: 'https://mail.google.com/ openid email profile',
  },
  microsoft: {
    authorize: (dir) => `https://login.microsoftonline.com/${encodeURIComponent(dir || 'organizations')}/oauth2/v2.0/authorize`,
    token: (dir) => `https://login.microsoftonline.com/${encodeURIComponent(dir || 'organizations')}/oauth2/v2.0/token`,
    // Microsoft has no token revocation endpoint for this flow: disconnecting deletes the token from SampCrew.
    revoke: null,
    scope: 'offline_access https://outlook.office.com/SMTP.Send https://outlook.office.com/IMAP.AccessAsUser.All openid email profile',
  },
};

export class OAuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthExpiredError';
  }
}

/** A mail server's answer as a problem with a code the health page groups by, and plain words. */
export function classifyMailError(raw: string, provider: MailProviderKey): CommProblem {
  const m = raw || '';
  if (/invalid_grant|token (has been )?(expired|revoked)|AADSTS700082|AADSTS50173|OAuthExpired/i.test(m)) {
    return { code: 'oauth_expired', title: 'The sign-in with the provider expired or was withdrawn', fix: 'Press Reconnect and sign in with the provider again. Passwords changed or access removed in the provider’s account end the sign-in.' };
  }
  if (/\b(421|450|451)\b.*(rate|too many|throttl|limit)|4\.7\.0.*(rate|limit)|Too many (simultaneous )?(connections|login)|THROTTLED|exceeded.*(bandwidth|command|sending)|Daily user sending limit|5\.4\.5|RATELIMIT|Message rate limit/i.test(m)) {
    return { code: 'rate_limit', title: 'The provider is limiting this account for now', fix: 'The provider allows only so many emails or connections per hour or day. SampCrew waits and tries again; send fewer emails at once, or use another account for bulk mail.' };
  }
  if (/OVERQUOTA|quota exceeded|mailbox (is )?full|5\.2\.2|insufficient storage/i.test(m)) {
    return { code: 'quota', title: 'The mailbox is full', fix: 'Delete or archive emails in this mailbox, or ask your email admin for more space.' };
  }
  const p = explainMailError(m, provider);
  const code = /password|app password|sign-in|switched off password/i.test(p.title) ? 'auth'
    : /secure connection/i.test(p.title) ? 'tls'
      : /private network/i.test(p.title) ? 'private'
        : /did not answer|could not find/i.test(p.title) ? 'connection' : 'refused';
  return { code, title: p.title, fix: p.fix.replace(/press Connect/gi, 'press Test').replace(/"Mail server"/g, 'the connection settings') };
}

/** IMAP servers answer differently from SMTP: turn imapflow's errors into the same plain words. */
export function imapErrorText(e: unknown): string {
  const err = e as { message?: string; responseText?: string; authenticationFailed?: boolean; code?: string; serverResponseCode?: string };
  if (err.authenticationFailed) return `Invalid login: ${err.responseText ?? err.message ?? 'authentication failed'}`;
  return [err.code, err.serverResponseCode, err.responseText, err.message].filter(Boolean).join(' ').slice(0, 500) || 'IMAP error';
}

/**
 * Resolves the server name once and connects to that address (keeping the name for the TLS certificate check), so a
 * company's settings cannot reach into the installation's private network, also not by changing DNS later.
 */
export async function resolveServer(host: string, allowPrivate: boolean): Promise<{ address: string; servername: string | undefined }> {
  const address = isIP(host) ? host : (await lookup(host)).address;
  if (!allowPrivate && isPrivateAddress(address)) throw new Error(`${host} points to a private network address, which SampCrew does not connect to`);
  return { address, servername: isIP(host) ? undefined : host };
}

/**
 * Sign-ins of the central connections: decrypts a password only to connect, refreshes OAuth access tokens (kept in
 * memory until a minute before they expire, never stored), and builds nodemailer / imapflow options.
 */
@Injectable()
export class CommCredentials {
  private readonly logger = new Logger('CommCredentials');
  private readonly tokens = new Map<string, { token: string; expires: number; hash: string }>();

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get allowPrivate() {
    return this.config.INTEGRATIONS_ALLOW_PRIVATE_URLS === 'true';
  }

  secrets(row: Doc): CommSecrets {
    if (!row.secrets_enc) return {};
    try {
      return JSON.parse(decryptField(row.secrets_enc as string, this.config.fieldKeys)) as CommSecrets;
    } catch {
      return {};
    }
  }

  seal(s: CommSecrets): string {
    return encryptField(JSON.stringify(s), this.config.fieldKeys);
  }

  /** The OAuth client the company saved for a provider (client secret decrypted here only). */
  async oauthApp(tenantId: string, provider: CommOAuthProvider): Promise<{ clientId: string; clientSecret: string; directory: string } | null> {
    const row = await this.db.platform((tx) => tx.collection('comm_oauth_apps').findOne({ tenant_id: tenantId, provider }));
    if (!row) return null;
    const s = this.secrets(row) as { clientSecret?: string };
    return { clientId: row.client_id as string, clientSecret: s.clientSecret ?? '', directory: (row.directory as string | null) ?? 'organizations' };
  }

  /** Exchanges a refresh token for an access token at the provider's token endpoint. */
  async refresh(tenantId: string, provider: CommOAuthProvider, refreshToken: string): Promise<{ accessToken: string; expiresIn: number; refreshToken?: string; idToken?: string }> {
    const app = await this.oauthApp(tenantId, provider);
    if (!app) throw new OAuthExpiredError('OAuthExpired: the company’s OAuth keys for this provider were removed');
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: app.clientId, client_secret: app.clientSecret, ...(provider === 'microsoft' ? { scope: OAUTH_ENDPOINTS.microsoft.scope } : {}) });
    const res = await fetch(OAUTH_ENDPOINTS[provider].token(app.directory), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(15_000) });
    const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; id_token?: string; error?: string; error_description?: string };
    if (!res.ok || !json.access_token) {
      const reason = `${json.error ?? res.status}: ${json.error_description ?? 'token refresh refused'}`;
      if (json.error === 'invalid_grant' || json.error === 'unauthorized_client' || res.status === 400 || res.status === 401) throw new OAuthExpiredError(`invalid_grant ${reason}`);
      throw new Error(`Token refresh failed (${reason})`);
    }
    return { accessToken: json.access_token, expiresIn: json.expires_in ?? 3600, refreshToken: json.refresh_token, idToken: json.id_token };
  }

  /** A valid access token for an OAuth connection; a rotated refresh token is saved back (encrypted). */
  async accessToken(table: 'comm_smtp_connections' | 'comm_imap_connections', row: Doc): Promise<string> {
    const s = this.secrets(row);
    if (!s.refreshToken || !row.oauth_provider) throw new OAuthExpiredError('OAuthExpired: no sign-in saved');
    const hash = createHash('sha256').update(s.refreshToken).digest('hex').slice(0, 16);
    const cached = this.tokens.get(row.id as string);
    if (cached && cached.hash === hash && cached.expires > Date.now() + 60_000) return cached.token;
    const r = await this.refresh(row.tenant_id as string, row.oauth_provider as CommOAuthProvider, s.refreshToken);
    let keyHash = hash;
    if (r.refreshToken && r.refreshToken !== s.refreshToken) {
      await this.db.platform((tx) => tx.collection(table).updateOne({ id: row.id, tenant_id: row.tenant_id }, { $set: { secrets_enc: this.seal({ refreshToken: r.refreshToken }) } }))
        .catch((e: Error) => this.logger.warn(`Could not save the rotated refresh token of ${row.id as string}: ${e.message}`));
      keyHash = createHash('sha256').update(r.refreshToken).digest('hex').slice(0, 16);
    }
    this.tokens.set(row.id as string, { token: r.accessToken, expires: Date.now() + r.expiresIn * 1000, hash: keyHash });
    return r.accessToken;
  }

  forget(id: string) {
    this.tokens.delete(id);
  }

  /** nodemailer options for a saved SMTP connection (or unsaved settings with a password, for a test). */
  async smtpOptions(row: Doc, plainPassword?: string): Promise<SMTPTransport.Options> {
    const { address, servername } = await resolveServer(row.host as string, this.allowPrivate);
    const security = row.security as 'starttls' | 'tls' | 'none';
    const base: SMTPTransport.Options = {
      host: address, port: row.port as number, secure: security === 'tls', requireTLS: security === 'starttls', ignoreTLS: security === 'none',
      tls: servername ? { servername } : {}, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    };
    const user = (row.username as string) || (row.email as string);
    if (row.auth_method === 'oauth2') return { ...base, auth: { type: 'OAuth2', user, accessToken: await this.accessToken('comm_smtp_connections', row) } };
    const password = plainPassword ?? this.secrets(row).password;
    if (!password && !row.username) return base;
    return { ...base, auth: { user, pass: password ?? '' } };
  }

  /** imapflow options for a saved IMAP connection (or unsaved settings with a password, for a test). */
  async imapOptions(row: Doc, plainPassword?: string): Promise<ImapFlowOptions> {
    const { address, servername } = await resolveServer(row.host as string, this.allowPrivate);
    const security = row.security as 'tls' | 'starttls' | 'none';
    const user = (row.username as string) || (row.email as string);
    const auth = row.auth_method === 'oauth2'
      ? { user, accessToken: await this.accessToken('comm_imap_connections', row) }
      : { user, pass: plainPassword ?? this.secrets(row).password ?? '' };
    return {
      host: address, port: row.port as number, secure: security === 'tls', doSTARTTLS: security === 'starttls' ? true : security === 'none' ? false : undefined,
      tls: servername ? { servername } : {}, auth, logger: false, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000,
      emitLogs: false, disableAutoIdle: true,
    } as ImapFlowOptions;
  }

  /** PKCE verifier and challenge for an OAuth sign-in. */
  static pkce() {
    const verifier = randomBytes(32).toString('base64url');
    return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
  }
}
