import { Injectable } from '@nestjs/common';
import {
  COMPENSATION_KIND_LABEL, compensationTotals, DEFAULT_PAYSLIP_EMAIL, DEFAULT_SALARY_POLICY, maskEmail, money, monthDays, PAY_CATEGORIES, PAY_CATEGORY_LABEL, payCategoryOf,
  payslipEmailTemplateInput, type PayslipEmailTemplate, renderPayslipEmail, SALARY_CYCLE_STATUS_LABEL, SALARY_PAYMENT_STATUS_LABEL, SALARY_PERMISSIONS,
  type SalaryBreakupInput, salaryDateLabel, salaryMonthLabel, salaryPayDate, type SalaryPermissionKey, type SalaryPolicy, salaryPolicyError, type SalaryPolicyInput,
  salaryPolicyInput, type SalaryProfileInput, salaryProfileInput, type SalaryStatement,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { MongoService as DatabaseService, ilike, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { renderTablePdf } from '../../platform/export/table-pdf';
import { type Cell, toXlsxBook } from '../../platform/export/tabular';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { StorageService } from '../../platform/storage/storage.service';
import { CompensationService, compensationSettingsOf } from '../employees/compensation.service';
import { displayName, legalName } from '../employees/employee-view';
import { payslipTemplateOf, PAYSLIP_EMAIL_KEY, SalaryCyclesService } from './salary-cycles.service';
import { type Doc, employedIn, mayDo, personMonth, policyOn, profileOf, requireDo, requireSee, salaryAccess, type SalaryAccess, salaryScope } from './salary-data';

const today = () => new Date().toISOString().slice(0, 10);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const { toMinor, fromMinor } = money;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export interface ReportQuery {
  from?: string; to?: string; departmentId?: string; employeeId?: string; category?: string; status?: string; paymentStatus?: string;
}
export interface EmployeesQuery {
  month?: string; q?: string; departmentId?: string; designationId?: string; category?: string; employmentType?: string; minGross?: string; maxGross?: string;
  pf?: 'yes' | 'no'; esi?: 'yes' | 'no'; payrollStatus?: string; paymentStatus?: string;
}

/**
 * My Salary, My Payslips and Salary Management: every view reads statements made by the one engine in contracts
 * (computeSalaryMonth). A month that is calculated shows the stored statement; the running month shows a live
 * estimate from the same engine, marked as such.
 */
@Injectable()
export class SalaryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly cycles: SalaryCyclesService,
    private readonly compensation: CompensationService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationService,
  ) {}

  // Who am I here ------------------------------------------------------------------------------------------------------

  access() {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      return { level: a.level, employeeId: a.employeeId, can: Object.fromEntries(SALARY_PERMISSIONS.map((p) => [p.key, mayDo(a, p.key)])) as Record<SalaryPermissionKey, boolean> };
    });
  }

  // One person's months ------------------------------------------------------------------------------------------------

  /** The salary of one person for a month: the stored statement once calculated, else a live estimate. */
  month(employeeId: string | 'me', month?: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      const id = employeeId === 'me' ? a.employeeId : employeeId;
      if (!id) throw Errors.notFound('Your employee record');
      await requireSee(tx, this.authz, a, id);
      const e = await tx.collection('employees').findOne({ id });
      if (!e) throw Errors.notFound('Employee');
      await this.cycles.syncEmails(tx, null, (await tx.collection('salary_statements').find({ employee_id: id, email_status: 'sending' }, { projection: { id: 1 } })).map((s) => s.id as string));
      const now = today();
      const stored = await tx.collection('salary_statements').find({ employee_id: id }, { sort: { month: -1 }, limit: 36 });
      const cyclesById = new Map((await tx.collection('salary_cycles').find({ id: { $in: stored.map((s) => s.cycle_id) } })).map((c) => [c.id as string, c]));
      const joinMonth = (e.date_of_joining as string | null)?.slice(0, 7) ?? now.slice(0, 7);
      const months: string[] = [];
      for (let m = now.slice(0, 7); m >= joinMonth && months.length < 24; m = prev(m)) months.push(m);
      for (const s of stored) if (!months.includes(s.month)) months.push(s.month);
      months.sort().reverse();
      const pick = month && MONTH.test(month) ? month : (stored[0]?.month as string | undefined) ?? months[0] ?? now.slice(0, 7);
      const row = stored.find((s) => s.month === pick);
      let view: Doc;
      if (row) view = this.statementView(row, cyclesById.get(row.cycle_id), a);
      else {
        const pol = await policyOn(tx, `${pick}-01`);
        const r = pick <= now.slice(0, 7) ? await personMonth(tx, e, pick, pol, now) : null;
        view = {
          id: null, live: true, month: pick, monthLabel: salaryMonthLabel(pick), statement: r?.statement ?? null, exceptions: r?.exceptions ?? ['This month has not started.'],
          payDate: r?.payDate ?? null, category: r?.category ?? null, status: 'estimate', cycleStatus: null, cycleStatusLabel: pick === now.slice(0, 7) ? 'Running month (estimate)' : 'Not calculated yet',
          paymentStatus: 'pending', paymentStatusLabel: SALARY_PAYMENT_STATUS_LABEL.pending, payslipNumber: null, email: null,
          calculatesOn: nextFirst(pick, pol.policy.cycle.generateOnDay),
        };
      }
      const history = stored.map((s) => {
        const st = s.statement as SalaryStatement;
        const c = cyclesById.get(s.cycle_id);
        return { id: s.id, month: s.month, monthLabel: st.monthLabel, gross: st.totals.gross, deductions: st.totals.deductions, net: st.totals.net, currency: st.currency, payDate: s.pay_date, status: s.status, cycleStatus: c?.status ?? null, paymentStatus: s.payment_status, paidOn: s.paid_on ?? null };
      }).sort((x, y) => x.month.localeCompare(y.month));
      const comp = (await tx.collection('employee_compensations').find({ employee_id: id }, { sort: { effective_from: -1 }, limit: 1 }))[0];
      const pol = await policyOn(tx, now);
      const profile = await profileOf(tx, id);
      const category = payCategoryOf({ status: e.status, employment_type: e.employment_type }, profile.category);
      const next = salaryPayDate(now.slice(0, 7) > pick ? pick : prev(now.slice(0, 7)), pol.policy, { category, departmentId: e.current_department_id ?? null, payDay: profile.payDay });
      const adjustments = a.employeeId === id && a.level === 'employee' ? [] : (await tx.collection('salary_adjustments').find({ employee_id: id, month: pick }, { sort: { created_at: 1 } })).map((x) => ({ id: x.id, kind: x.kind, label: x.label, amount: x.amount, reason: x.reason }));
      const [dept, des] = await Promise.all([
        e.current_department_id ? tx.collection('departments').findOne({ id: e.current_department_id }, { projection: { name: 1 } }) : null,
        e.current_designation_id ? tx.collection('designations').findOne({ id: e.current_designation_id }, { projection: { name: 1 } }) : null,
      ]);
      return {
        employee: {
          id, name: legalName(e as never), code: e.employee_code, department: dept?.name ?? null, designation: des?.name ?? null, dateOfJoining: e.date_of_joining ?? null, status: e.status,
          category, categoryLabel: PAY_CATEGORY_LABEL[category], hasPersonalEmail: Boolean(e.personal_email), emailMasked: e.personal_email ? maskEmail(e.personal_email) : e.work_email ? maskEmail(e.work_email) : null,
        },
        months: months.map((m) => ({ month: m, label: salaryMonthLabel(m), calculated: stored.some((s) => s.month === m) })),
        selected: view,
        history,
        structure: comp ? { effectiveFrom: comp.effective_from, currency: comp.currency, lines: (comp.lines as Doc[]).map((l) => ({ ...l, kindLabel: COMPENSATION_KIND_LABEL[l.kind as keyof typeof COMPENSATION_KIND_LABEL] })), totals: totalsText(comp.lines) } : null,
        nextPayment: { month: now.slice(0, 7) > pick ? pick : prev(now.slice(0, 7)), date: next.date, day: next.day, source: next.source },
        adjustments,
        self: a.employeeId === id,
      };
    });
  }

  private statementView(s: Doc, c: Doc | undefined, a: SalaryAccess) {
    const st = s.statement as SalaryStatement;
    const final = ['finalised', 'payment_processing', 'paid'].includes(c?.status);
    return {
      id: s.id, live: false, month: s.month, monthLabel: st.monthLabel, statement: st, exceptions: a.level === 'employee' ? [] : s.exceptions ?? [], payDate: s.pay_date, category: s.category,
      status: s.status, holdReason: a.level === 'employee' ? null : s.hold_reason ?? null, cycleStatus: c?.status ?? null, cycleStatusLabel: c ? (s.status === 'on_hold' ? 'On hold' : SALARY_CYCLE_STATUS_LABEL[c.status as keyof typeof SALARY_CYCLE_STATUS_LABEL]) : null,
      final, paymentStatus: s.payment_status, paymentStatusLabel: SALARY_PAYMENT_STATUS_LABEL[s.payment_status as keyof typeof SALARY_PAYMENT_STATUS_LABEL], paidOn: s.paid_on ?? null, paymentReference: s.payment_reference ?? null,
      payslipNumber: s.payslip_number ?? null, payslipGeneratedAt: iso(s.payslip_generated_at),
      email: { status: s.email_status, to: s.email_to ? maskEmail(s.email_to) : null, sentAt: iso(s.email_sent_at), error: s.email_error ?? null, history: ((s.email_history as Doc[]) ?? []).slice().reverse() },
    };
  }

  // Payslips -----------------------------------------------------------------------------------------------------------

  payslips(q: { month?: string; all?: boolean }) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      const all = q.all && a.level !== 'employee' && mayDo(a, 'salary.payslips');
      const scope = all ? await salaryScope(tx, this.authz, a) : { id: a.employeeId ?? '__none__' };
      const ids = await tx.collection('employees').distinct<string>('id', scope);
      const rows = await tx.collection('salary_statements').find({ employee_id: { $in: ids }, status: 'finalised', ...(q.month && MONTH.test(q.month) ? { month: q.month } : {}) }, { sort: { month: -1 }, limit: 1000 });
      await this.cycles.syncEmails(tx, null, rows.filter((r) => r.email_status === 'sending').map((r) => r.id as string));
      const fresh = rows.some((r) => r.email_status === 'sending') ? await tx.collection('salary_statements').find({ id: { $in: rows.map((r) => r.id) } }) : rows;
      const emps = new Map((await tx.collection('employees').find({ id: { $in: fresh.map((r) => r.employee_id) } }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1 } })).map((e) => [e.id as string, e]));
      return {
        all: Boolean(all),
        canSend: mayDo(a, 'salary.email'),
        rows: fresh.map((r) => {
          const st = r.statement as SalaryStatement;
          const e = emps.get(r.employee_id);
          return {
            id: r.id, month: r.month, monthLabel: st.monthLabel, employeeId: r.employee_id, name: e ? displayName(e as never) : '', code: e?.employee_code ?? '', payslipNumber: r.payslip_number,
            generatedAt: iso(r.payslip_generated_at), gross: st.totals.gross, deductions: st.totals.deductions, net: st.totals.net, currency: st.currency, payDate: r.pay_date,
            paymentStatus: r.payment_status, paymentStatusLabel: SALARY_PAYMENT_STATUS_LABEL[r.payment_status as keyof typeof SALARY_PAYMENT_STATUS_LABEL], paidOn: r.paid_on ?? null,
            email: { status: r.email_status, to: r.email_to ? maskEmail(r.email_to) : null, sentAt: iso(r.email_sent_at), error: r.email_error ?? null, history: ((r.email_history as Doc[]) ?? []).slice().reverse() },
          };
        }).sort((x, y) => y.month.localeCompare(x.month) || x.name.localeCompare(y.name)),
      };
    });
  }

  /** The payslip PDF: the person's own, or one in an admin's reach with "Generate payslips". A draft before the month is final. */
  pdf(statementId: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      const s = await tx.collection('salary_statements').findOne({ id: statementId });
      if (!s) throw Errors.notFound('Payslip');
      if (s.employee_id !== a.employeeId) {
        requireDo(a, 'salary.payslips');
        await requireSee(tx, this.authz, a, s.employee_id);
        await this.audit.record(tx, { tenantId: tx.tenantId, action: 'payslip.downloaded', resourceType: 'employee', resourceId: s.employee_id, metadata: { month: s.month } });
      }
      return this.cycles.pdfFor(tx, s);
    });
  }

  // Salary Management: people --------------------------------------------------------------------------------------------

  employees(q: EmployeesQuery) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace and HR Workspace manage salaries');
      requireDo(a, 'salary.view');
      const now = today();
      const month = q.month && MONTH.test(q.month) ? q.month : prev(now.slice(0, 7));
      const scope = await salaryScope(tx, this.authz, a);
      const like = q.q ? ilike(q.q) : null;
      const emps = await employedIn(tx, month <= now.slice(0, 7) ? month : now.slice(0, 7), {
        $and: [scope, q.departmentId ? { current_department_id: q.departmentId } : {}, q.designationId ? { current_designation_id: q.designationId } : {}, q.employmentType ? { employment_type: q.employmentType } : {},
          like ? { $or: [{ first_name: like }, { last_name: like }, { employee_code: like }, { preferred_name: like }] } : {}],
      });
      const ids = emps.map((e) => e.id as string);
      const comps = await tx.collection('employee_compensations').find({ employee_id: { $in: ids }, effective_from: { $lte: `${month}-${String(monthDays(month)).padStart(2, '0')}` } }, { sort: { effective_from: 1 } });
      const current = new Map<string, Doc>();
      for (const c of comps) current.set(c.employee_id, c);
      const profiles = new Map((await tx.collection('employee_salary_profiles').find({ employee_id: { $in: ids } })).map((p) => [p.employee_id as string, p.profile as Doc]));
      const cycle = await tx.collection('salary_cycles').findOne({ month });
      const statements = new Map(cycle ? (await tx.collection('salary_statements').find({ cycle_id: cycle.id, employee_id: { $in: ids } })).map((s) => [s.employee_id as string, s]) : []);
      const pol = (await policyOn(tx, `${month}-01`)).policy;
      const [depts, des] = await Promise.all([
        tx.collection('departments').find({ id: { $in: emps.map((e) => e.current_department_id).filter(Boolean) } }, { projection: { name: 1 } }),
        tx.collection('designations').find({ id: { $in: emps.map((e) => e.current_designation_id).filter(Boolean) } }, { projection: { name: 1 } }),
      ]);
      const dn = new Map(depts.map((d) => [d.id as string, d.name as string]));
      const gn = new Map(des.map((d) => [d.id as string, d.name as string]));
      let rows = emps.map((e) => {
        const c = current.get(e.id);
        const p = { pf: 'auto', esi: 'auto', ...(profiles.get(e.id) ?? {}) } as Doc;
        const s = statements.get(e.id);
        const st = s?.statement as SalaryStatement | undefined;
        const lines = (c?.lines ?? []) as Doc[];
        const gross = c ? compensationTotals(lines as never).grossMonthly : 0;
        const has = (k: string) => lines.some((l) => l.key === k && Number(l.monthly) > 0);
        const pfApplies = st ? st.statutory.pf.applies : pol.pf.enabled && (p.pf === 'yes' || (p.pf === 'auto' && (pol.pf.applicability === 'everyone' || (pol.pf.applicability === 'from_breakup' && (has('employee_pf') || has('employer_pf'))))));
        const esiApplies = st ? st.statutory.esi.applies : pol.esi.enabled && (p.esi === 'yes' || (p.esi === 'auto' && (pol.esi.applicability === 'by_threshold' ? gross <= Number(toMinor(pol.esi.wageThreshold)) : pol.esi.applicability === 'from_breakup' ? has('esi') : false)));
        const category = payCategoryOf({ status: e.status, employment_type: e.employment_type }, (p.category as never) ?? null);
        return {
          id: e.id, name: displayName(e as never), code: e.employee_code, department: dn.get(e.current_department_id) ?? null, departmentId: e.current_department_id ?? null, designation: gn.get(e.current_designation_id) ?? null,
          employmentType: e.employment_type ?? null, status: e.status, category, categoryLabel: PAY_CATEGORY_LABEL[category], currency: c?.currency ?? 'INR',
          grossMonthly: c ? fromMinor(BigInt(gross)) : null, effectiveFrom: c?.effective_from ?? null, pfApplies, esiApplies,
          payDate: salaryPayDate(month, pol, { category, departmentId: e.current_department_id ?? null, payDay: (p.payDay as number | null) ?? null }).date,
          statement: s ? { id: s.id, status: s.status, net: st!.totals.net, gross: st!.totals.gross, deductions: st!.totals.deductions, paymentStatus: s.payment_status, emailStatus: s.email_status } : null,
          payrollStatus: s ? (s.status === 'on_hold' ? 'on_hold' : cycle!.status) : c ? 'not_calculated' : 'no_salary',
        };
      });
      if (q.category) rows = rows.filter((r) => r.category === q.category);
      if (q.minGross) rows = rows.filter((r) => r.grossMonthly !== null && Number(r.grossMonthly) >= Number(q.minGross));
      if (q.maxGross) rows = rows.filter((r) => r.grossMonthly !== null && Number(r.grossMonthly) <= Number(q.maxGross));
      if (q.pf) rows = rows.filter((r) => r.pfApplies === (q.pf === 'yes'));
      if (q.esi) rows = rows.filter((r) => r.esiApplies === (q.esi === 'yes'));
      if (q.payrollStatus) rows = rows.filter((r) => r.payrollStatus === q.payrollStatus);
      if (q.paymentStatus) rows = rows.filter((r) => r.statement?.paymentStatus === q.paymentStatus);
      rows.sort((x, y) => x.name.localeCompare(y.name));
      return {
        month, monthLabel: salaryMonthLabel(month), cycleStatus: cycle?.status ?? null, cycleStatusLabel: cycle ? SALARY_CYCLE_STATUS_LABEL[cycle.status as keyof typeof SALARY_CYCLE_STATUS_LABEL] : null,
        rows: rows.slice(0, 1000),
        departments: [...dn.entries()].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
        designations: [...gn.entries()].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
        can: Object.fromEntries(SALARY_PERMISSIONS.map((p) => [p.key, mayDo(a, p.key)])),
      };
    });
  }

  /** A person's salary profile and salary history, with the audit trail of every salary change. */
  profile(employeeId: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      await requireSee(tx, this.authz, a, employeeId);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace and HR Workspace see salary profiles');
      const profile = await profileOf(tx, employeeId);
      const revisions = await tx.collection('employee_compensations').find({ employee_id: employeeId }, { sort: { effective_from: -1, created_at: -1 }, limit: 50 });
      const names = await membershipUserNames(tx, revisions.map((r) => r.created_by_membership_id).filter(Boolean));
      const events = await tx.collection('audit_events').find({
        resource_id: employeeId, action: { $in: ['employee.compensation_set', 'employee.compensation_revised', 'salary_profile.changed', 'salary_adjustment.added', 'salary_adjustment.removed', 'salary_statement.held', 'salary_statement.released', 'payslip.downloaded'] },
      }, { sort: { created_at: -1 }, limit: 100, projection: { action: 1, actor_label: 1, created_at: 1, changes: 1, metadata: 1 } });
      return {
        profile,
        revisions: revisions.map((r) => ({ id: r.id, effectiveFrom: r.effective_from, currency: r.currency, lines: r.lines, note: r.note ?? null, totals: totalsText(r.lines), createdBy: names.get(r.created_by_membership_id) ?? null, createdAt: iso(r.created_at) })),
        audit: events.map((ev) => ({ action: ev.action, by: ev.actor_label, at: iso(ev.created_at), changes: ev.changes, metadata: ev.metadata })),
        can: { edit: mayDo(a, 'salary.edit_employee'), revise: mayDo(a, 'salary.edit_employee') && mayDo(a, 'salary.approve_revisions'), adjust: mayDo(a, 'salary.process'), hold: mayDo(a, 'salary.process') },
      };
    });
  }

  saveProfile(employeeId: string, input: SalaryProfileInput) {
    const parsed = salaryProfileInput.parse(input);
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.edit_employee');
      await requireSee(tx, this.authz, a, employeeId);
      const before = await profileOf(tx, employeeId);
      const { reason, ...profile } = parsed;
      await tx.collection('employee_salary_profiles').upsert({ employee_id: employeeId }, { employee_id: employeeId, profile, updated_by_membership_id: a.membershipId }, { $set: { profile, updated_by_membership_id: a.membershipId } });
      const changes: Doc = {};
      for (const k of Object.keys(profile) as (keyof typeof profile)[]) if (JSON.stringify(before[k]) !== JSON.stringify(profile[k])) changes[k] = { from: k === 'exceptions' ? (before[k] as Doc[]).map((x) => x.label) : before[k], to: k === 'exceptions' ? (profile[k] as Doc[]).map((x) => x.label) : profile[k] };
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_profile.changed', resourceType: 'employee', resourceId: employeeId, changes, metadata: { reason } });
      return profileOf(tx, employeeId);
    });
  }

  /** A salary revision from a date: a new breakup revision (the Add Employee record), never a change to past months. */
  revise(employeeId: string, input: SalaryBreakupInput & { reason?: string }) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.edit_employee');
      requireDo(a, 'salary.approve_revisions');
      await requireSee(tx, this.authz, a, employeeId);
      const locked = await tx.collection('salary_cycles').findOne({ month: { $gte: input.effectiveFrom.slice(0, 7) }, status: { $in: ['finalised', 'payment_processing', 'paid'] } }, { sort: { month: -1 } });
      if (locked) throw Errors.conflict('month_final', `${salaryMonthLabel(locked.month)} is already final. A revision can start from ${nextFirst(locked.month, 1)} at the earliest; pay arrears as an adjustment.`);
      await this.compensation.setIn(tx, employeeId, { ...input, note: input.note ?? input.reason ?? null });
      const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { membership_id: 1 } });
      if (e?.membership_id) {
        await this.notifications.notify(tx, {
          membershipIds: [e.membership_id], kind: 'salary.revision_applied',
          title: `Your salary has been revised from ${salaryDateLabel(input.effectiveFrom)}`, body: 'See the new structure in My Salary.', link: '/salary',
        });
      }
      return { ok: true };
    });
  }

  // Policy -------------------------------------------------------------------------------------------------------------

  policy(on?: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace and HR Workspace see the salary policy');
      requireDo(a, 'salary.view');
      const p = await policyOn(tx, on ?? today());
      const versions = await tx.collection('salary_policies').find({}, { sort: { effective_from: -1 }, limit: 24, projection: { effective_from: 1, note: 1, updated_at: 1, updated_by_membership_id: 1 } });
      const names = await membershipUserNames(tx, [p.updatedBy, ...versions.map((v) => v.updated_by_membership_id)].filter(Boolean));
      const comps = await compensationSettingsOf(tx);
      const departments = await tx.collection('departments').find({ archived_at: null }, { projection: { name: 1 } });
      return {
        ...p, updatedBy: p.updatedBy ? names.get(p.updatedBy) ?? null : null, isDefault: !p.id,
        versions: versions.map((v) => ({ id: v.id, effectiveFrom: v.effective_from, note: v.note ?? null, updatedAt: iso(v.updated_at), updatedBy: names.get(v.updated_by_membership_id) ?? null })),
        components: comps.components.map((c) => ({ key: c.key, label: c.label, kind: c.kind, enabled: c.enabled })),
        departments: departments.map((d) => ({ id: d.id, name: d.name })).sort((x, y) => String(x.name).localeCompare(String(y.name))),
        categories: PAY_CATEGORIES.map((k) => ({ key: k, label: PAY_CATEGORY_LABEL[k] })),
        can: Object.fromEntries(SALARY_PERMISSIONS.map((x) => [x.key, mayDo(a, x.key)])),
      };
    });
  }

  savePolicy(input: SalaryPolicyInput) {
    const next = salaryPolicyInput.parse(input);
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace changes the salary policy');
      const before = (await policyOn(tx, next.effectiveFrom)).policy;
      // An HR Workspace changes only the parts the Super Workspace allowed.
      for (const need of policyChanges(before, next)) requireDo(a, need);
      const comps = await compensationSettingsOf(tx);
      const err = salaryPolicyError(next, comps.components.map((c) => c.key));
      if (err) throw Errors.validation([{ path: 'policy', message: err }]);
      const locked = await tx.collection('salary_cycles').findOne({ month: { $gte: next.effectiveFrom.slice(0, 7) }, status: { $in: ['finalised', 'payment_processing', 'paid'] } }, { sort: { month: -1 } });
      if (locked) throw Errors.conflict('month_final', `${salaryMonthLabel(locked.month)} is final. Choose an effective date from ${nextFirst(locked.month, 1)}.`);
      await tx.collection('salary_policies').upsert({ effective_from: next.effectiveFrom }, { effective_from: next.effectiveFrom, policy: next, note: next.note, updated_by_membership_id: a.membershipId }, { $set: { policy: next, note: next.note, updated_by_membership_id: a.membershipId } });
      const changed = Object.keys(next).filter((k) => JSON.stringify((before as Doc)[k]) !== JSON.stringify((next as Doc)[k]));
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_policy.saved', resourceType: 'salary_policy', resourceId: next.effectiveFrom, changes: Object.fromEntries(changed.map((k) => [k, { from: (before as Doc)[k], to: (next as Doc)[k] }])), metadata: { note: next.note } });
      return { effectiveFrom: next.effectiveFrom, changed };
    });
  }

  // Email template -------------------------------------------------------------------------------------------------------

  template() {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.email');
      const { updatedAt, ...template } = await payslipTemplateOf(tx);
      return { template, updatedAt, defaults: DEFAULT_PAYSLIP_EMAIL, canEdit: a.level === 'super' || (mayDo(a, 'salary.email') && mayDo(a, 'salary.other_deductions')) };
    });
  }

  saveTemplate(input: PayslipEmailTemplate | null) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (!(a.level === 'super' || (mayDo(a, 'salary.email') && mayDo(a, 'salary.other_deductions')))) throw Errors.forbidden('Only the Super Workspace edits the payslip email, or an HR Workspace it allowed to');
      const t = input ? payslipEmailTemplateInput.parse(input) : DEFAULT_PAYSLIP_EMAIL;
      await tx.collection('form_settings').upsert({ form_key: PAYSLIP_EMAIL_KEY }, { form_key: PAYSLIP_EMAIL_KEY, settings: t, updated_by_membership_id: a.membershipId }, { $set: { settings: t, updated_by_membership_id: a.membershipId }, $inc: { version: 1 } });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: input ? 'payslip_email.template_saved' : 'payslip_email.template_restored', resourceType: 'form_settings', resourceId: PAYSLIP_EMAIL_KEY, metadata: { subject: t.subject } });
      return payslipTemplateOf(tx);
    });
  }

  /** The email as a person will see it: a real statement (the given one, else the latest the caller may see), else a sample. */
  preview(input: { template?: PayslipEmailTemplate; statementId?: string | null }) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.email');
      const t = input.template ? payslipEmailTemplateInput.parse(input.template) : await payslipTemplateOf(tx);
      return this.renderFor(tx, a, t, input.statementId ?? null);
    });
  }

  private async renderFor(tx: TenantTx, a: SalaryAccess, t: PayslipEmailTemplate, statementId: string | null) {
    const scope = await salaryScope(tx, this.authz, a);
    const ids = await tx.collection('employees').distinct<string>('id', scope);
    const s = statementId
      ? await tx.collection('salary_statements').findOne({ id: statementId, employee_id: { $in: ids } })
      : (await tx.collection('salary_statements').find({ employee_id: { $in: ids } }, { sort: { month: -1 }, limit: 1 }))[0];
    if (!s) throw Errors.conflict('no_statement', 'There is no calculated salary yet to preview the email with. Calculate a month first.');
    const d = await this.cycles.payslipData(tx, s);
    let logoUrl: string | null = null;
    if (t.showLogo && d.logoKey && d.logoType) {
      const { stream } = await this.storage.open(d.logoKey).catch(() => ({ stream: null as never }));
      if (stream) {
        const chunks: Buffer[] = [];
        for await (const c of stream) chunks.push(c as Buffer);
        logoUrl = `data:${d.logoType};base64,${Buffer.concat(chunks).toString('base64')}`;
      }
    }
    const st = s.statement as SalaryStatement;
    const out = renderPayslipEmail(t, { companyName: d.companyName, logoUrl, firstName: d.e.first_name, fullName: legalName(d.e as never), employeeCode: d.e.employee_code, designation: d.designation, department: d.department, payDate: s.pay_date, statement: st, link: null });
    return { ...out, statementId: s.id, employee: legalName(d.e as never), month: st.monthLabel };
  }

  /** Sends the preview to an address the caller types, marked as a test. */
  testEmail(input: { to: string; template?: PayslipEmailTemplate; statementId?: string | null }) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.email');
      const t = input.template ? payslipEmailTemplateInput.parse(input.template) : await payslipTemplateOf(tx);
      const r = await this.renderFor(tx, a, { ...t, showLogo: false }, input.statementId ?? null);
      await tx.collection('email_messages').insert({ tenant_id: tx.tenantId, to_email: input.to, subject: `[Test] ${r.subject}`, text_body: r.text, html_body: r.html, template: 'salary.payslip.test' });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'payslip_email.test_sent', resourceType: 'form_settings', resourceId: PAYSLIP_EMAIL_KEY, metadata: { to: maskEmail(input.to) } });
      return { sentTo: input.to };
    });
  }

  // Reports ------------------------------------------------------------------------------------------------------------------

  async reportRows(tx: TenantTx, a: SalaryAccess, q: ReportQuery) {
    const scope = await salaryScope(tx, this.authz, a);
    const ids = await tx.collection('employees').distinct<string>('id', { $and: [scope, q.employeeId ? { id: q.employeeId } : {}] });
    const rows = await tx.collection('salary_statements').find({
      employee_id: { $in: ids }, ...(q.from || q.to ? { month: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } } : {}),
      ...(q.departmentId ? { department_id: q.departmentId } : {}), ...(q.category ? { category: q.category } : {}), ...(q.paymentStatus ? { payment_status: q.paymentStatus } : {}),
    }, { sort: { month: -1 }, limit: 5000 });
    const cycles = new Map((await tx.collection('salary_cycles').find({ id: { $in: [...new Set(rows.map((r) => r.cycle_id))] } }, { projection: { status: 1 } })).map((c) => [c.id as string, c.status as string]));
    const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id) } })).map((e) => [e.id as string, e]));
    const depts = new Map((await tx.collection('departments').find({ id: { $in: rows.map((r) => r.department_id).filter(Boolean) } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
    const revisedIn = new Set((await tx.collection('employee_compensations').find({ employee_id: { $in: rows.map((r) => r.employee_id) } }, { projection: { employee_id: 1, effective_from: 1 } })).map((c) => `${c.employee_id}:${(c.effective_from as string).slice(0, 7)}`));
    return rows
      .map((r) => {
        const st = r.statement as SalaryStatement;
        const e = emps.get(r.employee_id);
        const allowances = st.earnings.filter((l) => !['basic'].includes(l.key)).reduce((n, l) => n + toMinor(l.amount), 0n);
        return {
          id: r.id, month: r.month, monthLabel: st.monthLabel, employeeId: r.employee_id, code: e?.employee_code ?? '', name: e ? displayName(e as never) : '', department: depts.get(r.department_id) ?? null,
          category: r.category, categoryLabel: PAY_CATEGORY_LABEL[r.category as keyof typeof PAY_CATEGORY_LABEL], currency: st.currency,
          gross: st.totals.gross, net: st.totals.net, deductions: st.totals.deductions, pf: st.totals.pf, esi: st.totals.esi, leaveDeduction: st.totals.leaveDeduction, allowances: fromMinor(allowances), employer: st.totals.employer,
          paidDays: st.days.paid, revision: revisedIn.has(`${r.employee_id}:${r.month}`), payrollStatus: r.status === 'on_hold' ? 'on_hold' : cycles.get(r.cycle_id) ?? 'calculated',
          paymentStatus: r.payment_status, paidOn: r.paid_on ?? null,
        };
      })
      .filter((r) => !q.status || r.payrollStatus === q.status)
      .sort((x, y) => y.month.localeCompare(x.month) || x.name.localeCompare(y.name));
  }

  reports(q: ReportQuery) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') {
        // An employee's own history (their My Salary reports).
        return { rows: await this.reportRows(tx, a, { ...q, employeeId: a.employeeId ?? '__none__' }), canExport: false };
      }
      requireDo(a, 'salary.reports');
      return { rows: await this.reportRows(tx, a, q), canExport: mayDo(a, 'salary.export') };
    });
  }

  exportReport(q: ReportQuery, format: 'xlsx' | 'pdf') {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.reports');
      requireDo(a, 'salary.export');
      const rows = await this.reportRows(tx, a, q);
      const head: Cell[] = ['Month', 'Employee ID', 'Name', 'Department', 'Category', 'Paid days', 'Gross', 'Allowances (excl. Basic)', 'Leave deductions', 'PF', 'ESI', 'Total deductions', 'Net pay', 'Employer contributions', 'Salary revision', 'Payroll status', 'Payment status', 'Paid on'];
      const n = (v: string) => Number(v);
      const body: Cell[][] = rows.map((r) => [r.monthLabel, r.code, r.name, r.department ?? '', r.categoryLabel, r.paidDays, n(r.gross), n(r.allowances), n(r.leaveDeduction), n(r.pf), n(r.esi), n(r.deductions), n(r.net), n(r.employer), r.revision ? 'Yes' : '', SALARY_CYCLE_STATUS_LABEL[r.payrollStatus as keyof typeof SALARY_CYCLE_STATUS_LABEL] ?? 'On hold', SALARY_PAYMENT_STATUS_LABEL[r.paymentStatus as keyof typeof SALARY_PAYMENT_STATUS_LABEL], r.paidOn ?? '']);
      const range = q.from || q.to ? `${q.from ? salaryMonthLabel(q.from) : 'start'} to ${q.to ? salaryMonthLabel(q.to) : 'now'}` : 'all months';
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_report.exported', resourceType: 'salary_report', resourceId: null, metadata: { format, rows: rows.length, filters: q } });
      if (format === 'xlsx') return { fileName: `salary-report-${today()}.xlsx`, content: toXlsxBook([{ name: 'Salary report', rows: [head, ...body], header: 1, filter: true }]), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      const pdfRows: Cell[][] = [head.filter((_, i) => i !== 7 && i !== 13), ...body.map((r) => r.filter((_, i) => i !== 7 && i !== 13).map((c) => (typeof c === 'number' ? c.toFixed(2) : c)))];
      return { fileName: `salary-report-${today()}.pdf`, content: await renderTablePdf('Salary report', `${range} · ${rows.length} rows`, pdfRows), type: 'application/pdf' };
    });
  }
}

