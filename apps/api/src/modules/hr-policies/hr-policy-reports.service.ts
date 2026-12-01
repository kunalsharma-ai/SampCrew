import { Injectable } from '@nestjs/common';
import {
  POLICY_ACK_STATUS_INFO, POLICY_CATEGORIES, POLICY_CATEGORY_INFO, POLICY_CONCERN_KIND_LABEL, POLICY_LEVEL_LABEL, appraisalParameterLabel, compliancePercent, describeAudience,
  indiaDay, versionLabel,
  type PolicyAckRecordView, type PolicyAdminRow, type PolicyCategory, type PolicyDashboard, type PolicyObservationInput, type PolicyObservationView, type PolicyRecordRow,
  type PolicyReportQuery, type PolicySalaryReviewView,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { renderTablePdf } from '../../platform/export/table-pdf';
import { toXlsxBook, type Cell } from '../../platform/export/tabular';
import { permissionHolderIds } from '../../platform/authz/authz.service';
import { displayName, fieldById } from '../employees/employee-view';
import {
  ackState, appliesTo, audienceOf, inScope, livePolicies, loadPeople, policyActor, requireReports, scopeFilter, statusFor,
  type Doc, type LivePolicy, type PolicyActor, type PolicyPerson,
} from './policy-access';

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const dayOf = (d: unknown) => (d ? indiaDay(new Date(d as string)) : null);

interface Grid {
  people: PolicyPerson[];
  live: LivePolicy[];
  rows: PolicyRecordRow[];
  names: { departments: Map<string, string>; designations: Map<string, string>; hrWorkspaces: Map<string, string> };
}

/**
 * HR policy compliance: dashboards, the per-person status grid, the acknowledgment log and Excel / PDF reports. The
 * Super Workspace sees the whole company; an HR Workspace handed "Compliance reports" sees the people it looks after.
 * Also the appraisal observations and the salary reviews monetary policies open.
 */
@Injectable()
export class HrPolicyReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  /** Every person in scope against every published policy that applies to them. */
  private async grid(tx: TenantTx, a: PolicyActor, q: Partial<PolicyReportQuery> = {}): Promise<Grid> {
    const empFilter: Doc = { ...scopeFilter(a) };
    if (q.departmentId) empFilter.current_department_id = q.departmentId;
    if (q.designationId) empFilter.current_designation_id = q.designationId;
    if (q.employeeId) empFilter.id = q.employeeId;
    if (q.hrWorkspaceId) empFilter.hr_workspace_id = q.hrWorkspaceId === 'central' ? null : q.hrWorkspaceId;
    let people = await loadPeople(tx, empFilter);
    if (q.level) people = people.filter((p) => p.level === q.level);
    if (q.q) {
      const t = q.q.toLowerCase();
      people = people.filter((p) => [displayName(p.employee as never), p.employee.employee_code].some((v) => String(v ?? '').toLowerCase().includes(t)));
    }
    let live = await livePolicies(tx, { includeHidden: false });
    if (q.policyId) live = live.filter((p) => p.head.id === q.policyId);
    if (q.category) live = live.filter((p) => p.head.category === q.category);
    const state = await ackState(tx, people.map((p) => p.membershipId), live.map((p) => p.head.id));
    const names = {
      departments: await fieldById(tx, 'departments', people.map((p) => p.employee.current_department_id)),
      designations: await fieldById(tx, 'designations', people.map((p) => p.employee.current_designation_id)),
      hrWorkspaces: await fieldById(tx, 'hr_workspaces', people.map((p) => p.employee.hr_workspace_id)),
    };
    const today = indiaDay();
    const rows: PolicyRecordRow[] = [];
    for (const person of people) {
      for (const p of live) {
        if (!appliesTo(p, person.viewer)) continue;
        const k = `${person.membershipId}:${p.head.id}`;
        const status = statusFor(p, state.versions.get(k) ?? [], state.open.has(k), today);
        const last = state.last.get(k);
        if (q.status && status !== q.status) continue;
        const ackDay = last ? dayOf(last.acknowledged_at) : null;
        if ((q.from || q.to) && (!ackDay || (q.from && ackDay < q.from) || (q.to && ackDay > q.to))) continue;
        const e = person.employee;
        rows.push({
          employeeId: e.id, membershipId: person.membershipId, code: e.employee_code ?? null, name: displayName(e as never), level: person.level,
          hrWorkspace: e.hr_workspace_id ? (names.hrWorkspaces.get(e.hr_workspace_id) ?? null) : null,
          department: names.departments.get(e.current_department_id) ?? null, designation: names.designations.get(e.current_designation_id) ?? null,
          policyId: p.head.id, policyCode: p.head.code, policyTitle: p.snapshot.title, category: p.snapshot.category, version: p.version, status,
          ackVersion: (last?.version as number | undefined) ?? null, ackAt: iso(last?.acknowledged_at), ip: last?.ip ?? null, device: last?.user_agent ?? null,
          seconds: (last?.open_seconds as number | null | undefined) ?? null, deadline: p.head.ack_deadline ?? null,
        });
      }
    }
    return { people, live, rows, names };
  }

  private tally(rows: PolicyRecordRow[]) {
    const c = { accepted: 0, pending: 0, reack: 0, disputed: 0, expired: 0 };
    for (const r of rows) {
      if (r.status === 'accepted') c.accepted += 1;
      else if (r.status === 'pending') c.pending += 1;
      else if (r.status === 'reack_required') c.reack += 1;
      else if (r.status === 'disputed') c.disputed += 1;
      else if (r.status === 'expired') c.expired += 1;
    }
    return c;
  }

  /** The policy cards of the dashboard and the All policies list (with each policy's figures). */
  private async adminRows(tx: TenantTx, rows: PolicyRecordRow[], filter: Doc = {}): Promise<PolicyAdminRow[]> {
    const heads = await tx.collection('hr_policies').find({ deleted_at: null, ...filter }, { sort: { seq: 1 } });
    const clauseCounts = new Map<string, number>();
    for (const c of await tx.collection('hr_policy_clauses').find({ policy_id: { $in: heads.map((h) => h.id) }, removed_at: null }, { projection: { policy_id: 1 } })) clauseCounts.set(c.policy_id, (clauseCounts.get(c.policy_id) ?? 0) + 1);
    const names = await membershipUserNames(tx, heads.map((h) => h.updated_by));
    const depts = await fieldById(tx, 'departments', heads.flatMap((h) => audienceOf(h.audience).departmentIds));
    const hrw = await fieldById(tx, 'hr_workspaces', heads.flatMap((h) => audienceOf(h.audience).hrWorkspaceIds));
    const desig = await fieldById(tx, 'designations', heads.flatMap((h) => audienceOf(h.audience).designationIds));
    const byPolicy = new Map<string, PolicyRecordRow[]>();
    for (const r of rows) byPolicy.set(r.policyId, [...(byPolicy.get(r.policyId) ?? []), r]);
    return heads.map((h) => {
      const list = byPolicy.get(h.id) ?? [];
      const t = this.tally(list);
      return {
        id: h.id, code: h.code, title: h.title, category: h.category, subject: h.subject, status: h.status, reviewState: h.review_state ?? 'none', priority: h.priority,
        visible: Boolean(h.visible), ackRequired: Boolean(h.ack_required), ackDeadline: h.ack_deadline ?? null, effectiveFrom: h.effective_from ?? null, reviewOn: h.review_on ?? null,
        expiresOn: h.expires_on ?? null, version: h.version ?? 0, unpublishedChanges: Boolean(h.dirty) && h.status !== 'archived', clauseCount: clauseCounts.get(h.id) ?? 0,
        audience: describeAudience(audienceOf(h.audience), { departments: depts, hrWorkspaces: hrw, designations: desig }), templateKey: h.template_key ?? null,
        stats: { assigned: list.length, ...t, percent: compliancePercent(t) }, updatedAt: iso(h.updated_at)!, updatedBy: h.updated_by ? (names.get(h.updated_by) ?? null) : null,
      };
    });
  }

  policies(q: { category?: PolicyCategory; status?: string; q?: string } = {}) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      if (!a.canManage && !a.canReports) throw Errors.forbidden('Your Super Workspace has not given your HR Workspace the HR policy list');
      const g = await this.grid(tx, a);
      const filter: Doc = {};
      if (q.category) filter.category = q.category;
      if (q.status) filter.status = q.status;
      let rows = await this.adminRows(tx, g.rows, filter);
      // HR with reports only (not editors) see published policies, never drafts.
      if (!a.canManage) rows = rows.filter((r) => r.status === 'published');
      if (q.q) {
        const t = q.q.toLowerCase();
        rows = rows.filter((r) => `${r.code} ${r.title}`.toLowerCase().includes(t));
      }
      return rows;
    });
  }

  dashboard(q: Partial<PolicyReportQuery> = {}): Promise<PolicyDashboard> {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireReports(a);
      const g = await this.grid(tx, a, { ...q, status: undefined });
      const t = this.tally(g.rows);
      const heads = await tx.collection('hr_policies').find({ deleted_at: null }, { projection: { status: 1 } });
      const byPerson = new Map<string, number>();
      for (const r of g.rows) if (['pending', 'reack_required', 'expired', 'disputed'].includes(r.status)) byPerson.set(r.membershipId, (byPerson.get(r.membershipId) ?? 0) + 1);
      const group = <K extends string | null>(key: (r: PolicyRecordRow) => K) => {
        const m = new Map<K, PolicyRecordRow[]>();
        for (const r of g.rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
        return m;
      };
      const pct = (list: PolicyRecordRow[]) => { const x = this.tally(list); return { accepted: x.accepted, open: x.pending + x.reack + x.expired + x.disputed, percent: compliancePercent(x) }; };
      const byDept = group((r) => r.department);
      const byHrw = group((r) => r.hrWorkspace ?? 'Company-wide (central)');
      const policies = await this.adminRows(tx, g.rows, a.canManage ? {} : { status: 'published' });
      const today = indiaDay();
      const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const sinceDay = new Date(Date.now() - 29 * 86_400_000);
      const scoped = new Set(g.people.map((p) => p.membershipId));
      const recentAcks = (await tx.collection('hr_policy_acknowledgments').find({ acknowledged_at: { $gte: sinceDay } }, { sort: { acknowledged_at: -1 }, limit: 5000, projection: { membership_id: 1, acknowledged_at: 1, name: 1, policy_code: 1, version: 1, policy_id: 1 } }))
        .filter((r) => scoped.has(r.membership_id));
      const trend = Array.from({ length: 30 }, (_, i) => indiaDay(new Date(Date.now() - (29 - i) * 86_400_000))).map((d) => ({ day: d, count: recentAcks.filter((r) => dayOf(r.acknowledged_at) === d).length }));
      const titles = new Map(g.live.map((p) => [p.head.id as string, p.snapshot.title]));
      const openConcerns = a.isSuper ? await tx.collection('hr_policy_concerns').count({ status: 'open' }) : g.rows.filter((r) => r.status === 'disputed').length;
      return {
        scope: a.isSuper || a.hrGroups.includes('central') ? 'company' : 'hr_workspaces',
        totals: {
          policies: heads.length, published: heads.filter((h) => h.status === 'published').length, drafts: heads.filter((h) => h.status === 'draft').length,
          archived: heads.filter((h) => h.status === 'archived').length, assignments: g.rows.filter((r) => r.status !== 'not_required').length, ...t, percent: compliancePercent(t),
          people: new Set(g.rows.map((r) => r.membershipId)).size, peopleDone: new Set(g.rows.map((r) => r.membershipId)).size - byPerson.size, openConcerns,
          salaryReviews: a.isSuper ? await tx.collection('hr_policy_salary_reviews').count({ status: 'open' }) : 0,
        },
        byCategory: POLICY_CATEGORIES.map((c) => ({ category: c, policies: g.live.filter((p) => p.head.category === c).length, ...pct(g.rows.filter((r) => r.category === c)) })).filter((c) => c.policies),
        byDepartment: [...byDept.entries()].map(([name, list]) => ({ id: null, name: name ?? 'No department', ...pct(list) })).sort((x, y) => x.percent - y.percent).slice(0, 20),
        byHrWorkspace: [...byHrw.entries()].map(([name, list]) => ({ id: name ?? '', name: name ?? '', ...pct(list) })).sort((x, y) => x.percent - y.percent),
        policies,
        deadlines: g.live.filter((p) => p.head.ack_deadline && p.head.ack_deadline >= today).sort((x, y) => String(x.head.ack_deadline).localeCompare(String(y.head.ack_deadline))).slice(0, 8)
          .map((p) => ({ id: p.head.id, code: p.head.code, title: p.snapshot.title, deadline: p.head.ack_deadline, open: g.rows.filter((r) => r.policyId === p.head.id && ['pending', 'reack_required'].includes(r.status)).length })),
        reviewsDue: a.canManage
          ? (await tx.collection('hr_policies').find({ deleted_at: null, status: 'published', review_on: { $ne: null, $lte: soon } }, { sort: { review_on: 1 }, limit: 8 })).map((p) => ({ id: p.id, code: p.code, title: p.title, reviewOn: p.review_on }))
          : [],
        recent: recentAcks.slice(0, 12).map((r) => ({ at: iso(r.acknowledged_at)!, name: r.name, policy: titles.get(r.policy_id) ?? r.policy_code, version: r.version })),
        trend,
      };
    });
  }

  records(q: PolicyReportQuery) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireReports(a);
      const g = await this.grid(tx, a, q);
      const order: Record<string, number> = { expired: 0, disputed: 1, reack_required: 2, pending: 3, accepted: 4, not_required: 5 };
      const rows = g.rows.sort((x, y) => (order[x.status]! - order[y.status]!) || x.name.localeCompare(y.name) || x.policyCode.localeCompare(y.policyCode));
      const start = (q.page - 1) * q.pageSize;
      return { total: rows.length, page: q.page, pageSize: q.pageSize, rows: rows.slice(start, start + q.pageSize), counts: this.tally(rows) };
    });
  }

  /** The acknowledgment log: one immutable record per person, policy and version. */
  acknowledgments(q: PolicyReportQuery) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireReports(a);
      const all = await this.ackLog(tx, a, q);
      const start = (q.page - 1) * q.pageSize;
      return { total: all.length, page: q.page, pageSize: q.pageSize, rows: all.slice(start, start + q.pageSize) };
    });
  }

  private async ackLog(tx: TenantTx, a: PolicyActor, q: Partial<PolicyReportQuery>): Promise<PolicyAckRecordView[]> {
    const filter: Doc = {};
    if (q.policyId) filter.policy_id = q.policyId;
    if (q.employeeId) filter.employee_id = q.employeeId;
    if (q.departmentId) filter.department_id = q.departmentId;
    if (q.designationId) filter.designation_id = q.designationId;
    if (q.level) filter.level = q.level;
    if (q.hrWorkspaceId) filter.hr_workspace_id = q.hrWorkspaceId === 'central' ? null : q.hrWorkspaceId;
    if (q.from || q.to) {
      filter.acknowledged_at = {};
      if (q.from) filter.acknowledged_at.$gte = new Date(`${q.from}T00:00:00+05:30`);
      if (q.to) filter.acknowledged_at.$lte = new Date(`${q.to}T23:59:59.999+05:30`);
    }
    let rows = await tx.collection('hr_policy_acknowledgments').find(filter, { sort: { acknowledged_at: -1 }, limit: 20_000 });
    if (!(a.isSuper || a.hrGroups.includes('central'))) rows = rows.filter((r) => r.hr_workspace_id && a.hrGroups.includes(r.hr_workspace_id));
    if (q.category) {
      const ids = new Set(await tx.collection('hr_policies').distinct<string>('id', { category: q.category }));
      rows = rows.filter((r) => ids.has(r.policy_id));
    }
    if (q.q) {
      const t = q.q.toLowerCase();
      rows = rows.filter((r) => `${r.name} ${r.employee_code ?? ''} ${r.policy_code} ${r.receipt}`.toLowerCase().includes(t));
    }
    const titles = await fieldById(tx, 'hr_policies', rows.map((r) => r.policy_id), 'title');
    const depts = await fieldById(tx, 'departments', rows.map((r) => r.department_id));
    const hrw = await fieldById(tx, 'hr_workspaces', rows.map((r) => r.hr_workspace_id));
    return rows.map((r) => ({
      id: r.id, at: iso(r.acknowledged_at)!, employeeId: r.employee_id ?? null, code: r.employee_code ?? null, name: r.name, level: r.level,
      hrWorkspace: r.hr_workspace_id ? (hrw.get(r.hr_workspace_id) ?? null) : null, department: depts.get(r.department_id) ?? null,
      policyCode: r.policy_code, policyTitle: titles.get(r.policy_id) ?? r.policy_code, version: r.version, clauseCodes: r.clause_codes ?? [],
      ip: r.ip ?? null, device: r.user_agent ?? null, seconds: r.open_seconds ?? null, selectAll: Boolean(r.select_all), receipt: r.receipt,
    }));
  }

  /** Excel (four sheets) or PDF (the status table), with the filters applied. Audited. */
  export(q: PolicyReportQuery) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      requireReports(a);
      const g = await this.grid(tx, a, q);
      const t = this.tally(g.rows);
      const stamp = indiaDay();
      const company = (await tx.collection('tenants').findOne({}, { projection: { name: 1 } }))?.name ?? 'Company';
      const filters = Object.entries(q).filter(([k, v]) => v && !['page', 'pageSize', 'format'].includes(k)).map(([k, v]) => `${k}: ${v}`).join(', ');
      const statusRows: Cell[][] = [
        ['Employee ID', 'Name', 'Workspace', 'HR Workspace', 'Department', 'Designation', 'Policy ID', 'Policy', 'Category', 'Current version', 'Status', 'Version acknowledged', 'Acknowledged at (IST)', 'IP address', 'Device', 'Open (seconds)', 'Deadline'],
        ...g.rows.map((r) => [
          r.code, r.name, POLICY_LEVEL_LABEL[r.level], r.hrWorkspace ?? 'Company-wide', r.department, r.designation, r.policyCode, r.policyTitle, POLICY_CATEGORY_INFO[r.category].short,
          versionLabel(r.version), POLICY_ACK_STATUS_INFO[r.status].label, r.ackVersion ? versionLabel(r.ackVersion) : null, r.ackAt ? new Date(r.ackAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null,
          r.ip, r.device, r.seconds, r.deadline,
        ] as Cell[]),
      ];
      await this.audit.record(tx, { action: 'hr_policy.report_exported', resourceType: 'hr_policy_report', resourceId: null, changes: { format: q.format ?? 'xlsx', rows: g.rows.length, filters: filters || null } });
      if (q.format === 'pdf') {
        const pdfRows: Cell[][] = [
          ['Employee ID', 'Name', 'Department', 'Policy ID', 'Policy', 'Version', 'Status', 'Acknowledged at (IST)', 'Deadline'],
          ...g.rows.map((r) => [r.code, r.name, r.department, r.policyCode, r.policyTitle, versionLabel(r.version), POLICY_ACK_STATUS_INFO[r.status].label, r.ackAt ? new Date(r.ackAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '', r.deadline] as Cell[]),
        ];
        const content = await renderTablePdf(
          `${company} · HR policy compliance report`,
          `${stamp} · ${t.accepted} acknowledged, ${t.pending + t.reack} pending, ${t.disputed} disputed, ${t.expired} expired · ${compliancePercent(t)}% complete${filters ? ` · ${filters}` : ''}`,
          pdfRows,
        );
        return { fileName: `hr-policy-compliance-${stamp}.pdf`, content, contentType: 'application/pdf' };
      }
      const log = await this.ackLog(tx, a, q);
      const concerns = await tx.collection('hr_policy_concerns').find({}, { sort: { created_at: -1 }, limit: 5000 });
      const scopedConcerns = a.isSuper ? concerns : concerns.filter((c) => g.people.some((p) => p.membershipId === c.membership_id));
      const pol = await fieldById(tx, 'hr_policies', scopedConcerns.map((c) => c.policy_id), 'title');
      const who = new Map(g.people.map((p) => [p.membershipId, displayName(p.employee as never)]));
      const content = toXlsxBook([
        {
          name: 'Summary', rows: [
            ['HR policy compliance report', company], ['Generated (IST)', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })], ['Filters', filters || 'None'],
            ['Assignments', g.rows.length], ['Acknowledged', t.accepted], ['Pending', t.pending], ['Re-acknowledgment required', t.reack], ['Disputed', t.disputed], ['Expired', t.expired],
            ['Complete', `${compliancePercent(t)}%`], [], ['Policy ID', 'Policy', 'Category', 'Version', 'Acknowledged', 'Open', 'Complete'],
            ...g.live.map((p) => { const x = this.tally(g.rows.filter((r) => r.policyId === p.head.id)); return [p.head.code, p.snapshot.title, POLICY_CATEGORY_INFO[p.snapshot.category].short, versionLabel(p.version), x.accepted, x.pending + x.reack + x.expired + x.disputed, `${compliancePercent(x)}%`] as Cell[]; }),
          ],
        },
        { name: 'Status by person', rows: statusRows, header: 1, filter: true },
        {
          name: 'Acknowledgment log', header: 1, filter: true, rows: [
            ['Receipt', 'Acknowledged at (IST)', 'Employee ID', 'Name', 'Workspace', 'HR Workspace', 'Department', 'Policy ID', 'Policy', 'Version', 'Clause IDs', 'Select all', 'IP address', 'Device', 'Open (seconds)'],
            ...log.map((r) => [r.receipt, new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), r.code, r.name, POLICY_LEVEL_LABEL[r.level], r.hrWorkspace ?? 'Company-wide', r.department, r.policyCode, r.policyTitle, versionLabel(r.version), r.clauseCodes.join(', '), r.selectAll ? 'Yes' : 'No', r.ip, r.device, r.seconds] as Cell[]),
          ],
        },
        {
          name: 'Concerns', header: 1, filter: true, rows: [
            ['Raised (IST)', 'Name', 'Policy', 'Version', 'Clause', 'Kind', 'Message', 'Status', 'Reply'],
            ...scopedConcerns.map((c) => [new Date(c.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), who.get(c.membership_id) ?? '', pol.get(c.policy_id) ?? '', versionLabel(c.version), c.clause_code ?? '', POLICY_CONCERN_KIND_LABEL[c.kind as 'disagree'], c.message, c.status, c.response ?? ''] as Cell[]),
          ],
        },
      ]);
      return { fileName: `hr-policy-compliance-${stamp}.xlsx`, content, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    });
  }

  // ==================================================================================================================
  // Appraisal integration: evidence-based observations (acknowledgments are never used)

  /** Who may record an observation about an employee: the Super Workspace, HR with reports for them, or their reporting manager. */
  private async mayObserve(tx: TenantTx, a: PolicyActor, emp: Doc): Promise<boolean> {
    if (a.isSuper) return true;
    if (a.canReports && inScope(a, emp)) return true;
    return Boolean(a.employee && emp.current_manager_employee_id === a.employee.id);
  }

  appraisalMap() {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const live = await livePolicies(tx);
      const team = a.employee ? await tx.collection('employees').find({ current_manager_employee_id: a.employee.id, status: { $ne: 'exited' } }, { projection: { id: 1, first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1 } }) : [];
      let people: Doc[] = team;
      if (a.isSuper || a.canReports) people = await tx.collection('employees').find({ ...scopeFilter(a), status: { $ne: 'exited' } }, { projection: { id: 1, first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1 }, sort: { first_name: 1 }, limit: 2000 });
      return {
        policies: live.filter((p) => ((p.head.appraisal_parameters ?? []) as string[]).length).map((p) => ({ id: p.head.id, code: p.head.code, title: p.snapshot.title, category: p.snapshot.category, parameters: p.head.appraisal_parameters as string[] })),
        people: people.filter((e) => e.id !== a.employee?.id).map((e) => ({ id: e.id, name: displayName(e as never), code: e.employee_code ?? null })),
        canObserve: a.isSuper || a.canReports || team.length > 0,
      };
    });
  }

  observations(employeeId?: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const filter: Doc = employeeId ? { employee_id: employeeId } : {};
      let rows = await tx.collection('hr_policy_observations').find(filter, { sort: { created_at: -1 }, limit: 1000 });
      const emps = new Map((await tx.collection('employees').find({ id: { $in: [...new Set(rows.map((r) => r.employee_id))] } })).map((e) => [e.id as string, e]));
      const visible: Doc[] = [];
      for (const r of rows) {
        const e = emps.get(r.employee_id);
        if (!e) continue;
        if (a.employee?.id === r.employee_id || (await this.mayObserve(tx, a, e))) visible.push(r);
      }
      rows = visible;
      return this.observationViews(tx, rows, emps);
    });
  }

  private async observationViews(tx: TenantTx, rows: Doc[], emps?: Map<string, Doc>): Promise<PolicyObservationView[]> {
    const people = emps ?? new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id) } })).map((e) => [e.id as string, e]));
    const pol = new Map((await tx.collection('hr_policies').find({ id: { $in: rows.map((r) => r.policy_id) } }, { projection: { id: 1, code: 1, title: 1 } })).map((p) => [p.id as string, p]));
    const names = await membershipUserNames(tx, rows.map((r) => r.recorded_by));
    return rows.map((r) => {
      const e = people.get(r.employee_id);
      return {
        id: r.id, employeeId: r.employee_id, employeeName: e ? displayName(e as never) : 'Former employee', policyId: r.policy_id, policyCode: pol.get(r.policy_id)?.code ?? '',
        policyTitle: pol.get(r.policy_id)?.title ?? 'Deleted policy', parameter: r.parameter, parameterLabel: appraisalParameterLabel(r.parameter), period: r.period ?? '',
        rating: r.rating ?? null, positives: r.positives ?? '', violations: r.violations ?? '', evidence: r.evidence ?? '', recommendation: r.recommendation ?? '',
        managerRemarks: r.manager_remarks ?? '', employeeComment: r.employee_comment ?? null, employeeCommentedAt: iso(r.employee_commented_at),
        recordedBy: names.get(r.recorded_by) ?? null, createdAt: iso(r.created_at)!,
      };
    });
  }

  observe(input: PolicyObservationInput) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const emp = await tx.collection('employees').findOne({ id: input.employeeId, status: { $ne: 'exited' } });
      if (!emp) throw Errors.notFound('Employee');
      if (emp.id === a.employee?.id) throw Errors.forbidden('Someone else records observations about you');
      if (!(await this.mayObserve(tx, a, emp))) throw Errors.forbidden('Only the reporting manager, HR or the Super Workspace records observations about this person');
      const p = await tx.collection('hr_policies').findOne({ id: input.policyId, deleted_at: null, status: 'published' });
      if (!p) throw Errors.notFound('Policy');
      if (!((p.appraisal_parameters ?? []) as string[]).includes(input.parameter)) throw Errors.badRequest('parameter_not_mapped', `${p.title} is not mapped to ${appraisalParameterLabel(input.parameter)}. Map it in the policy first.`);
      const row = await tx.collection('hr_policy_observations').insert({
        employee_id: input.employeeId, policy_id: input.policyId, parameter: input.parameter, period: input.period, rating: input.rating, positives: input.positives,
        violations: input.violations, evidence: input.evidence, recommendation: input.recommendation, manager_remarks: input.managerRemarks, recorded_by: a.membershipId,
      });
      await this.audit.record(tx, { action: 'hr_policy.observation_recorded', resourceType: 'hr_policy_observation', resourceId: row.id as string, changes: { employeeId: input.employeeId, policy: p.code, parameter: input.parameter, rating: input.rating } });
      if (emp.membership_id) {
        await this.notifications.notify(tx, {
          membershipIds: [emp.membership_id], kind: 'hr_policy.observation', title: `New observation on ${p.title}`,
          body: `${appraisalParameterLabel(input.parameter)}. You can read it and add your comment.`, link: '/hr-policies?tab=observations', actorMembershipId: a.membershipId,
        });
      }
      return (await this.observationViews(tx, [row]))[0]!;
    });
  }

  commentObservation(id: string, comment: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const r = await tx.collection('hr_policy_observations').findOne({ id });
      if (!r || !a.employee || r.employee_id !== a.employee.id) throw Errors.notFound('Observation');
      await tx.collection('hr_policy_observations').updateOne({ id }, { $set: { employee_comment: comment, employee_commented_at: new Date() } });
      await this.audit.record(tx, { action: 'hr_policy.observation_commented', resourceType: 'hr_policy_observation', resourceId: id, changes: {} });
      await this.notifications.notify(tx, {
        membershipIds: [r.recorded_by], kind: 'hr_policy.observation_comment', title: `${displayName(a.employee as never)} commented on an observation`, body: comment.slice(0, 200),
        link: '/hr-policies?tab=observations', actorMembershipId: a.membershipId,
      });
      return (await this.observationViews(tx, [{ ...r, employee_comment: comment, employee_commented_at: new Date() }]))[0]!;
    });
  }

  // ==================================================================================================================
  // Salary reviews (monetary policies -> Salary Management / My Salary). Never changes pay.

  salaryReviews() {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const payroll = (await permissionHolderIds(tx, 'payroll:configure')).includes(a.membershipId);
      if (!a.isSuper && !payroll) throw Errors.forbidden('Only the Super Workspace and payroll administrators see salary reviews');
      const rows = await tx.collection('hr_policy_salary_reviews').find({}, { sort: { created_at: -1 }, limit: 200 });
      return this.reviewViews(tx, rows);
    });
  }

  private async reviewViews(tx: TenantTx, rows: Doc[]): Promise<PolicySalaryReviewView[]> {
    const pol = new Map((await tx.collection('hr_policies').find({ id: { $in: rows.map((r) => r.policy_id) } }, { projection: { id: 1, code: 1, title: 1 } })).map((p) => [p.id as string, p]));
    const names = await membershipUserNames(tx, rows.map((r) => r.reviewed_by));
    return rows.map((r) => ({
      id: r.id, policyId: r.policy_id, policyCode: pol.get(r.policy_id)?.code ?? '', policyTitle: pol.get(r.policy_id)?.title ?? 'Deleted policy', version: r.version, areas: r.areas ?? [],
      status: r.status, note: r.note ?? null, reviewedBy: r.reviewed_by ? (names.get(r.reviewed_by) ?? null) : null, reviewedAt: iso(r.reviewed_at), createdAt: iso(r.created_at)!,
    }));
  }

  reviewSalary(id: string, note: string) {
    return this.db.tenant(async (tx) => {
      const a = await policyActor(tx);
      const payroll = (await permissionHolderIds(tx, 'payroll:configure')).includes(a.membershipId);
      if (!a.isSuper && !payroll) throw Errors.forbidden('Only the Super Workspace and payroll administrators close salary reviews');
      const r = await tx.collection('hr_policy_salary_reviews').findOne({ id });
      if (!r) throw Errors.notFound('Salary review');
      await tx.collection('hr_policy_salary_reviews').updateOne({ id }, { $set: { status: 'reviewed', note, reviewed_by: a.membershipId, reviewed_at: new Date() } });
      await this.audit.record(tx, { action: 'hr_policy.salary_reviewed', resourceType: 'hr_policy_salary_review', resourceId: id, changes: { note } });
      return (await this.reviewViews(tx, [{ ...r, status: 'reviewed', note, reviewed_by: a.membershipId, reviewed_at: new Date() }]))[0]!;
    });
  }
}
