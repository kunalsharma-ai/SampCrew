import type { PlatformTx } from '../../platform/database/mongo.service';

/** A user's active memberships in active workspaces, by workspace name (the workspace picker and switcher). */
export async function activeMembershipsOf(tx: PlatformTx, userId: string) {
  const user = await tx.collection('users').findOne({ id: userId }, { projection: { status: 1 } });
  const memberships = await tx.collection('memberships').find({ user_id: userId, status: 'active' });
  const tenants = new Map((await tx.collection('tenants').find({ id: { $in: memberships.map((m) => m.tenant_id) }, status: 'active' })).map((t) => [t.id as string, t]));
  return memberships
    .filter((m) => tenants.has(m.tenant_id))
    .map((m) => ({ membership_id: m.id as string, tenant_id: m.tenant_id as string, name: tenants.get(m.tenant_id)!.name as string, slug: tenants.get(m.tenant_id)!.slug as string, user_active: user?.status === 'active' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
