import type { PlatformTx, TenantTx } from '../../platform/database/mongo.service';
import { superWorkspaceMembers } from '../communication/identity';

type AnyTx = TenantTx | PlatformTx;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** HR Workspace admins who look after an HR Workspace (null: the company-wide HR team). */
export async function hrHandlers(tx: AnyTx, tenantId: string, hrWorkspaceId: string | null): Promise<string[]> {
  const role = await tx.collection('roles').findOne({ tenant_id: tenantId, is_system: true, key: 'hr_workspace' }, { projection: { _id: 1 } });
  if (!role) return [];
  const rows = await tx.collection('role_assignments').find({ tenant_id: tenantId, role_id: role.id }, { projection: { membership_id: 1, constraints: 1 } });
  const ids = rows
    .filter((r) => {
      const named = (r.constraints?.hrWorkspaceIds as string[] | undefined) ?? [];
      return !named.length || (!!hrWorkspaceId && named.includes(hrWorkspaceId));
    })
    .map((r) => r.membership_id as string);
  if (!ids.length) return [];
  return tx.collection('memberships').distinct<string>('id', { tenant_id: tenantId, id: { $in: [...new Set(ids)] }, status: 'active' });
}

/** Who answers a query on the company side (Console-route queries: nobody in the company). */
export async function queryHandlers(tx: AnyTx, q: Doc): Promise<string[]> {
  if (q.route === 'console') return [];
  if (q.route === 'super') return superWorkspaceMembers(tx, q.tenant_id);
  return hrHandlers(tx, q.tenant_id, q.hr_workspace_id ?? null);
}
