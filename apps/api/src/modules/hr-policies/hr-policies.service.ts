import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  DEFAULT_AUDIENCE, POLICY_ACK_STATUSES, POLICY_LIBRARY_UPDATED_ON, POLICY_TEMPLATES, audienceMatches, clauseCode, diffClauses, indiaDay, needsFreshAck, policyCode,
  policyTemplate, versionLabel,
  type ClauseSnapshot, type MyPolicies, type MyPolicyCard, type MyPolicyDetail, type PolicyAckInput, type PolicyAckStatus, type PolicyAdminDetail, type PolicyClauseInput,
  type PolicyConcernInput, type PolicyConcernReplyInput, type PolicyConcernView, type PolicyFileView, type PolicyFromTemplateInput, type PolicyInput, type PolicyPublishInput,
  type PolicyReviewInput, type PolicySettingsInput, type PolicySnapshot, type PolicyTemplateView,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { safeFileName } from '../../platform/http/content-disposition';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { sniffMatches, StorageService } from '../../platform/storage/storage.service';
import { permissionHolderIds } from '../../platform/authz/authz.service';
import { guardEdit } from '../access-sync/edit-guard';
import { superWorkspaceMembers } from '../communication/identity';
import type { UploadedFile } from '../documents/documents.service';
import { displayName, fieldById } from '../employees/employee-view';
import { hrGroupsOf, hrSwitchOn } from '../workspace-control/hand-over';
import {
  ackState, appliesTo, audienceMembers, audienceOf, inScope, livePolicies, loadPeople, nextPolicySeq, policyActor, policySettings, requireManage, requireSuper, statusFor,
  visibleClauses, type Doc, type LivePolicy, type PolicyActor,
} from './policy-access';

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const FILE_TYPES = [
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg', 'text/plain',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
const FILE_MAX = 15 * 1024 * 1024;
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
function fileMatches(type: string, head: Buffer): boolean {
  const starts = (b: number[]) => b.every((x, i) => head[i] === x);
  if (type === 'application/msword' || type === 'application/vnd.ms-excel') return starts(OLE);
  if (type.startsWith('application/vnd.openxmlformats')) return starts(ZIP);
  return sniffMatches(type, head);
}

/**
 * HR Policies & Compliance (1 December 2026, Kunal's spec): the central policy database the Super Workspace owns.
 *
 * - Super Workspace: creates (from scratch or a template), edits clause by clause, publishes versions, shows or hides,
 *   archives, deletes (the versions and acknowledgments stay), sets who each policy and clause applies to.
 * - HR Workspace: reads and acknowledges its own policies; edits and sends for review only when the Super Workspace
 *   handed it admin.policies; sees reports and answers concerns for the people it looks after when handed those.
 * - Everyone: reads the latest published version of the policies that apply to them, with the clauses that apply,
 *   acknowledges (version-specific, immutable record) and raises concerns.
 */
@Injectable()
export class HrPoliciesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly storage: StorageService,
  ) {}

  // ==================================================================================================================
  // Everyone: my policies

  mine(): Promise<MyPolicies> {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const settings = await policySettings(tx);
      const live = (await livePolicies(tx)).filter((p) => appliesTo(p, a.viewer));
      const state = await ackState(tx, [a.membershipId], live.map((p) => p.head.id));
      const files = await this.fileCounts(tx, live.map((p) => p.head.id));
      const cards = live.map((p) => this.card(p, a, state, files.get(p.head.id) ?? 0));
      const counts = Object.fromEntries(POLICY_ACK_STATUSES.map((s) => [s, 0])) as Record<PolicyAckStatus, number>;
      for (const c of cards) counts[c.status] += 1;
      return {
        level: a.level, declaration: settings.declaration, policies: cards, counts,
        pending: counts.pending + counts.reack_required + counts.expired,
        can: { manage: a.canManage, reports: a.canReports, concerns: a.canConcerns, observe: a.canReports || (await this.isManager(tx, a)) },
      };
    });
  }

  private card(p: LivePolicy, a: PolicyActor, state: Awaited<ReturnType<typeof ackState>>, files: number): MyPolicyCard {
    const k = `${a.membershipId}:${p.head.id}`;
    const acked = state.versions.get(k) ?? [];
    const last = state.last.get(k);
    const clauses = visibleClauses(p, a.viewer);
    const changed = new Set<string>([...(p.diff.added ?? []), ...(p.diff.changed ?? [])]);
    return {
      id: p.head.id, code: p.head.code, title: p.snapshot.title, category: p.snapshot.category, subject: p.snapshot.subject, description: p.snapshot.description,
      priority: p.head.priority, version: p.version, versionId: p.versionId, publishedAt: p.publishedAt,
      effectiveFrom: p.head.effective_from ?? null, expiresOn: p.head.expires_on ?? null, ackRequired: Boolean(p.head.ack_required), ackDeadline: p.head.ack_deadline ?? null,
      status: statusFor(p, acked, state.open.has(k)),
      lastAck: last ? { version: last.version as number, at: iso(last.acknowledged_at)! } : null,
      clauseCount: clauses.length, changedClauses: p.version > 1 ? clauses.filter((c) => changed.has(c.id)).length : 0, changeSummary: p.changeSummary,
      legalReference: p.snapshot.legalReference ?? null, hasSalaryLink: ((p.head.salary_areas ?? []) as string[]).length > 0, files,
    };
  }

  /** One policy as the signed-in person sees it. Opening it starts a server-side "open" record for the time spent. */
  myPolicy(id: string): Promise<MyPolicyDetail> {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const p = (await livePolicies(tx, { ids: [id] })).find((x) => appliesTo(x, a.viewer));
      if (!p) throw Errors.notFound('Policy');
      const state = await ackState(tx, [a.membershipId], [id]);
      const files = await this.files(tx, id);
      const card = this.card(p, a, state, files.length);
      const mine = await tx.collection('hr_policy_acknowledgments').find({ membership_id: a.membershipId, policy_id: id }, { sort: { version: -1 } });
      const versions = await tx.collection('hr_policy_versions').find({ policy_id: id }, { sort: { version: -1 } });
      // Clauses reworded or added since the version the person last acknowledged.
      const lastAcked = mine[0] ? versions.find((v) => v.version === mine[0]!.version) : null;
      const since = lastAcked ? diffClauses((lastAcked.snapshot as PolicySnapshot).clauses, p.snapshot.clauses) : null;
      const sinceSet = new Set([...(since?.added ?? []), ...(since?.changed ?? [])]);
      const inVersion = new Set<string>([...(p.diff.added ?? []), ...(p.diff.changed ?? [])]);
      const view = await tx.collection('hr_policy_views').insert({ policy_id: id, version: p.version, membership_id: a.membershipId });
      const concerns = await this.concernViews(tx, await tx.collection('hr_policy_concerns').find({ membership_id: a.membershipId, policy_id: id }, { sort: { created_at: -1 } }));
      return {
        ...card,
        clauses: visibleClauses(p, a.viewer).map((c) => ({ ...c, changedSinceMyAck: lastAcked && lastAcked.version !== p.version ? sinceSet.has(c.id) : false, changedInVersion: p.version > 1 && inVersion.has(c.id) })),
        files: files.length, fileList: files,
        history: mine.map((x) => ({ version: x.version as number, at: iso(x.acknowledged_at)!, status: 'accepted' as const, clauseCodes: (x.clause_codes ?? []) as string[] })),
        concerns,
        versions: versions.map((v) => ({ version: v.version as number, publishedAt: iso(v.published_at)!, changeSummary: (v.change_summary as string) ?? '', freshAck: Boolean(v.fresh_ack) })),
        viewId: view.id as string,
        salaryAreas: (p.head.salary_areas ?? []) as string[],
        appraisalParameters: (p.head.appraisal_parameters ?? []) as string[],
      };
    });
  }

  /** The screen pings while the policy stays open (every 15 s); the server measures the time. */
  ping(viewId: string) {
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      const row = await tx.collection('hr_policy_views').findOne({ id: viewId, membership_id: me });
      if (!row) throw Errors.notFound('Policy view');
      // A ping after a long gap (the tab was asleep) does not count the gap: at most 60 s per ping.
      const now = new Date();
      const last = new Date(row.last_seen_at);
      const seen = now.getTime() - last.getTime() > 60_000 ? new Date(last.getTime() + 60_000) : now;
      await tx.collection('hr_policy_views').updateOne({ id: viewId }, { $set: { last_seen_at: seen } });
      return { seconds: Math.round((seen.getTime() - new Date(row.opened_at).getTime()) / 1000) };
    });
  }

  /**
   * Submit Acknowledgment. Each ticked policy must apply to the person and be at the version they were shown; each
   * gets its own immutable record, linked to the signed-in account (never to a checkbox value alone).
   */
  acknowledge(input: PolicyAckInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const ctx = requestContext.get();
      const actor = requestContext.tenantActor();
      const settings = await policySettings(tx);
      const ids = [...new Set(input.items.map((i) => i.policyId))];
      const live = new Map((await livePolicies(tx, { ids })).filter((p) => appliesTo(p, a.viewer)).map((p) => [p.head.id as string, p]));
      const state = await ackState(tx, [a.membershipId], ids);
      const receipt = `ACK-${indiaDay().replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
      const at = new Date();
      const done: { code: string; version: number }[] = [];
      const name = a.employee ? displayName(a.employee as never) : actor.label;
      for (const item of input.items) {
        const p = live.get(item.policyId);
        if (!p) throw Errors.notFound('Policy');
        if (!p.head.ack_required) throw Errors.badRequest('ack_not_required', `${p.snapshot.title} is for information and needs no acknowledgment`);
        if (item.version !== p.version) {
          throw Errors.conflict('policy_changed', `${p.snapshot.title} was updated to version ${versionLabel(p.version)} while you were reading. Open it again to see the changes, then acknowledge.`);
        }
        const acked = state.versions.get(`${a.membershipId}:${p.head.id}`) ?? [];
        if (acked.includes(p.version)) continue;
        const views = await tx.collection('hr_policy_views').find({ membership_id: a.membershipId, policy_id: p.head.id, version: p.version }, { projection: { opened_at: 1, last_seen_at: 1 } });
        const seconds = views.reduce((s, v) => s + Math.max(0, Math.round((new Date(v.last_seen_at).getTime() - new Date(v.opened_at).getTime()) / 1000)), 0);
        const firstOpened = views.map((v) => new Date(v.opened_at)).sort((x, y) => +x - +y)[0] ?? null;
        const clauses = visibleClauses(p, a.viewer).filter((c) => c.ackRequired);
        await tx.collection('hr_policy_acknowledgments').insert({
          policy_id: p.head.id, policy_code: p.head.code, version_id: p.versionId, version: p.version,
          membership_id: a.membershipId, user_id: actor.userId, employee_id: a.employee?.id ?? null, employee_code: a.employee?.employee_code ?? null, name,
          level: a.level, hr_workspace_id: a.employee?.hr_workspace_id ?? null, department_id: a.employee?.current_department_id ?? null, designation_id: a.employee?.current_designation_id ?? null,
          status: 'accepted', clause_ids: clauses.map((c) => c.id), clause_codes: clauses.map((c) => c.code), declaration: settings.declaration, select_all: input.selectAll,
          receipt, ip: settings.captureIp ? (ctx?.ip ?? null) : null, user_agent: settings.captureDevice ? (ctx?.userAgent?.slice(0, 400) ?? null) : null,
          client: actor.client ?? null, session_id: actor.sessionId ?? null, first_opened_at: firstOpened, open_seconds: views.length ? seconds : null, acknowledged_at: at,
        });
        done.push({ code: p.head.code, version: p.version });
      }
      if (done.length) {
        await this.audit.record(tx, { action: 'hr_policy.acknowledged', resourceType: 'hr_policy_acknowledgment', resourceId: null, changes: { receipt, policies: done.map((d) => `${d.code} v${versionLabel(d.version)}`), selectAll: input.selectAll } });
        // Everything acknowledged: tell the person (a receipt for their records).
        const all = (await livePolicies(tx)).filter((p) => appliesTo(p, a.viewer));
        const after = await ackState(tx, [a.membershipId], all.map((p) => p.head.id));
        const open = all.filter((p) => ['pending', 'reack_required', 'expired'].includes(statusFor(p, after.versions.get(`${a.membershipId}:${p.head.id}`) ?? [], after.open.has(`${a.membershipId}:${p.head.id}`))));
        if (!open.length) {
          await this.notifications.notify(tx, {
            membershipIds: [a.membershipId], includeActor: true, kind: 'hr_policy.all_acknowledged', title: 'You have acknowledged every HR policy',
            body: `Receipt ${receipt}. Your acknowledgment history is in HR Policies.`, link: '/hr-policies?tab=history', dedupeKey: `hr_policy.all:${receipt}`,
          });
        }
      }
      return { receipt, acknowledged: done.length, at: at.toISOString(), policies: done };
    });
  }

  myHistory() {
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      const rows = await tx.collection('hr_policy_acknowledgments').find({ membership_id: me }, { sort: { acknowledged_at: -1 }, limit: 500 });
      const titles = await fieldById(tx, 'hr_policies', rows.map((r) => r.policy_id), 'title');
      return rows.map((r) => ({
        id: r.id as string, receipt: r.receipt as string, policyId: r.policy_id as string, policyCode: r.policy_code as string, policyTitle: titles.get(r.policy_id) ?? r.policy_code,
        version: r.version as number, at: iso(r.acknowledged_at)!, clauseCodes: (r.clause_codes ?? []) as string[], selectAll: Boolean(r.select_all),
        ip: (r.ip as string | null) ?? null, device: (r.user_agent as string | null) ?? null, seconds: (r.open_seconds as number | null) ?? null,
      }));
    });
  }

  // ==================================================================================================================
  // Concerns (separate from acknowledging)

  raiseConcern(input: PolicyConcernInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const p = (await livePolicies(tx, { ids: [input.policyId] })).find((x) => appliesTo(x, a.viewer));
      if (!p) throw Errors.notFound('Policy');
      const clause = input.clauseId ? visibleClauses(p, a.viewer).find((c) => c.id === input.clauseId) : null;
      if (input.clauseId && !clause) throw Errors.notFound('Clause');
      const row = await tx.collection('hr_policy_concerns').insert({
        policy_id: p.head.id, version: p.version, clause_id: clause?.id ?? null, clause_code: clause?.code ?? null, membership_id: a.membershipId,
        employee_id: a.employee?.id ?? null, hr_workspace_id: a.employee?.hr_workspace_id ?? null, kind: input.kind, message: input.message, status: 'open',
      });
      await this.audit.record(tx, { action: 'hr_policy.concern_raised', resourceType: 'hr_policy_concern', resourceId: row.id as string, changes: { policy: p.head.code, version: p.version, kind: input.kind, clause: clause?.code ?? null } });
      const who = a.employee ? displayName(a.employee as never) : requestContext.tenantActor().label;
      await this.notifications.notify(tx, {
        membershipIds: await this.concernAnswerers(tx, a.employee), kind: 'hr_policy.concern_raised', priority: input.kind === 'disagree' ? 'high' : 'normal',
        title: `${who} raised a concern about ${p.snapshot.title}`, body: `${clause ? `${clause.code}: ` : ''}${input.message.slice(0, 180)}`,
        link: '/hr-policies?tab=concerns', resource: { type: 'hr_policy_concern', id: row.id as string }, actorMembershipId: a.membershipId,
      });
      return (await this.concernViews(tx, [row]))[0]!;
    });
  }

  /** The Super Workspace, and HR Workspace people handed "Answer concerns" who look after the person. */
  private async concernAnswerers(tx: TenantTx, employee: Doc | null): Promise<string[]> {
    const supers = await superWorkspaceMembers(tx);
    const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
    const hrPeople = hrRole ? await tx.collection('role_assignments').distinct<string>('membership_id', { role_id: hrRole.id }) : [];
    const out = new Set(supers);
    for (const m of hrPeople) {
      const groups = await hrGroupsOf(tx, m);
      const covers = groups.includes('central') || Boolean(employee?.hr_workspace_id && groups.includes(employee.hr_workspace_id));
      if (covers && (await hrSwitchOn(tx, groups, 'policies.concerns'))) out.add(m);
    }
    return [...out];
  }

  concerns(status?: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const filter: Doc = status ? { status } : {};
      let rows: Doc[];
      if (a.canConcerns || a.canReports) {
        rows = await tx.collection('hr_policy_concerns').find(filter, { sort: { created_at: -1 }, limit: 500 });
        if (!a.isSuper) {
          const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } }, { projection: { id: 1, hr_workspace_id: 1 } })).map((e) => [e.id as string, e]));
          rows = rows.filter((r) => r.membership_id === a.membershipId || inScope(a, emps.get(r.employee_id)));
        }
      } else {
        rows = await tx.collection('hr_policy_concerns').find({ ...filter, membership_id: a.membershipId }, { sort: { created_at: -1 } });
      }
      return this.concernViews(tx, rows);
    });
  }

  replyConcern(id: string, input: PolicyConcernReplyInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const row = await tx.collection('hr_policy_concerns').findOne({ id });
      if (!row) throw Errors.notFound('Concern');
      const emp = row.employee_id ? await tx.collection('employees').findOne({ id: row.employee_id }) : null;
      if (!a.canConcerns || (!a.isSuper && !inScope(a, emp))) throw Errors.forbidden('Only the Super Workspace answers HR policy concerns, or an HR Workspace it handed them to');
      if (row.membership_id === a.membershipId) throw Errors.forbidden('Someone else answers your own concern');
      await tx.collection('hr_policy_concerns').updateOne({ id }, { $set: { response: input.response, status: input.status, responded_by: a.membershipId, responded_at: new Date() } });
      await this.audit.record(tx, { action: 'hr_policy.concern_answered', resourceType: 'hr_policy_concern', resourceId: id, changes: { status: { from: row.status, to: input.status } } });
      const title = (await tx.collection('hr_policies').findOne({ id: row.policy_id }, { projection: { title: 1 } }))?.title ?? 'a policy';
      await this.notifications.notify(tx, {
        membershipIds: [row.membership_id], kind: 'hr_policy.concern_answered', title: `Reply to your concern about ${title}`, body: input.response.slice(0, 200),
        link: `/hr-policies/${row.policy_id}`, resource: { type: 'hr_policy_concern', id }, actorMembershipId: a.membershipId,
      });
      return (await this.concernViews(tx, [{ ...row, response: input.response, status: input.status, responded_by: a.membershipId, responded_at: new Date() }]))[0]!;
    });
  }

  private async concernViews(tx: TenantTx, rows: Doc[]): Promise<PolicyConcernView[]> {
    const policies = new Map((await tx.collection('hr_policies').find({ id: { $in: [...new Set(rows.map((r) => r.policy_id))] } }, { projection: { id: 1, code: 1, title: 1 } })).map((p) => [p.id as string, p]));
    const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } })).map((e) => [e.id as string, e]));
    const depts = await fieldById(tx, 'departments', [...emps.values()].map((e) => e.current_department_id));
    const names = await membershipUserNames(tx, [...rows.map((r) => r.responded_by), ...rows.map((r) => r.membership_id)]);
    return rows.map((r) => {
      const e = r.employee_id ? emps.get(r.employee_id) : null;
      const p = policies.get(r.policy_id);
      return {
        id: r.id, policyId: r.policy_id, policyCode: p?.code ?? '', policyTitle: p?.title ?? 'Deleted policy', version: r.version, clauseCode: r.clause_code ?? null,
        kind: r.kind, message: r.message, status: r.status, response: r.response ?? null, respondedBy: r.responded_by ? (names.get(r.responded_by) ?? null) : null,
        respondedAt: iso(r.responded_at), createdAt: iso(r.created_at)!,
        person: { employeeId: e?.id ?? null, name: e ? displayName(e as never) : (names.get(r.membership_id) ?? 'Someone'), code: e?.employee_code ?? null, department: e ? (depts.get(e.current_department_id) ?? null) : null },
      };
    });
  }

  // ==================================================================================================================
  // Super Workspace (and handed-over HR Workspace): policies

  adminList() {
    return this.db.tenant(async (tx) => {
      requireManage(await policyActor(tx));
      return (await tx.collection('hr_policies').find({ deleted_at: null }, { sort: { seq: 1 } })).map((p) => ({ id: p.id as string, code: p.code as string, title: p.title as string, status: p.status as string }));
    });
  }

  adminGet(id: string): Promise<PolicyAdminDetail> {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      return this.detail(tx, a, id);
    });
  }

  private async detail(tx: TenantTx, a: PolicyActor, id: string): Promise<PolicyAdminDetail> {
    const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
    if (!p) throw Errors.notFound('Policy');
    const clauses = await tx.collection('hr_policy_clauses').find({ policy_id: id, removed_at: null }, { sort: { sort_order: 1 } });
    const versions = await tx.collection('hr_policy_versions').find({ policy_id: id }, { sort: { version: -1 } });
    const names = await membershipUserNames(tx, [p.updated_by, ...versions.map((v) => v.published_by)]);
    const latest = versions[0];
    const snap = this.snapshotOf(p, clauses);
    const pendingDiff = latest ? diffClauses((latest.snapshot as PolicySnapshot).clauses, snap.clauses) : null;
    return {
      id, code: p.code, status: p.status, reviewState: p.review_state ?? 'none', reviewNote: p.review_note ?? null, version: p.version ?? 0, unpublishedChanges: Boolean(p.dirty),
      rev: Number(p.rev ?? 0),
      input: this.inputOf(p, clauses),
      clauseCodes: Object.fromEntries(clauses.map((c) => [c.id, c.code])),
      files: await this.files(tx, id),
      versions: versions.map((v) => ({
        id: v.id, version: v.version, publishedAt: iso(v.published_at)!, publishedBy: v.published_by ? (names.get(v.published_by) ?? null) : null,
        changeSummary: v.change_summary ?? '', freshAck: Boolean(v.fresh_ack), added: v.diff?.added?.length ?? 0, changed: v.diff?.changed?.length ?? 0, removed: v.diff?.removed?.length ?? 0,
      })),
      pendingDiff, wouldAskFreshAck: needsFreshAck(latest ? (latest.snapshot as PolicySnapshot) : null, snap),
      canPublish: a.isSuper, canEdit: a.canManage,
      updatedAt: iso(p.updated_at)!, updatedBy: p.updated_by ? (names.get(p.updated_by) ?? null) : null,
    };
  }

  private inputOf(p: Doc, clauses: Doc[]): PolicyInput {
    return {
      title: p.title, category: p.category, subject: p.subject, description: p.description ?? '', effectiveFrom: p.effective_from ?? null, reviewOn: p.review_on ?? null,
      expiresOn: p.expires_on ?? null, priority: p.priority, visible: Boolean(p.visible), ackRequired: Boolean(p.ack_required), ackDeadline: p.ack_deadline ?? null,
      audience: audienceOf(p.audience), appraisalParameters: p.appraisal_parameters ?? [], salaryAreas: p.salary_areas ?? [], stateCodes: p.state_codes ?? ['IN'],
      establishment: p.establishment ?? 'any', legalReference: p.legal_reference ?? null, templateKey: p.template_key ?? null,
      clauses: clauses.map((c) => ({
        id: c.id, title: c.title, body: c.body, mandatory: Boolean(c.mandatory), visible: Boolean(c.visible), ackRequired: Boolean(c.ack_required),
        effectiveFrom: c.effective_from ?? null, audience: c.audience ? audienceOf(c.audience) : null,
      })),
    } as PolicyInput;
  }

  private snapshotOf(p: Doc, clauses: Doc[]): PolicySnapshot {
    return {
      title: p.title, category: p.category, subject: p.subject, description: p.description ?? '', legalReference: p.legal_reference ?? null,
      clauses: clauses.map((c, i): ClauseSnapshot => ({
        id: c.id, code: c.code, title: c.title, body: c.body, mandatory: Boolean(c.mandatory), visible: Boolean(c.visible), ackRequired: Boolean(c.ack_required),
        effectiveFrom: c.effective_from ?? null, audience: c.audience ? audienceOf(c.audience) : null, order: i,
      })),
    };
  }

  private headFields(input: PolicyInput): Doc {
    return {
      title: input.title, category: input.category, subject: input.subject, description: input.description, effective_from: input.effectiveFrom, review_on: input.reviewOn,
      expires_on: input.expiresOn, priority: input.priority, visible: input.visible, ack_required: input.ackRequired, ack_deadline: input.ackDeadline,
      audience: input.audience, appraisal_parameters: input.appraisalParameters, salary_areas: input.salaryAreas, state_codes: input.stateCodes.length ? input.stateCodes : ['IN'],
      establishment: input.establishment, legal_reference: input.legalReference, template_key: input.templateKey,
    };
  }

  create(input: PolicyInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const id = await this.insertPolicy(tx, a, input);
      return this.detail(tx, a, id);
    });
  }

  private async insertPolicy(tx: TenantTx, a: PolicyActor, input: PolicyInput): Promise<string> {
    const seq = await nextPolicySeq(tx);
    const code = policyCode(seq);
    const row = await tx.collection('hr_policies').insert({
      ...this.headFields(input), code, seq, status: 'draft', review_state: 'none', version: 0, dirty: true, clause_seq: 0, rev: 0,
      created_by: a.membershipId, updated_by: a.membershipId,
    });
    await this.saveClauses(tx, row.id as string, code, input.clauses);
    await this.audit.record(tx, { action: 'hr_policy.created', resourceType: 'hr_policy', resourceId: row.id as string, changes: { code, title: input.title, category: input.category, clauses: input.clauses.length, template: input.templateKey } });
    return row.id as string;
  }

  /** Upserts the clauses in order: kept ids keep their Clause ID; clauses left out are removed (kept for history). */
  private async saveClauses(tx: TenantTx, policyId: string, code: string, list: PolicyClauseInput[]) {
    const t = tx.collection('hr_policy_clauses');
    const existing = new Map((await t.find({ policy_id: policyId, removed_at: null })).map((c) => [c.id as string, c]));
    const keep = new Set<string>();
    const head = await tx.collection('hr_policies').findOne({ id: policyId }, { projection: { clause_seq: 1 } });
    let seq = Number(head?.clause_seq ?? 0);
    for (const [i, c] of list.entries()) {
      const fields = {
        title: c.title, body: c.body, sort_order: i, mandatory: c.mandatory, visible: c.visible, ack_required: c.ackRequired, effective_from: c.effectiveFrom, audience: c.audience,
      };
      if (c.id && existing.has(c.id)) {
        keep.add(c.id);
        await t.updateOne({ id: c.id }, { $set: fields });
      } else {
        seq += 1;
        const row = await t.insert({ policy_id: policyId, code: clauseCode(code, seq), ...fields });
        keep.add(row.id as string);
      }
    }
    const removed = [...existing.keys()].filter((id) => !keep.has(id));
    if (removed.length) await t.update({ id: { $in: removed } }, { $set: { removed_at: new Date() } });
    await tx.collection('hr_policies').updateOne({ id: policyId }, { $set: { clause_seq: seq } });
    return { removed: removed.length };
  }

  update(id: string, input: PolicyInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      await guardEdit(tx, `hr_policy:${id}`, input.rev);
      const changes: Doc = {};
      for (const [k, v] of Object.entries(this.headFields(input))) if (JSON.stringify(p[k] ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: p[k] ?? null, to: v };
      await tx.collection('hr_policies').updateOne({ id }, { $set: { ...this.headFields(input), dirty: true, updated_by: a.membershipId, rev: Number(p.rev ?? 0) + 1, ...(p.review_state === 'approved' ? { review_state: 'none' } : {}) } });
      const { removed } = await this.saveClauses(tx, id, p.code, input.clauses);
      await this.audit.record(tx, { action: 'hr_policy.edited', resourceType: 'hr_policy', resourceId: id, changes: { ...changes, clauses: input.clauses.length, clausesRemoved: removed } });
      return this.detail(tx, a, id);
    });
  }

  fromTemplate(input: PolicyFromTemplateInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const t = policyTemplate(input.templateKey);
      if (!t) throw Errors.notFound('Policy template');
      // No duplicate policies: a second policy from the same template only for other states.
      const same = await tx.collection('hr_policies').find({ template_key: t.key, deleted_at: null }, { projection: { code: 1, state_codes: 1 } });
      const want = input.stateCodes.length ? input.stateCodes : ['IN'];
      const clash = same.find((s) => want.includes('IN') || (s.state_codes ?? ['IN']).includes('IN') || want.some((c) => (s.state_codes ?? []).includes(c)));
      if (clash) throw Errors.conflict('template_in_use', `${clash.code} already uses this template for these states. Edit it, or create a version for other states.`);
      const id = await this.insertPolicy(tx, a, {
        title: t.title, category: t.category, subject: t.subject, description: t.description, effectiveFrom: null, reviewOn: null, expiresOn: null, priority: t.recommended,
        visible: true, ackRequired: true, ackDeadline: null, audience: DEFAULT_AUDIENCE, appraisalParameters: [...(t.appraisalParameters ?? [])], salaryAreas: [...(t.salaryAreas ?? [])],
        stateCodes: want as PolicyInput['stateCodes'], establishment: input.establishment, legalReference: t.legalReference, templateKey: t.key,
        clauses: t.clauses.map((c) => ({ title: c.title, body: c.body, mandatory: c.mandatory ?? true, visible: true, ackRequired: true, effectiveFrom: null, audience: null })),
      });
      return this.detail(tx, a, id);
    });
  }

  duplicate(id: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      const clauses = await tx.collection('hr_policy_clauses').find({ policy_id: id, removed_at: null }, { sort: { sort_order: 1 } });
      const input = this.inputOf(p, clauses);
      const copy = await this.insertPolicy(tx, a, { ...input, title: `${input.title} (copy)`.slice(0, 160), templateKey: null, clauses: input.clauses.map((c) => ({ ...c, id: undefined })) });
      return this.detail(tx, a, copy);
    });
  }

  /** Review before publishing: an editor sends for review, the Super Workspace approves or asks for changes. */
  review(id: string, input: PolicyReviewInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      if (input.action !== 'send') requireSuper(a, 'Only the Super Workspace approves HR policies');
      const state = input.action === 'send' ? 'in_review' : input.action === 'approve' ? 'approved' : 'changes_requested';
      await tx.collection('hr_policies').updateOne({ id }, { $set: { review_state: state, review_note: input.note || null } });
      await this.audit.record(tx, { action: `hr_policy.review_${input.action}`, resourceType: 'hr_policy', resourceId: id, changes: { reviewState: { from: p.review_state, to: state }, note: input.note || null } });
      const to = input.action === 'send' ? await superWorkspaceMembers(tx) : [p.updated_by, p.created_by];
      await this.notifications.notify(tx, {
        membershipIds: to, kind: `hr_policy.review_${input.action}`,
        title: input.action === 'send' ? `${p.title} is ready for your review` : input.action === 'approve' ? `${p.title} was approved` : `Changes asked on ${p.title}`,
        body: input.note || undefined, link: `/hr-policies/manage/${id}`, actorMembershipId: a.membershipId,
      });
      return this.detail(tx, a, id);
    });
  }

  /**
   * Publish: freezes the head as the next version. Version 1 asks everyone it applies to for an acknowledgment; a later
   * version does when its changes need one (or the Super Workspace says so). Earlier acknowledgments stay.
   */
  publish(id: string, input: PolicyPublishInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireSuper(a, 'Only the Super Workspace publishes HR policies');
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      const clauses = await tx.collection('hr_policy_clauses').find({ policy_id: id, removed_at: null }, { sort: { sort_order: 1 } });
      if (!clauses.some((c) => c.visible) && !(p.description ?? '').trim()) throw Errors.badRequest('policy_empty', 'Add at least one visible clause or a description before publishing');
      const latest = await tx.collection('hr_policy_versions').findOne({ policy_id: id }, { sort: { version: -1 } });
      const prev = latest ? (latest.snapshot as PolicySnapshot) : null;
      const snap = this.snapshotOf(p, clauses);
      const diff = diffClauses(prev?.clauses ?? null, snap.clauses);
      const contentChanged = !prev || diff.added.length + diff.changed.length + diff.removed.length + diff.settingsOnly.length > 0 || prev.title !== snap.title || prev.description !== snap.description || prev.legalReference !== snap.legalReference;
      if (!contentChanged && p.status === 'published') throw Errors.badRequest('nothing_to_publish', 'Nothing changed since the last version');
      const fresh = !prev ? true : input.freshAck === 'auto' ? needsFreshAck(prev, snap) : input.freshAck === 'yes';
      const version = Number(latest?.version ?? 0) + 1;
      if (contentChanged) {
        await tx.collection('hr_policy_versions').insert({
          policy_id: id, version, snapshot: snap, diff, fresh_ack: fresh, change_summary: input.changeSummary || (version === 1 ? 'First version' : ''), published_by: a.membershipId,
        });
      }
      const now = new Date();
      await tx.collection('hr_policies').updateOne({ id }, { $set: { status: 'published', version: contentChanged ? version : p.version, dirty: false, published_at: now, review_state: 'none', review_note: null, archived_at: null } });
      const v = contentChanged ? version : Number(p.version);
      await this.audit.record(tx, {
        action: v === 1 ? 'hr_policy.published' : 'hr_policy.revised', resourceType: 'hr_policy', resourceId: id,
        changes: { code: p.code, version: versionLabel(v), freshAck: fresh, added: diff.added.length, changed: diff.changed.length, removed: diff.removed.length, summary: input.changeSummary || null },
      });
      // A monetary policy's revision: open a salary review. Pay never changes by itself.
      const areas = (p.salary_areas ?? []) as string[];
      let salaryReview: string | null = null;
      if (contentChanged && areas.length) {
        const r = await tx.collection('hr_policy_salary_reviews').insert({ policy_id: id, version: v, areas, status: 'open' });
        salaryReview = r.id as string;
        const payroll = await permissionHolderIds(tx, 'payroll:configure');
        await this.notifications.notify(tx, {
          membershipIds: [...new Set([...(await superWorkspaceMembers(tx)), ...payroll])], kind: 'hr_policy.salary_review', priority: 'high',
          title: `Salary review needed: ${p.title} v${versionLabel(v)}`, body: `Check ${areas.length} salary area${areas.length === 1 ? '' : 's'} against the new policy. No pay was changed automatically.`,
          link: '/hr-policies?tab=salary', actorMembershipId: a.membershipId,
        });
      }
      if (input.notify && p.visible) {
        const settings = await policySettings(tx);
        const to = await audienceMembers(tx, { audience: audienceOf(p.audience) });
        const mandatory = p.priority === 'mandatory';
        const deadline = p.ack_deadline ? ` by ${p.ack_deadline}` : '';
        const changed = diff.added.length + diff.changed.length;
        await this.notifications.notify(tx, {
          membershipIds: to, email: settings.emailNotices, priority: mandatory && fresh ? 'high' : 'normal',
          kind: v === 1 ? 'hr_policy.published' : fresh ? 'hr_policy.revised' : 'hr_policy.updated',
          title: v === 1
            ? `${mandatory ? 'New mandatory policy' : 'New policy'}: ${p.title}`
            : `${p.title} updated to version ${versionLabel(v)}`,
          body: v === 1
            ? (p.ack_required ? `Please read it and acknowledge${deadline}.` : 'Please read it.')
            : fresh && p.ack_required
              ? `${changed} clause${changed === 1 ? '' : 's'} changed. Please read the changes and acknowledge again${deadline}.`
              : `${input.changeSummary || 'Small changes'}. No new acknowledgment is needed.`,
          link: `/hr-policies/${id}`, dedupeKey: `hr_policy.publish:${id}:${v}`, resource: { type: 'hr_policy', id }, actorMembershipId: a.membershipId,
        });
      }
      return { ...(await this.detail(tx, a, id)), salaryReview };
    });
  }

  /** Unpublish (back to draft), archive, restore. Versions and acknowledgments always stay. */
  setStatus(id: string, action: 'unpublish' | 'archive' | 'restore') {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireSuper(a, 'Only the Super Workspace publishes, unpublishes and archives HR policies');
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      const status = action === 'archive' ? 'archived' : action === 'unpublish' ? 'draft' : Number(p.version) > 0 ? 'published' : 'draft';
      await tx.collection('hr_policies').updateOne({ id }, { $set: { status, archived_at: action === 'archive' ? new Date() : null } });
      await this.audit.record(tx, { action: `hr_policy.${action === 'restore' ? 'restored' : action === 'archive' ? 'archived' : 'unpublished'}`, resourceType: 'hr_policy', resourceId: id, changes: { status: { from: p.status, to: status } } });
      return this.detail(tx, a, id);
    });
  }

  /** Quick switches on the list: show or hide, mandatory or optional. They take effect at once (no new version). */
  quick(id: string, patch: { visible?: boolean; priority?: 'mandatory' | 'optional' }) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      const set: Doc = {};
      if (patch.visible !== undefined) set.visible = patch.visible;
      if (patch.priority) set.priority = patch.priority;
      await tx.collection('hr_policies').updateOne({ id }, { $set: { ...set, updated_by: a.membershipId } });
      await this.audit.record(tx, { action: 'hr_policy.settings_changed', resourceType: 'hr_policy', resourceId: id, changes: Object.fromEntries(Object.entries(set).map(([k, v]) => [k, { from: p[k], to: v }])) });
      return this.detail(tx, a, id);
    });
  }

  /**
   * Delete (password confirmed by the delete check): the policy leaves every workspace. Its versions and every
   * acknowledgment stay in the history; Recently deleted can bring it back for 30 days.
   */
  remove(id: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      if (!a.isSuper) {
        const p0 = await tx.collection('hr_policies').findOne({ id }, { projection: { version: 1 } });
        if (Number(p0?.version ?? 0) > 0) throw Errors.forbidden('Only the Super Workspace deletes a published HR policy');
      }
      const p = await tx.collection('hr_policies').findOne({ id, deleted_at: null });
      if (!p) throw Errors.notFound('Policy');
      await tx.collection('hr_policies').updateOne({ id }, { $set: { deleted_at: new Date(), deleted_by: a.membershipId } });
      await this.audit.record(tx, { action: 'hr_policy.deleted', resourceType: 'hr_policy', resourceId: id, changes: { code: p.code, title: p.title, versionsKept: Number(p.version ?? 0) } });
      return { deleted: true, versionsKept: Number(p.version ?? 0) };
    });
  }

  version(id: string, version: number) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireManage(a);
      const v = await tx.collection('hr_policy_versions').findOne({ policy_id: id, version });
      if (!v) throw Errors.notFound('Version');
      const prev = version > 1 ? await tx.collection('hr_policy_versions').findOne({ policy_id: id, version: version - 1 }) : null;
      const acks = await tx.collection('hr_policy_acknowledgments').count({ policy_id: id, version });
      const by = v.published_by ? (await membershipUserNames(tx, [v.published_by])).get(v.published_by) ?? null : null;
      return {
        version, publishedAt: iso(v.published_at), publishedBy: by, changeSummary: v.change_summary ?? '', freshAck: Boolean(v.fresh_ack), diff: v.diff,
        snapshot: v.snapshot as PolicySnapshot, previous: prev ? (prev.snapshot as PolicySnapshot) : null, acknowledgments: acks,
      };
    });
  }

  // ==================================================================================================================
  // Attachments

  private async files(tx: TenantTx, policyId: string): Promise<PolicyFileView[]> {
    return (await tx.collection('hr_policy_files').find({ policy_id: policyId }, { sort: { created_at: 1 } })).map((f) => ({
      id: f.id, name: f.name, type: f.content_type, size: f.size, href: `/policy-files/${f.id}`,
    }));
  }

  private async fileCounts(tx: TenantTx, ids: string[]) {
    const out = new Map<string, number>();
    if (!ids.length) return out;
    for (const f of await tx.collection('hr_policy_files').find({ policy_id: { $in: ids } }, { projection: { policy_id: 1 } })) out.set(f.policy_id, (out.get(f.policy_id) ?? 0) + 1);
    return out;
  }

  async upload(policyId: string, file: UploadedFile | undefined) {
    if (!file) throw Errors.badRequest('no_file', 'Choose a file');
    if (!FILE_TYPES.includes(file.mimetype)) throw Errors.badRequest('unsupported_type', 'Attach a PDF, Word, Excel, picture or text file');
    if (file.size <= 0 || file.size > FILE_MAX) throw Errors.badRequest('file_too_large', 'A file can be up to 15 MB');
    if (!fileMatches(file.mimetype, file.buffer.subarray(0, 512))) throw Errors.badRequest('content_mismatch', 'The file content does not match its type');
    const actor = requestContext.tenantActor();
    await this.db.tenant(async (tx) => {
      requireManage(await policyActor(tx));
      if (!(await tx.collection('hr_policies').exists({ id: policyId, deleted_at: null }))) throw Errors.notFound('Policy');
    });
    const key = this.storage.newKey(actor.tenantId);
    await this.storage.put(key, file.buffer, { upload: true });
    try {
      return await this.db.tenant(async (tx) => {
        const row = await tx.collection('hr_policy_files').insert({
          policy_id: policyId, name: safeFileName(file.originalname, 'policy'), content_type: file.mimetype, size: file.size, storage_key: key,
          sha256: createHash('sha256').update(file.buffer).digest('hex'), uploaded_by: actor.membershipId,
        });
        await this.audit.record(tx, { action: 'hr_policy.file_added', resourceType: 'hr_policy', resourceId: policyId, changes: { file: row.name } });
        return { id: row.id as string, name: row.name as string, type: file.mimetype, size: file.size, href: `/policy-files/${row.id}` };
      });
    } catch (err) {
      await this.storage.remove(key);
      throw err;
    }
  }

  removeFile(policyId: string, fileId: string) {
    return this.db.tenant(async (tx) => {
      requireManage(await policyActor(tx));
      const f = await tx.collection('hr_policy_files').findOne({ id: fileId, policy_id: policyId });
      if (!f) throw Errors.notFound('File');
      await tx.collection('hr_policy_files').deleteOne({ id: fileId });
      await this.audit.record(tx, { action: 'hr_policy.file_removed', resourceType: 'hr_policy', resourceId: policyId, changes: { file: f.name } });
      return { removed: true };
    });
  }

  /** A file of a policy the caller can see (or manages). */
  async openFile(fileId: string) {
    const f = await this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const row = await tx.collection('hr_policy_files').findOne({ id: fileId });
      if (!row) throw Errors.notFound('File');
      const head = await tx.collection('hr_policies').findOne({ id: row.policy_id, deleted_at: null }, { projection: { id: 1 } });
      if (!head) throw Errors.notFound('File');
      if (!a.canManage) {
        const p = (await livePolicies(tx, { ids: [row.policy_id] }))[0];
        if (!p || !audienceMatches(p.audience, a.viewer)) throw Errors.notFound('File');
      }
      return row;
    });
    const { stream, size } = await this.storage.open(f.storage_key);
    return { stream, size, name: f.name as string, type: f.content_type as string };
  }

  // ==================================================================================================================
  // Templates and settings

  templates(): Promise<PolicyTemplateView[]> {
    return this.db.tenant(async (tx) => {
      requireManage(await policyActor(tx));
      const used = new Map((await tx.collection('hr_policies').find({ template_key: { $ne: null }, deleted_at: null }, { projection: { id: 1, code: 1, status: 1, template_key: 1 } })).map((p) => [p.template_key as string, p]));
      return POLICY_TEMPLATES.map((t) => {
        const u = used.get(t.key);
        return {
          key: t.key, title: t.title, category: t.category, subject: t.subject, description: t.description, legalReference: t.legalReference, statutory: t.statutory,
          recommended: t.recommended, appliesTo: t.appliesTo, stateConfigurable: t.stateConfigurable, libraryUpdatedOn: POLICY_LIBRARY_UPDATED_ON,
          clauses: t.clauses.map((c) => ({ title: c.title, body: c.body, mandatory: c.mandatory ?? true })), salaryAreas: [...(t.salaryAreas ?? [])],
          appraisalParameters: [...(t.appraisalParameters ?? [])], usedBy: u ? { id: u.id, code: u.code, status: u.status } : null,
        };
      });
    });
  }

  settings() {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const s = await policySettings(tx);
      return { ...s, canEdit: a.isSuper };
    });
  }

  saveSettings(input: PolicySettingsInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireSuper(a, 'Only the Super Workspace changes HR policy settings');
      const before = await policySettings(tx);
      if (input.rev !== undefined && input.rev !== before.rev) throw Errors.conflict('edit_conflict', 'Someone saved these settings after you opened the page. Reload to see their change, then make yours again.');
      const { rev: _rev, ...settings } = input;
      const t = tx.collection('hr_policy_settings');
      if (!(await t.exists({}))) await t.insert({ settings: {}, seq: 0 });
      await t.updateOne({}, { $set: { settings, updated_by: a.membershipId }, $inc: { rev: 1 } });
      const changes: Doc = {};
      for (const [k, v] of Object.entries(settings)) if (JSON.stringify((before as Doc)[k]) !== JSON.stringify(v)) changes[k] = { from: (before as Doc)[k], to: v };
      await this.audit.record(tx, { action: 'hr_policy.settings_saved', resourceType: 'hr_policy_settings', resourceId: null, changes });
      return { ...(await policySettings(tx)), canEdit: true };
    });
  }

  // ==================================================================================================================

  /** Whether the person leads a team (reporting manager of someone). */
  async isManager(tx: TenantTx, a: PolicyActor): Promise<boolean> {
    if (!a.employee) return false;
    return tx.collection('employees').exists({ current_manager_employee_id: a.employee.id, status: { $ne: 'exited' } });
  }

  /** Used by the jobs: people a policy reaches who still need to act. */
  async openPeople(tx: TenantTx, p: LivePolicy): Promise<string[]> {
    const people = (await loadPeople(tx)).filter((x) => appliesTo(p, x.viewer));
    const state = await ackState(tx, people.map((x) => x.membershipId), [p.head.id]);
    return people.filter((x) => ['pending', 'reack_required'].includes(statusFor(p, state.versions.get(`${x.membershipId}:${p.head.id}`) ?? [], state.open.has(`${x.membershipId}:${p.head.id}`)))).map((x) => x.membershipId);
  }
}
