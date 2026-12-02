import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_PAYSLIP_EMAIL, maskEmail, money, monthDays, PAY_CATEGORY_LABEL, payslipEmailTemplateInput, type PayslipEmailTemplate, renderPayslipEmail,
  SALARY_CYCLE_STATUS_LABEL, SALARY_PAYMENT_STATUS_LABEL, SALARY_PERMISSIONS, SALARY_STAGE_LABEL, type SalaryAdjustmentInput, type SalaryCycleStatus, salaryDateLabel,
  salaryMonthLabel, type SalaryPaymentInput, type SalaryPermissionKey, type SalaryStage, type SalaryStatement,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { decryptField } from '../../platform/auth/crypto';
import { AuthzService } from '../../platform/authz/authz.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import type { EmailAttachment } from '../../platform/notify/mailer.service';
import { NotificationService } from '../../platform/notify/notification.service';
import { StorageService } from '../../platform/storage/storage.service';
import { AttendanceDaysService } from '../attendance/attendance-days.service';
import { superWorkspaceMembers } from '../communication/identity';
import { displayName, legalName } from '../employees/employee-view';
import { renderPayslip } from './payslip-pdf';
import { type Doc, employedIn, mayDo, personMonth, policyOn, requireDo, requireSee, salaryAccess, type SalaryAccess, salaryScope } from './salary-data';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const PAYSLIP_EMAIL_KEY = 'payslip_email';
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);
const { toMinor, fromMinor, sum } = money;

/** The order a month moves through: calculated, the review stages the policy names, finalised, paid. */
function nextStatus(stages: readonly SalaryStage[], from: SalaryCycleStatus): SalaryCycleStatus {
  if (from === 'calculated') return stages[0] ?? 'finalised';
  const i = stages.indexOf(from as SalaryStage);
  if (i >= 0) return stages[i + 1] ?? 'finalised';
  throw Errors.conflict('invalid_state', `The month is ${SALARY_CYCLE_STATUS_LABEL[from].toLowerCase()}`);
}
/** The switch a step needs: sending for review needs Process; finishing a review needs Review; the approval needs Approve. */
function stepPermission(from: SalaryCycleStatus, to: SalaryCycleStatus): SalaryPermissionKey {
  if (from === 'calculated') return to === 'finalised' ? 'salary.approve' : 'salary.process';
  return from === 'approval' ? 'salary.approve' : 'salary.review';
}

export async function payslipTemplateOf(tx: TenantTx): Promise<PayslipEmailTemplate & { updatedAt: string | null }> {
  const row = await tx.collection('form_settings').findOne({ form_key: PAYSLIP_EMAIL_KEY });
  const parsed = payslipEmailTemplateInput.safeParse(row?.settings ?? DEFAULT_PAYSLIP_EMAIL);
  return { ...(parsed.success ? parsed.data : DEFAULT_PAYSLIP_EMAIL), updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null };
}

/**
 * The monthly salary cycle: calculated for every person employed in the month (automatically on the 1st for the month
 * before, or by hand), reviewed through the stages the policy names, finalised (locked), paid. Finalising numbers the
 * payslips, tells each person, and emails the payslips when the policy says so.
 */
