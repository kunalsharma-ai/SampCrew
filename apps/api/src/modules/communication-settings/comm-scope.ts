import {
  CENTRAL_GROUP, COMM_DELEGATION_KEYS, COMM_GROUP_SUPER, commGroupLabel, NO_DELEGATION,
  type CommDelegation, type CommDelegationKey, type CommScope,
} from '@crew/contracts';
import { requestContext } from '../../platform/context/request-context';
import type { TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { isSuperWorkspace } from '../communication/identity';
import { hrGroupsOf } from '../workspace-control/hand-over';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * Who is asking, in Communication Settings terms: the Super Workspace (everything), an HR Workspace person (only what
 * the Super Workspace handed each of their HR groups) or an Employee Workspace person (nothing here; only the email
 * accounts they were given, on the Email page).
 *
 * The rules, enforced on the server for every call:
 *  - A connection or account belongs to one workspace (owner_group). An HR person may change it only when it belongs to
 *    one of their HR groups and that group has Manage SMTP / Manage IMAP. Other HR groups' accounts are invisible.
 *  - An HR person assigns only accounts owned by or allocated to their group (Assign accounts), only to Employee
 *    Workspace people of that group, and changes or revokes their access only with Change employee permissions.
 */
export interface CommActor {
  membershipId: string;
  name: string;
  level: 'super' | 'hr' | 'employee';
  groups: string[];
  perGroup: Map<string, CommDelegation>;
  abilities: CommDelegation;
}

export const delegationOf = (row: Doc | null | undefined): CommDelegation => ({
  manageSmtp: Boolean(row?.manage_smtp), manageImap: Boolean(row?.manage_imap), connectOwn: Boolean(row?.connect_own),
  assignEmployees: Boolean(row?.assign_employees), changeEmployeePermissions: Boolean(row?.change_employee_permissions), viewActivity: Boolean(row?.view_activity),
});

export const DELEGATION_COLUMN: Record<CommDelegationKey, string> = {
  manageSmtp: 'manage_smtp', manageImap: 'manage_imap', connectOwn: 'connect_own', assignEmployees: 'assign_employees',
  changeEmployeePermissions: 'change_employee_permissions', viewActivity: 'view_activity',
};

export async function commActor(tx: TenantTx, membershipId = requestContext.tenantActor().membershipId): Promise<CommActor> {
  const name = requestContext.get()?.actor && requestContext.tenantActor().membershipId === membershipId ? requestContext.tenantActor().label : 'Someone';
  if (await isSuperWorkspace(tx, membershipId)) {
    const all = Object.fromEntries(COMM_DELEGATION_KEYS.map((k) => [k, true])) as CommDelegation;
    return { membershipId, name, level: 'super', groups: [], perGroup: new Map(), abilities: all };
  }
  const groups = await hrGroupsOf(tx, membershipId);
  if (!groups.length) return { membershipId, name, level: 'employee', groups: [], perGroup: new Map(), abilities: { ...NO_DELEGATION } };
  const rows = await tx.collection('comm_delegations').find({ group_id: { $in: groups } });
  const perGroup = new Map(groups.map((g) => [g, delegationOf(rows.find((r) => r.group_id === g))]));
  const abilities = Object.fromEntries(COMM_DELEGATION_KEYS.map((k) => [k, [...perGroup.values()].some((d) => d[k])])) as CommDelegation;
  return { membershipId, name, level: 'hr', groups, perGroup, abilities };
}

/** The groups where the actor holds an ability (every group for the Super Workspace: callers pass null to mean all). */
export function groupsWith(a: CommActor, ability: CommDelegationKey): string[] | null {
  if (a.level === 'super') return null;
  return a.groups.filter((g) => a.perGroup.get(g)?.[ability]);
}

export function can(a: CommActor, ability: CommDelegationKey, group: string): boolean {
  if (a.level === 'super') return true;
  return Boolean(a.perGroup.get(group)?.[ability]);
}

/** Any Communication Settings ability at all (the page opens). */
export function requireAdmin(a: CommActor) {
  if (a.level === 'super') return;
  if (a.level === 'hr' && COMM_DELEGATION_KEYS.some((k) => a.abilities[k])) return;
  throw Errors.forbiddenCode('comms_not_delegated', a.level === 'hr'
    ? 'Your Super Workspace has not handed any email settings to your HR Workspace yet. Ask them under Communication Settings > Email Permissions & Access Control.'
    : 'Communication Settings are for the Super Workspace and the HR Workspaces it allows. Your email accounts are on the Email page.');
}

export function requireSuper(a: CommActor, what = 'Only the Super Workspace can do this') {
  if (a.level !== 'super') throw Errors.forbiddenCode('super_workspace_only', what);
}

/** The HR group names (and the two fixed ones) for labels. */
export async function groupNames(tx: TenantTx): Promise<Map<string, string>> {
  const spaces = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { projection: { name: 1 } });
  return new Map<string, string>([[COMM_GROUP_SUPER, 'Super Workspace'], [CENTRAL_GROUP, 'Company HR team'], ...spaces.map((w) => [w.id as string, w.name as string] as [string, string])]);
}

