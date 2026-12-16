import {
  CENTRAL_GROUP, computeSalaryMonth, DEFAULT_SALARY_POLICY, DEFAULT_SALARY_PROFILE, monthDays, payCategoryOf, type BreakupLine, type PayCategory,
  SALARY_PERMISSIONS, type SalaryDaysInput, type SalaryPermissionKey, type SalaryPolicy, salaryPolicyInput, type SalaryProfile, type SalarySegment, type SalaryStatement,
  salaryPayDate, workspacePermissionOn,
} from '@crew/contracts';
import type { AuthzService } from '../../platform/authz/authz.service';
import { requestContext } from '../../platform/context/request-context';
import type { TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { EMPLOYEE_FIELDS } from '../employees/employee-attrs';
import { accessLevels } from '../employees/employee-view';
import { calendarFor } from '../payroll/payroll-common';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Doc = Record<string, any>;

// Who may do what ---------------------------------------------------------------------------------------------------

export interface SalaryAccess {
  level: 'super' | 'hr' | 'employee';
  membershipId: string;
  employeeId: string | null;
  switches: Record<SalaryPermissionKey, boolean>;
}

const NONE = Object.fromEntries(SALARY_PERMISSIONS.map((p) => [p.key, false])) as Record<SalaryPermissionKey, boolean>;
const ALL = Object.fromEntries(SALARY_PERMISSIONS.map((p) => [p.key, true])) as Record<SalaryPermissionKey, boolean>;

/**
 * The caller's place in Salary Management: the Super Workspace does everything; an HR Workspace what the Super Workspace
 * switched on for it (Settings > Workspace Permissions > Salary Management, saved per HR Workspace or "central"); an
 * Employee Workspace sees only their own salary.
 */
export async function salaryAccess(tx: TenantTx): Promise<SalaryAccess> {
  const actor = requestContext.tenantActor();
  const level = (await accessLevels(tx, [actor.membershipId])).get(actor.membershipId) ?? 'employee';
  const me = await tx.collection('employees').findOne({ membership_id: actor.membershipId }, { projection: { id: 1 } });
  const base = { membershipId: actor.membershipId, employeeId: (me?.id as string | undefined) ?? null };
  if (level === 'super') return { ...base, level, switches: ALL };
  if (level === 'employee') return { ...base, level, switches: NONE };
  const hrRole = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true }, { projection: { _id: 1 } });
  const mine = hrRole ? await tx.collection('role_assignments').find({ membership_id: actor.membershipId, role_id: hrRole.id }, { projection: { constraints: 1 } }) : [];
  const groups = !mine.length || mine.some((r) => !((r.constraints?.hrWorkspaceIds ?? []) as string[]).length)
    ? [CENTRAL_GROUP]
    : [...new Set(mine.flatMap((r) => (r.constraints?.hrWorkspaceIds ?? []) as string[]))];
  const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace', subject_id: { $in: groups } }, { projection: { subject_id: 1, permissions: 1 } });
  const sets = groups.map((g) => (saved.find((r) => r.subject_id === g)?.permissions as Record<string, unknown> | undefined) ?? null);
  const switches = Object.fromEntries(SALARY_PERMISSIONS.map((p) => [p.key, sets.some((s) => workspacePermissionOn({ key: p.key, default: p.default }, s))])) as Record<SalaryPermissionKey, boolean>;
  return { ...base, level: 'hr', switches };
}

export const mayDo = (a: SalaryAccess, key: SalaryPermissionKey) => a.level === 'super' || (a.level === 'hr' && a.switches[key]);

export function requireDo(a: SalaryAccess, key: SalaryPermissionKey) {
  if (mayDo(a, key)) return;
  const label = SALARY_PERMISSIONS.find((p) => p.key === key)!.label;
  throw Errors.forbidden(a.level === 'hr' ? `The Super Workspace has not allowed HR Workspace to "${label}" (Settings > Workspace Permissions > Salary Management)` : 'Only the Super Workspace and HR Workspace manage salaries');
}

/** Employees an admin may see salaries of: everyone for the Super Workspace, the people an HR Workspace looks after. */
export async function salaryScope(tx: TenantTx, authz: AuthzService, a: SalaryAccess): Promise<Doc> {
  if (a.level === 'super') return {};
  if (a.level === 'hr') return authz.filter('employees:read', EMPLOYEE_FIELDS, tx);
  return { id: a.employeeId ?? '__none__' };
}

