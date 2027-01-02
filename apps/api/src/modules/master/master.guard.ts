import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { createPublicKey } from 'node:crypto';
import type { Request } from 'express';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { createVerifier, MasterAuthError } from './signing';
import { CONNECTION_SCOPE, LISTS, SCOPES, STATS_SCOPE } from './manifest';

export const MASTER_APP_KEY = 'sampcrew';
/** Not a Console admin: no row in platform_admins has this id, so nothing can be assigned to it or signed in with it. */
const MASTER_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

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
    const req = ctx.switchToHttp().getRequest<Request>();
    const claims = await this.verify({ authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: '' }).catch((e: unknown) => {
      throw e instanceof MasterAuthError ? Errors.unauthorized(e.message) : e;
    });
    const route = req.path.split('/').pop()!;
    const needed = route === 'manifest' || route === 'health' ? CONNECTION_SCOPE : route === 'stats' ? STATS_SCOPE : LISTS.find((l) => l.resource === route)?.scope;
    if (!needed) throw Errors.notFound('Route');
    if (claims.scope !== needed) throw Errors.forbidden('The request was signed for another scope');
    requestContext.setActor({
      kind: 'platform_admin', adminId: MASTER_ACTOR_ID, role: 'master_console', permissions: SCOPES.find((s) => s.key === needed)?.permissions ?? [],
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
