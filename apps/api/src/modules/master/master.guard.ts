import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { createPublicKey } from 'node:crypto';
import type { Request } from 'express';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { createVerifier, MasterAuthError } from './signing';
import { COMMANDS } from './commands';
import { LISTS } from './lists';
import { CONNECTION_SCOPE, EMAIL_READ, EMAIL_WRITE, IDENTITY_READ, IDENTITY_WRITE, LAUNCH_SCOPE, OIDC_READ, OIDC_WRITE, SCOPES, STATS_SCOPE, TRIAL_READ, TRIAL_START, TRIAL_WRITE } from './manifest';

export const MASTER_APP_KEY = 'sampcrew';
/**
 * MASTER_CONSOLE_KEYS: "<key id>=<public key>", comma-separated (two while a key is being replaced). The public key is
 * the line between BEGIN and END of the key the Master Console shows. Nothing set means the API is off.
 */
export function masterKeys(setting: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of (setting ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [, id, key] = /^([\w-]+)=([A-Za-z0-9+/]+=*)$/.exec(entry) ?? [];
    if (!id || !key) throw new Error('each entry must look like k_1a2b3c=MCowBQYDK2VwAyEA...');
    const pem = `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----\n`;
    if (createPublicKey(pem).asymmetricKeyType !== 'ed25519') throw new Error(`${id} is not an Ed25519 public key`);
    out[id] = pem;
  }
  return out;
}

/** The one scope a route needs. For a change it is the scope of the command in the body. */
function scopeOf(method: string, [route = '', ...rest]: string[], body: unknown): string | undefined {
  const path = [route, ...rest].join('/');
  if (method === 'POST') {
    if (path === 'commands') return COMMANDS.find((c) => c.type === (body as { type?: unknown } | undefined)?.type)?.scope;
    return ({ email: EMAIL_WRITE, 'email/test': EMAIL_WRITE, launch: LAUNCH_SCOPE, trial: TRIAL_WRITE, 'trial/start': TRIAL_START, 'plan-catalogue': 'plans.manage', oidc: OIDC_WRITE, 'oidc/test': OIDC_WRITE, 'identity/find': IDENTITY_READ, 'identity/state': IDENTITY_WRITE } as Record<string, string>)[path];
  }
  if (path === 'manifest' || path === 'health') return CONNECTION_SCOPE;
  if (path === 'stats') return STATS_SCOPE;
  if (path === 'email') return EMAIL_READ;
  if (path === 'plan-catalogue') return 'plans.read';
  if (path === 'oidc') return OIDC_READ;
  if (path === 'trial') return TRIAL_READ;
  const list = LISTS.find((l) => l.resource === route);
  return rest.length === 0 || (rest.length === 1 && list?.details) ? list?.scope : undefined;
}

/**
 * Lets in only requests the Master Samp Console signed for this application, this exact route and this minute, each
 * once. While it is off every route answers 404, as if it did not exist. The request then runs with only the Console
 * permissions its scope needs, so the Console's services apply their own limits to it.
 */
@Injectable()
export class MasterGuard implements CanActivate {
  private readonly verify: ReturnType<typeof createVerifier> | null = null;
  private nextPrune = 0;

  constructor(private readonly db: DatabaseService) {
    try {
      const publicKeys = masterKeys(process.env.MASTER_CONSOLE_KEYS);
      if (Object.keys(publicKeys).length) this.verify = createVerifier({ app: MASTER_APP_KEY, publicKeys, rememberOnce: (jti, until) => this.once(jti, until) });
    } catch (e) {
      // A mistake here must not stop SampCrew itself: the connection stays off.
      new Logger('MasterConsole').error(`MASTER_CONSOLE_KEYS is not valid, so the Master Console connection is off: ${(e as Error).message}`);
    }
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.verify) throw Errors.notFound('Route');
    const req = ctx.switchToHttp().getRequest<Request & { rawBody?: Buffer }>();
    const claims = await this.verify({ authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: req.rawBody?.length ? req.rawBody : '' }).catch((e: unknown) => {
      throw e instanceof MasterAuthError ? Errors.unauthorized(e.message) : e;
    });
    const needed = scopeOf(req.method, req.path.replace(/\/$/, '').split('/master/v1/')[1]?.split('/') ?? [], req.body);
    if (!needed) throw Errors.notFound('Route');
    if (claims.scope !== needed) throw Errors.forbidden('The request was signed for another scope');
    requestContext.setActor({
      // No Console admin did this, so there is no id to store; the label says who it was.
      kind: 'platform_admin', adminId: null as unknown as string, role: 'master_console', permissions: SCOPES.find((s) => s.key === needed)?.permissions ?? [],
      sessionId: `master:${claims.jti}`, mfa: true, label: `Master Console: ${claims.name}`,
    });
    return true;
  }

  /** Kept in the database, so a request cannot be repeated against another API server either. */
  private async once(jti: string, until: Date): Promise<boolean> {
    try {
      await this.db.platform(async (tx) => { await tx.collection('master_request_ids').insert({ jti, expires_at: until }); });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') return false;
      throw e;
    }
    if (Date.now() > this.nextPrune) {
      this.nextPrune = Date.now() + 3_600_000;
      await this.db.platform((tx) => tx.collection('master_request_ids').delete({ expires_at: { $lt: new Date() } }));
    }
    return true;
  }
}
