import type { TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { requestContext } from '../../platform/context/request-context';
import { isSuperWorkspace } from '../communication/identity';

/**
 * Mail setup belongs to the Super Workspace only (16 December 2026, Kunal: "mail setup page under the super admin
 * page"). HR and Employee Workspaces send through what it sets up, and never see the connections or their passwords.
 */
export async function requireSuperWorkspace(tx: TenantTx, what = 'Only the Super Workspace sets up mail'): Promise<{ membershipId: string; name: string }> {
  const a = requestContext.tenantActor();
  if (!(await isSuperWorkspace(tx, a.membershipId))) throw Errors.forbiddenCode('super_workspace_only', what);
  return { membershipId: a.membershipId, name: a.label };
}
