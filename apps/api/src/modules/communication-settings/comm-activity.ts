// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

interface CollectionLike { collection: (name: string) => { insert: (row: Doc) => Promise<unknown>; distinct: <V = unknown>(field: string, filter?: Doc) => Promise<V[]>; findOne: (f: Doc, o?: Doc) => Promise<Doc | undefined> } }

export interface ActivityEntry {
  /** Needed outside a workspace request (sender, sync worker). */
  tenantId?: string;
  kind: 'smtp' | 'imap' | 'access' | 'config' | 'mail';
  event: string;
  outcome?: 'ok' | 'failed' | 'info';
  summary: string;
  detail?: string | null;
  account?: { id: string; email: string; owner_group?: string } | null;
  connection?: { id: string; name: string; owner_group?: string } | null;
  actor?: { membershipId: string | null; name: string | null } | null;
}

/**
 * Writes one line of the email activity log. The workspaces the account belongs to are copied onto the line, so an
 * HR Workspace's log shows its own accounts only, also after an account moves. Never takes passwords, tokens or bodies.
 */
export async function logActivity(tx: CollectionLike, e: ActivityEntry): Promise<void> {
  const groups = new Set<string>(['super']);
  if (e.account?.owner_group) groups.add(e.account.owner_group);
  if (e.connection?.owner_group) groups.add(e.connection.owner_group);
  if (e.account?.id) {
    const filter: Doc = { account_id: e.account.id, ...(e.tenantId ? { tenant_id: e.tenantId } : {}) };
    for (const g of await tx.collection('comm_allocations').distinct<string>('group_id', filter)) groups.add(g);
  }
  await tx.collection('comm_activity').insert({
    ...(e.tenantId ? { tenant_id: e.tenantId } : {}),
    kind: e.kind, event: e.event, outcome: e.outcome ?? 'info', summary: e.summary.slice(0, 500), detail: e.detail ? e.detail.slice(0, 1000) : null,
    account_id: e.account?.id ?? null, account_email: e.account?.email ?? null, connection_id: e.connection?.id ?? null, connection_name: e.connection?.name ?? null,
    groups: [...groups], actor_membership_id: e.actor?.membershipId ?? null, actor_name: e.actor?.name ?? null,
  });
}
