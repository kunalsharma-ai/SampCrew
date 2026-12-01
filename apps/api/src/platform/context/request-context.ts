import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantActor {
  kind: 'user';
  userId: string;
  tenantId: string;
  membershipId: string;
  sessionId: string;
  mfa: boolean;
  label: string;
  /** The app the session was opened in (web, mobile, or api for programmatic sign-ins). Absent for API keys. */
  client?: 'web' | 'mobile' | 'api';
  /** Set when the request was made with a workspace API key: it acts as its creator, limited to these permissions. */
  apiKey?: { id: string; scopes: readonly string[] };
}

export interface PlatformActor {
  kind: 'platform_admin';
  adminId: string;
  role: string;
  /** The role's permissions, read from platform_roles for this request (so a role change applies at once). */
  permissions: readonly string[];
  sessionId: string;
  mfa: boolean;
  label: string;
}

export interface RequestContext {
  requestId: string;
  ip?: string;
  userAgent?: string;
  actor?: TenantActor | PlatformActor;
  /** Database work done for this request (Server-Timing header and the slow request log). */
  timing?: DbTiming;
}

/** How many transactions and database commands a request ran, and how long its transactions took in total. */
export interface DbTiming {
  transactions: number;
  commands: number;
  ms: number;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const requestContext = {
  run<T>(ctx: RequestContext, fn: () => T): T {
    return storage.run(ctx, fn);
  },
  get(): RequestContext | undefined {
    return storage.getStore();
  },
  tenantActor(): TenantActor {
    const a = storage.getStore()?.actor;
    if (!a || a.kind !== 'user') throw new Error('No tenant actor in request context');
    return a;
  },
  platformActor(): PlatformActor {
    const a = storage.getStore()?.actor;
    if (!a || a.kind !== 'platform_admin') throw new Error('No platform actor in request context');
    return a;
  },
  setActor(actor: TenantActor | PlatformActor) {
    const store = storage.getStore();
    if (store) store.actor = actor;
  },
};