/** Throws unless the caller may see this person's salary (themselves, or within an admin's reach with the view switch). */
export async function requireSee(tx: TenantTx, authz: AuthzService, a: SalaryAccess, employeeId: string) {
  if (a.employeeId === employeeId) return;
  if (a.level === 'employee') throw Errors.notFound('Employee');
  requireDo(a, 'salary.view');
  const ok = await tx.collection('employees').exists({ $and: [await salaryScope(tx, authz, a), { id: employeeId }] });
  if (!ok) throw Errors.notFound('Employee');
}

// Policy ------------------------------------------------------------------------------------------------------------

export interface PolicyRow { id: string | null; effectiveFrom: string; policy: SalaryPolicy; updatedAt: string | null; updatedBy: string | null }

/** The policy version in force on a date (the default policy until the Super Workspace saves one). */
export async function policyOn(tx: TenantTx, date: string): Promise<PolicyRow> {
  const row = await tx.collection('salary_policies').findOne({ effective_from: { $lte: date } }, { sort: { effective_from: -1 } });
  if (!row) return { id: null, effectiveFrom: DEFAULT_SALARY_POLICY.effectiveFrom, policy: DEFAULT_SALARY_POLICY, updatedAt: null, updatedBy: null };
  const parsed = salaryPolicyInput.safeParse(row.policy);
  return { id: row.id, effectiveFrom: row.effective_from, policy: parsed.success ? parsed.data : DEFAULT_SALARY_POLICY, updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null, updatedBy: row.updated_by_membership_id ?? null };
}

export async function profileOf(tx: TenantTx, employeeId: string): Promise<SalaryProfile> {
  const row = await tx.collection('employee_salary_profiles').findOne({ employee_id: employeeId });
  return { ...DEFAULT_SALARY_PROFILE, ...((row?.profile as Partial<SalaryProfile> | undefined) ?? {}) };
}

// One person's month --------------------------------------------------------------------------------------------------

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const maxDate = (a: string, b: string) => (a > b ? a : b);
const minDate = (a: string, b: string) => (a < b ? a : b);

export interface MonthResult {
  statement: SalaryStatement | null;
  /** Reasons this person's salary could not be worked out, or needs a person's eye before the month is final. */
  exceptions: string[];
  category: PayCategory;
  payDate: string;
  departmentId: string | null;
  inputs: Doc;
}

/**
 * Gathers everything for one person's month from the records SampCrew already keeps (salary breakup, approved leave,
 * attendance, holiday calendar, salary profile) and runs the engine. `today` decides which days are still to come.
 * The caller runs attendance recompute first when it wants today's corrections in.
 */