/** Accounts an HR person may see: owned by, or allocated to, one of their groups where they hold any ability. */
export async function visibleAccountIds(tx: TenantTx, a: CommActor): Promise<string[] | null> {
  if (a.level === 'super') return null;
  const mine = a.groups.filter((g) => COMM_DELEGATION_KEYS.some((k) => a.perGroup.get(g)?.[k]));
  if (!mine.length) return [];
  const owned = await tx.collection('comm_accounts').distinct<string>('id', { owner_group: { $in: mine } });
  const allocated = await tx.collection('comm_allocations').distinct<string>('account_id', { group_id: { $in: mine } });
  return [...new Set([...owned, ...allocated])];
}

/** The groups an account belongs to: its owner and every allocation. */
export async function accountGroups(tx: TenantTx, account: Doc): Promise<string[]> {
  const alloc = await tx.collection('comm_allocations').distinct<string>('group_id', { account_id: account.id });
  return [...new Set([account.owner_group as string, ...alloc])];
}

/** Whether the actor may give people access to this account (and in which of their groups). */
export async function assignGroupsFor(tx: TenantTx, a: CommActor, account: Doc, ability: 'assignEmployees' | 'changeEmployeePermissions'): Promise<string[] | null> {
  if (a.level === 'super') return null;
  const groups = await accountGroups(tx, account);
  return groups.filter((g) => can(a, ability, g));
}

/**
 * Whether a person is an Employee Workspace person of one of these HR groups (central: anyone not in an HR
 * Workspace, and anyone at all for the company HR team, as everywhere else in SampCrew).
 */
export async function isEmployeeOfGroups(tx: TenantTx, membershipId: string, groups: string[]): Promise<boolean> {
  if (!groups.length) return false;
  if (await isSuperWorkspace(tx, membershipId)) return false;
  if ((await hrGroupsOf(tx, membershipId)).length) return false;
  if (groups.includes(CENTRAL_GROUP)) return true;
  const e = await tx.collection('employees').findOne({ membership_id: membershipId }, { projection: { hr_workspace_id: 1 } });
  return Boolean(e?.hr_workspace_id && groups.includes(e.hr_workspace_id as string));
}

export function scopeView(a: CommActor, names: Map<string, string>): CommScope {
  const label = (id: string) => commGroupLabel(id, names);
  const all = [...names.keys()];
  const ownerGroups = a.level === 'super' ? all : a.groups.filter((g) => a.perGroup.get(g)?.manageSmtp || a.perGroup.get(g)?.manageImap || a.perGroup.get(g)?.connectOwn);
  return {
    level: a.level,
    groups: a.groups.map((id) => ({ id, name: label(id) })),
    abilities: a.abilities,
    ownerChoices: ownerGroups.map((id) => ({ id, name: label(id) })),
    groupChoices: (a.level === 'super' ? all : a.groups).map((id) => ({ id, name: label(id) })),
  };
}