@Injectable()
export class SalaryCyclesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly storage: StorageService,
    private readonly days: AttendanceDaysService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // Generating --------------------------------------------------------------------------------------------------------

  /** Calculates (or recalculates) a month for everyone employed in it. Statements on hold stay on hold. */
  async generateIn(tx: TenantTx, month: string, opts: { by: string | null; asOf?: string }): Promise<Doc> {
    if (!MONTH.test(month)) throw Errors.badRequest('month', 'Use a month such as 2026-11');
    const asOf = opts.asOf ?? today();
    if (month >= asOf.slice(0, 7)) throw Errors.conflict('month_not_over', `${salaryMonthLabel(month)} is not over yet. A month is calculated from the 1st of the next month; My Salary shows an estimate until then.`);
    const cycles = tx.collection('salary_cycles');
    let cycle = await cycles.findOne({ month });
    if (cycle && !['calculated', 'hr_review', 'accounts_review', 'approval'].includes(cycle.status)) {
      throw Errors.conflict('month_final', `${salaryMonthLabel(month)} is final and locked. Corrections go into a later month as an adjustment.`);
    }
    const pol = await policyOn(tx, `${month}-01`);
    if (!cycle) cycle = await cycles.insert({ month, status: 'calculated', stages: pol.policy.cycle.stages, stage_history: [], policy_id: pol.id });
    else if (cycle.status !== 'calculated') {
      // A recalculation during review starts the review again: the reviewers saw other numbers.
      await cycles.updateOne({ id: cycle.id }, { $set: { status: 'calculated' } });
    }
    const held = new Map((await tx.collection('salary_statements').find({ cycle_id: cycle.id, status: 'on_hold' }, { projection: { employee_id: 1, hold_reason: 1 } })).map((s) => [s.employee_id as string, s.hold_reason as string]));
    await tx.collection('salary_statements').delete({ cycle_id: cycle.id });
    const people = await employedIn(tx, month);
    const end = `${month}-${String(monthDays(month)).padStart(2, '0')}`;
    const exceptions: { employeeId: string; name: string; code: string; reasons: string[] }[] = [];
    const yesterday = new Date(Date.parse(`${asOf}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    let count = 0;
    for (const e of people) {
      const from = e.date_of_joining > `${month}-01` ? e.date_of_joining : `${month}-01`;
      const to = [end, yesterday, e.last_working_day ?? end].sort()[0]!;
      // Attendance corrections and leave approved since the last run are picked up: days are recomputed first.
      if (to >= from) await this.days.recompute(tx, e.id, from, to).catch(() => undefined);
      const r = await personMonth(tx, e, month, pol, asOf);
      const name = displayName(e as never);
      if (r.exceptions.length) exceptions.push({ employeeId: e.id, name, code: e.employee_code, reasons: r.exceptions });
      if (!r.statement) continue;
      count++;
      const hold = held.get(e.id);
      await tx.collection('salary_statements').insert({
        cycle_id: cycle.id, month, employee_id: e.id, department_id: r.departmentId, category: r.category, statement: r.statement, inputs: r.inputs, exceptions: r.exceptions,
        gross_minor: Number(toMinor(r.statement.totals.gross)), net_minor: Number(toMinor(r.statement.totals.net)), status: hold !== undefined ? 'on_hold' : 'calculated', hold_reason: hold ?? null,
        pay_date: r.payDate, payment_status: hold !== undefined ? 'on_hold' : 'pending',
      });
    }
    const totals = await this.totalsOf(tx, cycle.id);
    const history = [...((cycle.stage_history as Doc[]) ?? []), { at: new Date().toISOString(), by: opts.by, action: cycle.generated_at ? 'recalculated' : 'calculated', to: 'calculated', note: opts.by ? null : 'Calculated automatically on the 1st' }];
    await cycles.updateOne({ id: cycle.id }, {
      $set: { status: 'calculated', stages: pol.policy.cycle.stages, policy_id: pol.id, totals: { ...totals, exceptions }, employee_count: count, exception_count: exceptions.length, generated_at: new Date(), generated_by_membership_id: opts.by, stage_history: history },
    });
    await this.audit.record(tx, { tenantId: tx.tenantId, action: cycle.generated_at ? 'salary_cycle.recalculated' : 'salary_cycle.calculated', resourceType: 'salary_cycle', resourceId: cycle.id, metadata: { month, employees: count, exceptions: exceptions.length, automatic: !opts.by } });
    if (!cycle.generated_at) {
      // Each person hears about their own breakdown only; admins get the totals.
      const statements = await tx.collection('salary_statements').find({ cycle_id: cycle.id }, { projection: { employee_id: 1, pay_date: 1 } });
      const logins = new Map(people.map((p) => [p.id as string, (p.membership_id as string | null) ?? null]));
      for (const s of statements) {
        await this.notifications.notify(tx, {
          membershipIds: [logins.get(s.employee_id)], kind: 'salary.breakdown_ready', title: `Your ${salaryMonthLabel(month)} salary breakdown is ready`,
          body: `See how it was calculated in My Salary. Expected payment date: ${salaryDateLabel(s.pay_date)}.`, link: `/salary?month=${month}`, resource: { type: 'salary_statement', id: s.id },
        });
      }
      await this.notifyAdmins(tx, 'salary.process', { kind: 'salary.cycle_calculated', title: `${salaryMonthLabel(month)} salary calculated for ${count} people`, body: exceptions.length ? `${exceptions.length} need a look before the month is final.` : 'Ready for review.', link: `/salary/manage/cycle?month=${month}` });
    }
    return { month, employees: count, exceptions: exceptions.length };
  }

  private async totalsOf(tx: TenantTx, cycleId: string) {
    const rows = await tx.collection('salary_statements').find({ cycle_id: cycleId }, { projection: { statement: 1, status: 1, payment_status: 1 } });
    const t = (f: keyof SalaryStatement['totals']) => fromMinor(sum(rows.filter((r) => r.status !== 'on_hold').map((r) => toMinor((r.statement as SalaryStatement).totals[f]))));
    return { gross: t('gross'), deductions: t('deductions'), net: t('net'), employer: t('employer'), pf: t('pf'), esi: t('esi'), leaveDeduction: t('leaveDeduction'), onHold: rows.filter((r) => r.status === 'on_hold').length, paid: rows.filter((r) => r.payment_status === 'paid').length };
  }

  /** Super Workspace members, and HR Workspace members whose switch allows `key`. */
  private async notifyAdmins(tx: TenantTx, key: SalaryPermissionKey, notice: { kind: string; title: string; body?: string; link: string }) {
    const supers = await superWorkspaceMembers(tx);
    const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
    const hr = hrRole ? await tx.collection('role_assignments').find({ role_id: hrRole.id }, { projection: { membership_id: 1, constraints: 1 } }) : [];
    const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace' }, { projection: { subject_id: 1, permissions: 1 } });
    const def = SALARY_PERMISSIONS.find((p) => p.key === key)!.default;
    const on = (group: string) => {
      const v = (saved.find((r) => r.subject_id === group)?.permissions as Record<string, unknown> | undefined)?.[key];
      return typeof v === 'boolean' ? v : def;
    };
    const hrIds = hr.filter((r) => {
      const groups = ((r.constraints?.hrWorkspaceIds ?? []) as string[]);
      return (groups.length ? groups : ['central']).some(on);
    }).map((r) => r.membership_id as string);
    await this.notifications.notify(tx, { membershipIds: [...new Set([...supers, ...hrIds])], ...notice });
  }

  // Reading -------------------------------------------------------------------------------------------------------------

  list() {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace and HR Workspace manage salaries');
      requireDo(a, 'salary.view');
      const rows = await tx.collection('salary_cycles').find({}, { sort: { month: -1 }, limit: 36 });
      return rows.map((c) => ({ id: c.id, month: c.month, monthLabel: salaryMonthLabel(c.month), status: c.status, statusLabel: SALARY_CYCLE_STATUS_LABEL[c.status as SalaryCycleStatus], employees: c.employee_count, exceptions: c.exception_count, totals: c.totals, generatedAt: c.generated_at ?? null, finalisedAt: c.finalised_at ?? null }));
    });
  }

  /** One month for Salary Management: totals, stages, exceptions and every person in the caller's reach. */
  get(month: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (a.level === 'employee') throw Errors.forbidden('Only the Super Workspace and HR Workspace manage salaries');
      requireDo(a, 'salary.view');
      const pol = await policyOn(tx, `${month}-01`);
      const c = await tx.collection('salary_cycles').findOne({ month });
      const base = {
        month, monthLabel: salaryMonthLabel(month), canGenerate: month < thisMonth() && mayDo(a, 'salary.process'),
        autoDate: nextMonthFirst(month, pol.policy.cycle.generateOnDay),
      };
      if (!c) return { ...base, cycle: null, statements: [], stages: pol.policy.cycle.stages.map((s) => ({ key: s, label: SALARY_STAGE_LABEL[s], state: 'waiting' })) };
      await this.syncEmails(tx, c.id);
      const scope = await salaryScope(tx, this.authz, a);
      const allowed = new Set(await tx.collection('employees').distinct<string>('id', scope));
      const rows = (await tx.collection('salary_statements').find({ cycle_id: c.id })).filter((s) => allowed.has(s.employee_id));
      const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id) } })).map((e) => [e.id as string, e]));
      const depts = new Map((await tx.collection('departments').find({ id: { $in: [...emps.values()].map((e) => e.current_department_id).filter(Boolean) } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
      const desig = new Map((await tx.collection('designations').find({ id: { $in: [...emps.values()].map((e) => e.current_designation_id).filter(Boolean) } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
      const statements = rows.map((r) => {
        const e = emps.get(r.employee_id);
        const s = r.statement as SalaryStatement;
        return {
          id: r.id, employeeId: r.employee_id, name: e ? displayName(e as never) : '', code: e?.employee_code ?? '', department: depts.get(e?.current_department_id) ?? null, designation: desig.get(e?.current_designation_id) ?? null,
          category: r.category, categoryLabel: PAY_CATEGORY_LABEL[r.category as keyof typeof PAY_CATEGORY_LABEL], status: r.status, holdReason: r.hold_reason ?? null, payDate: r.pay_date,
          gross: s.totals.gross, deductions: s.totals.deductions, net: s.totals.net, employer: s.totals.employer, pf: s.totals.pf, esi: s.totals.esi, leaveDeduction: s.totals.leaveDeduction,
          paidDays: s.days.paid, deductibleDays: s.days.deductible, pfApplies: s.statutory.pf.applies, esiApplies: s.statutory.esi.applies, currency: s.currency,
          paymentStatus: r.payment_status, paymentStatusLabel: SALARY_PAYMENT_STATUS_LABEL[r.payment_status as keyof typeof SALARY_PAYMENT_STATUS_LABEL], paymentReference: r.payment_reference ?? null, paidOn: r.paid_on ?? null,
          payslipNumber: r.payslip_number ?? null, emailStatus: r.email_status, emailTo: r.email_to ? maskEmail(r.email_to) : null, emailSentAt: r.email_sent_at ?? null, emailError: r.email_error ?? null,
          exceptions: r.exceptions ?? [], warnings: s.warnings,
        };
      }).sort((x, y) => x.name.localeCompare(y.name));
      const status = c.status as SalaryCycleStatus;
      const stages = (c.stages as SalaryStage[]).map((st) => {
        const done = (c.stage_history as Doc[]).filter((h) => h.from === st && h.action === 'advanced').pop();
        return { key: st, label: SALARY_STAGE_LABEL[st], state: status === st ? 'current' : done && ['finalised', 'payment_processing', 'paid'].includes(status) ? 'done' : (c.stages as string[]).indexOf(status) > (c.stages as string[]).indexOf(st) ? 'done' : 'waiting', by: done?.byName ?? null, at: done?.at ?? null };
      });
      const open = ['calculated', 'hr_review', 'accounts_review', 'approval'].includes(status);
      let next: { to: SalaryCycleStatus; label: string; allowed: boolean } | null = null;
      if (open) {
        const to = nextStatus(c.stages as SalaryStage[], status);
        const label = status === 'calculated' ? (to === 'finalised' ? 'Approve and finalise' : `Send for ${SALARY_STAGE_LABEL[to as SalaryStage]}`) : to === 'finalised' ? 'Approve and finalise' : `Complete ${SALARY_STAGE_LABEL[status as SalaryStage]}`;
        next = { to, label, allowed: mayDo(a, stepPermission(status, to)) };
      }
      return {
        ...base,
        cycle: {
          id: c.id, status, statusLabel: SALARY_CYCLE_STATUS_LABEL[status], employees: c.employee_count, exceptionCount: c.exception_count, totals: c.totals,
          generatedAt: c.generated_at ?? null, automatic: !c.generated_by_membership_id, finalisedAt: c.finalised_at ?? null, history: (c.stage_history as Doc[]).slice(-30).reverse(),
          policyEffectiveFrom: pol.effectiveFrom,
        },
        stages,
        statements,
        can: {
          recalculate: open && mayDo(a, 'salary.process'), next, sendBack: open && status !== 'calculated' && (mayDo(a, 'salary.review') || mayDo(a, 'salary.approve')),
          hold: open && mayDo(a, 'salary.process'), adjust: open && mayDo(a, 'salary.process'), pay: !open && mayDo(a, 'salary.process'),
          email: !open && mayDo(a, 'salary.email'), export: mayDo(a, 'salary.export'),
        },
      };
    });
  }

  // Stages ------------------------------------------------------------------------------------------------------------------

  generate(month: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.process');
      return this.generateIn(tx, month, { by: a.membershipId });
    });
  }

  advance(month: string, note: string | null) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      const c = await tx.collection('salary_cycles').findOne({ month });
      if (!c) throw Errors.notFound('Salary month');
      if (!(await tx.collection('salary_cycles').lock({ id: c.id }))) throw Errors.notFound('Salary month');
      const from = c.status as SalaryCycleStatus;
      const to = nextStatus(c.stages as SalaryStage[], from);
      requireDo(a, stepPermission(from, to));
      if (to === 'finalised') {
        const negative = await tx.collection('salary_statements').exists({ cycle_id: c.id, status: 'calculated', net_minor: { $lt: 0 } });
        if (negative) throw Errors.conflict('negative_net', 'Someone\'s deductions are more than their pay. Hold their salary or change the adjustments first.');
      }
      const me = await tx.collection('employees').findOne({ membership_id: a.membershipId }, { projection: { first_name: 1, last_name: 1, preferred_name: 1 } });
      const byName = me ? displayName(me as never) : a.level === 'super' ? 'Super Workspace' : 'HR Workspace';
      const history = [...(c.stage_history as Doc[]), { at: new Date().toISOString(), by: a.membershipId, byName, action: 'advanced', from, to, note }];
      await tx.collection('salary_cycles').updateOne({ id: c.id }, { $set: { status: to, stage_history: history, ...(to === 'finalised' ? { finalised_at: new Date() } : {}) } });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: to === 'finalised' ? 'salary_cycle.finalised' : 'salary_cycle.advanced', resourceType: 'salary_cycle', resourceId: c.id, metadata: { month, from, to, note } });
      if (to === 'finalised') return { status: to, ...(await this.finalise(tx, c)) };
      await this.notifyAdmins(tx, to === 'approval' ? 'salary.approve' : 'salary.review', { kind: 'salary.cycle_review', title: `${salaryMonthLabel(month)} salary is waiting for ${SALARY_STAGE_LABEL[to as SalaryStage]}`, link: `/salary/manage/cycle?month=${month}` });
      return { status: to };
    });
  }

  sendBack(month: string, reason: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      if (!mayDo(a, 'salary.review') && !mayDo(a, 'salary.approve')) requireDo(a, 'salary.review');
      const c = await tx.collection('salary_cycles').findOne({ month });
      if (!c) throw Errors.notFound('Salary month');
      if (!['hr_review', 'accounts_review', 'approval'].includes(c.status)) throw Errors.conflict('invalid_state', 'Only a month in review can be sent back');
      const history = [...(c.stage_history as Doc[]), { at: new Date().toISOString(), by: a.membershipId, action: 'sent_back', from: c.status, to: 'calculated', note: reason }];
      await tx.collection('salary_cycles').updateOne({ id: c.id }, { $set: { status: 'calculated', stage_history: history } });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_cycle.sent_back', resourceType: 'salary_cycle', resourceId: c.id, metadata: { month, from: c.status, reason } });
      await this.notifyAdmins(tx, 'salary.process', { kind: 'salary.cycle_sent_back', title: `${salaryMonthLabel(month)} salary was sent back`, body: reason, link: `/salary/manage/cycle?month=${month}` });
      return { status: 'calculated' };
    });
  }

  /** Locks the month: payslip numbers, notices to each person, and the payslip emails when the policy says so. */
  private async finalise(tx: TenantTx, c: Doc) {
    const month = c.month as string;
    const rows = await tx.collection('salary_statements').find({ cycle_id: c.id, status: 'calculated' });
    const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id) } })).map((e) => [e.id as string, e]));
    for (const r of rows) {
      const e = emps.get(r.employee_id);
      const number = `PS-${month.replace('-', '')}-${e?.employee_code ?? r.employee_id.slice(0, 6)}`;
      await tx.collection('salary_statements').updateOne({ id: r.id }, { $set: { status: 'finalised', payslip_number: number, payslip_generated_at: new Date() } });
      await this.notifications.notify(tx, {
        membershipIds: [e?.membership_id], kind: 'salary.payslip_generated', title: `Your ${salaryMonthLabel(month)} payslip has been generated`,
        body: `Your ${salaryMonthLabel(month)} salary is scheduled for payment on ${salaryDateLabel(r.pay_date)}.`, link: `/salary/payslips?month=${month}`, resource: { type: 'salary_statement', id: r.id },
      });
    }
    const pol = await policyOn(tx, `${month}-01`);
    let emailed = 0;
    if (pol.policy.cycle.autoSendPayslips) emailed = (await this.sendIn(tx, c, rows.map((r) => r.id), { resend: false, reason: null })).queued;
    await this.notifyAdmins(tx, 'salary.process', { kind: 'salary.cycle_finalised', title: `${salaryMonthLabel(month)} salary is finalised`, body: `${rows.length} payslips generated${emailed ? `, ${emailed} emailed` : ''}. Record payments once the bank transfer is done.`, link: `/salary/manage/cycle?month=${month}` });
    return { payslips: rows.length, emailed };
  }

  hold(statementId: string, hold: boolean, reason: string | null) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.process');
      const s = await tx.collection('salary_statements').findOne({ id: statementId });
      if (!s) throw Errors.notFound('Salary');
      await requireSee(tx, this.authz, a, s.employee_id);
      const c = await tx.collection('salary_cycles').findOne({ id: s.cycle_id });
      if (!['calculated', 'hr_review', 'accounts_review', 'approval'].includes(c!.status)) throw Errors.conflict('month_final', 'The month is final; record the payment as on hold instead');
      if (hold && !reason) throw Errors.badRequest('reason', 'Say why the salary is held');
      await tx.collection('salary_statements').updateOne({ id: statementId }, { $set: { status: hold ? 'on_hold' : 'calculated', hold_reason: hold ? reason : null, payment_status: hold ? 'on_hold' : 'pending' } });
      await tx.collection('salary_cycles').updateOne({ id: c!.id }, { $set: { totals: { ...(c!.totals as Doc), ...(await this.totalsOf(tx, c!.id)) } } });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: hold ? 'salary_statement.held' : 'salary_statement.released', resourceType: 'employee', resourceId: s.employee_id, metadata: { month: s.month, reason } });
    });
  }

  // Adjustments -------------------------------------------------------------------------------------------------------------

  addAdjustment(input: SalaryAdjustmentInput) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.process');
      await requireSee(tx, this.authz, a, input.employeeId);
      const c = await tx.collection('salary_cycles').findOne({ month: input.month });
      if (c && !['calculated', 'hr_review', 'accounts_review', 'approval'].includes(c.status)) {
        throw Errors.conflict('month_final', `${salaryMonthLabel(input.month)} is final. Add the correction to a later month (a supplementary adjustment).`);
      }
      const row = await tx.collection('salary_adjustments').insert({ employee_id: input.employeeId, month: input.month, kind: input.kind, label: input.label, amount: fromMinor(toMinor(input.amount)), reason: input.reason, created_by_membership_id: a.membershipId });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_adjustment.added', resourceType: 'employee', resourceId: input.employeeId, changes: { month: input.month, kind: input.kind, label: input.label, reason: input.reason } });
      // A month already calculated is recalculated for everyone, so totals and reviews stay true.
      if (c) await this.generateIn(tx, input.month, { by: a.membershipId });
      const e = await tx.collection('employees').findOne({ id: input.employeeId }, { projection: { membership_id: 1 } });
      await this.notifications.notify(tx, { membershipIds: [e?.membership_id], kind: 'salary.adjustment', title: `A salary adjustment was added for ${salaryMonthLabel(input.month)}`, body: `${input.label} (${input.kind === 'earning' ? 'earning' : 'deduction'}): ${input.reason}`, link: `/salary?month=${input.month}` });
      return { id: row.id };
    });
  }

  removeAdjustment(id: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.process');
      const adj = await tx.collection('salary_adjustments').findOne({ id });
      if (!adj) throw Errors.notFound('Adjustment');
      await requireSee(tx, this.authz, a, adj.employee_id);
      const c = await tx.collection('salary_cycles').findOne({ month: adj.month });
      if (c && !['calculated', 'hr_review', 'accounts_review', 'approval'].includes(c.status)) throw Errors.conflict('month_final', 'The month is final; its adjustments are kept.');
      await tx.collection('salary_adjustments').deleteOne({ id });
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_adjustment.removed', resourceType: 'employee', resourceId: adj.employee_id, metadata: { month: adj.month, label: adj.label } });
      if (c) await this.generateIn(tx, adj.month, { by: a.membershipId });
    });
  }

  // Payments ----------------------------------------------------------------------------------------------------------------

  recordPayments(input: SalaryPaymentInput) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.process');
      const rows = await tx.collection('salary_statements').find({ id: { $in: input.statementIds } });
      if (rows.length !== input.statementIds.length) throw Errors.notFound('Salary');
      for (const r of rows) await requireSee(tx, this.authz, a, r.employee_id);
      const cycles = new Map((await tx.collection('salary_cycles').find({ id: { $in: [...new Set(rows.map((r) => r.cycle_id))] } })).map((c) => [c.id as string, c]));
      if ([...cycles.values()].some((c) => !['finalised', 'payment_processing', 'paid'].includes(c.status))) throw Errors.conflict('not_final', 'Payments are recorded once the month is finalised');
      if (input.status === 'paid' && rows.some((r) => r.status === 'on_hold')) throw Errors.conflict('on_hold', 'A held salary cannot be paid in this month');
      const emps = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id) } }, { projection: { membership_id: 1 } })).map((e) => [e.id as string, e]));
      for (const r of rows) {
        await tx.collection('salary_statements').updateOne({ id: r.id }, { $set: { payment_status: input.status, payment_reference: input.reference, paid_on: input.status === 'paid' ? input.paidOn : null, payment_note: input.note } });
        if (input.status === 'paid' && r.payment_status !== 'paid') {
          await this.notifications.notify(tx, { membershipIds: [emps.get(r.employee_id)?.membership_id], kind: 'salary.paid', title: `Your ${salaryMonthLabel(r.month)} salary has been paid`, body: `Paid on ${salaryDateLabel(input.paidOn!)}${input.reference ? ` (reference ${input.reference})` : ''}.`, link: `/salary?month=${r.month}` });
        }
      }
      for (const c of cycles.values()) {
        const all = await tx.collection('salary_statements').find({ cycle_id: c.id }, { projection: { payment_status: 1, status: 1 } });
        const payable = all.filter((s) => s.status !== 'on_hold');
        const status: SalaryCycleStatus = payable.length && payable.every((s) => s.payment_status === 'paid') ? 'paid' : payable.some((s) => s.payment_status === 'paid' || s.payment_status === 'processing') ? 'payment_processing' : 'finalised';
        if (status !== c.status) {
          await tx.collection('salary_cycles').updateOne({ id: c.id }, { $set: { status, stage_history: [...(c.stage_history as Doc[]), { at: new Date().toISOString(), by: a.membershipId, action: 'payment', from: c.status, to: status }] } });
        }
        await tx.collection('salary_cycles').updateOne({ id: c.id }, { $set: { totals: { ...(c.totals as Doc), ...(await this.totalsOf(tx, c.id)) } } });
      }
      await this.audit.record(tx, { tenantId: tx.tenantId, action: 'salary_payment.recorded', resourceType: 'salary_cycle', resourceId: rows[0]!.cycle_id, metadata: { statements: rows.length, status: input.status, reference: input.reference, paidOn: input.paidOn } });
      return { updated: rows.length };
    });
  }

  // Payslip PDF and email -----------------------------------------------------------------------------------------------------

  /** Everything the PDF and the email need about a person, read from their records. */
  async payslipData(tx: TenantTx, s: Doc) {
    const e = await tx.collection('employees').findOne({ id: s.employee_id });
    if (!e) throw Errors.notFound('Employee');
    const [tenant, le, dept, des, sens, sig, profile] = await Promise.all([
      tx.collection('tenants').findOne({ id: tx.tenantId }),
      e.current_legal_entity_id ? tx.collection('legal_entities').findOne({ id: e.current_legal_entity_id }) : null,
      e.current_department_id ? tx.collection('departments').findOne({ id: e.current_department_id }) : null,
      e.current_designation_id ? tx.collection('designations').findOne({ id: e.current_designation_id }) : null,
      tx.collection('employee_sensitive').findOne({ employee_id: e.id }),
      tx.collection('signature_settings').findOne({}),
      tx.collection('employee_salary_profiles').findOne({ employee_id: e.id }),
    ]);
    const key = this.config.fieldKeys;
    const dec = (v: string | null | undefined) => {
      if (!v) return null;
      try { return decryptField(v, key); } catch { return null; }
    };
    const account = dec(sens?.bank_account_enc);
    const companyName = (le?.legal_name as string | undefined) || (sig?.company_name as string | undefined) || (tenant?.name as string | undefined) || 'Company';
    const addr = le?.address as Doc | string | undefined;
    const address = typeof addr === 'string' ? addr : addr ? [addr.line1, addr.line2, addr.city, addr.state, addr.postalCode, addr.country].filter(Boolean).join(', ') : (sig?.address as string | undefined) ?? null;
    return {
      e, companyName, companyAddress: address || null, logoKey: (sig?.logo_key as string | undefined) ?? null, logoType: (sig?.logo_content_type as string | undefined) ?? null,
      designation: (des?.name as string | undefined) ?? null, department: (dept?.name as string | undefined) ?? null,
      pan: dec(sens?.tax_id_enc), uan: (profile?.profile as Doc | undefined)?.uan ?? null, esiNumber: (profile?.profile as Doc | undefined)?.esiNumber ?? null,
      bankName: (sens?.bank_name as string | undefined) ?? null, accountName: (sens?.account_holder_name as string | undefined) ?? null, accountMasked: account ? `XXXXXX${account.slice(-4)}` : null,
    };
  }

  async pdfFor(tx: TenantTx, s: Doc): Promise<{ fileName: string; content: Buffer }> {
    const d = await this.payslipData(tx, s);
    let logo: { bytes: Buffer; contentType: string } | null = null;
    if (d.logoKey && d.logoType) logo = { bytes: await this.read(d.logoKey).catch(() => Buffer.alloc(0)), contentType: d.logoType };
    if (logo && !logo.bytes.length) logo = null;
    const statement = s.statement as SalaryStatement;
    const content = await renderPayslip({
      companyName: d.companyName, companyAddress: d.companyAddress, companyContact: null, logo, payslipNumber: s.payslip_number ?? null,
      employee: { name: legalName(d.e as never), code: d.e.employee_code, designation: d.designation, department: d.department, dateOfJoining: d.e.date_of_joining ?? null, category: PAY_CATEGORY_LABEL[statement.category], pan: d.pan, uan: d.uan, esiNumber: d.esiNumber, bankName: d.bankName, accountName: d.accountName, accountMasked: d.accountMasked },
      payDate: s.pay_date, status: s.status === 'finalised' ? (s.payment_status === 'paid' ? `Paid${s.paid_on ? ` on ${salaryDateLabel(s.paid_on)}` : ''}` : 'Final') : 'Draft (not final yet)', statement, signatory: null,
    });
    return { fileName: `Salary-slip-${statement.month}-${d.e.employee_code}.pdf`, content };
  }

  private async read(key: string): Promise<Buffer> {
    const { stream } = await this.storage.open(key);
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  }

  /** Emails payslips of a finalised month. Already sent ones are skipped unless this is an authorised resend. */
  async sendIn(tx: TenantTx, c: Doc, statementIds: string[] | null, opts: { resend: boolean; reason: string | null }) {
    const t = await payslipTemplateOf(tx);
    const rows = await tx.collection('salary_statements').find({ cycle_id: c.id, status: 'finalised', ...(statementIds ? { id: { $in: statementIds } } : {}) });
    const actor = requestContext.get()?.actor;
    const by = actor?.kind === 'user' ? (actor as { membershipId: string }).membershipId : null;
    let queued = 0;
    let skipped = 0;
    const problems: string[] = [];
    for (const s of rows) {
      if (!opts.resend && ['sending', 'sent'].includes(s.email_status)) { skipped++; continue; }
      const d = await this.payslipData(tx, s);
      const to = (d.e.personal_email as string | null) || (d.e.work_email as string | null);
      const history = [...((s.email_history as Doc[]) ?? [])];
      if (!to) {
        problems.push(`${displayName(d.e as never)} has no personal or work email.`);
        history.push({ at: new Date().toISOString(), to: null, status: 'failed', error: 'No email address on the employee record', by, resend: opts.resend, reason: opts.reason });
        await tx.collection('salary_statements').updateOne({ id: s.id }, { $set: { email_status: 'failed', email_error: 'No email address on the employee record', email_history: history } });
        continue;
      }
      const statement = s.statement as SalaryStatement;
      const attachments: EmailAttachment[] = [];
      if (t.attachPdf) {
        const pdf = await this.pdfFor(tx, s);
        const key = this.storage.newKey(tx.tenantId);
        await this.storage.put(key, pdf.content);
        attachments.push({ filename: pdf.fileName, contentType: 'application/pdf', storageKey: key });
      }
      if (t.showLogo && d.logoKey && d.logoType) attachments.push({ filename: `logo.${d.logoType === 'image/png' ? 'png' : 'jpg'}`, contentType: d.logoType, storageKey: d.logoKey, cid: 'company-logo' });
      const mail = renderPayslipEmail(t, {
        companyName: d.companyName, logoUrl: t.showLogo && d.logoKey ? 'cid:company-logo' : null, firstName: (d.e.first_name as string), fullName: legalName(d.e as never), employeeCode: d.e.employee_code,
        designation: d.designation, department: d.department, payDate: s.pay_date, statement, link: `${this.config.WEB_PUBLIC_URL.replace(/\/$/, '')}/salary/payslips?month=${statement.month}`,
      });
      const m = await tx.collection('email_messages').insert({
        tenant_id: tx.tenantId, to_email: to, subject: mail.subject, text_body: mail.text, html_body: mail.html, template: 'salary.payslip', reply_to: t.replyTo || t.contactEmail || null, attachments,
      });
      history.push({ at: new Date().toISOString(), to: maskEmail(to), status: 'sending', messageId: m.id, by, resend: opts.resend, reason: opts.reason });
      await tx.collection('salary_statements').updateOne({ id: s.id }, { $set: { email_status: 'sending', email_to: to, email_message_id: m.id, email_error: null, email_history: history } });
      await this.notifications.notify(tx, {
        membershipIds: [d.e.membership_id], kind: 'salary.payslip_emailed', title: `Your ${statement.monthLabel} payslip has been sent to your ${d.e.personal_email ? 'registered personal' : 'work'} email address`,
        body: `Sent to ${maskEmail(to)}. You can also download it from My Payslips.`, link: `/salary/payslips?month=${statement.month}`, resource: { type: 'salary_statement', id: s.id },
      });
      queued++;
    }
    if (rows.length) await this.audit.record(tx, { tenantId: tx.tenantId, action: opts.resend ? 'payslip_email.resent' : 'payslip_email.sent', resourceType: 'salary_cycle', resourceId: c.id, metadata: { month: c.month, queued, skipped, reason: opts.reason } });
    return { queued, skipped, problems };
  }

  send(month: string, statementIds: string[] | null) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.email');
      const c = await tx.collection('salary_cycles').findOne({ month });
      if (!c || !['finalised', 'payment_processing', 'paid'].includes(c.status)) throw Errors.conflict('not_final', 'Payslips are emailed once the month is finalised');
      const scope = await salaryScope(tx, this.authz, a);
      const allowed = await tx.collection('employees').distinct<string>('id', scope);
      const ids = (await tx.collection('salary_statements').find({ cycle_id: c.id, employee_id: { $in: allowed }, ...(statementIds ? { id: { $in: statementIds } } : {}) }, { projection: { id: 1 } })).map((s) => s.id as string);
      return this.sendIn(tx, c, ids, { resend: false, reason: null });
    });
  }

  resend(statementId: string, reason: string) {
    return this.db.tenant(async (tx) => {
      const a = await salaryAccess(tx);
      requireDo(a, 'salary.email');
      const s = await tx.collection('salary_statements').findOne({ id: statementId });
      if (!s) throw Errors.notFound('Payslip');
      await requireSee(tx, this.authz, a, s.employee_id);
      const c = await tx.collection('salary_cycles').findOne({ id: s.cycle_id });
      if (s.status !== 'finalised') throw Errors.conflict('not_final', 'Only a final payslip is emailed');
      return this.sendIn(tx, c!, [statementId], { resend: true, reason });
    });
  }

  /** Copies delivery results from the mail queue: sent once the mail server accepted it. */
  async syncEmails(tx: TenantTx, cycleId: string | null, statementIds?: string[]) {
    const waiting = await tx.collection('salary_statements').find({ ...(cycleId ? { cycle_id: cycleId } : {}), ...(statementIds ? { id: { $in: statementIds } } : {}), email_status: 'sending' }, { projection: { email_message_id: 1, email_history: 1 } });
    if (!waiting.length) return;
    const msgs = new Map((await this.db.platform((p) => p.collection('email_messages').find({ id: { $in: waiting.map((w) => w.email_message_id) } }, { projection: { status: 1, last_error: 1, sent_at: 1 } }))).map((m) => [m.id as string, m]));
    for (const w of waiting) {
      const m = msgs.get(w.email_message_id);
      if (!m || m.status === 'queued') continue;
      const status = m.status === 'sent' ? 'sent' : m.status === 'skipped' ? 'skipped' : 'failed';
      const history = ((w.email_history as Doc[]) ?? []).map((h) => (h.messageId === w.email_message_id ? { ...h, status, error: status === 'sent' ? null : m.last_error ?? null, sentAt: m.sent_at ?? null } : h));
      await tx.collection('salary_statements').updateOne({ id: w.id }, { $set: { email_status: status, email_sent_at: m.sent_at ?? null, email_error: status === 'sent' ? null : (m.last_error as string | undefined) ?? 'The mail server did not accept the email', email_history: history } });
    }
  }

  // Scheduled work ------------------------------------------------------------------------------------------------------------

  /**
   * For one company, on `asOf`: on or after the policy's day, the month before is calculated once (never twice; a month
   * someone already calculated by hand is left alone), and people whose payment date is near get one reminder.
   */
  async runScheduled(tenantId: string, asOf: string) {
    return this.db.tenant(async (tx) => {
      const prev = previous(asOf.slice(0, 7));
      const pol = await policyOn(tx, `${prev}-01`);
      let generated = false;
      if (Number(asOf.slice(8, 10)) >= pol.policy.cycle.generateOnDay && !(await tx.collection('salary_cycles').exists({ month: prev }))) {
        const anyone = (await employedIn(tx, prev)).length;
        if (anyone) {
          await this.generateIn(tx, prev, { by: null, asOf });
          generated = true;
        }
      }
      let reminded = 0;
      const days = pol.policy.cycle.reminderDaysBefore;
      if (days > 0) {
        const until = new Date(Date.parse(`${asOf}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
        const due = await tx.collection('salary_statements').find({ reminder_sent_at: null, payment_status: { $in: ['pending', 'processing'] }, status: { $ne: 'on_hold' }, pay_date: { $gte: asOf, $lte: until } });
        const emps = new Map((await tx.collection('employees').find({ id: { $in: due.map((s) => s.employee_id) } }, { projection: { membership_id: 1 } })).map((e) => [e.id as string, e]));
        for (const s of due) {
          await this.notifications.notify(tx, { membershipIds: [emps.get(s.employee_id)?.membership_id], kind: 'salary.payment_due', title: `Your ${salaryMonthLabel(s.month)} salary is scheduled for payment on ${salaryDateLabel(s.pay_date)}`, link: `/salary?month=${s.month}` });
          await tx.collection('salary_statements').updateOne({ id: s.id }, { $set: { reminder_sent_at: new Date() } });
          reminded++;
        }
      }
      return { generated, reminded };
    }, { tenantId });
  }
}

const previous = (m: string) => {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
};
function nextMonthFirst(month: string, day: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return `${n}-${String(day).padStart(2, '0')}`;
}

export type { SalaryAccess };
