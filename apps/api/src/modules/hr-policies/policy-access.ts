import {
  CENTRAL_GROUP, DEFAULT_AUDIENCE, DEFAULT_POLICY_SETTINGS, POLICIES_SWITCH, POLICY_CONCERNS_SWITCH, POLICY_REPORTS_SWITCH, audienceMatches, clausesFor, indiaDay,
  policyAckStatus, policyAudience, type PolicyAckStatus, type PolicyAudience, type PolicyLevel, type PolicySettingsInput, type PolicySnapshot, type PolicyViewer,
} from '@crew/contracts';
import { requestContext } from '../../platform/context/request-context';
import type { TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { accessLevels } from '../employees/employee-view';
import { hrGroupsOf, hrSwitchOn } from '../workspace-control/hand-over';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Doc = Record<string, any>;

/** Who is asking, and what they may do with HR policies. */
export interface PolicyActor {
  membershipId: string;
  level: PolicyLevel;
  isSuper: boolean;
  /** HR Workspace groups the person looks after ("central" = the whole company). */
  hrGroups: string[];
  employee: Doc | null;
  viewer: PolicyViewer;
  /** Create and edit policies (Super Workspace, or an HR Workspace handed admin.policies). */
  canManage: boolean;
  /** Compliance dashboards and reports (Super Workspace, or HR with policies.reports, for the people it looks after). */
  canReports: boolean;
  /** Answer concerns (Super Workspace, or HR with policies.concerns). */
  canConcerns: boolean;
}

export async function policyActor(tx: TenantTx): Promise<PolicyActor> {
  const me = requestContext.tenantActor().membershipId;
  const level = (await accessLevels(tx, [me])).get(me) ?? 'employee';
  const isSuper = level === 'super';
  // One after the other: the first read of a transaction starts it.
  const employee = (await tx.collection('employees').findOne({ membership_id: me, status: { $ne: 'exited' } })) ?? null;
  const hrGroups = level === 'hr' ? await hrGroupsOf(tx, me) : [];
  const on = async (key: string) => isSuper || (level === 'hr' && (await hrSwitchOn(tx, hrGroups, key)));
  return {
    membershipId: me, level, isSuper, hrGroups, employee,
    viewer: viewerOf(level, employee),
    canManage: await on(POLICIES_SWITCH),
    canReports: await on(POLICY_REPORTS_SWITCH),
    canConcerns: await on(POLICY_CONCERNS_SWITCH),
  };
}

export function viewerOf(level: PolicyLevel, e: Doc | null | undefined): PolicyViewer {
  return {
    level,
    employeeId: (e?.id as string | undefined) ?? null,
    departmentId: (e?.current_department_id as string | undefined) ?? null,
    designationId: (e?.current_designation_id as string | undefined) ?? null,
    hrWorkspaceId: (e?.hr_workspace_id as string | undefined) ?? null,
  };
}

export const NOT_MANAGER = 'Only the Super Workspace creates and edits HR policies, or an HR Workspace it handed HR policies to';
export function requireManage(a: PolicyActor) {
  if (!a.canManage) throw Errors.forbidden(NOT_MANAGER);
}
export function requireSuper(a: PolicyActor, what = 'Only the Super Workspace does this') {
  if (!a.isSuper) throw Errors.forbidden(what);
}
export function requireReports(a: PolicyActor) {
  if (!a.canReports) throw Errors.forbidden('Your Super Workspace has not given your HR Workspace the HR policy reports');
}

/** Employees filter for the people an actor's reports cover: everyone for the Super Workspace and central HR. */
export function scopeFilter(a: PolicyActor): Doc {
  if (a.isSuper || a.hrGroups.includes(CENTRAL_GROUP)) return {};
  if (!a.hrGroups.length) return { id: { $in: a.employee ? [a.employee.id] : [] } };
  return { hr_workspace_id: { $in: a.hrGroups } };
}

/** Whether an employee record is one the actor's reports cover. */
export function inScope(a: PolicyActor, e: Doc | null | undefined): boolean {
  if (a.isSuper || a.hrGroups.includes(CENTRAL_GROUP)) return true;
  if (!e) return false;
  return Boolean(e.hr_workspace_id && a.hrGroups.includes(e.hr_workspace_id as string));
}

export function audienceOf(raw: unknown): PolicyAudience {
  const r = policyAudience.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_AUDIENCE;
}

export async function policySettings(tx: TenantTx): Promise<PolicySettingsInput & { rev: number }> {
  const row = await tx.collection('hr_policy_settings').findOne({});
  return { ...DEFAULT_POLICY_SETTINGS, ...((row?.settings ?? {}) as Partial<PolicySettingsInput>), rev: Number(row?.rev ?? 0) };
}

/** The next number of a company's policy codes (POL-0001 ...), never reused. */
export async function nextPolicySeq(tx: TenantTx): Promise<number> {
  const t = tx.collection('hr_policy_settings');
  if (!(await t.exists({}))) await t.insert({ settings: {}, seq: 0 });
  const row = await t.updateAndGet({}, { $inc: { seq: 1 } });
  return Number(row?.seq ?? 1);
}

/** A published policy as HR and Employee Workspaces see it: the head's live settings and its latest version. */
export interface LivePolicy {
  head: Doc;
  audience: PolicyAudience;
  version: number;
  versionId: string;
  publishedAt: string;
  snapshot: PolicySnapshot;
  changeSummary: string;
  diff: Doc;
  /** The latest version that asked for a fresh acknowledgment: an acknowledgment of it or later counts. */
  baseline: number;
}

/**
 * Published, visible, not deleted and not expired policies with their latest version. `includeHidden` (managers)
 * keeps hidden ones too.
 */
export async function livePolicies(tx: TenantTx, opts: { includeHidden?: boolean; ids?: string[] } = {}): Promise<LivePolicy[]> {
  const today = indiaDay();
  const filter: Doc = { status: 'published', deleted_at: null, version: { $gt: 0 } };
  if (!opts.includeHidden) filter.visible = true;
  if (opts.ids) filter.id = { $in: opts.ids };
  const heads = (await tx.collection('hr_policies').find(filter, { sort: { category: 1, seq: 1 } })).filter((h) => !h.expires_on || h.expires_on >= today);
  if (!heads.length) return [];
  const versions = await tx.collection('hr_policy_versions').find({ policy_id: { $in: heads.map((h) => h.id) } }, { sort: { version: 1 } });
  const byPolicy = new Map<string, Doc[]>();
  for (const v of versions) byPolicy.set(v.policy_id, [...(byPolicy.get(v.policy_id) ?? []), v]);
  const out: LivePolicy[] = [];
  for (const h of heads) {
    const list = byPolicy.get(h.id) ?? [];
    const latest = list.find((v) => v.version === h.version) ?? list[list.length - 1];
    if (!latest) continue;
    const baseline = Math.max(1, ...list.filter((v) => v.fresh_ack && v.version <= latest.version).map((v) => v.version as number));
    out.push({
      head: h, audience: audienceOf(h.audience), version: latest.version as number, versionId: latest.id as string,
      publishedAt: new Date(latest.published_at).toISOString(), snapshot: latest.snapshot as PolicySnapshot,
      changeSummary: (latest.change_summary as string) ?? '', diff: (latest.diff ?? {}) as Doc, baseline,
    });
  }
  return out;
}

/** Whether a published policy applies to a person (and is shown to them). */
export const appliesTo = (p: LivePolicy, v: PolicyViewer) => audienceMatches(p.audience, v);

/** The clauses of a policy one person sees. */
export const visibleClauses = (p: LivePolicy, v: PolicyViewer) => clausesFor(p.snapshot, v);

/** Status of one person and one policy. */
export function statusFor(p: LivePolicy, acked: readonly number[], openConcern: boolean, today = indiaDay()): PolicyAckStatus {
  return policyAckStatus({ ackRequired: Boolean(p.head.ack_required), baseline: p.baseline, ackedVersions: acked, openConcern, deadline: (p.head.ack_deadline as string | null) ?? null, today });
}

/** Acknowledged versions and open concerns of some people, by membership and policy. */
export async function ackState(tx: TenantTx, membershipIds: string[], policyIds: string[]) {
  const acks = membershipIds.length && policyIds.length
    ? await tx.collection('hr_policy_acknowledgments').find({ membership_id: { $in: membershipIds }, policy_id: { $in: policyIds } }, { sort: { acknowledged_at: 1 } })
    : [];
  const concerns = membershipIds.length && policyIds.length
    ? await tx.collection('hr_policy_concerns').find({ membership_id: { $in: membershipIds }, policy_id: { $in: policyIds }, status: 'open' }, { projection: { membership_id: 1, policy_id: 1 } })
    : [];
  const versions = new Map<string, number[]>();
  const last = new Map<string, Doc>();
  for (const a of acks) {
    const k = `${a.membership_id}:${a.policy_id}`;
    versions.set(k, [...(versions.get(k) ?? []), a.version as number]);
    last.set(k, a);
  }
  const open = new Set(concerns.map((c) => `${c.membership_id}:${c.policy_id}`));
  return { versions, last, open };
}

export interface PolicyPerson {
  membershipId: string;
  employee: Doc;
  level: PolicyLevel;
  viewer: PolicyViewer;
}

/** Current employees with a sign-in (they can acknowledge), with their workspace level. */
export async function loadPeople(tx: TenantTx, filter: Doc = {}): Promise<PolicyPerson[]> {
  const rows = await tx.collection('employees').find({ ...filter, status: { $ne: 'exited' }, membership_id: { $ne: null } }, { sort: { first_name: 1, last_name: 1 } });
  const active = new Set(await tx.collection('memberships').distinct<string>('id', { id: { $in: rows.map((r) => r.membership_id) }, status: 'active' }));
  const people = rows.filter((r) => active.has(r.membership_id as string));
  const levels = await accessLevels(tx, people.map((r) => r.membership_id));
  return people.map((e) => {
    const level = levels.get(e.membership_id as string) ?? 'employee';
    return { membershipId: e.membership_id as string, employee: e, level, viewer: viewerOf(level, e) };
  });
}

/** Memberships a published policy reaches (for notices). */
export async function audienceMembers(tx: TenantTx, p: LivePolicy | { audience: PolicyAudience }): Promise<string[]> {
  return (await loadPeople(tx)).filter((x) => audienceMatches(p.audience, x.viewer)).map((x) => x.membershipId);
}
