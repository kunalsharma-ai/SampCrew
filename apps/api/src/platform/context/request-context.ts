import { AsyncLocalStorage } from 'node:async_hooks';
import type { ClientSession } from 'mongodb';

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

/**
 * A password-confirmed delete in progress (Recently deleted): what the database layer copies goes to this batch, and
 * files the delete removes are kept (named here) until the batch is purged.
 */
export interface DeleteBatchContext {
  id: string;
  label: string;
  area: string | null;
  kind?: string | null;
  source: 'delete' | 'bulk' | 'fields';
  /** The level of the person deleting (who may see and restore it). */
  level?: 'super' | 'hr' | 'employee';
  expiresAt: Date;
  /** Transactions of the request that wrote items, in commit order. */
  txCount: number;
  /** Items written so far. */
  items: number;
  /** Storage keys the delete removed: kept until the batch is purged. */
  files: string[];
}

export interface RequestContext {
  requestId: string;
  deleteBatch?: DeleteBatchContext;
  ip?: string;
  userAgent?: string;
  actor?: TenantActor | PlatformActor;
  /** Database work done for this request (Server-Timing header and the slow request log). */
  timing?: DbTiming;
  /**
   * Runs as the last step of every transaction of this request, before it commits; throwing undoes that transaction.
   * A change from the Master Console saves its result here, and a preview of one stops here (modules/master).
   */
  beforeCommit?: (tx: { session: ClientSession; auditActions: string[] }, wrote: boolean) => Promise<void>;
}

/** How many transactions and database commands a request ran, and how long its transactions took in total. */
export interface DbTiming {
  transactions: number;
  commands: number;
  /** Commands that wrote something. */
  writes?: number;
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
