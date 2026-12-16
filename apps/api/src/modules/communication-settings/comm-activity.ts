// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

interface CollectionLike { collection: (name: string) => { insert: (row: Doc) => Promise<unknown> } }

export interface ActivityEntry {
  /** Needed outside a workspace request (the sender). */
  tenantId?: string;
  kind: 'smtp' | 'config';
  event: string;
  outcome?: 'ok' | 'failed' | 'info';
  summary: string;
  detail?: string | null;
  connection?: { id: string; name: string } | null;
  actor?: { membershipId: string | null; name: string | null } | null;
}

/** Writes one line of the Mail setup delivery log. Never takes passwords, tokens or bodies. */
export async function logActivity(tx: CollectionLike, e: ActivityEntry): Promise<void> {
  await tx.collection('comm_activity').insert({
    ...(e.tenantId ? { tenant_id: e.tenantId } : {}),
    kind: e.kind, event: e.event, outcome: e.outcome ?? 'info', summary: e.summary.slice(0, 500), detail: e.detail ? e.detail.slice(0, 1000) : null,
    account_id: null, account_email: null, connection_id: e.connection?.id ?? null, connection_name: e.connection?.name ?? null,
    groups: ['super'], actor_membership_id: e.actor?.membershipId ?? null, actor_name: e.actor?.name ?? null,
  });
}