/** The switch each changed part of the policy needs (an HR Workspace). */
function policyChanges(before: SalaryPolicy, next: SalaryPolicy): SalaryPermissionKey[] {
  const out = new Set<SalaryPermissionKey>();
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  if (!same(before.pf, next.pf)) out.add('salary.pf');
  if (!same(before.esi, next.esi)) out.add('salary.esi');
  for (const k of ['divisor', 'halfDayValue', 'attendance', 'variablePay', 'pt', 'payDates', 'cycle', 'rounding'] as const) if (!same(before[k], next[k])) out.add('salary.other_deductions');
  const old = new Map(before.rules.map((r) => [r.key, r]));
  for (const r of next.rules) {
    if (!old.has(r.key)) out.add('salary.components_add');
    else if (!same(old.get(r.key), r)) out.add('salary.components_edit');
  }
  if (before.rules.some((r) => !next.rules.find((x) => x.key === r.key))) out.add('salary.components_edit');
  return [...out];
}

function totalsText(lines: unknown) {
  const t = compensationTotals(lines as never);
  return { grossMonthly: fromMinor(BigInt(t.grossMonthly)), ctcMonthly: fromMinor(BigInt(t.ctcMonthly)), deductionsMonthly: fromMinor(BigInt(t.deductionsMonthly)), takeHomeMonthly: fromMinor(BigInt(t.takeHomeMonthly)) };
}
function prev(m: string) {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
}
function nextFirst(month: string, day: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return `${n}-${String(day).padStart(2, '0')}`;
}

export { DEFAULT_SALARY_POLICY };
