import type { PlatformTx, TenantTx } from '../../platform/database/mongo.service';
import { requestContext } from '../../platform/context/request-context';
import { Errors } from '../../platform/http/errors';

/**
 * Edit guard for the access editors. Each editor and target has a revision (access_edit_revisions); a screen loads it
 * with the switches and sends it back with Save. When someone else saved in between, the save is refused with
 * 409 edit_conflict instead of silently overwriting their change. Two saves at the same moment both write the same
 * revision document, so MongoDB lets only one commit; the other runs again, sees the new revision and is refused.
 * A save without a revision (scripts, older screens) is still accepted and moves the revision on.
 *
 * Keys: "workspace_permissions:hr:<group>", "workspace_permissions:employee:all", "feature_levels",
 * "employee_features:<scope>", "console_features".
 */
export async function editRevision(tx: TenantTx | PlatformTx, key: string, tenantId?: string): Promise<number> {
  const row = await tx.collection('access_edit_revisions').findOne(tenantId ? { tenant_id: tenantId, key } : { key });
  return (row?.rev as number | undefined) ?? 0;
}

export async function guardEdit(tx: TenantTx | PlatformTx, key: string, expected: number | null | undefined, tenantId?: string): Promise<number> {
  const table = tx.collection('access_edit_revisions');
  const row = await table.findOne(tenantId ? { tenant_id: tenantId, key } : { key });
  const current = (row?.rev as number | undefined) ?? 0;
  if (expected !== undefined && expected !== null && expected !== current) {
    throw Errors.conflict('edit_conflict', `${row?.updated_by ?? 'Someone else'} saved changes here after you opened this page. Reload to see them, then make your change again.`);
  }
  const by = requestContext.get()?.actor?.label ?? null;
  if (row) await table.updateOne({ id: row.id }, { $set: { rev: current + 1, updated_by: by } });
  else await table.insert({ ...(tenantId ? { tenant_id: tenantId } : {}), key, rev: current + 1, updated_by: by });
  return current + 1;
}
