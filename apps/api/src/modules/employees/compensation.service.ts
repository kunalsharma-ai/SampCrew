import { Injectable } from '@nestjs/common';
import {
  type SalaryBreakupInput, type CompensationSettings, compensationSettingsInput, type CompensationSettingsInput, compensationTotals,
  DEFAULT_COMPENSATION_SETTINGS, fromMinor, toMinor,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { grantsFor } from '../../platform/authz/policy';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { employeeAttrs } from './employee-attrs';
import { mayConfigureEmployeeForm } from './employee-form';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = Record<string, any>;

const SETTINGS_KEY = 'compensation_components';
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export interface CompensationView {
  id: string;
  currency: string;
  lines: { key: string; label: string; kind: string; monthly: string }[];
  effectiveFrom: string;
  payDayFrom: number;
  payDayTo: number;
  note: string | null;
  totals: { grossMonthly: string; grossAnnual: string; variableMonthly: string; benefitsMonthly: string; deductionsMonthly: string; takeHomeMonthly: string; takeHomeAnnual: string; ctcMonthly: string; ctcAnnual: string };
  createdBy: string | null;
  createdAt: string;
  /** When the amounts were last corrected in place, and by whom. */
  correctedAt: string | null;
  correctedBy: string | null;
}

/** The company's salary components as stored (defaults filled in). */
export async function compensationSettingsOf(tx: TenantTx): Promise<CompensationSettingsInput & { updatedAt: Date | null; updatedBy: string | null }> {
  const row = await tx.collection('form_settings').findOne({ form_key: SETTINGS_KEY });
  const parsed = compensationSettingsInput.safeParse(row?.settings ?? DEFAULT_COMPENSATION_SETTINGS);
  return { ...(parsed.success ? parsed.data : DEFAULT_COMPENSATION_SETTINGS), updatedAt: (row?.updated_at as Date | undefined) ?? null, updatedBy: (row?.updated_by_membership_id as string | undefined) ?? null };
}

/**
 * Compensation (Add Employee redesign, 1 December 2026): the full salary breakup of a person (Basic, HRA, Special,
 * Internet, KRA and any component the company adds), when the salary starts and the days of the month it is
 * credited. Each change is a new revision, so the history is kept. The breakup is HR's record; a payroll salary
 * structure can still be assigned on top for payroll runs.
 */
@Injectable()
export class CompensationService {
  constructor(private readonly db: DatabaseService, private readonly authz: AuthzService, private readonly audit: AuditService) {}

  settings(): Promise<CompensationSettings> {
    return this.db.tenant(async (tx) => {
      const s = await compensationSettingsOf(tx);
      const by = s.updatedBy ? (await membershipUserNames(tx, [s.updatedBy])).get(s.updatedBy) ?? null : null;
      return { currency: s.currency, components: s.components, payDayFrom: s.payDayFrom, payDayTo: s.payDayTo, updatedAt: iso(s.updatedAt), updatedBy: by, canChange: await mayConfigureEmployeeForm(tx) };
    });
  }

  async saveSettings(input: CompensationSettingsInput) {
    await this.db.tenant(async (tx) => {
      if (!(await mayConfigureEmployeeForm(tx))) throw Errors.forbidden('Only the Super Workspace changes the salary components, or an HR Workspace it allowed to (Settings > Workspace Permissions)');
      const me = requestContext.tenantActor().membershipId;
      const before = await compensationSettingsOf(tx);
      await tx.collection('form_settings').upsert({ form_key: SETTINGS_KEY }, { form_key: SETTINGS_KEY, settings: input, updated_by_membership_id: me }, { $set: { settings: input, updated_by_membership_id: me }, $inc: { version: 1 } });
      await this.audit.record(tx, {
        action: 'compensation_settings.changed', resourceType: 'form_settings', resourceId: SETTINGS_KEY,
        changes: { components: { from: before.components.map((c) => `${c.label}${c.enabled ? '' : ' (off)'}`), to: input.components.map((c) => `${c.label}${c.enabled ? '' : ' (off)'}`) }, currency: { from: before.currency, to: input.currency }, payDays: { from: `${before.payDayFrom}-${before.payDayTo}`, to: `${input.payDayFrom}-${input.payDayTo}` } },
      });
    });
    return this.settings();
  }

  /** Who sees and sets a person's pay: people who add employees (HR) or work on payroll, within their reach. */
  private async mayPay(tx: TenantTx, e: Doc) {
    await this.authz.require('employees:read', employeeAttrs(e as never), tx);
    const s = await this.authz.subject(tx);
    if (!grantsFor(s, 'employees:create').length && !grantsFor(s, 'payroll:read').length && !grantsFor(s, 'payroll:run').length) {
      throw Errors.forbidden('Salaries are seen by HR who add employees and by payroll');
    }
  }

  private check(input: SalaryBreakupInput, joining: string | null) {
    const t = compensationTotals(input.lines);
    if (t.ctcMonthly <= 0) throw Errors.validation([{ path: 'compensation.lines', message: 'Enter the salary amounts' }]);
    if (t.deductionsMonthly > t.grossMonthly) throw Errors.validation([{ path: 'compensation.lines', message: 'Deductions are more than the gross salary' }]);
    if (joining && input.effectiveFrom < joining) throw Errors.validation([{ path: 'compensation.effectiveFrom', message: `The salary cannot start before the joining date (${joining})` }]);
    return t;
  }

  /** Saves a breakup in the caller's transaction (at hire, with the employee). */
  async setIn(tx: TenantTx, employeeId: string, input: SalaryBreakupInput, opts: { atHire?: boolean } = {}) {
    const e = await tx.collection('employees').findOne({ id: employeeId });
    if (!e) throw Errors.notFound('Employee');
    if (!opts.atHire) await this.mayPay(tx, e);
    const t = this.check(input, e.date_of_joining ?? null);
    const lines = input.lines.filter((l) => toMinor(l.monthly) > 0).map((l) => ({ key: l.key, label: l.label, kind: l.kind, monthly: fromMinor(toMinor(l.monthly)) }));
    const row = await tx.collection('employee_compensations').insert({
      employee_id: employeeId, currency: input.currency, lines, effective_from: input.effectiveFrom, pay_day_from: input.payDayFrom, pay_day_to: input.payDayTo,
      note: input.note ?? null, gross_monthly_minor: t.grossMonthly, ctc_annual_minor: t.ctcAnnual, created_by_membership_id: requestContext.tenantActor().membershipId,
    });
    await this.audit.record(tx, {
      action: opts.atHire ? 'employee.compensation_set' : 'employee.compensation_revised', resourceType: 'employee', resourceId: employeeId,
      // The audit trail keeps the totals and the components, not every amount.
      changes: { currency: input.currency, components: lines.map((l) => l.label), grossMonthly: fromMinor(t.grossMonthly), ctcAnnual: fromMinor(t.ctcAnnual), effectiveFrom: input.effectiveFrom },
    });
    return row;
  }

  /**
   * Corrects a salary entered wrongly (3 December 2026, Kunal: "salary is not editable if an incorrect salary was
   * placed by HR"): the revision itself is changed, not followed by a new one, so the wrong amounts never show as an
   * earlier salary. What was wrong is required, and the audit trail keeps the totals before and after.
   */
  correct(employeeId: string, revisionId: string, input: SalaryBreakupInput) {
    return this.db.tenant(async (tx) => {
      await this.correctIn(tx, employeeId, revisionId, input);
      return this.historyIn(tx, employeeId);
    });
  }

  async correctIn(tx: TenantTx, employeeId: string, revisionId: string, input: SalaryBreakupInput, opts: { reason?: string } = {}) {
    const e = await tx.collection('employees').findOne({ id: employeeId });
    if (!e) throw Errors.notFound('Employee');
    await this.mayPay(tx, e);
    const reason = (input.note ?? opts.reason ?? '').trim();
    if (!reason) throw Errors.validation([{ path: 'note', message: 'Say what was wrong, such as "Basic entered as 2500 instead of 25000"' }]);
    const before = await tx.collection('employee_compensations').findOne({ id: revisionId, employee_id: employeeId });
    if (!before) throw Errors.notFound('Salary revision');
    if (input.effectiveFrom !== before.effective_from && await tx.collection('employee_compensations').exists({ employee_id: employeeId, effective_from: input.effectiveFrom, id: { $ne: revisionId } })) {
      throw Errors.conflict('revision_exists', `Another salary already starts on ${input.effectiveFrom}: correct that one instead`);
    }
    const t = this.check(input, e.date_of_joining ?? null);
    const lines = input.lines.filter((l) => toMinor(l.monthly) > 0).map((l) => ({ key: l.key, label: l.label, kind: l.kind, monthly: fromMinor(toMinor(l.monthly)) }));
    const me = requestContext.tenantActor().membershipId;
    await tx.collection('employee_compensations').updateOne({ id: revisionId }, {
      $set: {
        currency: input.currency, lines, effective_from: input.effectiveFrom, pay_day_from: input.payDayFrom, pay_day_to: input.payDayTo, note: reason,
        gross_monthly_minor: t.grossMonthly, ctc_annual_minor: t.ctcAnnual, corrected_at: new Date(), corrected_by_membership_id: me,
      },
      $inc: { corrections: 1 },
    });
    const old = compensationTotals(before.lines);
    await this.audit.record(tx, {
      action: 'employee.compensation_corrected', resourceType: 'employee', resourceId: employeeId,
      changes: {
        grossMonthly: { from: fromMinor(old.grossMonthly), to: fromMinor(t.grossMonthly) }, ctcAnnual: { from: fromMinor(old.ctcAnnual), to: fromMinor(t.ctcAnnual) },
        effectiveFrom: { from: before.effective_from, to: input.effectiveFrom }, components: lines.map((l) => l.label),
      },
      metadata: { revisionId, reason },
    });
  }

  /** The revision that starts on a date, if there is one (a re-import corrects it rather than adding another). */
  async revisionOn(tx: TenantTx, employeeId: string, effectiveFrom: string): Promise<Doc | null> {
    return (await tx.collection('employee_compensations').findOne({ employee_id: employeeId, effective_from: effectiveFrom }, { sort: { created_at: -1 } })) ?? null;
  }

  revise(employeeId: string, input: SalaryBreakupInput) {
    return this.db.tenant(async (tx) => {
      await this.setIn(tx, employeeId, input);
      return this.historyIn(tx, employeeId);
    });
  }

  history(employeeId: string) {
    return this.db.tenant(async (tx) => {
      const e = await tx.collection('employees').findOne({ id: employeeId });
      if (!e) throw Errors.notFound('Employee');
      await this.mayPay(tx, e);
      return this.historyIn(tx, employeeId);
    });
  }

  async historyIn(tx: TenantTx, employeeId: string): Promise<{ current: CompensationView | null; history: CompensationView[] }> {
    const rows = await tx.collection('employee_compensations').find({ employee_id: employeeId }, { sort: { effective_from: -1, created_at: -1 }, limit: 50 });
    const names = await membershipUserNames(tx, rows.flatMap((r) => [r.created_by_membership_id, r.corrected_by_membership_id]).filter(Boolean));
    const views = rows.map((r): CompensationView => {
      const t = compensationTotals(r.lines);
      return {
        id: r.id, currency: r.currency, lines: r.lines, effectiveFrom: r.effective_from, payDayFrom: r.pay_day_from, payDayTo: r.pay_day_to, note: r.note ?? null,
        totals: {
          grossMonthly: fromMinor(t.grossMonthly), grossAnnual: fromMinor(t.grossAnnual), variableMonthly: fromMinor(t.variableMonthly), benefitsMonthly: fromMinor(t.benefitsMonthly),
          deductionsMonthly: fromMinor(t.deductionsMonthly), takeHomeMonthly: fromMinor(t.takeHomeMonthly), takeHomeAnnual: fromMinor(t.takeHomeAnnual), ctcMonthly: fromMinor(t.ctcMonthly), ctcAnnual: fromMinor(t.ctcAnnual),
        },
        createdBy: r.created_by_membership_id ? names.get(r.created_by_membership_id) ?? null : null, createdAt: iso(r.created_at)!,
        correctedAt: iso(r.corrected_at), correctedBy: r.corrected_by_membership_id ? names.get(r.corrected_by_membership_id) ?? null : null,
      };
    });
    const today = new Date().toISOString().slice(0, 10);
    return { current: views.find((v) => v.effectiveFrom <= today) ?? views[views.length - 1] ?? null, history: views };
  }
}