export async function personMonth(tx: TenantTx, e: Doc, month: string, policy: { id: string | null; policy: SalaryPolicy }, today: string): Promise<MonthResult> {
  const start = `${month}-01`;
  const end = `${month}-${String(monthDays(month)).padStart(2, '0')}`;
  const profile = await profileOf(tx, e.id);
  const category = payCategoryOf({ status: e.status, employment_type: e.employment_type }, profile.category);
  const departmentId = (e.current_department_id as string | null) ?? null;
  const payDate = salaryPayDate(month, policy.policy, { category, departmentId, payDay: profile.payDay }).date;
  const exceptions: string[] = [];
  const out = (statement: SalaryStatement | null, inputs: Doc = {}): MonthResult => ({ statement, exceptions, category, payDate, departmentId, inputs });

  const joining = (e.date_of_joining as string | null) ?? null;
  const exit = (e.last_working_day as string | null) ?? null;
  const from = joining ? maxDate(joining, start) : start;
  const to = exit ? minDate(exit, end) : end;
  if (to < from) {
    exceptions.push('Not employed in this month.');
    return out(null);
  }

  // Salary breakup revisions (Add Employee) in force during the employed days.
  const revisions = (await tx.collection('employee_compensations').find({ employee_id: e.id }, { sort: { effective_from: 1, created_at: 1 } }))
    // Two revisions on one date: the later one wins.
    .filter((r, i, all) => all.findIndex((x) => x.effective_from === r.effective_from && (x.created_at ?? 0) > (r.created_at ?? 0)) === -1);
  const usable = revisions.filter((r) => r.effective_from <= to);
  if (!usable.length) {
    exceptions.push(revisions.length ? `The salary breakup starts on ${revisions[0]!.effective_from}, after this month.` : 'No salary breakup on Add Employee. Add the salary to include this person.');
    return out(null);
  }
  const currency = (usable[usable.length - 1]!.currency as string) ?? 'INR';
  if (usable.some((r) => r.currency !== currency)) exceptions.push('The salary revisions in this month use different currencies.');
  if (usable[0]!.effective_from > from) exceptions.push(`The first salary breakup starts on ${usable[0]!.effective_from}, after the employed days begin (${from}); the earlier days use it too. Check the joining date or the salary start.`);

  // Day types: attendance days (which already know the work schedule, rosters and holidays), else the holiday calendar.
  // Issue #156: with the HR Workspace, so the weekly off set on the Weekly off tab decides over the calendar's weekdays.
  const cal = await calendarFor(tx, e.current_legal_entity_id ?? null, e.current_location_id ?? null, e.hr_workspace_id ?? null, e.id);
  const rows = new Map((await tx.collection('attendance_days').find({ employee_id: e.id, work_date: { $gte: start, $lte: end } })).map((d) => [d.work_date as string, d]));
  const dayType = (d: string): 'working' | 'weekly_off' | 'holiday' => {
    const r = rows.get(d);
    if (r?.day_type) return r.day_type;
    if (cal.holidays.has(d)) return 'holiday';
    if (cal.dayOverride?.(d) === false) return 'weekly_off';
    return cal.weeklyOffs.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? 'weekly_off' : 'working';
  };
  const all: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) all.push(d);
  const types = new Map(all.map((d) => [d, dayType(d)]));
  const working = all.filter((d) => types.get(d) === 'working');

  // Approved leave of the employed days, one entry per day (a day is counted once).
  const leaveRows = await tx.collection('leave_requests').find({ employee_id: e.id, status: 'approved', start_date: { $lte: to }, end_date: { $gte: from } }, { sort: { created_at: 1 } });
  const leaveTypes = new Map((await tx.collection('leave_types').find({ id: { $in: [...new Set(leaveRows.map((l) => l.leave_type_id))] } })).map((t) => [t.id as string, t]));
  const leaveByDay = new Map<string, { typeId: string; part: 'full' | 'first_half' | 'second_half'; unpaid: boolean }[]>();
  const halfApplications = new Set<string>();
  for (const l of leaveRows) {
    const t = leaveTypes.get(l.leave_type_id);
    if (!t || t.kind === 'wfh') continue;
    for (let d = maxDate(l.start_date, from); d <= minDate(l.end_date, to); d = addDays(d, 1)) {
      if (types.get(d) !== 'working') continue;
      const part = d === l.start_date && l.start_half === 'second_half' ? 'second_half' : d === l.end_date && l.end_half === 'first_half' ? 'first_half' : 'full';
      if (part !== 'full') halfApplications.add(l.id);
      const list = leaveByDay.get(d) ?? [];
      // Overlapping approved leave never counts twice: a full day already taken, or the same half twice, is skipped.
      if (list.some((x) => x.part === 'full' || x.part === part) || (part === 'full' && list.length)) continue;
      // Leave applied for on probation or with nothing assigned counts as unpaid (3 December 2026).
      list.push({ typeId: l.leave_type_id, part, unpaid: l.unpaid === true });
      leaveByDay.set(d, list);
    }
  }

  const yesterday = addDays(today, -1);
  const tracked = [...rows.values()].some((r) => Number(r.punch_count ?? 0) > 0 && r.work_date >= from && r.work_date <= to);
  const paid = new Map<string, number>();
  const days: SalaryDaysInput = {
    calendarDays: all.length, workingDays: working.length,
    weeklyOffs: all.filter((d) => types.get(d) === 'weekly_off').length, holidays: all.filter((d) => types.get(d) === 'holiday').length,
    presentH: 0, wfhH: 0, hybridH: 0, paidLeave: [], unpaidLeaveFull: 0, unpaidLeaveHalf: 0, halfDayLeaves: halfApplications.size,
    absentFull: 0, absentHalf: 0, attendanceHalfDays: 0, missingPunch: 0,
    notEmployedCalendar: all.filter((d) => d < from || d > to).length, notEmployedWorking: working.filter((d) => d < from || d > to).length,
    attendanceTracked: tracked, daysAhead: 0,
  };
  const presentAs = (r: Doc | undefined, h: number) => {
    if (r?.work_mode === 'remote') days.wfhH += h;
    else if (r?.work_mode === 'hybrid') days.hybridH += h;
    else days.presentH += h;
  };
  for (const d of working) {
    if (d < from || d > to) continue;
    const leave = leaveByDay.get(d) ?? [];
    let leaveH = 0;
    for (const l of leave) {
      const h = l.part === 'full' ? 100 : 50;
      leaveH += h;
      const t = leaveTypes.get(l.typeId)!;
      if (t.paid === false || l.unpaid) {
        if (h === 100) days.unpaidLeaveFull++;
        else days.unpaidLeaveHalf++;
      } else paid.set(l.typeId, (paid.get(l.typeId) ?? 0) + h);
    }
    if (leaveH >= 100) continue;
    const ahead = d > yesterday;
    const r = rows.get(d);
    if (ahead) {
      if (!leaveH) days.daysAhead++;
      presentAs(r, 100 - leaveH);
      continue;
    }
    if (!tracked || !r) {
      presentAs(r, 100 - leaveH);
      continue;
    }
    const status = r.status as string;
    if (status === 'absent') {
      if (leaveH) days.absentHalf++;
      else days.absentFull++;
    } else if (status === 'half_day' && !leaveH) {
      days.attendanceHalfDays++;
      presentAs(r, 50);
    } else {
      if (status === 'missing_punch') days.missingPunch++;
      presentAs(r, 100 - leaveH);
    }
  }
  days.paidLeave = [...paid.entries()].map(([id, h]) => ({ name: (leaveTypes.get(id)?.name as string) ?? 'Leave', code: (leaveTypes.get(id)?.code as string | null) ?? null, days: h }));

  // Segments: each revision from its date (or the first employed day) to the day before the next one.
  const segments: SalarySegment[] = [];
  const firstIn = usable.filter((r) => r.effective_from <= from).pop() ?? usable[0]!;
  const inMonth = [firstIn, ...usable.filter((r) => r.effective_from > from)];
  for (const [n, r] of inMonth.entries()) {
    const s = n === 0 ? from : (r.effective_from as string);
    const next = inMonth[n + 1];
    const f = next ? addDays(next.effective_from as string, -1) : to;
    const span = all.filter((d) => d >= s && d <= f);
    segments.push({ from: s, to: f, calendarDays: span.length, workingDays: span.filter((d) => types.get(d) === 'working').length, lines: (r.lines as BreakupLine[]).map((l) => ({ key: l.key, label: l.label, kind: l.kind, monthly: String(l.monthly) })) });
  }

  const adjustments = (await tx.collection('salary_adjustments').find({ employee_id: e.id, month }, { sort: { created_at: 1 } }))
    .map((a) => ({ kind: a.kind as 'earning' | 'deduction', label: a.label as string, amount: a.amount as string, reason: a.reason as string }));
  const state = e.current_location_id ? (((await tx.collection('locations').findOne({ id: e.current_location_id }, { projection: { region: 1 } }))?.region as string | undefined)?.trim() || null) : null;
  let statement: SalaryStatement;
  try {
    statement = computeSalaryMonth({ month, currency, category, joining, exit, segments, days, policy: policy.policy, profile, state, adjustments });
  } catch (err) {
    exceptions.push((err as Error).message);
    return out(null);
  }
  if (days.missingPunch) exceptions.push(`${days.missingPunch} day(s) with a missing punch (not deducted). Check them before finalising.`);
  if (statement.warnings.some((w) => w.startsWith('Deductions are more than'))) exceptions.push('Deductions are more than the pay.');
  return out(statement, {
    policyId: policy.id, compensationIds: inMonth.map((r) => r.id), leaveRequestIds: leaveRows.map((l) => l.id), adjustments: adjustments.length, state,
    attendanceDays: rows.size, computedOn: today,
  });
}

/** Employees who were employed at some point in the month. */
export function employedIn(tx: TenantTx, month: string, scope: Doc = {}) {
  const start = `${month}-01`;
  const end = `${month}-${String(monthDays(month)).padStart(2, '0')}`;
  return tx.collection('employees').find({
    $and: [scope, { erased_at: null }, { date_of_joining: { $lte: end } }, { $or: [{ last_working_day: null }, { last_working_day: { $gte: start } }] }],
  });
}
