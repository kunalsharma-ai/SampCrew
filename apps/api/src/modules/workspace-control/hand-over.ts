import { CENTRAL_GROUP, workspacePermissionItems, workspacePermissionOn } from '@crew/contracts';
import { requestContext } from '../../platform/context/request-context';
import type { TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { isSuperWorkspace } from '../communication/identity';

/**
 * Areas the Super Workspace hands to HR Workspaces (Admin Control Centre, 1 December 2026). The Super Workspace has
 * universal rights; an HR Workspace changes an area only while the area's Workspace Permissions switch is on for it
 * (saved per HR Workspace, or "central" for the company-wide HR team; a switch never saved has its registry default).
 */

/** The HR Workspace groups a member's HR Workspace role covers ("central" when it names none), or [] without one. */
export async function hrGroupsOf(tx: TenantTx, membershipId: string): Promise<string[]> {
  const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
  if (!hrRole) return [];
  const mine = await tx.collection('role_assignments').find({ membership_id: membershipId, role_id: hrRole.id }, { projection: { constraints: 1 } });
  if (!mine.length) return [];
  return mine.some((r) => !((r.constraints?.hrWorkspaceIds ?? []) as string[]).length)
    ? [CENTRAL_GROUP]
    : [...new Set(mine.flatMap((r) => (r.constraints?.hrWorkspaceIds ?? []) as string[]))];
}

/** Whether a Workspace Permissions switch of the HR Workspace level is on in at least one of these groups. */
export async function hrSwitchOn(tx: TenantTx, groups: readonly string[], key: string): Promise<boolean> {
  const it = workspacePermissionItems('hr').find((i) => i.key === key);
  if (!it || !groups.length) return false;
  const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace', subject_id: { $in: [...groups] } }, { projection: { subject_id: 1, permissions: 1 } });
  return groups.some((g) => workspacePermissionOn(it, saved.find((r) => r.subject_id === g)?.permissions as Record<string, unknown> | undefined));
}

/** The Super Workspace, or an HR Workspace person whose HR Workspace was handed the area. Nobody else. */
export async function mayManageArea(tx: TenantTx, key: string): Promise<boolean> {
  const actor = requestContext.get()?.actor;
  if (!actor || actor.kind !== 'user') return false;
  const me = requestContext.tenantActor().membershipId;
  if (await isSuperWorkspace(tx, me)) return true;
  return hrSwitchOn(tx, await hrGroupsOf(tx, me), key);
}

export async function requireArea(tx: TenantTx, key: string, message: string): Promise<void> {
  if (!(await mayManageArea(tx, key))) throw Errors.forbidden(message);
}
