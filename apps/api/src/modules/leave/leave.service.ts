import { Injectable, type OnModuleInit } from '@nestjs/common';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { checkFormRules } from '../employees/form-rules';
import type { z } from 'zod';
import {
  LEAVE_AUTHORITY_LABELS, LEAVE_VISIBILITY_LABELS, leaveApprovalRules, leaveCodeFrom, leaveEligibility, leaveMath, leaveRef, leaveRoutesFor, leaveTypeInput, leaveTypePolicy,
  type LeaveAuthority, type LeaveModifyInput, type LeaveQuantityInput, type LeaveRequestInput, type LeaveTypeInput, type LeaveTypeSimpleInput, type LeaveTypeUpdate,
  type LeaveVisibility, type WorkCalendar, COMP_OFF_WINDOW_DAYS, carryForwardDays, creditFor, creditKey, creditLabel, creditPeriod, creditPeriodBounds, creditProblem,
  LEAVE_TYPE_APPROVAL_LABELS, LEAVE_UNPAID_LABELS, type CarryForwardRunInput, type LeaveCreditFrequency, type LeaveTypeApprovalState, type LeaveTypeDecisionInput, type LeaveUnpaidReason,
  LOP_TEMPLATE, type LopTemplateSwitchInput, type LopTemplateView,
  type CompOffEligibleDay, compOffSuggestion, wfhOnly, WEEKDAY_NAMES, CENTRAL_GROUP, LEAVE_HR_SWITCHES, type LeaveHrSwitch, type LeaveManageAccess, zonedTime, hoursBetween, confirmationCredit, type CompOffRequestInput, type LeaveStatusRuleInput, type compOffDecisionInput, LEGACY_ROLE_LEVEL,
} from '@crew/contracts';
import type {
  holidayCalendarInput, holidayInput, leaveAdjustmentInput, leaveAdjustmentsQuery, leaveBalanceOverviewQuery, leaveHistoryQuery, leaveReportQuery,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { loadEntitlements } from '../../platform/entitlements/entitlements.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { leaveDayOverride, loadScheduleRules, personSchedule } from '../attendance/work-schedule-rules';
import { weeklyOffOverride } from '../attendance/weekly-off-rules';
import { grantCovers, grantsFor, hasPermission, type ResourceAttributes, type Subject } from '../../platform/authz/policy';
import { requestContext } from '../../platform/context/request-context';
import { hrGroupsOf, hrSwitchOn } from '../workspace-control/hand-over';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx, usersTable } from '../../platform/database/mongo.service';
import { OutboxService } from '../../platform/events/outbox.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { StorageService } from '../../platform/storage/storage.service';
import { ApprovalsService, type ApprovalRequestRow, type StepDef } from '../approvals/approvals.service';
import { AttendanceService } from '../attendance/attendance.service';
import { CommFilesService } from '../communication/files.service';
import type { UploadedFile } from '../documents/documents.service';
import { DisciplineService } from '../discipline/discipline.service';
import { EMPLOYEE_FIELDS, employeeAttrs } from '../employees/employee-attrs';
import { employeeNames, fieldById } from '../employees/employee-view';
import {
  addDays, availableTo, cmp, configOf, countLeaveDays, daysBetweenInclusive, type Doc, type EmployeeLite, entitlementsOf, type Entitlement, fromH,
  groupsByMembership, isLopType, type LeaveBook, lite, loadBook, loadPeople, lopReaches, ownerHrWorkspace, sumBy, today, toH, yearOf,
} from './leave-model';

interface RequestRow {
  id: string;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  days: string;
  status: string;
  approval_request_id: string | null;
  requested_by_membership_id: string | null;
  start_half: 'full' | 'second_half';
  end_half: 'full' | 'first_half';
  reason?: string | null;
  /** Applied through Requests (28 November 2026): the request that decides it. */
  staff_request_id?: string | null;
  replaces_request_id?: string | null;
  modifications?: Doc[];
  approval_route?: LeaveAuthority | null;
  document_ids?: string[];
  /** Unpaid leave (3 December 2026): its days never come off the type's balance. */
  unpaid?: boolean | null;
}

/** Days a request takes from its type's balance (unpaid leave posts no ledger line at all: it takes nothing). */
const balanceDays = (r: { days: string }) => String(r.days);

type Level = 'super' | 'hr';
/** Where an HR person acts from: one of their HR Workspaces, or the company's HR team (null). */
interface HrReach { company: boolean; hrWorkspaceIds: string[] }
interface Authority { authority: 'hr' | 'super'; label: string; hrWorkspaceId: string | null; hrWorkspaceName: string | null; company: boolean; membershipId: string | null; name: string | null }

const TYPE_FIELDS = {
  code: 'code', name: 'name', visibility: 'visibility', description: 'description', category: 'category', paid: 'paid', allowHalfDay: 'allow_half_day', color: 'color', kind: 'kind',
  eligibleGender: 'eligible_gender', countsCalendarDays: 'counts_calendar_days', effectiveFrom: 'effective_from', hrAllocatable: 'hr_allocatable',
  eligibility: 'eligibility', policy: 'policy', approval: 'approval',
} as const;

/** A type's credit rule: every month, quarter or year (monthly_credit alone on types saved before 3 December 2026). */
export function creditRuleOf(t: Doc): { frequency: LeaveCreditFrequency | null; days: string | null; from: string | null } {
  if (t.credit_frequency && t.credit_days) return { frequency: t.credit_frequency as LeaveCreditFrequency, days: String(t.credit_days), from: (t.credit_from as string | null) ?? null };
  if (t.monthly_credit) return { frequency: 'monthly', days: String(t.monthly_credit), from: (t.monthly_credit_from as string | null) ?? null };
  return { frequency: null, days: null, from: null };
}

/**
 * The credit rule an input asks for, or undefined when it does not touch it. creditFrequency/creditDays win; the
 * older monthlyCredit field still works and means a monthly credit.
 */
function creditInputOf(input: { monthlyCredit?: string | null; creditFrequency?: LeaveCreditFrequency | null; creditDays?: string | null }): { frequency: LeaveCreditFrequency | null; days: string | null } | undefined {
  if (input.creditDays) return { frequency: input.creditFrequency ?? null, days: input.creditDays };
  if (input.monthlyCredit) return { frequency: 'monthly', days: input.monthlyCredit };
  // Days without a frequency are refused by checkCredit; a frequency without days, or any field cleared, is no credit.
  if (input.creditFrequency !== undefined || input.creditDays !== undefined || input.monthlyCredit !== undefined) return { frequency: null, days: null };
  return undefined;
}

function checkCredit(c: { frequency: LeaveCreditFrequency | null; days: string | null }) {
  const problem = creditProblem(c.frequency, c.days);
  if (problem) throw Errors.badRequest('invalid_credit', problem);
}

/** The stored columns of a credit rule, starting with the period it is saved in (never back-dated). */
function creditColumns(c: { frequency: LeaveCreditFrequency | null; days: string | null }, keepFrom: string | null = null) {
  const from = c.frequency && c.days ? keepFrom ?? creditPeriod(c.frequency, today()) : null;
  return {
    credit_frequency: c.days ? c.frequency : null, credit_days: c.days, credit_from: from,
    // Kept in step for screens and exports that still read the monthly credit.
    monthly_credit: c.frequency === 'monthly' ? c.days : null, monthly_credit_from: c.frequency === 'monthly' ? from : null,
  };
}

const approvalStateOf = (t: Doc): LeaveTypeApprovalState => ((t.approval_state as LeaveTypeApprovalState | undefined) ?? 'approved');

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const halfLabel = (h: unknown, end: boolean) => (h === 'full' || !h ? '' : end ? ' (first half)' : ' (second half)');
/** The rows of a leave application form saved on a request, for the approver's view. */
function applicationFormRows(f: Doc, days: string): { label: string; value: string }[] {
  const a = (f.applicant ?? {}) as Doc;
  return [
    { label: 'Employee code', value: a.employeeCode ?? '—' }, { label: 'Full name', value: a.name ?? '—' },
    { label: 'Designation', value: a.designation ?? '—' }, { label: 'Department', value: a.department ?? '—' },
    { label: 'Reporting manager', value: (f.reportingManager as Doc | null)?.name ?? '—' }, { label: 'HR manager', value: (f.hrManager as Doc | null)?.name ?? '—' },
    { label: 'Leave type', value: (f.leaveType as Doc | null)?.name ?? '—' }, { label: 'Number of days', value: days },
    { label: 'From', value: `${f.startDate}${halfLabel(f.startHalf, false)}` }, { label: 'To', value: `${f.endDate}${halfLabel(f.endHalf, true)}` },
    ...(f.contactDuringLeave ? [{ label: 'Contact during leave', value: String(f.contactDuringLeave) }] : []),
    ...(f.handoverTo ? [{ label: 'Work handed over to', value: String(f.handoverTo) }] : []),
    { label: 'Pre-approved request', value: String(f.requestRef ?? '') },
    { label: 'Reason', value: String(f.reason ?? '') },
  ];
}
const range = (a: string, b: string) => (a === b ? a : `${a} to ${b}`);
/** Hourly leave is counted as a share of a working day of this many hours. */
export const HOURS_PER_LEAVE_DAY = 8;

/**
 * Leave management (simplified 2026-11-23). One record for each leave type, request and manual quantity, used by the
 * Super Workspace, the HR Workspaces and the Employee Workspace through this one service:
 *  - the Super Workspace creates leave types and chooses where each appears: HR Workspace, Employee Workspace or both.
 *    An HR Workspace creates its own types only while the Super Workspace allows it (leavetypes:create, switched in
 *    Settings > Workspace Permissions), visible only to its own people and only where it has the Leave module;
 *  - a type appears in a workspace's Leave Management as soon as it is active and visible there: no allocation step;
 *  - nothing is calculated or credited automatically. An administrator assigns a quantity by hand (an 'adjustment'
 *    line in the ledger); without one, the person sees "Not Assigned" and can still apply;
 *  - an application goes to the HR Workspace (one step) through the shared approvals engine. Types made before the
 *    simplification keep the approval rules they had. Old ledger lines (accruals) stay as history and count for nothing.
 */
@Injectable()
export class LeaveService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationService,
    private readonly approvals: ApprovalsService,
    private readonly attendance: AttendanceService,
    private readonly discipline: DisciplineService,
    private readonly files: CommFilesService,
    private readonly storage: StorageService,
    private readonly customFields: CustomFieldsService,
  ) {}

  onModuleInit() {
    this.approvals.register('comp_off', {
      permission: 'leave:approve',
      configurePermission: 'leave:configure',
      defaultSteps: [{ type: 'manager' }],
      fallbackRole: 'hr_workspace',
      label: 'Comp-off request',
      link: () => '/leave?tab=comp-off',
      attributes: async (tx, id) => {
        const r = await tx.collection('comp_off_requests').findOne({ id });
        return this.attrsOf(await this.employee(tx, r!.employee_id));
      },
      details: async (tx, id) => {
        const r = await tx.collection('comp_off_requests').findOne({ id });
        return r ? { workDate: r.work_date, day: r.day_kind === 'holiday' ? `Holiday${r.holiday_name ? `: ${r.holiday_name as string}` : ''}` : 'Weekly off', days: String(Number(r.days)), worked: r.worked_minutes != null ? `${Math.floor((r.worked_minutes as number) / 60)} h ${(r.worked_minutes as number) % 60} min recorded` : 'No attendance recorded that day', reason: r.reason } : null;
      },
      onApproved: (tx, req) => this.closeCompOff(tx, req.resource_id, 'approve', req.comment ?? null, requestContext.get()?.actor?.kind === 'user' ? requestContext.tenantActor().membershipId : null),
      onRejected: (tx, req) => this.closeCompOff(tx, req.resource_id, 'reject', req.comment ?? null, requestContext.get()?.actor?.kind === 'user' ? requestContext.tenantActor().membershipId : null),
    });
    this.approvals.register('leave_request', {
      permission: 'leave:approve',
      rejectPermission: 'leave:reject',
      configurePermission: 'leave:configure',
      defaultSteps: [{ type: 'hr_workspace', hrWorkspaceId: null }],
      fallbackRole: 'hr_workspace',
      label: 'Leave request',
      link: (id) => `/leave/requests/${id}`,
      chainSetByModule: 'Leave approvals are set on each leave type: Leave management > Leave types > Approval.',
      attributes: async (tx, id) => {
        const r = await tx.collection('leave_requests').findOne({ id });
        return this.attrsOf(await this.employee(tx, r!.employee_id));
      },
      onApproved: (tx, req) => this.onApproved(tx, req),
      details: async (tx, id) => {
        const d = await this.discipline.leaveDetails(tx, id);
        const r = await tx.collection('leave_requests').findOne({ id });
        return {
          ...(d ? { sameDayLeave: d } : {}),
          ...(r ? { leaveReference: leaveRef(id), approvalRoute: r.approval_route ?? null, approvalRouteLabel: r.approval_route ? LEAVE_AUTHORITY_LABELS[r.approval_route as LeaveAuthority] : null } : {}),
          // The leave application form made from an approved request (Requests section), as the approver reads it.
          ...(r?.application_form ? { requestForm: applicationFormRows(r.application_form as Doc, String(r.days)) } : {}),
        };
      },
      documents: async (tx, id) => {
        const r = await tx.collection('leave_requests').findOne({ id });
        const ids = (r?.document_ids as string[] | undefined) ?? [];
        const names = await fieldById(tx, 'comm_files', ids);
        return ids.map((f) => ({ name: names.get(f) ?? 'Document', href: `/leave-documents/${id}/${f}` }));
      },
      onRejected: async (tx, req) => {
        await tx.collection('leave_requests').updateOne({ id: req.resource_id, status: 'pending' }, { $set: { status: 'rejected', decided_at: new Date() } });
        await this.discipline.onLeaveClosed(tx, req.resource_id, 'rejected');
        await this.audit.record(tx, { action: 'leave_request.rejected', resourceType: 'leave_request', resourceId: req.resource_id, metadata: { comment: req.comment ?? null } });
      },
      onProgress: async (tx, req) => {
        await this.audit.record(tx, { action: 'leave_request.partly_approved', resourceType: 'leave_request', resourceId: req.resource_id, metadata: { comment: req.comment ?? null } });
      },
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Who is acting
  // ---------------------------------------------------------------------------------------------------------

  private async actorName(tx: TenantTx): Promise<string | null> {
    const actor = requestContext.tenantActor();
    return (await membershipUserNames(tx, [actor.membershipId])).get(actor.membershipId) ?? null;
  }

  private levelOf(s: Subject): Level {
    return hasPermission(s, 'leave:configure').allowed ? 'super' : 'hr';
  }

  /**
   * Issue #140: whether the Super Workspace handed this Leave Management operation to the person's HR Workspace
   * (Settings > Workspace Permissions > Leave Management). The Super Workspace may always; so may HR people outside
   * any HR Workspace role (older company-wide roles), which these switches do not cover.
   */
  private async leaveSwitch(tx: TenantTx, s: Subject, key: LeaveHrSwitch): Promise<boolean> {
    if (this.levelOf(s) === 'super') return true;
    const groups = await hrGroupsOf(tx, s.membershipId);
    if (!groups.length) return true;
    return hrSwitchOn(tx, groups, LEAVE_HR_SWITCHES[key]);
  }

  private async requireLeaveSwitch(tx: TenantTx, s: Subject, key: LeaveHrSwitch, what: string) {
    if (!(await this.leaveSwitch(tx, s, key))) throw Errors.forbiddenCode('leave_switched_off', `The Super Workspace has not allowed your HR Workspace to ${what}. Ask it to switch this on in Settings > Workspace Permissions.`);
  }

  /** What the person may do in Leave Management, so the screens show the rest read-only (issue #140). */
  manageAccess(): Promise<LeaveManageAccess> {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const out = {} as LeaveManageAccess;
      for (const k of Object.keys(LEAVE_HR_SWITCHES) as LeaveHrSwitch[]) out[k] = await this.leaveSwitch(tx, s, k);
      out.quantities = out.quantities && hasPermission(s, 'leave:assign').allowed;
      // Deciding leave types: the Super Workspace, or HR with the switch (never for its own types; checked per type).
      out.typeApproval = this.levelOf(s) === 'super' || ((await hrGroupsOf(tx, s.membershipId)).length > 0 && out.typeApproval);
      return out;
    });
  }

  /** Where an HR person allocates and reviews from: HR Workspaces named in their access, or the company's HR team. */
  private hrReach(s: Subject): HrReach {
    const grants = s.grants.filter((g) => ['leave:allocate', 'leave:approve', 'leave:read', 'leave:assign', 'leavetypes:create'].includes(g.permission) && g.roleKey === 'hr_workspace');
    return {
      company: grants.some((g) => !g.constraints.hrWorkspaceIds?.length),
      hrWorkspaceIds: [...new Set(grants.flatMap((g) => g.constraints.hrWorkspaceIds ?? []))],
    };
  }

  private async employee(tx: TenantTx, id: string): Promise<EmployeeLite> {
    const e = await tx.collection('employees').findOne({ id });
    if (!e) throw Errors.notFound('Employee');
    const groups = await groupsByMembership(tx, [e.membership_id ?? null]);
    return lite(e, e.membership_id ? groups.get(e.membership_id) ?? [] : []);
  }

  private attrsOf(e: EmployeeLite): ResourceAttributes {
    return employeeAttrs({ id: e.id, membershipId: e.membership_id, legalEntityId: e.legal_entity_id, departmentId: e.department_id, locationId: e.location_id });
  }

  /** The caller's employee id, or a clear error when their login is not linked to an employee record. */
  private async myEmployeeId(tx: TenantTx): Promise<string> {
    const s = await this.authz.subject(tx);
    if (!s.employeeId) throw Errors.badRequest('no_employee_record', 'Your login is not linked to an employee record yet. Ask HR to link it.');
    return s.employeeId;
  }

  /** Ids of the employees whose records the caller may see for a permission (the scope of a list). */
  private async visibleEmployeeIds(tx: TenantTx, permission: string): Promise<string[]> {
    const scope = await this.authz.filter(permission, EMPLOYEE_FIELDS, tx);
    return (await tx.collection('employees').find(scope, { projection: { _id: 1 } })).map((e) => e.id as string);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Leave types
  // ---------------------------------------------------------------------------------------------------------

  private async typeViews(tx: TenantTx, types: Doc[], _book?: LeaveBook) {
    const hrNames = await fieldById(tx, 'hr_workspaces', types.map((t) => ownerHrWorkspace(t)));
    const used = new Set(await tx.collection('leave_requests').distinct<string>('leave_type_id', { leave_type_id: { $in: types.map((t) => t.id) } }));
    const s = await this.authz.subject(tx);
    const superLevel = this.levelOf(s) === 'super';
    const reach = this.hrReach(s);
    const mine = (t: Doc) => superLevel || (t.owner_level === 'hr' && (ownerHrWorkspace(t) ? reach.hrWorkspaceIds.includes(ownerHrWorkspace(t)!) || reach.company : reach.company));
    // Issue #140: an HR Workspace the Super Workspace allowed decides other HR Workspaces' types, never its own.
    const groups = superLevel || !types.some((t) => approvalStateOf(t) !== 'approved') ? [] : await hrGroupsOf(tx, s.membershipId);
    const hrDecides = groups.length > 0 && (await hrSwitchOn(tx, groups, LEAVE_HR_SWITCHES.typeApproval));
    const ownType = (t: Doc) => t.created_by_membership_id === s.membershipId || (t.owner_hr_workspace_id ? groups.includes(t.owner_hr_workspace_id as string) : groups.includes(CENTRAL_GROUP));
    return types.map((t) => {
      const cfg = configOf(t);
      const owner = ownerHrWorkspace(t);
      const visibility = ((t.visibility as LeaveVisibility | undefined) ?? 'both');
      return {
        id: t.id as string, code: t.code as string, name: t.name as string, description: (t.description as string | null) ?? null, category: (t.category as string | undefined) ?? 'general',
        paid: Boolean(t.paid), allowHalfDay: Boolean(t.allow_half_day), color: t.color as string, kind: (t.kind as string | undefined) ?? 'standard',
        eligibleGender: (t.eligible_gender as string | undefined) ?? 'any', countsCalendarDays: Boolean(t.counts_calendar_days),
        effectiveFrom: (t.effective_from as string | null) ?? null, hrAllocatable: t.hr_allocatable !== false,
        ...(() => {
          const c = creditRuleOf(t);
          return {
            monthlyCredit: c.frequency === 'monthly' ? c.days : null, monthlyCreditFrom: c.frequency === 'monthly' ? c.from : null,
            creditFrequency: c.frequency, creditDays: c.days, creditFrom: c.from, creditLabel: creditLabel(c.frequency, c.days),
          };
        })(),
        approvalState: approvalStateOf(t), approvalLabel: LEAVE_TYPE_APPROVAL_LABELS[approvalStateOf(t)], approvalComment: (t.approval_comment as string | null | undefined) ?? null,
        approvalDecidedBy: (t.approval_decided_by_name as string | null | undefined) ?? null, approvalDecidedAt: iso(t.approval_decided_at),
        /** The Super Workspace decides a type an HR Workspace created: approve it, or put it on hold. */
        canDecide: approvalStateOf(t) !== 'approved' && (superLevel || (hrDecides && !ownType(t))),
        active: !t.archived_at, archivedAt: t.archived_at ?? null, deactivatedReason: (t.deactivated_reason as string | null) ?? null,
        version: (t.version as number | undefined) ?? 1,
        eligibility: cfg.eligibility, policy: cfg.policy, approval: cfg.approval,
        createdBy: { name: (t.created_by_name as string | null) ?? null, level: (t.created_by_level as string | null) ?? null, at: iso(t.created_at) },
        updatedBy: { name: (t.updated_by_name as string | null) ?? null, level: (t.updated_by_level as string | null) ?? null, at: iso(t.updated_at) },
        visibility, visibilityLabel: LEAVE_VISIBILITY_LABELS[visibility],
        owner: { level: (t.owner_level as 'super' | 'hr' | undefined) ?? 'super', hrWorkspaceId: owner, hrWorkspaceName: owner ? hrNames.get(owner) ?? null : t.owner_level === 'hr' ? 'Company HR team' : null },
        /** Whether the caller may edit it, change its visibility and switch it off (the API checks again). */
        canManage: !isLopType(t) && mine(t) && (superLevel || hasPermission(s, 'leavetypes:edit').allowed || hasPermission(s, 'leavetypes:visibility').allowed || hasPermission(s, 'leavetypes:disable').allowed),
        used: used.has(t.id),
        /** The common unpaid leave (loss of pay) template: no quota, switched on by the HR manager or Console only. */
        systemKey: (t.system_key as string | null | undefined) ?? null, quotaFree: isLopType(t),
      };
    });
  }

  /**
   * Leave types the caller may see: the Super Workspace every one; an HR Workspace those made available to it or
   * allocated to its people; anyone else the types they hold.
   */
  listTypes(includeArchived = false) {
    return this.db.tenant(async (tx) => {
      const types = await this.listTypesIn(tx, includeArchived);
      return this.typeViews(tx, types);
    });
  }

  getType(id: string) {
    return this.db.tenant(async (tx) => {
      const t = await tx.collection('leave_types').findOne({ id });
      if (!t) throw Errors.notFound('Leave type');
      const visible = (await this.listTypesIn(tx, true)).some((x) => x.id === id);
      if (!visible) throw Errors.notFound('Leave type');
      const [view] = await this.typeViews(tx, [t]);
      return { ...view!, history: await this.historyRows(tx, { leaveTypeId: id, limit: 100 }) };
    });
  }

  /**
   * Leave types the caller may see: the Super Workspace every one; an HR Workspace every Super Workspace type (it
   * reviews their applications and assigns quantities) and its own, never another HR Workspace's; anyone else the
   * types visible to them.
   */
  private async listTypesIn(tx: TenantTx, includeArchived: boolean) {
    const s = await this.authz.subject(tx);
    const book = await loadBook(tx, { includeInactive: true });
    if (this.levelOf(s) === 'super') return book.types.filter((t) => includeArchived || !t.archived_at);
    const ids = new Set<string>();
    const reach = this.hrReach(s);
    if (reach.company || reach.hrWorkspaceIds.length) {
      for (const t of book.types) {
        const owner = ownerHrWorkspace(t);
        if (t.owner_level !== 'hr' || (owner ? reach.hrWorkspaceIds.includes(owner) || reach.company : reach.company)) ids.add(t.id);
      }
    }
    if (s.employeeId) for (const id of entitlementsOf(book, await this.employee(tx, s.employeeId), { includeInactive: true }).keys()) ids.add(id);
    return book.types.filter((t) => ids.has(t.id) && (includeArchived || !t.archived_at));
  }

  /**
   * The type an HR Workspace person may change: one their HR Workspace created. The Super Workspace may change any.
   * Anything else looks like a type that does not exist.
   */
  private async manageable(tx: TenantTx, id: string): Promise<{ t: Doc; level: Level }> {
    const t = await tx.collection('leave_types').findOne({ id });
    if (!t) throw Errors.notFound('Leave type');
    if (isLopType(t)) throw Errors.forbiddenCode('lop_template', `${t.name as string} is the common unpaid leave template: nobody changes it. The HR manager (HR Workspace) or SAMPLEDGE Console switches it on or off in Leave management.`);
    const s = await this.authz.subject(tx);
    const level = this.levelOf(s);
    if (level === 'super') return { t, level };
    const reach = this.hrReach(s);
    const owner = ownerHrWorkspace(t);
    const ours = t.owner_level === 'hr' && (owner ? reach.hrWorkspaceIds.includes(owner) || reach.company : reach.company);
    if (!ours) {
      await this.recordRefusal({ action: 'leave_type.change_denied', resourceType: 'leave_type', resourceId: id, metadata: { reason: t.owner_level === 'hr' ? 'other_hr_workspace' : 'super_workspace_type' } });
      if ((await this.listTypesIn(tx, true)).some((x) => x.id === id)) throw Errors.forbidden('Only the Super Workspace can change this leave type. Your HR Workspace can change the leave types it created.');
      throw Errors.notFound('Leave type');
    }
    return { t, level };
  }

  /** A refused attempt is recorded in a transaction of its own: the request's transaction rolls back. */
  private async recordRefusal(input: Parameters<AuditService['record']>[1]) {
    await this.db.tenant((t) => this.audit.record(t, input)).catch(() => undefined);
  }

  /**
   * Where an HR Workspace may make a type appear: HR Workspace, and Employee Workspace only while the Super Workspace
   * gives Employee Workspace the Leave module. An HR Workspace never goes beyond what it was given.
   */
  private async checkHrVisibility(tx: TenantTx, visibility: LeaveVisibility) {
    if (visibility === 'hr') return;
    const modules = await tx.collection('workspace_modules').findOne({});
    if (((modules?.employee_level_off ?? []) as string[]).includes('leave')) {
      throw Errors.forbidden('The Super Workspace has not given Leave Management to Employee Workspace, so your HR Workspace can only make this leave type visible to HR Workspace.');
    }
  }

  /** A code for a new type: the one given, else one made from the name, made unique with a number. */
  private async codeFor(tx: TenantTx, name: string, given?: string): Promise<string> {
    if (given) return given;
    const base = leaveCodeFrom(name).slice(0, 10);
    const taken = new Set((await tx.collection('leave_types').find({}, { projection: { code: 1 } })).map((t) => t.code as string));
    if (!taken.has(base)) return base;
    for (let i = 2; i < 100; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
    throw Errors.conflict('leave_type_exists', 'Choose a code for this leave type');
  }

  private snapshot(t: Doc) {
    return {
      code: t.code, name: t.name, description: t.description ?? null, category: t.category, paid: t.paid, allowHalfDay: t.allow_half_day, color: t.color, kind: t.kind,
      eligibleGender: t.eligible_gender, countsCalendarDays: t.counts_calendar_days, effectiveFrom: t.effective_from ?? null, hrAllocatable: t.hr_allocatable, monthlyCredit: t.monthly_credit ?? null,
      creditFrequency: t.credit_frequency ?? null, creditDays: t.credit_days ?? null, approvalState: approvalStateOf(t),
      eligibility: t.eligibility, policy: t.policy, approval: t.approval, active: !t.archived_at,
    };
  }

  private async checkRefs(tx: TenantTx, input: { eligibility?: LeaveTypeInput['eligibility']; approval?: LeaveTypeInput['approval'] }) {
    const e = input.eligibility;
    if (e) {
      for (const [ids, table, label] of [[e.departmentIds, 'departments', 'department'], [e.designationIds, 'designations', 'designation'], [e.locationIds, 'locations', 'location'], [e.legalEntityIds, 'legal_entities', 'legal entity'], [e.groupIds, 'comm_groups', 'employee group'], [e.employeeIds, 'employees', 'employee']] as const) {
        if (ids.length && (await tx.collection(table).count({ id: { $in: ids } })) !== ids.length) throw Errors.badRequest('unknown_reference', `A chosen ${label} does not exist`);
      }
    }
    const a = input.approval;
    if (a?.hrWorkspaceId && !(await tx.collection('hr_workspaces').exists({ id: a.hrWorkspaceId, status: 'active' }))) throw Errors.badRequest('unknown_hr_workspace', 'That HR Workspace does not exist or is not active');
    if (a?.superApproverMembershipId) {
      const role = await tx.collection('roles').findOne({ key: 'super_workspace', is_system: true });
      const ok = role && (await tx.collection('role_assignments').exists({ role_id: role.id, membership_id: a.superApproverMembershipId }));
      if (!ok) throw Errors.badRequest('not_super_workspace', 'The approver must be a Super Workspace administrator');
    }
    if (a && a.employeeChooses && a.routes.length < 2) throw Errors.badRequest('one_route', 'Let employees choose only when the type allows two or more approval routes');
  }

  private async insertType(tx: TenantTx, input: LeaveTypeInput, by: { level: 'super' | 'hr' | 'system'; membershipId: string | null; name: string | null; hrWorkspaceId?: string | null }, note?: string) {
    const credit = creditInputOf(input) ?? { frequency: null, days: null };
    checkCredit(credit);
    const row = await tx.collection('leave_types').insert({
      code: input.code, visibility: input.visibility, owner_level: by.level === 'hr' ? 'hr' : 'super', owner_hr_workspace_id: by.level === 'hr' ? by.hrWorkspaceId ?? null : null, name: input.name, description: input.description ?? null, category: input.category, paid: input.paid, allow_half_day: input.allowHalfDay,
      color: input.color, kind: input.kind, eligible_gender: input.eligibleGender, counts_calendar_days: input.countsCalendarDays, effective_from: input.effectiveFrom,
      hr_allocatable: input.hrAllocatable, ...creditColumns(credit),
      // 3 December 2026 (item 9): a type an HR Workspace creates waits for the Super Workspace to approve it.
      approval_state: by.level === 'hr' ? 'pending' : 'approved',
      eligibility: input.eligibility, policy: input.policy, approval: input.approval, version: 1,
      ...(input.active ? {} : { archived_at: new Date(), deactivated_reason: 'Created inactive' }),
      created_by_level: by.level, created_by_membership_id: by.membershipId, created_by_name: by.name,
      updated_by_level: by.level, updated_by_membership_id: by.membershipId, updated_by_name: by.name,
    }).catch(conflictOn('23505', 'leave_type_exists', `A leave type with the code ${input.code} already exists`));
    await tx.collection('leave_type_versions').insert({
      leave_type_id: row.id, version: 1, action: 'created', by_level: by.level, by_membership_id: by.membershipId, by_name: by.name, changes: {}, snapshot: this.snapshot(row), note: note ?? null,
    });
    await this.audit.record(tx, { action: 'leave_type.created', resourceType: 'leave_type', resourceId: row.id, changes: input, metadata: { level: by.level, byName: by.name, visibility: input.visibility, hrWorkspaceId: by.hrWorkspaceId ?? null } });
    return row;
  }

  /**
   * Create New Leave Type. The simple form (name, description, optional code, visibility, status) for the Super
   * Workspace and, when allowed, an HR Workspace; the full settings for the Super Workspace only. The type appears in
   * the workspaces it is visible to at once.
   */
  createType(input: LeaveTypeInput | (LeaveTypeSimpleInput & { hrWorkspaceId?: string | null })) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const level = this.levelOf(s);
      const simple = 'status' in input || !('policy' in input || 'approval' in input || 'eligibility' in input);
      if (!simple && level !== 'super') throw Errors.forbidden('Only the Super Workspace sets leave policies');
      const full: LeaveTypeInput = simple
        ? leaveTypeInput.parse({
          code: await this.codeFor(tx, input.name, (input as LeaveTypeSimpleInput).code || undefined), name: input.name, description: input.description,
          visibility: input.visibility, active: 'status' in input ? input.status !== 'inactive' : (input as LeaveTypeInput).active ?? true,
          paid: input.paid ?? true, monthlyCredit: input.monthlyCredit ?? null, category: input.paid === false ? 'unpaid' : 'general',
          creditFrequency: (input as LeaveTypeSimpleInput).creditFrequency ?? null, creditDays: (input as LeaveTypeSimpleInput).creditDays ?? null,
        })
        : (input as LeaveTypeInput);
      let hrWorkspaceId: string | null = null;
      if (level !== 'super') {
        // An HR Workspace: its own type, for the HR Workspace it acts for, visible only where it was given Leave.
        const reach = this.hrReach(s);
        const wanted = (input as { hrWorkspaceId?: string | null }).hrWorkspaceId;
        if (wanted !== undefined && wanted !== null && !reach.hrWorkspaceIds.includes(wanted)) throw Errors.forbidden('You do not run that HR Workspace');
        hrWorkspaceId = wanted ?? (reach.company ? null : reach.hrWorkspaceIds[0] ?? null);
        if (!reach.company && !hrWorkspaceId) throw Errors.forbidden('Your access is not linked to an HR Workspace');
        if (!reach.company && reach.hrWorkspaceIds.length > 1 && wanted === undefined) throw Errors.badRequest('choose_hr_workspace', 'Choose which of your HR Workspaces this leave type is for');
        await this.checkHrVisibility(tx, full.visibility);
      } else await this.checkRefs(tx, full);
      if (level !== 'super' && full.creditDays) await this.requireLeaveSwitch(tx, s, 'credit', 'set automatic leave credits');
      const row = await this.insertType(tx, full, { level: level === 'super' ? 'super' : 'hr', membershipId: actor.membershipId, name: await this.actorName(tx), hrWorkspaceId });
      if (level !== 'super') await this.askSuperToApprove(tx, row, 'created');
      const [view] = await this.typeViews(tx, [row]);
      return view!;
    });
  }

  /** Where a type appears: HR Workspace, Employee Workspace or both. Applications already made stay as they are. */
  setVisibility(id: string, visibility: LeaveVisibility) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const { t, level } = await this.manageable(tx, id);
      if (level !== 'super') await this.checkHrVisibility(tx, visibility);
      const before = (t.visibility as LeaveVisibility | undefined) ?? 'both';
      if (before === visibility) return (await this.typeViews(tx, [t]))[0]!;
      const version = ((t.version as number | undefined) ?? 1) + 1;
      const name = await this.actorName(tx);
      await tx.collection('leave_types').updateOne({ id }, { $set: { visibility, version, updated_by_level: level, updated_by_membership_id: actor.membershipId, updated_by_name: name } });
      const saved = (await tx.collection('leave_types').findOne({ id }))!;
      const changes = { visibility: { from: before, to: visibility } };
      await tx.collection('leave_type_versions').insert({ leave_type_id: id, version, action: 'updated', by_level: level, by_membership_id: actor.membershipId, by_name: name, changes, snapshot: this.snapshot(saved), note: `Visible to: ${LEAVE_VISIBILITY_LABELS[visibility]}` });
      await this.audit.record(tx, { action: 'leave_type.visibility_changed', resourceType: 'leave_type', resourceId: id, changes, metadata: { level, byName: name } });
      return (await this.typeViews(tx, [saved]))[0]!;
    });
  }

  /**
   * Changes a type. The change applies to applications made from now on: requests keep the version they were made
   * under and approved leave is never changed. Refused when made on an older version than the saved one.
   */
  updateType(id: string, input: LeaveTypeUpdate) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const { t, level } = await this.manageable(tx, id);
      if (level !== 'super') {
        // An HR Workspace changes the name, description and code of its own types; visibility with its own permission.
        const extra = Object.keys(input).filter((k) => !['name', 'description', 'code', 'visibility', 'paid', 'monthlyCredit', 'creditFrequency', 'creditDays', 'version', 'note'].includes(k));
        if (extra.length) throw Errors.forbidden('Only the Super Workspace sets leave policies');
        if (input.visibility !== undefined) {
          await this.authz.require('leavetypes:visibility', undefined, tx);
          await this.checkHrVisibility(tx, input.visibility);
        }
      }
      await tx.collection('leave_types').lock({ id });
      const version = (t.version as number | undefined) ?? 1;
      if (input.version !== undefined && input.version !== version) throw Errors.conflict('stale_version', 'Someone changed this leave type meanwhile. Reload it and make your change again.');
      await this.checkRefs(tx, { eligibility: input.eligibility, approval: input.approval });
      const set: Doc = {};
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [k, col] of Object.entries(TYPE_FIELDS)) {
        const v = (input as Record<string, unknown>)[k];
        if (v === undefined) continue;
        const before = t[col] ?? null;
        if (JSON.stringify(before) === JSON.stringify(v)) continue;
        set[col] = v;
        changes[k] = { from: before, to: v };
      }
      // Credits (every month, quarter or year) start with the period they are switched on in (never back-dated).
      const credit = creditInputOf(input);
      if (credit) {
        checkCredit(credit);
        const before = creditRuleOf(t);
        if (before.frequency !== credit.frequency || Number(before.days ?? 0) !== Number(credit.days ?? 0)) {
          if (level !== 'super') await this.requireLeaveSwitch(tx, await this.authz.subject(tx), 'credit', 'set automatic leave credits');
          Object.assign(set, creditColumns(credit, before.frequency === credit.frequency ? before.from : null));
          changes.credit = { from: creditLabel(before.frequency, before.days), to: creditLabel(credit.frequency, credit.days) };
        }
      }
      // An HR Workspace changing a type the Super Workspace put on hold sends it back for approval.
      const resubmit = level !== 'super' && approvalStateOf(t) === 'held' && Object.keys(set).length > 0;
      if (resubmit) set.approval_state = 'pending';
      if (!Object.keys(set).length) {
        const [view] = await this.typeViews(tx, [t]);
        return view!;
      }
      const name = await this.actorName(tx);
      await tx.collection('leave_types').updateOne({ id }, { $set: { ...set, version: version + 1, updated_by_level: level, updated_by_membership_id: actor.membershipId, updated_by_name: name } })
        .catch(conflictOn('23505', 'leave_type_exists', 'A leave type with this code already exists'));
      const saved = (await tx.collection('leave_types').findOne({ id }))!;
      await tx.collection('leave_type_versions').insert({
        leave_type_id: id, version: version + 1, action: 'updated', by_level: level, by_membership_id: actor.membershipId, by_name: name, changes, snapshot: this.snapshot(saved), note: input.note ?? null,
      });
      await this.audit.record(tx, { action: 'leave_type.updated', resourceType: 'leave_type', resourceId: id, changes, metadata: { version: version + 1, byName: name, level } });
      if (resubmit) await this.askSuperToApprove(tx, saved, 'resubmitted');
      const [view] = await this.typeViews(tx, [saved]);
      return view!;
    });
  }

  /** Deactivates (no new applications or allocations; history stays) or activates a type again. */
  setTypeStatus(id: string, active: boolean, reason: string) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const { t, level } = await this.manageable(tx, id);
      if (!!t.archived_at === !active) throw Errors.conflict('no_change', active ? 'This leave type is already active' : 'This leave type is already inactive');
      const version = ((t.version as number | undefined) ?? 1) + 1;
      const name = await this.actorName(tx);
      await tx.collection('leave_types').updateOne({ id }, { $set: {
        archived_at: active ? null : new Date(), deactivated_reason: active ? null : reason, version, updated_by_level: level, updated_by_membership_id: actor.membershipId, updated_by_name: name,
      } });
      const saved = (await tx.collection('leave_types').findOne({ id }))!;
      await tx.collection('leave_type_versions').insert({
        leave_type_id: id, version, action: active ? 'activated' : 'deactivated', by_level: level, by_membership_id: actor.membershipId, by_name: name,
        changes: { active: { from: !active, to: active } }, snapshot: this.snapshot(saved), note: reason,
      });
      await this.audit.record(tx, { action: active ? 'leave_type.activated' : 'leave_type.deactivated', resourceType: 'leave_type', resourceId: id, metadata: { reason, byName: name } });
      const [view] = await this.typeViews(tx, [saved]);
      return view!;
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Super Workspace approval of leave types made by an HR Workspace (3 December 2026, item 9)
  // ---------------------------------------------------------------------------------------------------------

  /** Super Workspace administrators (membership ids), who decide leave types an HR Workspace made. */
  private async superMembers(tx: TenantTx): Promise<string[]> {
    const role = await tx.collection('roles').findOne({ key: 'super_workspace', is_system: true }, { projection: { id: 1 } });
    if (!role) return [];
    const ids = await tx.collection('role_assignments').distinct<string>('membership_id', { role_id: role.id });
    return ids.length ? tx.collection('memberships').distinct<string>('id', { id: { $in: ids }, status: 'active' }) : [];
  }

  private async askSuperToApprove(tx: TenantTx, t: Doc, why: 'created' | 'resubmitted') {
    const hr = ownerHrWorkspace(t);
    const hrName = hr ? (await tx.collection('hr_workspaces').findOne({ id: hr }, { projection: { name: 1 } }))?.name as string | undefined : undefined;
    await this.notifications.notify(tx, {
      membershipIds: await this.superMembers(tx), kind: 'leave.type_approval',
      title: `${why === 'created' ? 'New' : 'Changed'} leave type waiting for your approval: ${t.name as string}`,
      body: `${hrName ? `HR Workspace ${hrName}` : 'The company HR team'} ${why === 'created' ? 'created' : 'changed'} ${t.name as string} (${t.code as string}). Nobody can apply for it or be given days of it until you approve it.`,
      link: '/leave/manage?tab=types',
    });
  }

  /**
   * The Super Workspace approves a leave type an HR Workspace created (it can be used from now on), or puts it on
   * hold with a reason (it stays unusable; HR sees why and can change it, which sends it back for approval).
   */
  decideType(id: string, input: LeaveTypeDecisionInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const superLevel = this.levelOf(s) === 'super';
      const groups = superLevel ? [] : await hrGroupsOf(tx, s.membershipId);
      // Issue #140: an HR Workspace may decide when the Super Workspace handed it the switch, never for its own types.
      if (!superLevel && (!groups.length || !(await hrSwitchOn(tx, groups, LEAVE_HR_SWITCHES.typeApproval)))) throw Errors.forbidden('Only the Super Workspace approves leave types');
      await tx.collection('leave_types').lock({ id });
      const t = await tx.collection('leave_types').findOne({ id });
      if (!t) throw Errors.notFound('Leave type');
      if (!superLevel) {
        const own = t.created_by_membership_id === s.membershipId || (t.owner_hr_workspace_id ? groups.includes(t.owner_hr_workspace_id as string) : groups.includes(CENTRAL_GROUP));
        if (own) throw Errors.forbiddenCode('own_leave_type', 'A leave type your own HR Workspace created is approved by the Super Workspace.');
      }
      const decidedLevel = superLevel ? 'super' : 'hr';
      const state = approvalStateOf(t);
      if (state === 'approved') throw Errors.conflict('already_approved', `${t.name as string} is already approved`);
      if (input.decision === 'hold' && state === 'held') throw Errors.conflict('already_held', `${t.name as string} is already on hold`);
      const name = await this.actorName(tx);
      const version = ((t.version as number | undefined) ?? 1) + 1;
      const to: LeaveTypeApprovalState = input.decision === 'approve' ? 'approved' : 'held';
      await tx.collection('leave_types').updateOne({ id }, { $set: {
        approval_state: to, approval_comment: input.comment || null, approval_decided_by_name: name, approval_decided_at: new Date(), version,
        updated_by_level: decidedLevel, updated_by_membership_id: actor.membershipId, updated_by_name: name,
      } });
      const saved = (await tx.collection('leave_types').findOne({ id }))!;
      await tx.collection('leave_type_versions').insert({
        leave_type_id: id, version, action: 'updated', by_level: decidedLevel, by_membership_id: actor.membershipId, by_name: name,
        changes: { approval: { from: state, to } }, snapshot: this.snapshot(saved),
        note: to === 'approved' ? `Approved by the ${superLevel ? 'Super Workspace' : 'HR Workspace'}${input.comment ? `: ${input.comment}` : ''}` : `Put on hold: ${input.comment}`,
      });
      await this.audit.record(tx, { action: to === 'approved' ? 'leave_type.approved' : 'leave_type.held', resourceType: 'leave_type', resourceId: id, changes: { approval: { from: state, to } }, metadata: { comment: input.comment || null, byName: name } });
      if (t.created_by_membership_id) {
        await this.notifications.notify(tx, {
          membershipIds: [t.created_by_membership_id], kind: 'leave.type_decided',
          title: to === 'approved' ? `${t.name as string} was approved: people can use it now` : `${t.name as string} is on hold`,
          body: to === 'approved' ? (input.comment || `The ${superLevel ? 'Super Workspace' : 'HR Workspace'} approved your leave type.`) : `The ${superLevel ? 'Super Workspace' : 'HR Workspace'} put it on hold: ${input.comment}. Change it to send it for approval again.`,
          link: '/leave/manage?tab=types',
        });
      }
      return (await this.typeViews(tx, [saved]))[0]!;
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Unpaid leave (loss of pay): the common leave template (29 December 2026, Kunal)
  // ---------------------------------------------------------------------------------------------------------

  /**
   * The company's unpaid leave type, made the first time someone switches it on. It is unpaid, needs no quota, is
   * visible to HR Workspace and Employee Workspace, and reaches only the people it is switched on for.
   */
  private async ensureLopType(tx: TenantTx, by: { level: 'hr' | 'console'; membershipId: string | null; name: string | null }): Promise<Doc> {
    const found = await tx.collection('leave_types').findOne({ system_key: LOP_TEMPLATE.systemKey });
    if (found) return found;
    const code = (await tx.collection('leave_types').exists({ code: LOP_TEMPLATE.code })) ? await this.codeFor(tx, 'LOP Unpaid') : LOP_TEMPLATE.code;
    const level = by.level === 'hr' ? 'hr' : 'system';
    const row = await tx.collection('leave_types').insert({
      code, name: LOP_TEMPLATE.name, description: LOP_TEMPLATE.description, color: LOP_TEMPLATE.color, visibility: 'both', owner_level: 'super', owner_hr_workspace_id: null,
      category: 'unpaid', paid: false, allow_half_day: true, kind: 'standard', eligible_gender: 'any', counts_calendar_days: false, effective_from: null, hr_allocatable: true,
      approval_state: 'approved', eligibility: leaveEligibility.parse({}), policy: leaveTypePolicy.parse({ availableDuringProbation: true }), approval: leaveApprovalRules.parse({}), version: 1,
      system_key: LOP_TEMPLATE.systemKey, lop_enabled_all: false, lop_hr_workspace_ids: [],
      created_by_level: level, created_by_membership_id: by.membershipId, created_by_name: by.name,
      updated_by_level: level, updated_by_membership_id: by.membershipId, updated_by_name: by.name,
    });
    await tx.collection('leave_type_versions').insert({
      leave_type_id: row.id, version: 1, action: 'created', by_level: level, by_membership_id: by.membershipId, by_name: by.name, changes: {}, snapshot: this.snapshot(row),
      note: 'Common unpaid leave (loss of pay) template',
    });
    await this.audit.record(tx, { tenantId: tx.tenantId, action: 'leave_type.created', resourceType: 'leave_type', resourceId: row.id, metadata: { level, byName: by.name, systemKey: LOP_TEMPLATE.systemKey } });
    return row;
  }

  /** What the caller may switch: the Super Workspace nothing (it sees the template), an HR manager their reach. */
  private lopReach(s: Subject): { all: boolean; hrWorkspaceIds: string[] | 'any'; canSwitch: boolean } {
    if (this.levelOf(s) === 'super') return { all: false, hrWorkspaceIds: [], canSwitch: false };
    const reach = this.hrReach(s);
    if (reach.company) return { all: true, hrWorkspaceIds: 'any', canSwitch: true };
    return { all: false, hrWorkspaceIds: reach.hrWorkspaceIds, canSwitch: reach.hrWorkspaceIds.length > 0 };
  }

  private async lopView(tx: TenantTx, t: Doc | null | undefined, may: { all: boolean; hrWorkspaceIds: string[] | 'any'; canSwitch: boolean }, onlyHr?: string[]): Promise<LopTemplateView> {
    const on = new Set(((t?.lop_hr_workspace_ids as string[] | null | undefined) ?? []));
    const hrFilter: Doc = { status: 'active', ...(onlyHr ? { id: { $in: onlyHr } } : {}) };
    const hrs = await tx.collection('hr_workspaces').find(hrFilter, { projection: { id: 1, name: 1 }, sort: { name: 1 } });
    const year = yearOf(today());
    const reqs = t ? await tx.collection('leave_requests').find({ leave_type_id: t.id, status: { $in: ['pending', 'approved'] }, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { days: 1, status: 1 } }) : [];
    return {
      leaveTypeId: (t?.id as string | undefined) ?? null, code: (t?.code as string | undefined) ?? LOP_TEMPLATE.code, name: (t?.name as string | undefined) ?? LOP_TEMPLATE.name,
      description: (t?.description as string | undefined) ?? LOP_TEMPLATE.description,
      enabledForAll: t?.lop_enabled_all === true,
      hrWorkspaces: hrs.map((h) => ({ id: h.id as string, name: h.name as string, enabled: on.has(h.id as string), canSwitch: may.hrWorkspaceIds === 'any' || may.hrWorkspaceIds.includes(h.id as string) })),
      canSwitchAll: may.all, canSwitch: may.canSwitch,
      approvedDays: fromH(sumBy(reqs.filter((r) => r.status === 'approved'), (r) => r.days)), pendingDays: fromH(sumBy(reqs.filter((r) => r.status === 'pending'), (r) => r.days)),
      changedBy: { name: (t?.lop_changed_by_name as string | null | undefined) ?? null, level: (t?.lop_changed_by_level as string | null | undefined) ?? null, at: iso(t?.lop_changed_at) },
    };
  }

  /** The unpaid leave template in Leave Management: the Super Workspace and HR managers see it. */
  lopTemplate(): Promise<LopTemplateView> {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const may = this.lopReach(s);
      const reach = this.hrReach(s);
      if (this.levelOf(s) !== 'super' && !reach.company && !reach.hrWorkspaceIds.length) throw Errors.forbidden('The unpaid leave template is for the HR manager and the Super Workspace');
      const t = await tx.collection('leave_types').findOne({ system_key: LOP_TEMPLATE.systemKey });
      return this.lopView(tx, t, may, may.hrWorkspaceIds === 'any' || this.levelOf(s) === 'super' ? undefined : may.hrWorkspaceIds);
    });
  }

  /**
   * Switches the unpaid leave template on or off: for the whole company (an HR manager of the whole company), or for
   * one HR Workspace's people (its HR manager). The Super Workspace cannot: Kunal, 29 December 2026.
   */
  setLopTemplate(input: LopTemplateSwitchInput): Promise<LopTemplateView> {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const may = this.lopReach(s);
      if (!may.canSwitch) {
        throw Errors.forbiddenCode('lop_hr_only', this.levelOf(s) === 'super'
          ? 'Unpaid leave (loss of pay) is switched on by the HR manager in HR Workspace, or by SAMPLEDGE Console.'
          : 'Your access is not linked to an HR Workspace, so you cannot switch unpaid leave on.');
      }
      let hrWorkspaceId = input.hrWorkspaceId ?? null;
      if (!hrWorkspaceId && !may.all) {
        const ids = may.hrWorkspaceIds as string[];
        if (ids.length > 1) throw Errors.badRequest('choose_hr_workspace', 'Choose which of your HR Workspaces to switch unpaid leave for');
        hrWorkspaceId = ids[0]!;
      }
      if (hrWorkspaceId && may.hrWorkspaceIds !== 'any' && !may.hrWorkspaceIds.includes(hrWorkspaceId)) throw Errors.forbidden('You do not run that HR Workspace');
      const name = await this.actorName(tx);
      const t = await this.switchLop(tx, { level: 'hr', membershipId: actor.membershipId, name }, input.enabled, hrWorkspaceId);
      return this.lopView(tx, t, may, may.hrWorkspaceIds === 'any' ? undefined : may.hrWorkspaceIds);
    });
  }

  /** SAMPLEDGE Console: the template of one company, and switching it (whole company or one HR Workspace). */
  async lopTemplateForTenant(tenantId: string): Promise<LopTemplateView> {
    await this.requireTenantExists(tenantId);
    return this.db.tenant(async (tx) => this.lopView(tx, await tx.collection('leave_types').findOne({ system_key: LOP_TEMPLATE.systemKey }), { all: true, hrWorkspaceIds: 'any', canSwitch: true }), { tenantId });
  }

  async setLopTemplateForTenant(tenantId: string, input: LopTemplateSwitchInput): Promise<LopTemplateView> {
    await this.requireTenantExists(tenantId);
    const label = requestContext.get()?.actor?.label ?? 'SAMPLEDGE Console';
    const view = await this.db.tenant(async (tx) => {
      const t = await this.switchLop(tx, { level: 'console', membershipId: null, name: label }, input.enabled, input.hrWorkspaceId ?? null);
      return this.lopView(tx, t, { all: true, hrWorkspaceIds: 'any', canSwitch: true });
    }, { tenantId });
    await this.db.platform((tx) => this.audit.record(tx, { tenantId: null, action: 'platform.leave_lop_switched', resourceType: 'tenant', resourceId: tenantId, changes: { enabled: input.enabled, hrWorkspaceId: input.hrWorkspaceId ?? null } }));
    return view;
  }

  private async requireTenantExists(tenantId: string) {
    const ok = await this.db.platform((tx) => tx.collection('tenants').exists({ id: tenantId }));
    if (!ok) throw Errors.notFound('Workspace');
  }

  private async switchLop(tx: TenantTx, by: { level: 'hr' | 'console'; membershipId: string | null; name: string | null }, enabled: boolean, hrWorkspaceId: string | null): Promise<Doc> {
    if (hrWorkspaceId && !(await tx.collection('hr_workspaces').exists({ id: hrWorkspaceId, status: 'active' }))) throw Errors.badRequest('unknown_hr_workspace', 'That HR Workspace does not exist or is not active');
    const t = await this.ensureLopType(tx, by);
    await tx.collection('leave_types').lock({ id: t.id });
    const cur = (await tx.collection('leave_types').findOne({ id: t.id }))!;
    const all = cur.lop_enabled_all === true;
    const ids = new Set(((cur.lop_hr_workspace_ids as string[] | null | undefined) ?? []));
    const before = { all, hrWorkspaceIds: [...ids].sort() };
    if (hrWorkspaceId) enabled ? ids.add(hrWorkspaceId) : ids.delete(hrWorkspaceId);
    const after = { all: hrWorkspaceId ? all : enabled, hrWorkspaceIds: [...ids].sort() };
    if (JSON.stringify(before) === JSON.stringify(after) && !cur.archived_at) return cur;
    const level = by.level === 'hr' ? 'hr' : 'system';
    const version = ((cur.version as number | undefined) ?? 1) + 1;
    await tx.collection('leave_types').updateOne({ id: t.id }, { $set: {
      lop_enabled_all: after.all, lop_hr_workspace_ids: after.hrWorkspaceIds, archived_at: null, deactivated_reason: null,
      lop_changed_by_name: by.name, lop_changed_by_level: by.level, lop_changed_at: new Date(),
      version, updated_by_level: level, updated_by_membership_id: by.membershipId, updated_by_name: by.name,
    } });
    const saved = (await tx.collection('leave_types').findOne({ id: t.id }))!;
    const hrName = hrWorkspaceId ? ((await tx.collection('hr_workspaces').findOne({ id: hrWorkspaceId }, { projection: { name: 1 } }))?.name as string | undefined) ?? 'an HR Workspace' : null;
    const where = hrName ? `the people of HR Workspace ${hrName}` : 'the whole company';
    const note = `Unpaid leave (loss of pay) switched ${enabled ? 'on' : 'off'} for ${where} by ${by.level === 'console' ? 'SAMPLEDGE Console' : 'the HR manager'}`;
    await tx.collection('leave_type_versions').insert({ leave_type_id: t.id, version, action: 'updated', by_level: level, by_membership_id: by.membershipId, by_name: by.name, changes: { lop: { from: before, to: after } }, snapshot: this.snapshot(saved), note });
    await this.audit.record(tx, { tenantId: tx.tenantId, action: 'leave_type.lop_switched', resourceType: 'leave_type', resourceId: t.id as string, changes: { lop: { from: before, to: after } }, metadata: { level: by.level, byName: by.name, enabled, hrWorkspaceId } });
    // Tell the people it now reaches (or no longer reaches) that they can apply for it.
    const filter: Doc = { status: { $ne: 'exited' }, membership_id: { $ne: null }, ...(hrWorkspaceId ? { hr_workspace_id: hrWorkspaceId } : {}) };
    const people = (await tx.collection('employees').find(filter, { projection: { membership_id: 1, hr_workspace_id: 1 } }))
      .filter((p) => lopReaches(saved, p as never) === enabled && lopReaches(cur, p as never) !== enabled);
    if (people.length) {
      await this.notifications.notify(tx, {
        membershipIds: people.map((p) => p.membership_id as string), kind: 'leave.lop_switched',
        title: enabled ? `You can now apply for ${saved.name as string}` : `${saved.name as string} is no longer available`,
        body: enabled ? 'No leave quota is needed. Every day of it is unpaid and is deducted from your salary as loss of pay.' : 'Applications already made stay as they are.',
        link: '/leave',
      });
    }
    return saved;
  }

  /** Removes a type that was never used or allocated. A type with any history can only be deactivated. */
  deleteType(id: string) {
    return this.db.tenant(async (tx) => {
      const t = await tx.collection('leave_types').findOne({ id });
      if (!t) throw Errors.notFound('Leave type');
      if (isLopType(t)) throw Errors.forbiddenCode('lop_template', `${t.name as string} is the common unpaid leave template: switch it off instead of deleting it.`);
      const inUse = (await tx.collection('leave_requests').exists({ leave_type_id: id })) || (await tx.collection('leave_ledger').exists({ leave_type_id: id }))
        || (await tx.collection('leave_allocations').exists({ leave_type_id: id }));
      if (inUse) throw Errors.conflict('leave_type_in_use', `${t.name} has allocations, balances or applications. Deactivate it instead: its history stays.`);
      await this.audit.record(tx, { action: 'leave_type.deleted', resourceType: 'leave_type', resourceId: id, metadata: { code: t.code, name: t.name, byName: await this.actorName(tx) } });
      await tx.collection('leave_types').deleteOne({ id });
    });
  }

  private async historyRows(tx: TenantTx, q: z.infer<typeof leaveHistoryQuery>) {
    const s = await this.authz.subject(tx);
    const visible = new Set((await this.listTypesIn(tx, true)).map((t) => t.id as string));
    const filter: Doc = q.leaveTypeId ? { leave_type_id: q.leaveTypeId } : {};
    const versions = (await tx.collection('leave_type_versions').find(filter, { sort: { created_at: -1 }, limit: q.limit })).filter((v) => visible.has(v.leave_type_id));
    const allocFilter: Doc = q.leaveTypeId ? { leave_type_id: q.leaveTypeId } : {};
    let allocs = (await tx.collection('leave_allocations').find(allocFilter, { sort: { created_at: -1 }, limit: q.limit })).filter((a) => visible.has(a.leave_type_id));
    if (!hasPermission(s, 'leave:configure').allowed) {
      const reach = this.hrReach(s);
      allocs = allocs.filter((a) => (a.hr_workspace_id ? reach.hrWorkspaceIds.includes(a.hr_workspace_id) : reach.company));
    }
    const names = await fieldById(tx, 'leave_types', [...versions, ...allocs].map((v) => v.leave_type_id));
    const hrNames = await fieldById(tx, 'hr_workspaces', allocs.map((a) => a.hr_workspace_id));
    const rows = [
      ...versions.map((v) => ({
        id: v.id as string, at: iso(v.created_at)!, kind: `type_${v.action as string}`, leaveTypeId: v.leave_type_id as string, leaveTypeName: names.get(v.leave_type_id) ?? null,
        version: v.version as number, byName: (v.by_name as string | null) ?? null, byLevel: v.by_level as string, changes: Object.keys(v.changes ?? {}), note: (v.note as string | null) ?? null,
      })),
      ...allocs.flatMap((a) => {
        const base = { leaveTypeId: a.leave_type_id as string, leaveTypeName: names.get(a.leave_type_id) ?? null, version: null, changes: [] as string[] };
        const to = a.target === 'hr_workspace' ? (a.hr_workspace_id ? hrNames.get(a.hr_workspace_id) ?? 'an HR Workspace' : 'the company HR team') : 'employees';
        const out = [{ ...base, id: `${a.id}:c`, at: iso(a.created_at)!, kind: a.target === 'hr_workspace' ? 'made_available' : 'allocated', byName: (a.by_name as string | null) ?? null, byLevel: a.by_level as string, note: `To ${to}${a.note ? `: ${a.note}` : ''}` }];
        if (a.revoked_at) out.push({ ...base, id: `${a.id}:r`, at: iso(a.revoked_at)!, kind: 'allocation_revoked', byName: (a.revoked_by_name as string | null) ?? null, byLevel: '', note: `From ${to}: ${a.revoked_reason ?? ''}` });
        return out;
      }),
    ];
    return rows.sort((a, b) => cmp(b.at, a.at)).slice(0, q.limit);
  }

  /** Leave type history: creation, every change, deactivation and every allocation, newest first. */
  history(q: z.infer<typeof leaveHistoryQuery>) {
    return this.db.tenant((tx) => this.historyRows(tx, q));
  }

  /**
   * Everything the leave management screens choose from, within the caller's scope: departments, designations,
   * locations, legal entities, employee groups, HR Workspaces, the Super Workspace administrators and the people.
   */
  options() {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const level = this.levelOf(s);
      const reach = this.hrReach(s);
      const named = (rows: Doc[]) => rows.map((r) => ({ id: r.id as string, name: r.name as string }));
      const people = await loadPeople(tx, { $and: [await this.authz.filter('leave:allocate', EMPLOYEE_FIELDS, tx), { status: { $ne: 'exited' } }] }, { sort: { first_name: 1, last_name: 1 }, limit: 5000 });
      const role = await tx.collection('roles').findOne({ key: 'super_workspace', is_system: true });
      const supers = role ? [...new Set((await tx.collection('role_assignments').find({ role_id: role.id })).map((a) => a.membership_id as string))] : [];
      const superNames = await membershipUserNames(tx, supers);
      const active = await tx.collection('memberships').find({ id: { $in: supers }, status: 'active' }, { projection: { _id: 1 } });
      return {
        level,
        departments: named(await tx.collection('departments').find({}, { sort: { name: 1 }, projection: { name: 1 } })),
        designations: named(await tx.collection('designations').find({}, { sort: { name: 1 }, projection: { name: 1 } })),
        locations: named(await tx.collection('locations').find({}, { sort: { name: 1 }, projection: { name: 1 } })),
        legalEntities: named(await tx.collection('legal_entities').find({}, { sort: { name: 1 }, projection: { name: 1 } })),
        groups: named(await tx.collection('comm_groups').find({ archived_at: null }, { sort: { name: 1 }, projection: { name: 1 } })),
        hrWorkspaces: named(await tx.collection('hr_workspaces').find(level === 'super' ? { status: 'active' } : { id: { $in: reach.hrWorkspaceIds }, status: 'active' }, { sort: { name: 1 }, projection: { name: 1 } })),
        companyHr: level === 'super' || reach.company,
        superAdmins: active.map((m) => ({ id: m.id as string, name: superNames.get(m.id) ?? 'Super Workspace administrator' })).sort((a, b) => cmp(a.name, b.name)),
        employees: people.map((p) => ({ id: p.id, name: p.name, code: p.code, departmentId: p.department_id, designationId: p.designation_id, hrWorkspaceId: p.hr_workspace_id, employmentType: p.employment_type })),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // HR Workspace admins
  // ---------------------------------------------------------------------------------------------------------

  private async hrAdmins(tx: TenantTx, hrWorkspaceIds: (string | null)[]): Promise<string[]> {
    const role = await tx.collection('roles').findOne({ key: 'hr_workspace', is_system: true });
    if (!role) return [];
    const rows = await tx.collection('role_assignments').find({ role_id: role.id });
    const named = hrWorkspaceIds.filter((x): x is string => !!x);
    const company = hrWorkspaceIds.includes(null);
    return [...new Set(rows.filter((r) => {
      const ids = ((r.constraints?.hrWorkspaceIds ?? []) as string[]);
      return ids.some((x) => named.includes(x)) || (company && !ids.length);
    }).map((r) => r.membership_id as string))];
  }

  // ---------------------------------------------------------------------------------------------------------
  // Holiday calendars
  // ---------------------------------------------------------------------------------------------------------

  listCalendars() {
    return this.db.tenant(async (tx) => {
      const calendars = await tx.collection('holiday_calendars').find({}, { sort: { is_default: -1, name: 1 } });
      const entities = await fieldById(tx, 'legal_entities', calendars.map((c) => c.legal_entity_id));
      const locations = await fieldById(tx, 'locations', calendars.map((c) => c.location_id));
      const holidays = await tx.collection('holidays').find({ calendar_id: { $in: calendars.map((c) => c.id) } }, { sort: { holiday_date: 1 } });
      return calendars.map((c) => ({
        id: c.id, name: c.name, legalEntityId: c.legal_entity_id ?? null, legalEntityName: entities.get(c.legal_entity_id) ?? null, locationId: c.location_id ?? null,
        locationName: locations.get(c.location_id) ?? null, isDefault: c.is_default, weeklyOffs: c.weekly_offs,
        holidays: holidays.filter((h) => h.calendar_id === c.id).map((h) => ({ id: h.id, date: h.holiday_date, name: h.name, isOptional: h.is_optional })),
      }));
    });
  }

  saveCalendar(id: string | null, input: z.infer<typeof holidayCalendarInput>) {
    return this.db.tenant(async (tx) => {
      if (input.isDefault) await tx.collection('holiday_calendars').update({ is_default: true, ...(id ? { id: { $ne: id } } : {}) }, { $set: { is_default: false } });
      const offs = [...new Set(input.weeklyOffs)].sort();
      let calendarId = id;
      const values = { name: input.name, legal_entity_id: input.legalEntityId ?? null, location_id: input.locationId ?? null, is_default: input.isDefault, weekly_offs: offs };
      if (id) {
        if (!(await tx.collection('holiday_calendars').updateOne({ id }, { $set: values }))) throw Errors.notFound('Holiday calendar');
      } else {
        calendarId = (await tx.collection('holiday_calendars').insert(values)).id as string;
      }
      await this.audit.record(tx, { action: id ? 'holiday_calendar.updated' : 'holiday_calendar.created', resourceType: 'holiday_calendar', resourceId: calendarId, changes: input });
      return { id: calendarId, ...input, weeklyOffs: offs };
    });
  }

  deleteCalendar(id: string) {
    return this.db.tenant(async (tx) => {
      if (!(await tx.collection('holiday_calendars').deleteOne({ id }))) throw Errors.notFound('Holiday calendar');
      await this.audit.record(tx, { action: 'holiday_calendar.deleted', resourceType: 'holiday_calendar', resourceId: id });
    });
  }

  addHoliday(calendarId: string, input: z.infer<typeof holidayInput>) {
    return this.db.tenant(async (tx) => {
      if (!(await tx.collection('holiday_calendars').exists({ id: calendarId }))) throw Errors.notFound('Holiday calendar');
      const row = await tx.collection('holidays').insert({ calendar_id: calendarId, holiday_date: input.date, name: input.name, is_optional: input.isOptional })
        .catch(conflictOn('23505', 'holiday_exists', 'This calendar already has a holiday on that date'));
      await this.audit.record(tx, { action: 'holiday.added', resourceType: 'holiday_calendar', resourceId: calendarId, changes: input });
      return { id: row!.id, ...input };
    });
  }

  removeHoliday(calendarId: string, holidayId: string) {
    return this.db.tenant(async (tx) => {
      if (!(await tx.collection('holidays').deleteOne({ id: holidayId, calendar_id: calendarId }))) throw Errors.notFound('Holiday');
      await this.audit.record(tx, { action: 'holiday.removed', resourceType: 'holiday_calendar', resourceId: calendarId, metadata: { holidayId } });
    });
  }

  /** The calendar for an employee: their location's, else their legal entity's, else the workspace default. */
  private async calendarFor(tx: TenantTx, e: Pick<EmployeeLite, 'id' | 'legal_entity_id' | 'location_id' | 'hr_workspace_id'>): Promise<WorkCalendar & { id: string | null }> {
    const base = await this.baseCalendarFor(tx, e);
    // Work schedule entries (issue #93) decide first: a holiday or weekly off there is not a leave day, a special
    // working or WFH day is one, whatever the calendar says.
    const rules = await loadScheduleRules(tx);
    const sched = rules.length ? leaveDayOverride(rules, { id: e.id, hrWorkspaceId: e.hr_workspace_id ?? null }, base.holidays) : null;
    // Weekly off settings (1 December 2026) replace the calendar's weekdays when the company or HR Workspace has one.
    const offs = await weeklyOffOverride(tx, e.hr_workspace_id ?? null, base.weeklyOffs);
    if (!sched && !offs) return base;
    return { ...base, weeklyOffs: offs ? [] : base.weeklyOffs, dayOverride: (d: string) => sched?.(d) ?? offs?.(d) };
  }

  private async baseCalendarFor(tx: TenantTx, e: Pick<EmployeeLite, 'legal_entity_id' | 'location_id'>): Promise<WorkCalendar & { id: string | null }> {
    const calendars = await tx.collection('holiday_calendars').find({
      $or: [...(e.location_id ? [{ location_id: e.location_id }] : []), ...(e.legal_entity_id ? [{ location_id: null, legal_entity_id: e.legal_entity_id }] : []), { is_default: true }],
    });
    const cal = calendars.find((c) => e.location_id && c.location_id === e.location_id)
      ?? calendars.find((c) => !c.location_id && e.legal_entity_id && c.legal_entity_id === e.legal_entity_id)
      ?? calendars.find((c) => c.is_default);
    if (!cal) return { id: null, weeklyOffs: [0, 6], holidays: new Set() };
    const hs = await tx.collection('holidays').find({ calendar_id: cal.id, is_optional: false }, { projection: { holiday_date: 1 } });
    return { id: cal.id, weeklyOffs: (cal.weekly_offs as number[]).map(Number), holidays: new Set(hs.map((h) => h.holiday_date as string)) };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Balances
  // ---------------------------------------------------------------------------------------------------------

  async myCalendar(from: string, to: string) {
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, await this.myEmployeeId(tx));
      await this.authz.require('leave:read', this.attrsOf(e), tx);
      const cal = await this.calendarFor(tx, e);
      const holidays = cal.id
        ? (await tx.collection('holidays').find({ calendar_id: cal.id, holiday_date: { $gte: from, $lte: to } }, { sort: { holiday_date: 1 } })).map((h) => ({ date: h.holiday_date as string, name: h.name as string, optional: !!h.is_optional }))
        : [];
      const rows = await tx.collection('leave_requests').find({ employee_id: e.id, status: { $in: ['pending', 'approved'] }, end_date: { $gte: from }, start_date: { $lte: to } }, { sort: { start_date: 1 }, limit: 200 });
      // The person's work schedule entries in the range (issue #93), so the leave calendar shows the same days off,
      // WFH and special working days as attendance.
      const at = personSchedule(await loadScheduleRules(tx, from, to), { id: e.id, hrWorkspaceId: e.hr_workspace_id ?? null });
      const schedule: { date: string; kind: string; label: string }[] = [];
      for (let d = from; d <= to && schedule.length < 400; d = addDays(d, 1)) {
        const found = at(d);
        // Issue #191: work from home on a holiday or weekly off is not shown (the day stays off).
        const r = found && wfhOnly(found) && (cal.holidays.has(d) || cal.weeklyOffs.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || cal.dayOverride?.(d) === false) ? null : found;
        if (r) schedule.push({ date: d, kind: r.day_type, label: r.reason });
        else if (!cal.weeklyOffs.length && cal.dayOverride?.(d) === false) schedule.push({ date: d, kind: 'weekly_off', label: 'Weekly off' });
      }
      return { from, to, weeklyOffs: cal.weeklyOffs, holidays, schedule, requests: await this.requestViews(tx, rows) };
    });
  }

  async balances(employeeId: string | undefined, year = yearOf(today())) {
    return this.db.tenant(async (tx) => {
      const id = employeeId ?? (await this.myEmployeeId(tx));
      const e = await this.employee(tx, id);
      await this.authz.require('leave:read', this.attrsOf(e), tx);
      const s = await this.authz.subject(tx);
      if (s.employeeId !== id) this.refuseOthersBalances(s);
      return { employeeId: id, year, balances: await this.balanceRows(tx, e, year) };
    });
  }

  /**
   * The leave types a person can apply for, each with its manually assigned quantity for the year. Nothing is
   * calculated: assigned is the sum of the quantities administrators entered by hand ('adjustment' lines: assigned
   * quantities, opening balances typed at hire or import, reward payouts), null when nobody entered one ("Not
   * Assigned"). Used is the approved leave of the year; remaining is assigned minus used. Old automatic lines (accruals,
   * carry forward, lapses) stay in the ledger as history and count for nothing.
   */
  private async balanceRows(tx: TenantTx, e: EmployeeLite, year: number, book?: LeaveBook) {
    const b = book ?? (await loadBook(tx));
    const held = entitlementsOf(b, e);
    const manual = await tx.collection('leave_ledger').find({ employee_id: e.id, leave_year: year, kind: 'adjustment' }, { projection: { leave_type_id: 1, quantity: 1 } });
    // Unpaid leave (probation, nothing assigned) never comes off a balance (3 December 2026).
    const reqs = await tx.collection('leave_requests').find({ employee_id: e.id, status: { $in: ['pending', 'approved'] }, unpaid: { $ne: true }, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { leave_type_id: 1, days: 1, status: 1, start_date: 1 } });
    // The unpaid leave template (29 December 2026) has no quota: its rows show the days taken and waiting, all unpaid.
    const lopIds = [...held.values()].filter((x) => isLopType(x.type)).map((x) => x.type.id as string);
    if (lopIds.length) reqs.push(...await tx.collection('leave_requests').find({ employee_id: e.id, leave_type_id: { $in: lopIds }, status: { $in: ['pending', 'approved'] }, unpaid: true, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { leave_type_id: 1, days: 1, status: 1, start_date: 1 } }));
    const out = [];
    for (const [typeId, ent] of held) {
      const t = ent.type;
      const quotaFree = isLopType(t);
      const lines = manual.filter((l) => l.leave_type_id === typeId);
      const assigned = lines.length ? sumBy(lines, (l) => l.quantity) : null;
      const used = sumBy(reqs.filter((p) => p.leave_type_id === typeId && p.status === 'approved'), (p) => p.days);
      const pend = sumBy(reqs.filter((p) => p.leave_type_id === typeId && p.status === 'pending'), (p) => p.days);
      const upcoming = sumBy(reqs.filter((p) => p.leave_type_id === typeId && p.status === 'approved' && p.start_date > today()), (p) => p.days);
      const tracked = !quotaFree && assigned !== null;
      out.push({
        leaveTypeId: typeId, code: t.code, name: t.name, color: t.color, paid: t.paid, allowHalfDay: t.allow_half_day, kind: (t.kind as string | undefined) ?? 'standard',
        category: (t.category as string | undefined) ?? 'general', visibility: (t.visibility as string | undefined) ?? 'both',
        tracked, assigned: tracked ? fromH(assigned!) : null, notAssigned: !tracked && !quotaFree, quotaFree,
        entitlement: tracked ? fromH(assigned!) : null, taken: fromH(used), used: fromH(used),
        balance: tracked ? fromH(assigned! - used) : null, pending: fromH(pend), upcomingApproved: fromH(upcoming), available: tracked ? fromH(assigned! - used - pend) : null,
      });
    }
    return out.sort((a, b2) => cmp(a.name, b2.name));
  }

  /** A person's leave balances in the caller's transaction (the leave application form made from a request). */
  async balancesIn(tx: TenantTx, employeeId: string, year: number) {
    return this.balanceRows(tx, await this.employee(tx, employeeId), year);
  }

  /** Every ledger line behind a balance, so any number on screen can be explained. */
  async ledger(employeeId: string, leaveTypeId: string, year: number) {
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, employeeId);
      await this.authz.require('leave:read', this.attrsOf(e), tx);
      const lines = (await tx.collection('leave_ledger').find({ employee_id: employeeId, leave_type_id: leaveTypeId, leave_year: year })).sort((a, b) => cmp(a.effective_on, b.effective_on) || a.created_at - b.created_at);
      const users = await (await usersTable(tx)).find({ id: { $in: [...new Set(lines.map((l) => l.created_by).filter(Boolean))] } }, { projection: { full_name: 1 } });
      const by = new Map(users.map((u) => [u.id, u.full_name ?? null]));
      return lines.map((l) => ({ id: l.id, kind: l.kind, quantity: l.quantity, effectiveOn: l.effective_on, note: l.note ?? null, leaveRequestId: l.leave_request_id ?? null, createdAt: l.created_at, by: by.get(l.created_by) ?? null }));
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // The employee's leave
  // ---------------------------------------------------------------------------------------------------------

  /** Who would review an application of a type for a person, per route: the HR Workspace and the Super Workspace. */
  private async authoritiesFor(tx: TenantTx, book: LeaveBook, ent: Entitlement, e: EmployeeLite): Promise<{ hr: Authority | null; super: Authority }> {
    const rules = ent.approval;
    let hr: Authority | null = null;
    // HR goes to the HR Workspace the type names, else the person's own, else the company HR team; each only while the
    // type is available to it (an HR Workspace not given a type never reviews it).
    const candidates: (string | null)[] = rules.hrWorkspaceId ? [rules.hrWorkspaceId] : [...(e.hr_workspace_id ? [e.hr_workspace_id] : []), null];
    for (const c of candidates) {
      if (!availableTo(book, ent.type.id, c)) continue;
      if (c && !(await tx.collection('hr_workspaces').exists({ id: c, status: 'active' }))) continue;
      const name = c ? ((await tx.collection('hr_workspaces').findOne({ id: c }, { projection: { name: 1 } }))?.name as string | undefined) ?? null : null;
      hr = { authority: 'hr', label: c ? `HR Workspace: ${name}` : 'HR Workspace (company HR team)', hrWorkspaceId: c, hrWorkspaceName: name, company: !c, membershipId: null, name: null };
      break;
    }
    const superName = rules.superApproverMembershipId ? (await membershipUserNames(tx, [rules.superApproverMembershipId])).get(rules.superApproverMembershipId) ?? null : null;
    const sup: Authority = { authority: 'super', label: superName ? `Super Workspace: ${superName}` : 'Super Workspace', hrWorkspaceId: null, hrWorkspaceName: null, company: false, membershipId: rules.superApproverMembershipId, name: superName };
    return { hr, super: sup };
  }

  /** The routes a person may send an application of a type on (for the given length), with who reviews each. */
  private async routeOptions(tx: TenantTx, book: LeaveBook, ent: Entitlement, e: EmployeeLite, daysH: number | null) {
    const auth = await this.authoritiesFor(tx, book, ent, e);
    const allowed = leaveRoutesFor(ent.approval, daysH === null ? 0 : daysH / 100).filter((r) => r === 'super' || auth.hr);
    return {
      authorities: auth,
      routes: allowed.map((r) => ({
        route: r, label: LEAVE_AUTHORITY_LABELS[r],
        reviewers: r === 'hr' ? [auth.hr!.label] : r === 'super' ? [auth.super.label] : [auth.hr!.label, auth.super.label],
      })),
      employeeChooses: ent.approval.employeeChooses && allowed.length > 1,
      order: ent.approval.order,
      managerFirst: ent.approval.managerFirst,
      superRequiredOverDays: ent.approval.superRequiredOverDays,
    };
  }

  /**
   * The Employee Workspace leave page: each leave type the person holds, with its balance, policy, who created it and
   * manages it, and who would review an application; and their upcoming approved and pending leave.
   */
  async mine(year = yearOf(today())) {
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, await this.myEmployeeId(tx));
      await this.authz.require('leave:read', this.attrsOf(e), tx);
      const book = await loadBook(tx);
      const held = entitlementsOf(book, e);
      const balances = await this.balanceRows(tx, e, year, book);
      const hrNames = await fieldById(tx, 'hr_workspaces', [...held.values()].map((x) => x.allocation.hr_workspace_id));
      const types = [];
      for (const b of balances) {
        const ent = held.get(b.leaveTypeId)!;
        const t = ent.type;
        const opts = await this.routeOptions(tx, book, ent, e, null);
        types.push({
          ...b,
          description: (t.description as string | null) ?? null,
          policy: ent.policy,
          countsCalendarDays: Boolean(t.counts_calendar_days),
          effectiveFrom: (t.effective_from as string | null) ?? null,
          approval: opts,
          createdBy: { name: (t.created_by_name as string | null) ?? null, level: (t.created_by_level as string | null) ?? null, at: iso(t.created_at) },
          allocatedBy: { name: (ent.allocation.by_name as string | null) ?? null, level: ent.allocation.by_level as string, at: iso(ent.allocation.created_at), hrWorkspaceName: ent.allocation.hr_workspace_id ? hrNames.get(ent.allocation.hr_workspace_id) ?? null : null },
          managedBy: opts.authorities.hr ? opts.authorities.hr.label : 'Super Workspace',
        });
      }
      const rows = await tx.collection('leave_requests').find({ employee_id: e.id }, { sort: { start_date: -1, created_at: -1 }, limit: 200 });
      const requests = await this.requestViews(tx, rows);
      const t0 = today();
      return {
        employeeId: e.id, year, hrWorkspaceId: e.hr_workspace_id, types,
        summary: {
          pending: requests.filter((r) => r.status === 'pending').length,
          approved: requests.filter((r) => r.status === 'approved').length,
          rejected: requests.filter((r) => r.status === 'rejected').length,
          cancelled: requests.filter((r) => r.status === 'cancelled').length,
        },
        upcoming: requests.filter((r) => r.status === 'approved' && r.endDate >= t0).sort((a, b) => cmp(a.startDate, b.startDate)).slice(0, 10),
        pending: requests.filter((r) => r.status === 'pending'),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Requests
  // ---------------------------------------------------------------------------------------------------------

  async preview(input: LeaveRequestInput) {
    return this.db.tenant(async (tx) => {
      const { e, onBehalf } = await this.requestTarget(tx, input.employeeId);
      return (await this.evaluate(tx, e, input, onBehalf)).view;
    });
  }

  private async requestTarget(tx: TenantTx, employeeId: string | undefined) {
    const mine = (await this.authz.subject(tx)).employeeId;
    const id = employeeId ?? (await this.myEmployeeId(tx));
    const e = await this.employee(tx, id);
    const onBehalf = id !== mine;
    // Issue #93: leave is applied for by the employee themselves. HR and the Super Workspace approve, allocate and
    // adjust leave; they no longer file it for someone else (their own leave they apply for like any employee).
    if (onBehalf) {
      await this.authz.require('leave:read', this.attrsOf(e), tx);
      throw Errors.forbiddenCode('leave_self_only', 'Only the employee can apply for their own leave. HR can approve it, assign leave or adjust the balance.');
    }
    await this.authz.require('leave:request', this.attrsOf(e), tx);
    return { e, onBehalf };
  }

  /**
   * Checks a draft against the type, its policy, the person's allocation, the calendar and the balance, and works out
   * the approval route. When it changes an existing request, that request's days count as available again.
   */
  private async evaluate(tx: TenantTx, e: EmployeeLite, input: Omit<LeaveRequestInput, 'employeeId'>, onBehalf: boolean, replacing?: RequestRow, looped = false, hours?: number) {
    const type = await tx.collection<Doc>('leave_types').findOne({ id: input.leaveTypeId });
    if (!type || type.archived_at) throw Errors.badRequest('invalid_leave_type', type ? `${type.name} is no longer active` : 'Leave type not found');
    const book = await loadBook(tx);
    const ent = entitlementsOf(book, e).get(type.id);
    // A type not visible to the person looks the same as one that does not exist.
    if (!ent) throw Errors.badRequest('not_eligible', `${type.name} is not available to ${onBehalf ? 'this employee' : 'you'}`);
    const p = ent.policy;
    if (type.effective_from && input.startDate < type.effective_from) throw Errors.badRequest('not_yet_effective', `${type.name} can be used from ${type.effective_from}`);
    if (yearOf(input.startDate) !== yearOf(input.endDate)) throw Errors.badRequest('spans_years', 'Split leave that crosses 31 December into one request per year');
    const single = input.startDate === input.endDate;
    const halves = input.startHalf !== 'full' || input.endHalf !== 'full';
    if (!type.allow_half_day && halves && single) throw Errors.badRequest('no_half_days', `${type.name} cannot be taken in half days`);
    if (!single && !p.allowMultiDay) throw Errors.badRequest('single_day_only', `${type.name} is taken one day at a time`);
    if (!single && halves && (!p.allowCustomDuration || !type.allow_half_day)) throw Errors.badRequest('no_custom_duration', `${type.name} does not allow several days that start or end with a half day`);
    if (e.status === 'exited') throw Errors.badRequest('employee_exited', 'This person has left');
    if (input.startDate < e.date_of_joining) throw Errors.badRequest('before_joining', 'Leave cannot start before the joining date');
    if (e.last_working_day && input.endDate > e.last_working_day) throw Errors.badRequest('after_exit', 'Leave cannot end after the last working day');
    // 3 December 2026 (item 17): a type not given during probation (its policy, or the employment-status rule of issue
    // #89) can still be applied for, and then counts as unpaid leave in attendance and payroll.
    const onProbationUnpaid = e.status === 'probation' && (!p.availableDuringProbation || (await tx.collection('leave_status_rules').exists({ leave_type_id: type.id, probation: 'no_leave' })));

    const cal = await this.calendarFor(tx, e);
    let daysH = countLeaveDays(input, type.counts_calendar_days ? { weeklyOffs: [], holidays: new Set() } : cal);
    if (daysH <= 0) throw Errors.badRequest('no_working_days', 'Those dates are all weekly offs or holidays');
    // Hourly leave (Requests, 28 November 2026): part of one working day, as a share of a working day of
    // HOURS_PER_LEAVE_DAY hours. Types that allow half days allow hours too.
    if (hours !== undefined) {
      if (!type.allow_half_day) throw Errors.badRequest('no_hourly_leave', `${type.name} cannot be taken in hours`);
      if (hours <= 0 || hours >= HOURS_PER_LEAVE_DAY) throw Errors.badRequest('hours_out_of_range', `Hourly leave is less than a working day (${HOURS_PER_LEAVE_DAY} hours). Choose a half or full day instead.`);
      daysH = Math.max(1, Math.round((hours / HOURS_PER_LEAVE_DAY) * 100));
    }
    if (type.kind === 'optional_holiday') {
      const optional = new Set(cal.id ? (await tx.collection('holidays').find({ calendar_id: cal.id, is_optional: true, holiday_date: { $gte: input.startDate, $lte: input.endDate } }, { projection: { holiday_date: 1 } })).map((h) => h.holiday_date as string) : []);
      for (let d = input.startDate; d <= input.endDate; d = addDays(d, 1)) {
        if (leaveMath.isWorkingDay(d, cal) && !optional.has(d)) throw Errors.badRequest('not_optional_holiday', `${type.name} can only be taken on a day the holiday calendar marks as an optional holiday; ${d} is not one`);
      }
    }
    if (p.minDaysPerRequest && daysH < toH(p.minDaysPerRequest)) throw Errors.badRequest('too_short', `${type.name} needs at least ${p.minDaysPerRequest} days in one application`);
    if (p.maxDaysPerRequest && daysH > toH(p.maxDaysPerRequest)) throw Errors.badRequest('too_long', `${type.name} allows at most ${p.maxDaysPerRequest} days in one application`);
    if (p.maxConsecutiveDays && daysBetweenInclusive(input.startDate, input.endDate) * 100 > toH(p.maxConsecutiveDays)) {
      throw Errors.badRequest('too_long', `${type.name} allows at most ${p.maxConsecutiveDays} consecutive days`);
    }
    if (!onBehalf && p.minNoticeDays > 0 && input.startDate < addDays(today(), p.minNoticeDays)) throw Errors.badRequest('short_notice', `${type.name} needs ${p.minNoticeDays} days' notice`);

    const balance = (await this.balanceRows(tx, e, yearOf(input.startDate), book)).find((b) => b.leaveTypeId === type.id);
    // Only a quantity entered by hand is tracked; with none ("Not Assigned") the person still applies.
    const tracked = Boolean(balance?.tracked);
    const giveBack = replacing && replacing.leave_type_id === type.id && yearOf(replacing.start_date) === yearOf(input.startDate) && replacing.status !== 'approved' ? toH(replacing.days) : 0;
    // Approved leave being changed: its days come back only when the change is approved, but they count as available.
    const approvedBack = replacing && replacing.status === 'approved' && replacing.leave_type_id === type.id && yearOf(replacing.start_date) === yearOf(input.startDate) ? toH(replacing.days) : 0;
    const availableH = (balance?.available ? toH(balance.available) : 0) + giveBack + approvedBack;
    const afterH = availableH - daysH;
    // Unpaid leave (item 17): applied for on probation where the type is not given then, or with no quantity assigned.
    // Work from home and optional holidays are not time off, and an unpaid type is unpaid anyway.
    const countsAsTimeOff = type.kind !== 'wfh' && type.kind !== 'optional_holiday';
    // The unpaid leave template (29 December 2026) needs no quota: every day of it is loss of pay.
    const unpaidReason: LeaveUnpaidReason | null = isLopType(type) ? 'lop' : !type.paid || !countsAsTimeOff ? null : onProbationUnpaid ? 'probation' : !tracked ? 'not_assigned' : null;

    // Documents.
    const docs = p.documents;
    const docsRequired = docs.mode === 'required' && (!docs.requiredOverDays || daysH > toH(docs.requiredOverDays));
    const documentIds = input.documentIds ?? [];
    if (docs.mode === 'none' && documentIds.length) throw Errors.badRequest('no_documents', `${type.name} does not take supporting documents`);

    // Approval route.
    const opts = await this.routeOptions(tx, book, ent, e, daysH);
    // An application made from an approved request goes to the people looped into it, so it needs no route.
    if (!opts.routes.length && !looped) throw Errors.badRequest('no_approval_route', `Nobody is set to review ${type.name} for you. Ask the Super Workspace to make it available to your HR Workspace or to allow Super Workspace approval.`);
    const allowed = opts.routes.map((r) => r.route);
    let route: LeaveAuthority;
    if (looped) route = allowed[0] ?? 'hr';
    else if (input.approvalRoute) {
      if (!allowed.includes(input.approvalRoute)) {
        const why = input.approvalRoute === 'hr' && !opts.authorities.hr ? `no HR Workspace is assigned to ${type.name}` : `${type.name} must go to ${allowed.map((r) => LEAVE_AUTHORITY_LABELS[r]).join(' or ')}`;
        throw Errors.badRequest('route_not_allowed', `You cannot send this to ${LEAVE_AUTHORITY_LABELS[input.approvalRoute]}: ${why}.`);
      }
      if (!opts.employeeChooses && input.approvalRoute !== allowed[0]) throw Errors.badRequest('route_not_allowed', `${type.name} goes to ${LEAVE_AUTHORITY_LABELS[allowed[0]!]}; it cannot be changed`);
      route = input.approvalRoute;
    } else route = allowed[0]!;
    const holidays = [...cal.holidays].filter((d) => d >= input.startDate && d <= input.endDate).sort();
    return {
      type, ent, daysH, route, opts, docsRequired, unpaidReason,
      view: {
        leaveTypeId: type.id as string, leaveTypeName: type.name as string,
        days: fromH(daysH), tracked, available: tracked && !unpaidReason ? fromH(availableH) : null, balanceAfter: tracked && !unpaidReason ? fromH(afterH) : null,
        unpaid: Boolean(unpaidReason) || !type.paid, unpaidReason, unpaidLabel: unpaidReason ? LEAVE_UNPAID_LABELS[unpaidReason] : null,
        holidaysInRange: holidays, calendarId: cal.id,
        warnings: [
          ...(unpaidReason ? [`${LEAVE_UNPAID_LABELS[unpaidReason]}. It is marked as unpaid leave (LWP) in attendance and payroll.`] : []),
          ...(tracked && !unpaidReason && afterH < 0 ? [`This is more than the ${fromH(availableH)} days of ${type.name} you have left; HR Workspace sees this when it reviews.`] : []),
          ...(docsRequired && !documentIds.length ? [`Attach a supporting document${docs.note ? `: ${docs.note}` : ''}.`] : []),
        ],
        documents: { mode: docs.mode, required: docsRequired, note: docs.note },
        policy: { maxDaysPerRequest: p.maxDaysPerRequest, maxConsecutiveDays: p.maxConsecutiveDays, minDaysPerRequest: p.minDaysPerRequest, minNoticeDays: p.minNoticeDays, allowHalfDay: Boolean(type.allow_half_day), allowMultiDay: p.allowMultiDay },
        routes: opts.routes, employeeChooses: opts.employeeChooses, order: opts.order, managerFirst: opts.managerFirst,
        route, routeLabel: LEAVE_AUTHORITY_LABELS[route],
        reviewers: opts.routes.find((r) => r.route === route)?.reviewers ?? [],
      },
    };
  }

  /** The approval chain of an application: an optional manager step, then HR and Super Workspace as the route says. */
  private stepsFor(route: LeaveAuthority, ev: { opts: Awaited<ReturnType<LeaveService['routeOptions']>> }): StepDef[] {
    const { authorities, order, managerFirst } = ev.opts;
    const steps: StepDef[] = managerFirst ? [{ type: 'manager', stage: 1 }] : [];
    const hr: StepDef = { type: 'hr_workspace', hrWorkspaceId: authorities.hr?.hrWorkspaceId ?? null, stage: 2 };
    const sup: StepDef = { type: 'super_workspace', membershipId: authorities.super.membershipId, stage: 2 };
    if (route === 'hr') steps.push(hr);
    else if (route === 'super') steps.push(sup);
    else steps.push(hr, { ...sup, stage: order === 'sequential' ? 3 : 2 });
    return steps;
  }

  private async checkDocuments(tx: TenantTx, ids: string[], required: boolean, keep: string[] = []) {
    if (required && !ids.length) throw Errors.badRequest('document_required', 'Attach the supporting document this leave type needs');
    const fresh = ids.filter((id) => !keep.includes(id));
    if (!fresh.length) return;
    const actor = requestContext.tenantActor();
    const n = await tx.collection('comm_files').count({ id: { $in: fresh }, uploaded_by_membership_id: actor.membershipId });
    if (n !== new Set(fresh).size) throw Errors.badRequest('unknown_document', 'A document was not found. Upload it again.');
  }

  async request(input: LeaveRequestInput) {
    return this.db.tenant((tx) => this.requestIn(tx, input));
  }

  /**
   * Files a leave application in the caller's transaction. `looped`: the application made from an approved request
   * (Requests section): it goes to the people looped into that request, all at once, with the leave application form
   * saved on it; the approvers get the form by email from the Requests module, so the engine does not email them.
   */
  async requestIn(tx: TenantTx, input: LeaveRequestInput, managed?: { staffRequestId: string; form: Record<string, unknown>; startTime?: string; endTime?: string }) {
    const looped = managed;
    const hours = managed?.startTime && managed.endTime ? hoursBetween(managed.startTime, managed.endTime) : undefined;
    const actor = requestContext.tenantActor();
    {
      const { e, onBehalf } = await this.requestTarget(tx, input.employeeId);
      // The Leave request form as the Super Workspace set it up (issue #91), e.g. a required reason.
      await checkFormRules(tx, 'leave_request', input as Record<string, unknown>, ['reason']);
      // One request at a time per person, so the overlap and balance checks see every other request.
      await tx.collection('employees').lock({ id: e.id });
      const ev = await this.evaluate(tx, e, input, onBehalf, undefined, Boolean(looped), hours);
      await this.checkDocuments(tx, input.documentIds ?? [], ev.docsRequired);
      if (await tx.collection('leave_requests').exists({ employee_id: e.id, status: { $in: ['pending', 'approved'] }, start_date: { $lte: input.endDate }, end_date: { $gte: input.startDate } })) {
        throw Errors.conflict('overlapping_leave', 'There is already a pending or approved request on these dates');
      }
      const type = ev.type;
      const row = await tx.collection('leave_requests').insert({
        employee_id: e.id, leave_type_id: input.leaveTypeId, start_date: input.startDate, end_date: input.endDate, start_half: input.startHalf, end_half: input.endHalf,
        days: fromH(ev.daysH), reason: input.reason ?? null, requested_by_membership_id: actor.membershipId,
        approval_route: looped ? null : ev.route, approval_order: !looped && ev.route === 'both' ? ev.opts.order : null, policy_version: (type.version as number | undefined) ?? 1,
        policy_snapshot: { code: type.code, name: type.name, policy: ev.ent.policy, approval: ev.ent.approval, annualEntitlement: ev.ent.annualEntitlement, reviewers: ev.view.reviewers },
        document_ids: input.documentIds ?? [], hr_workspace_id: e.hr_workspace_id,
        ...(ev.unpaidReason ? { unpaid: true, unpaid_reason: ev.unpaidReason } : {}),
        reviewer_hr_workspace_id: !looped && ev.route !== 'super' ? ev.opts.authorities.hr?.hrWorkspaceId ?? null : null,
        reviewer_hr_company: !looped && ev.route !== 'super' ? Boolean(ev.opts.authorities.hr?.company) : false,
        ...(looped ? { staff_request_id: looped.staffRequestId, application_form: looped.form } : {}),
        ...(hours !== undefined ? { start_time: managed!.startTime, end_time: managed!.endTime, hours: String(Math.round(hours * 100) / 100) } : {}),
      });
      const sameDay = await this.discipline.onLeaveRequested(tx, { id: row.id as string, employee_id: e.id, leave_type_id: input.leaveTypeId, start_date: input.startDate });
      // Leave applied through Requests is decided through the request (its approvers, its workflow): the Requests
      // module starts that approval and books the leave when it is approved.
      if (!looped) {
        const approvalId = await this.approvals.start(tx, {
          resourceType: 'leave_request', resourceId: row.id, subjectEmployeeId: e.id,
          steps: this.stepsFor(ev.route, ev),
          summary: `${e.name}: ${type.name}${ev.unpaidReason ? ' (unpaid)' : ''}, ${range(input.startDate, input.endDate)} (${fromH(ev.daysH)} days), to ${LEAVE_AUTHORITY_LABELS[ev.route]}${input.reason ? `. "${input.reason}"` : ''}${sameDay ? ` ${sameDay}` : ''}`,
          meta: { leaveTypeCode: type.code, leaveTypeName: type.name, paid: Boolean(type.paid) && !ev.unpaidReason, halfDay: input.startHalf !== 'full' || input.endHalf !== 'full' },
        });
        await tx.collection('leave_requests').updateOne({ id: row.id }, { $set: { approval_request_id: approvalId } });
      }
      // Custom fields of the Leave request form (Form management, issue #91), saved with the request.
      if (input.customFields) await this.customFields.save('leave_request', row.id as string, input.customFields, { tx, creating: true });
      await this.audit.record(tx, {
        action: 'leave_request.submitted', resourceType: 'leave_request', resourceId: row.id,
        changes: { employeeId: e.id, leaveTypeId: input.leaveTypeId, startDate: input.startDate, endDate: input.endDate, days: fromH(ev.daysH), route: ev.route },
        metadata: { onBehalf, reference: leaveRef(row.id as string), ...(looped ? { staffRequestId: looped.staffRequestId } : {}) },
      });
      await this.outbox.publish(tx, actor.tenantId, 'leave.requested', { leaveRequestId: row.id, employeeId: e.id });
      return this.loadRequest(tx, row.id as string);
    }
  }

  private async onApproved(tx: TenantTx, req: ApprovalRequestRow) {
    const r = await tx.collection<RequestRow>('leave_requests').findOne({ id: req.resource_id });
    if (!r || !(await tx.collection('leave_requests').updateOne({ id: r.id, status: 'pending' }, { $set: { status: 'approved', decided_at: new Date() } }))) return;
    if (r.replaces_request_id) await this.retire(tx, r.replaces_request_id, r.id);
    if (!r.unpaid) await tx.collection('leave_ledger').insert({
      employee_id: r.employee_id, leave_type_id: r.leave_type_id, leave_year: yearOf(r.start_date), kind: 'taken', quantity: fromH(-toH(balanceDays(r))),
      effective_on: r.start_date, leave_request_id: r.id, created_by: requestContext.get()?.actor?.kind === 'user' ? requestContext.tenantActor().userId : null,
    });
    await this.audit.record(tx, { action: 'leave_request.approved', resourceType: 'leave_request', resourceId: r.id, metadata: { days: r.days, comment: req.comment ?? null } });
    await this.attendance.recomputeFor(tx, r.employee_id, r.start_date, r.end_date);
    await this.outbox.publish(tx, requestContext.tenantActor().tenantId, 'leave.approved', { leaveRequestId: r.id, employeeId: r.employee_id });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Leave applied through Requests (28 November 2026): the request's approval decides it
  // ---------------------------------------------------------------------------------------------------------

  /** Points the leave at the request's current approval (cancelling the leave withdraws it). */
  async linkApproval(tx: TenantTx, leaveId: string, approvalId: string) {
    await tx.collection('leave_requests').updateOne({ id: leaveId }, { $set: { approval_request_id: approvalId } });
  }

  /** The request was fully approved: the leave is booked (balance and attendance) now, and only now. */
  async approveManaged(tx: TenantTx, leaveId: string, comment: string | null) {
    const r = await tx.collection<RequestRow>('leave_requests').findOne({ id: leaveId });
    if (!r) return;
    await this.onApproved(tx, { id: r.approval_request_id ?? leaveId, resource_type: 'leave_request', resource_id: leaveId, subject_employee_id: r.employee_id, requested_by_membership_id: r.requested_by_membership_id ?? null, summary: '', status: 'approved', comment });
  }

  /** The request was rejected, sent back for changes or withdrawn: the pending leave is closed, nothing was booked. */
  async closeManaged(tx: TenantTx, leaveId: string, status: 'rejected' | 'cancelled', reason: string | null) {
    const set = status === 'rejected' ? { status, decided_at: new Date() } : { status, cancelled_at: new Date(), cancel_reason: reason };
    if (!(await tx.collection('leave_requests').updateOne({ id: leaveId, status: 'pending' }, { $set: set }))) return;
    await this.discipline.onLeaveClosed(tx, leaveId, status);
    await this.audit.record(tx, { action: `leave_request.${status}`, resourceType: 'leave_request', resourceId: leaveId, metadata: { reason, via: 'request' } });
  }

  /** Approved leave is cancelled (a leave cancellation request was approved, or the policy let the person do it). */
  async cancelApprovedManaged(tx: TenantTx, leaveId: string, reason: string) {
    const r = await tx.collection<RequestRow>('leave_requests').findOne({ id: leaveId });
    if (!r || !(await tx.collection('leave_requests').updateOne({ id: leaveId, status: 'approved' }, { $set: { status: 'cancelled', cancelled_at: new Date(), cancel_reason: reason } }))) {
      throw Errors.conflict('invalid_state', 'This leave is no longer approved');
    }
    if (!r.unpaid) await tx.collection('leave_ledger').insert({
      employee_id: r.employee_id, leave_type_id: r.leave_type_id, leave_year: yearOf(r.start_date), kind: 'reversal', quantity: balanceDays(r),
      effective_on: r.start_date, leave_request_id: leaveId, note: reason, created_by: requestContext.tenantActor().userId,
    });
    await this.discipline.onLeaveClosed(tx, leaveId, 'cancelled');
    await this.attendance.recomputeFor(tx, r.employee_id, r.start_date, r.end_date);
    await this.audit.record(tx, { action: 'leave_request.cancelled', resourceType: 'leave_request', resourceId: leaveId, metadata: { from: 'approved', reason, via: 'request' } });
  }

  /**
   * Cancels a request. Pending requests: the employee or anyone who approves for them. Approved leave: the employee
   * before it starts, or an approver at any time; the days go back through a reversal line.
   */
  async cancel(id: string, reason?: string) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const r = await tx.collection<RequestRow>('leave_requests').findOne({ id });
      if (!r) throw Errors.notFound('Leave request');
      await tx.collection('leave_requests').lock({ id });
      const e = await this.employee(tx, r.employee_id);
      const { isOwner, isApprover } = await this.rolesOn(tx, r, e);
      if (r.status !== 'pending' && r.status !== 'approved') throw Errors.conflict('invalid_state', `This request is already ${r.status}`);
      if (r.status === 'approved' && !isApprover && r.start_date <= today()) throw Errors.forbidden('Leave that has started can only be cancelled by your approver or HR');
      // Leave applied through Requests: approved leave is cancelled through the approvers when the Request settings
      // say so; a pending one is withdrawn together with its request.
      if (r.staff_request_id && r.status === 'approved' && !isApprover) {
        const rs = await tx.collection('request_settings').findOne({});
        if (((rs?.settings as { approvedLeaveCancellation?: string } | undefined)?.approvedLeaveCancellation ?? 'approval') === 'approval') {
          throw Errors.conflict('cancellation_needs_approval', 'Approved leave is cancelled through your approvers: open the request in My Requests and choose Cancel leave.');
        }
      }
      if (!(await tx.collection('leave_requests').updateOne({ id, status: r.status }, { $set: { status: 'cancelled', cancelled_at: new Date(), cancel_reason: reason ?? null } }))) {
        throw Errors.conflict('invalid_state', 'This request changed meanwhile. Refresh and try again.');
      }
      if (r.status === 'pending' && r.approval_request_id) await this.approvals.cancel(tx, r.approval_request_id);
      if (r.status === 'pending' && r.staff_request_id) {
        await tx.collection('staff_requests').updateOne({ id: r.staff_request_id, status: { $in: ['pending', 'changes_requested'] } }, { $set: { status: 'cancelled', cancelled_at: new Date(), cancel_reason: reason ?? null } });
        await tx.collection('staff_request_events').insert({ request_id: r.staff_request_id, action: 'cancelled', membership_id: actor.membershipId, comment: reason ?? null });
      }
      await this.discipline.onLeaveClosed(tx, id, 'cancelled');
      for (const change of await tx.collection<RequestRow>('leave_requests').find({ replaces_request_id: id, status: 'pending' })) {
        await tx.collection('leave_requests').updateOne({ id: change.id, status: 'pending' }, { $set: { status: 'cancelled', cancelled_at: new Date(), cancel_reason: 'The leave it changed was cancelled' } });
        if (change.approval_request_id) await this.approvals.cancel(tx, change.approval_request_id);
      }
      if (r.status === 'approved') {
        if (!r.unpaid) await tx.collection('leave_ledger').insert({
          employee_id: r.employee_id, leave_type_id: r.leave_type_id, leave_year: yearOf(r.start_date), kind: 'reversal', quantity: balanceDays(r),
          effective_on: r.start_date, leave_request_id: id, note: reason ?? 'Cancelled', created_by: actor.userId,
        });
        await this.attendance.recomputeFor(tx, r.employee_id, r.start_date, r.end_date);
      }
      await this.audit.record(tx, { action: 'leave_request.cancelled', resourceType: 'leave_request', resourceId: id, metadata: { from: r.status, reason: reason ?? null } });
      const approvers = r.approval_request_id
        ? (await tx.collection('approval_steps').find({ request_id: r.approval_request_id })).map((x) => (x.decided_by_membership_id ?? x.approver_membership_id ?? null) as string | null)
        : [];
      await this.notifications.notify(tx, {
        membershipIds: (isOwner ? approvers : [e.membership_id]).filter((m) => m !== actor.membershipId),
        kind: 'leave.cancelled',
        title: `Leave cancelled: ${e.name}, ${range(r.start_date, r.end_date)}`,
        body: reason,
        link: isOwner ? '/leave/manage?tab=approvals' : '/leave',
        email: r.status === 'approved',
      });
      await this.notifications.signal(tx, [e.membership_id], 'approvals.changed');
      return this.loadRequest(tx, id);
    });
  }

  /** Who the caller is to a request: the person (or who filed it), and whether they approve leave for that person. */
  private async rolesOn(tx: TenantTx, r: RequestRow, e: EmployeeLite) {
    const actor = requestContext.tenantActor();
    const s = await this.authz.subject(tx);
    const attrs = this.attrsOf(e);
    const isOwner = s.employeeId === e.id || r.requested_by_membership_id === actor.membershipId;
    const reviewing = r.approval_request_id ? await tx.collection('approval_steps').exists({ request_id: r.approval_request_id, decided_by_membership_id: actor.membershipId }) : false;
    const isApprover = s.employeeId !== e.id && (grantsFor(s, 'leave:approve').some((g) => g.roleKey !== 'employee_workspace' && grantCovers(s, g, attrs)) || reviewing || this.levelOf(s) === 'super');
    if (!isOwner && !isApprover) {
      await this.authz.require('leave:read', attrs, tx); // 404 when they cannot even see it
      throw Errors.forbidden();
    }
    return { isOwner, isApprover, self: s.employeeId === e.id };
  }

  /**
   * Changes a request. A pending one is changed in place and its approval starts again (the earlier dates are kept in
   * its history). Approved leave stays as it is until a change to it is approved: the change is a new request, and
   * approving it cancels the original and gives its days back. Rejecting it leaves the original standing.
   */
  async modify(id: string, input: LeaveModifyInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const r = await tx.collection<RequestRow>('leave_requests').findOne({ id });
      if (!r) throw Errors.notFound('Leave request');
      const e = await this.employee(tx, r.employee_id);
      await checkFormRules(tx, 'leave_request', input as Record<string, unknown>, ['reason']);
      await tx.collection('employees').lock({ id: e.id });
      const { isApprover, self } = await this.rolesOn(tx, r, e);
      if (r.status !== 'pending' && r.status !== 'approved') throw Errors.conflict('invalid_state', `This request is already ${r.status}`);
      if (r.status === 'approved' && !isApprover && r.start_date <= today()) throw Errors.forbidden('Leave that has started can only be changed by your approver or HR');
      if (r.staff_request_id) throw Errors.conflict('change_through_request', 'This leave was applied through Requests: change it there (cancel it and apply again, or correct it when an approver asks for changes).');
      if (r.status === 'approved' && (await tx.collection('leave_requests').exists({ replaces_request_id: id, status: 'pending' }))) {
        throw Errors.conflict('change_pending', 'A change to this leave is already waiting for approval. Cancel that change first.');
      }
      const same = input.leaveTypeId === r.leave_type_id && input.startDate === r.start_date && input.endDate === r.end_date && input.startHalf === r.start_half && input.endHalf === r.end_half;
      if (same && (input.reason ?? null) === (r.reason ?? null) && (!input.approvalRoute || input.approvalRoute === r.approval_route)) throw Errors.badRequest('no_change', 'Nothing was changed');
      if (same && r.status === 'approved') throw Errors.badRequest('no_change', 'The dates and type are the same; approved leave only needs a change of dates or type');
      const wanted = { ...input, approvalRoute: input.approvalRoute ?? r.approval_route ?? undefined, documentIds: input.documentIds?.length ? input.documentIds : r.document_ids ?? [] };
      let ev;
      try {
        ev = await this.evaluate(tx, e, wanted, !self, r);
      } catch (err) {
        // The old route may no longer be allowed (a longer leave, changed rules): fall back to the type's own route.
        if ((err as { code?: string }).code !== 'route_not_allowed' || input.approvalRoute) throw err;
        ev = await this.evaluate(tx, e, { ...wanted, approvalRoute: undefined }, !self, r);
      }
      await this.checkDocuments(tx, wanted.documentIds, ev.docsRequired, r.document_ids ?? []);
      if (await tx.collection('leave_requests').exists({
        employee_id: e.id, id: { $ne: id }, replaces_request_id: { $ne: id }, status: { $in: ['pending', 'approved'] }, start_date: { $lte: input.endDate }, end_date: { $gte: input.startDate },
      })) throw Errors.conflict('overlapping_leave', 'There is already another pending or approved request on these dates');
      const type = ev.type;
      const oldType = (await tx.collection('leave_types').findOne({ id: r.leave_type_id }))!;
      const meta = { leaveTypeCode: type.code, leaveTypeName: type.name, paid: Boolean(type.paid) && !ev.unpaidReason, halfDay: input.startHalf !== 'full' || input.endHalf !== 'full' };
      const days = fromH(ev.daysH);
      const changes = { leaveTypeId: input.leaveTypeId, startDate: input.startDate, endDate: input.endDate, days, route: ev.route };
      const before = { leaveTypeId: r.leave_type_id, startDate: r.start_date, endDate: r.end_date, days: r.days, route: r.approval_route ?? null };
      const routing = {
        approval_route: ev.route, approval_order: ev.route === 'both' ? ev.opts.order : null, policy_version: (type.version as number | undefined) ?? 1,
        policy_snapshot: { code: type.code, name: type.name, policy: ev.ent.policy, approval: ev.ent.approval, annualEntitlement: ev.ent.annualEntitlement, reviewers: ev.view.reviewers },
        reviewer_hr_workspace_id: ev.route !== 'super' ? ev.opts.authorities.hr?.hrWorkspaceId ?? null : null, reviewer_hr_company: ev.route !== 'super' ? Boolean(ev.opts.authorities.hr?.company) : false,
        document_ids: wanted.documentIds,
        unpaid: ev.unpaidReason ? true : null, unpaid_reason: ev.unpaidReason,
      };
      if (r.status === 'pending') {
        if (r.approval_request_id) await this.approvals.cancel(tx, r.approval_request_id);
        const by = await this.actorName(tx);
        const history = [...(r.modifications ?? []), {
          at: new Date(), by, by_membership_id: actor.membershipId, leave_type_id: r.leave_type_id, leave_type_name: oldType.name,
          start_date: r.start_date, end_date: r.end_date, start_half: r.start_half, end_half: r.end_half, days: r.days, reason: r.reason ?? null, route: r.approval_route ?? null,
        }];
        await tx.collection('leave_requests').updateOne({ id, status: 'pending' }, { $set: {
          leave_type_id: input.leaveTypeId, start_date: input.startDate, end_date: input.endDate, start_half: input.startHalf, end_half: input.endHalf, days, reason: input.reason ?? null, modifications: history, ...routing,
        } });
        const approvalId = await this.approvals.start(tx, {
          resourceType: 'leave_request', resourceId: id, subjectEmployeeId: e.id, steps: this.stepsFor(ev.route, ev),
          summary: `${e.name} changed a request: ${type.name}, ${range(input.startDate, input.endDate)} (${days} days), was ${oldType.name}, ${range(r.start_date, r.end_date)}${input.reason ? `. "${input.reason}"` : ''}`,
          meta,
        });
        await tx.collection('leave_requests').updateOne({ id }, { $set: { approval_request_id: approvalId } });
        if (input.customFields) await this.customFields.save('leave_request', id, input.customFields, { tx });
        await this.audit.record(tx, { action: 'leave_request.modified', resourceType: 'leave_request', resourceId: id, changes, metadata: { before, restartedApproval: true } });
        await this.outbox.publish(tx, actor.tenantId, 'leave.requested', { leaveRequestId: id, employeeId: e.id });
        return this.loadRequest(tx, id);
      }
      const row = await tx.collection('leave_requests').insert({
        employee_id: e.id, leave_type_id: input.leaveTypeId, start_date: input.startDate, end_date: input.endDate, start_half: input.startHalf, end_half: input.endHalf,
        days, reason: input.reason ?? null, requested_by_membership_id: actor.membershipId, replaces_request_id: id, hr_workspace_id: e.hr_workspace_id, ...routing,
      });
      const approvalId = await this.approvals.start(tx, {
        resourceType: 'leave_request', resourceId: row.id, subjectEmployeeId: e.id, steps: this.stepsFor(ev.route, ev),
        summary: `${e.name} wants to change approved leave: ${type.name}, ${range(input.startDate, input.endDate)} (${days} days) instead of ${oldType.name}, ${range(r.start_date, r.end_date)} (${r.days} days)${input.reason ? `. "${input.reason}"` : ''}`,
        meta,
      });
      await tx.collection('leave_requests').updateOne({ id: row.id }, { $set: { approval_request_id: approvalId } });
      // Custom fields of the Leave request form (Form management, issue #91), saved with the request.
      if (input.customFields) await this.customFields.save('leave_request', row.id as string, input.customFields, { tx, creating: true });
      await this.audit.record(tx, { action: 'leave_request.change_requested', resourceType: 'leave_request', resourceId: row.id, changes, metadata: { replaces: id, before } });
      await this.outbox.publish(tx, actor.tenantId, 'leave.requested', { leaveRequestId: row.id, employeeId: e.id });
      return this.loadRequest(tx, row.id as string);
    });
  }

  async previewModify(id: string, input: LeaveModifyInput) {
    return this.db.tenant(async (tx) => {
      const r = await tx.collection<RequestRow>('leave_requests').findOne({ id });
      if (!r) throw Errors.notFound('Leave request');
      const e = await this.employee(tx, r.employee_id);
      const { self } = await this.rolesOn(tx, r, e);
      const wanted = { ...input, approvalRoute: input.approvalRoute ?? r.approval_route ?? undefined };
      try {
        return (await this.evaluate(tx, e, wanted, !self, r)).view;
      } catch (err) {
        if ((err as { code?: string }).code !== 'route_not_allowed' || input.approvalRoute) throw err;
        return (await this.evaluate(tx, e, { ...wanted, approvalRoute: undefined }, !self, r)).view;
      }
    });
  }

  /** Cancels approved leave that an approved change replaces, giving its days back. */
  private async retire(tx: TenantTx, id: string, by: string) {
    const o = await tx.collection<RequestRow>('leave_requests').findOne({ id });
    if (!o || !(await tx.collection('leave_requests').updateOne({ id, status: 'approved' }, { $set: { status: 'cancelled', cancelled_at: new Date(), cancel_reason: 'Replaced by an approved change' } }))) return;
    if (!o.unpaid) await tx.collection('leave_ledger').insert({
      employee_id: o.employee_id, leave_type_id: o.leave_type_id, leave_year: yearOf(o.start_date), kind: 'reversal', quantity: balanceDays(o),
      effective_on: o.start_date, leave_request_id: id, note: 'Replaced by an approved change', created_by: requestContext.tenantActor().userId,
    });
    await this.attendance.recomputeFor(tx, o.employee_id, o.start_date, o.end_date);
    await this.audit.record(tx, { action: 'leave_request.replaced', resourceType: 'leave_request', resourceId: id, metadata: { by } });
  }

  /**
   * Leave requests. scope=mine (default without an employee): the caller's own. scope=visible: everyone whose leave
   * the caller may see. scope=review: the requests waiting for the caller's decision (as an HR Workspace or the Super
   * Workspace), wherever the person sits.
   */
  async listRequests(q: { employeeId?: string; status?: string; from?: string; to?: string; scope?: 'mine' | 'visible' | 'review'; leaveTypeId?: string; hrWorkspaceId?: string; limit: number }) {
    return this.db.tenant(async (tx) => {
      const and: Record<string, unknown>[] = [];
      if (q.scope === 'review') {
        const ids = await this.approvals.waitingForMe(tx, 'leave_request');
        and.push({ id: { $in: ids } });
      } else if (q.scope === 'mine' || (!q.employeeId && q.scope !== 'visible')) {
        and.push({ employee_id: await this.myEmployeeId(tx) });
      } else {
        const visible = await this.visibleEmployeeIds(tx, 'leave:read');
        // Requests sent to an HR Workspace the caller runs are theirs to see, wherever the person sits.
        const s = await this.authz.subject(tx);
        const reach = this.hrReach(s);
        and.push({ $or: [{ employee_id: { $in: visible } }, ...(reach.hrWorkspaceIds.length ? [{ reviewer_hr_workspace_id: { $in: reach.hrWorkspaceIds } }] : [])] });
        if (q.employeeId) and.push({ employee_id: q.employeeId });
      }
      if (q.status) and.push({ status: q.status });
      if (q.leaveTypeId) and.push({ leave_type_id: q.leaveTypeId });
      if (q.hrWorkspaceId) and.push({ $or: [{ hr_workspace_id: q.hrWorkspaceId }, { reviewer_hr_workspace_id: q.hrWorkspaceId }] });
      if (q.from) and.push({ end_date: { $gte: q.from } });
      if (q.to) and.push({ start_date: { $lte: q.to } });
      const rows = await tx.collection('leave_requests').find({ $and: and }, { sort: { start_date: -1, created_at: -1 }, limit: q.limit });
      return this.requestViews(tx, rows);
    });
  }

  async getRequest(id: string) {
    return this.db.tenant(async (tx) => {
      const r = await tx.collection<RequestRow>('leave_requests').findOne({ id });
      if (!r) throw Errors.notFound('Leave request');
      await this.mayRead(tx, r);
      return this.loadRequest(tx, id);
    });
  }

  /** The person, anyone whose leave access covers them, or anyone asked to review it. */
  private async mayRead(tx: TenantTx, r: RequestRow & { reviewer_hr_workspace_id?: string | null }) {
    const s = await this.authz.subject(tx);
    if (s.employeeId === r.employee_id) return;
    if (r.approval_request_id) {
      const actor = requestContext.tenantActor();
      if (await tx.collection('approval_steps').exists({ request_id: r.approval_request_id, decided_by_membership_id: actor.membershipId })) return;
      if ((await this.approvals.waitingForMe(tx, 'leave_request')).includes(r.id)) return;
    }
    if (r.reviewer_hr_workspace_id && this.hrReach(s).hrWorkspaceIds.includes(r.reviewer_hr_workspace_id)) return;
    await this.authz.require('leave:read', this.attrsOf(await this.employee(tx, r.employee_id)), tx);
  }

  private async loadRequest(tx: TenantTx, id: string) {
    const row = (await this.requestViews(tx, [(await tx.collection('leave_requests').findOne({ id }))!]))[0]!;
    const r = (await tx.collection('leave_requests').findOne({ id }))!;
    const docs = await fieldById(tx, 'comm_files', (r.document_ids as string[] | undefined) ?? []);
    return {
      ...row,
      approvalTrail: row.approvalId ? await this.approvals.trail(tx, row.approvalId) : [],
      policyVersion: (r.policy_version as number | undefined) ?? null,
      policySnapshot: r.policy_snapshot ?? null,
      documents: ((r.document_ids as string[] | undefined) ?? []).map((f) => ({ id: f, name: docs.get(f) ?? 'Document', href: `/leave-documents/${id}/${f}` })),
    };
  }

  /** Leave requests as the API shows them, with each authority's decision and the overall status. */
  private async requestViews(tx: TenantTx, requests: Doc[]) {
    const people = await employeeNames(tx, requests.map((r) => r.employee_id));
    const types = new Map((await tx.collection('leave_types').find({ id: { $in: [...new Set(requests.map((r) => r.leave_type_id))] } })).map((t) => [t.id as string, t]));
    const requesters = await membershipUserNames(tx, requests.map((r) => r.requested_by_membership_id));
    const hrNames = await fieldById(tx, 'hr_workspaces', requests.flatMap((r) => [r.hr_workspace_id, r.reviewer_hr_workspace_id]));
    const penalties = new Map((await tx.collection('attendance_penalties').find({ leave_request_id: { $in: requests.map((r) => r.id) }, kind: 'same_day_leave' })).map((p) => [p.leave_request_id as string, p]));
    const approvalIds = requests.map((r) => r.approval_request_id).filter(Boolean);
    const steps = approvalIds.length ? await tx.collection('approval_steps').find({ request_id: { $in: approvalIds } }, { sort: { seq: 1 } }) : [];
    const deciders = await membershipUserNames(tx, steps.map((st) => st.decided_by_membership_id));
    const waiting = await this.approvals.waitingOn(tx, requests.filter((r) => r.status === 'pending').map((r) => r.approval_request_id));
    const label = { manager: 'Manager', hr: 'HR Workspace', super: 'Super Workspace', other: 'Approver' } as Record<string, string>;
    return requests
      .filter((r) => people.has(r.employee_id) && types.has(r.leave_type_id))
      .map((r) => {
        const e = people.get(r.employee_id)!;
        const t = types.get(r.leave_type_id)!;
        // One line per authority: the last decision of its steps, or where it stands.
        const mine = steps.filter((st) => st.request_id === r.approval_request_id);
        const authorities = [...new Set(mine.map((st) => (st.authority as string | undefined) ?? (st.kind === 'manager' || st.kind === 'skip_level_manager' ? 'manager' : /super/.test(st.approver_role_key ?? '') ? 'super' : /hr/.test(st.approver_role_key ?? '') ? 'hr' : 'other')))].map((a) => {
          const of = mine.filter((st) => ((st.authority as string | undefined) ?? (st.kind === 'manager' || st.kind === 'skip_level_manager' ? 'manager' : /super/.test(st.approver_role_key ?? '') ? 'super' : /hr/.test(st.approver_role_key ?? '') ? 'hr' : 'other')) === a);
          const last = of[of.length - 1]!;
          const status = of.some((st) => st.status === 'rejected') ? 'rejected' : of.every((st) => st.status === 'approved' || st.status === 'skipped') ? 'approved' : of.some((st) => st.status === 'pending') ? 'pending' : of.some((st) => st.status === 'waiting') ? 'waiting' : 'cancelled';
          const decided = of.find((st) => st.status === 'rejected') ?? [...of].reverse().find((st) => st.status === 'approved');
          return {
            authority: a, label: a === 'hr' && last.approver_hr_workspace_id ? `HR Workspace: ${hrNames.get(last.approver_hr_workspace_id) ?? ''}`.trim() : label[a] ?? a,
            status, decidedBy: decided ? deciders.get(decided.decided_by_membership_id) ?? null : null, decidedAt: decided?.decided_at ?? null, comment: (decided?.comment as string | null) ?? null,
            escalated: of.some((st) => !!st.escalated_at),
          };
        });
        return {
          id: r.id as string, reference: leaveRef(r.id), employeeId: r.employee_id as string, employeeName: e.name, employeeCode: e.doc.employee_code as string,
          hrWorkspaceId: (r.hr_workspace_id as string | null) ?? null, hrWorkspaceName: r.hr_workspace_id ? hrNames.get(r.hr_workspace_id) ?? null : null,
          leaveTypeId: r.leave_type_id as string, leaveTypeName: t.name as string, leaveTypeCode: t.code as string, leaveTypeKind: (t.kind as string | undefined) ?? 'standard',
          leaveTypeActive: !t.archived_at, color: t.color as string,
          paid: t.paid !== false && !r.unpaid, unpaidReason: (r.unpaid_reason as LeaveUnpaidReason | null | undefined) ?? null,
          startDate: r.start_date as string, endDate: r.end_date as string, startHalf: r.start_half, endHalf: r.end_half, days: r.days as string, reason: r.reason ?? null,
          status: r.status as string, approvalId: (r.approval_request_id as string | null) ?? null,
          approvalRoute: (r.approval_route as LeaveAuthority | null) ?? null, approvalRouteLabel: r.approval_route ? LEAVE_AUTHORITY_LABELS[r.approval_route as LeaveAuthority] : r.staff_request_id ? 'The people looped into the request' : 'Earlier approval chain',
          staffRequestId: (r.staff_request_id as string | null) ?? null, applicationForm: (r.application_form as Record<string, unknown> | null) ?? null,
          approvalOrder: (r.approval_order as string | null) ?? null,
          reviewerHrWorkspaceName: r.reviewer_hr_workspace_id ? hrNames.get(r.reviewer_hr_workspace_id) ?? null : r.reviewer_hr_company ? 'Company HR team' : null,
          authorities, documentCount: ((r.document_ids as string[] | undefined) ?? []).length,
          createdAt: r.created_at, decidedAt: r.decided_at ?? null, cancelledAt: r.cancelled_at ?? null, cancelReason: r.cancel_reason ?? null,
          requestedBy: requesters.get(r.requested_by_membership_id) ?? null, sameDay: Boolean(r.same_day), appliedOn: (r.applied_on as string | null) ?? null,
          replacesRequestId: (r.replaces_request_id as string | null) ?? null,
          modifications: ((r.modifications as Doc[] | undefined) ?? []).map((m) => ({
            at: m.at, by: (m.by as string | null) ?? null, leaveTypeName: (m.leave_type_name as string | null) ?? null,
            startDate: m.start_date as string, endDate: m.end_date as string, days: m.days as string, reason: (m.reason as string | null) ?? null,
          })),
          penalty: penalties.has(r.id)
            ? (({ id, value, source, status, status_reason }) => ({ id: id as string, days: value as string, source: source as string, status: status as string, statusReason: (status_reason as string | null) ?? null }))(penalties.get(r.id)!)
            : null,
          waitingOn: r.status === 'pending' && r.approval_request_id ? waiting.get(r.approval_request_id) ?? null : null,
        };
      });
  }

  /** Who is away in a date range, for team calendars. Limited to records the caller can read. */
  async whoIsAway(from: string, to: string) {
    return this.db.tenant(async (tx) => {
      const rows = await tx.collection('leave_requests').find(
        { status: { $in: ['approved', 'pending'] }, end_date: { $gte: from }, start_date: { $lte: to }, employee_id: { $in: await this.visibleEmployeeIds(tx, 'leave:read') } },
        { sort: { start_date: 1 }, limit: 500 },
      );
      return this.requestViews(tx, rows);
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Documents
  // ---------------------------------------------------------------------------------------------------------

  /** Uploads a supporting document for an application (checked and stored like other attachments). */
  uploadDocument(file: UploadedFile | undefined) {
    return this.files.upload(file);
  }

  /** A short download link for a document on a request the caller may see. */
  documentLink(requestId: string, fileId: string) {
    return this.db.tenant(async (tx) => {
      const r = await tx.collection<RequestRow>('leave_requests').findOne({ id: requestId });
      if (!r || !((r.document_ids ?? []) as string[]).includes(fileId)) throw Errors.notFound('Document');
      await this.mayRead(tx, r);
      await this.audit.record(tx, { action: 'leave_document.downloaded', resourceType: 'leave_request', resourceId: requestId, metadata: { fileId } });
      return this.storage.sign(fileId, 300, 'comm');
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Dashboards and reports
  // ---------------------------------------------------------------------------------------------------------

  /** The people a Super Workspace or HR Workspace dashboard covers. */
  private async scopePeople(tx: TenantTx, hrWorkspaceId?: string, departmentId?: string): Promise<EmployeeLite[]> {
    const scope = await this.authz.filter('leave:read', EMPLOYEE_FIELDS, tx);
    const and: Doc[] = [scope, { status: { $ne: 'exited' } }];
    if (hrWorkspaceId) and.push({ hr_workspace_id: hrWorkspaceId });
    if (departmentId) and.push({ current_department_id: departmentId });
    return loadPeople(tx, { $and: and }, { sort: { first_name: 1, last_name: 1 }, limit: 5000 });
  }

  /**
   * The Super Workspace and HR Workspace leave dashboard, within the caller's scope: leave types, allocations,
   * applications by status, upcoming leave, utilisation by type and (for the Super Workspace) by HR Workspace.
   */
  async dashboard(q: z.infer<typeof leaveReportQuery>) {
    const year = q.year ?? yearOf(today());
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const level = this.levelOf(s);
      const reach = this.hrReach(s);
      const book = await loadBook(tx, { includeInactive: true });
      const visibleTypes = new Set((await this.listTypesIn(tx, true)).map((t) => t.id as string));
      const people = await this.scopePeople(tx, q.hrWorkspaceId);
      const ids = people.map((p) => p.id);
      const requests = await tx.collection('leave_requests').find({
        $or: [{ employee_id: { $in: ids } }, ...(reach.hrWorkspaceIds.length ? [{ reviewer_hr_workspace_id: { $in: reach.hrWorkspaceIds } }] : [])],
        start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` },
      });
      const waiting = new Set(await this.approvals.waitingForMe(tx, 'leave_request'));
      const ledger = await tx.collection('leave_ledger').find({ employee_id: { $in: ids }, leave_year: year }, { projection: { leave_type_id: 1, kind: 1, quantity: 1, employee_id: 1 } });
      const t0 = today();
      const in30 = addDays(t0, 30);
      const upcomingRows = requests.filter((r) => r.status === 'approved' && r.end_date >= t0 && r.start_date <= in30).sort((a, b) => cmp(a.start_date, b.start_date)).slice(0, 20);
      const byType = book.types.filter((t) => visibleTypes.has(t.id)).map((t) => {
        const credited = sumBy(ledger.filter((l) => l.leave_type_id === t.id && l.kind === 'adjustment'), (l) => l.quantity);
        const taken = -sumBy(ledger.filter((l) => l.leave_type_id === t.id && (l.kind === 'taken' || l.kind === 'reversal')), (l) => l.quantity);
        const holders = people.filter((e) => entitlementsOf(book, e).has(t.id)).length;
        const rs = requests.filter((r) => r.leave_type_id === t.id);
        return {
          id: t.id as string, code: t.code as string, name: t.name as string, color: t.color as string, active: !t.archived_at, holders,
          credited: fromH(credited), taken: fromH(taken), utilisation: credited > 0 ? Math.round((taken / credited) * 1000) / 10 : null,
          pending: rs.filter((r) => r.status === 'pending').length, approved: rs.filter((r) => r.status === 'approved').length, rejected: rs.filter((r) => r.status === 'rejected').length,
        };
      });
      const hrWorkspaces = level === 'super'
        ? await tx.collection('hr_workspaces').find({ status: 'active' }, { sort: { name: 1 } })
        : await tx.collection('hr_workspaces').find({ id: { $in: reach.hrWorkspaceIds } }, { sort: { name: 1 } });
      const byHrWorkspace = [...hrWorkspaces.map((w) => ({ id: w.id as string | null, name: w.name as string })), { id: null, name: 'Central group (no HR Workspace)' }]
        .filter((w) => level === 'super' || w.id || reach.company)
        .map((w) => {
          const mem = new Set(people.filter((p) => p.hr_workspace_id === w.id).map((p) => p.id));
          const rs = requests.filter((r) => mem.has(r.employee_id));
          return {
            id: w.id, name: w.name, employees: mem.size,
            types: book.types.filter((t) => !t.archived_at && availableTo(book, t.id, w.id)).map((t) => t.name as string),
            pending: rs.filter((r) => r.status === 'pending').length, approved: rs.filter((r) => r.status === 'approved').length, rejected: rs.filter((r) => r.status === 'rejected').length,
            takenDays: fromH(-sumBy(ledger.filter((l) => mem.has(l.employee_id) && (l.kind === 'taken' || l.kind === 'reversal')), (l) => l.quantity)),
          };
        });
      return {
        year, level,
        hrWorkspaces: hrWorkspaces.map((w) => ({ id: w.id as string, name: w.name as string })),
        reach: { company: level === 'super' || reach.company, hrWorkspaceIds: reach.hrWorkspaceIds },
        counts: {
          types: byType.length, activeTypes: byType.filter((t) => t.active).length, inactiveTypes: byType.filter((t) => !t.active).length,
          allocations: book.allocations.filter((a) => visibleTypes.has(a.leave_type_id)).length, employees: people.length,
          pending: requests.filter((r) => r.status === 'pending').length, waitingForMe: waiting.size,
          approved: requests.filter((r) => r.status === 'approved').length, rejected: requests.filter((r) => r.status === 'rejected').length,
          cancelled: requests.filter((r) => r.status === 'cancelled').length,
          onLeaveToday: requests.filter((r) => r.status === 'approved' && r.start_date <= t0 && r.end_date >= t0).length,
        },
        upcoming: await this.requestViews(tx, upcomingRows),
        byType,
        byHrWorkspace,
      };
    });
  }

  /** Leave reports: allocation and utilisation by leave type, department and employee, and applications by status. */
  async report(q: z.infer<typeof leaveReportQuery>) {
    const year = q.year ?? yearOf(today());
    return this.db.tenant(async (tx) => {
      const book = await loadBook(tx, { includeInactive: true });
      const visibleTypes = new Set((await this.listTypesIn(tx, true)).map((t) => t.id as string));
      const types = book.types.filter((t) => visibleTypes.has(t.id) && (!q.leaveTypeId || t.id === q.leaveTypeId));
      const people = await this.scopePeople(tx, q.hrWorkspaceId, q.departmentId);
      const ids = people.map((p) => p.id);
      const ledger = await tx.collection('leave_ledger').find({ employee_id: { $in: ids }, leave_year: year }, { projection: { employee_id: 1, leave_type_id: 1, kind: 1, quantity: 1 } });
      const requests = await tx.collection('leave_requests').find({ employee_id: { $in: ids }, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { employee_id: 1, leave_type_id: 1, status: 1, days: 1 } });
      const departments = await fieldById(tx, 'departments', people.map((p) => p.department_id));
      const hrNames = await fieldById(tx, 'hr_workspaces', people.map((p) => p.hr_workspace_id));
      const key = (e: string, t: string) => `${e}|${t}`;
      const credited = new Map<string, number>();
      const taken = new Map<string, number>();
      for (const l of ledger) {
        const k = key(l.employee_id, l.leave_type_id);
        if (l.kind === 'adjustment') credited.set(k, (credited.get(k) ?? 0) + toH(l.quantity));
        if (l.kind === 'taken' || l.kind === 'reversal') taken.set(k, (taken.get(k) ?? 0) - toH(l.quantity));
      }
      const pending = new Map<string, number>();
      for (const r of requests.filter((x) => x.status === 'pending')) pending.set(key(r.employee_id, r.leave_type_id), (pending.get(key(r.employee_id, r.leave_type_id)) ?? 0) + toH(r.days));
      const held = new Map(people.map((p) => [p.id, entitlementsOf(book, p)]));
      const employees = people.map((p) => {
        const cells: Record<string, { entitlement: string; used: string; pending: string; balance: string }> = {};
        for (const t of types) {
          const k = key(p.id, t.id);
          if (!held.get(p.id)!.has(t.id) && !credited.has(k) && !taken.has(k)) continue;
          const c = credited.get(k) ?? 0;
          const u = taken.get(k) ?? 0;
          cells[t.id] = { entitlement: fromH(c), used: fromH(u), pending: fromH(pending.get(k) ?? 0), balance: fromH(c - u) };
        }
        return { employeeId: p.id, name: p.name, code: p.code, departmentName: p.department_id ? departments.get(p.department_id) ?? null : null, hrWorkspaceName: p.hr_workspace_id ? hrNames.get(p.hr_workspace_id) ?? null : null, cells };
      });
      const deptRows = [...new Set(people.map((p) => p.department_id))].map((d) => {
        const mem = new Set(people.filter((p) => p.department_id === d).map((p) => p.id));
        const c = ledger.filter((l) => mem.has(l.employee_id) && types.some((t) => t.id === l.leave_type_id));
        const cr = sumBy(c.filter((l) => l.kind === 'adjustment'), (l) => l.quantity);
        const tk = -sumBy(c.filter((l) => l.kind === 'taken' || l.kind === 'reversal'), (l) => l.quantity);
        return { departmentId: d, name: d ? departments.get(d) ?? 'Unknown' : 'No department', employees: mem.size, credited: fromH(cr), taken: fromH(tk), utilisation: cr > 0 ? Math.round((tk / cr) * 1000) / 10 : null };
      }).sort((a, b) => cmp(a.name, b.name));
      const typeRows = types.map((t) => {
        const c = ledger.filter((l) => l.leave_type_id === t.id);
        const cr = sumBy(c.filter((l) => l.kind === 'adjustment'), (l) => l.quantity);
        const tk = -sumBy(c.filter((l) => l.kind === 'taken' || l.kind === 'reversal'), (l) => l.quantity);
        const rs = requests.filter((r) => r.leave_type_id === t.id);
        return {
          id: t.id as string, code: t.code as string, name: t.name as string, active: !t.archived_at, holders: people.filter((p) => held.get(p.id)!.has(t.id)).length,
          allocations: book.allocations.filter((a) => a.leave_type_id === t.id && a.target === 'employees').length,
          credited: fromH(cr), taken: fromH(tk), utilisation: cr > 0 ? Math.round((tk / cr) * 1000) / 10 : null,
          pending: rs.filter((r) => r.status === 'pending').length, approved: rs.filter((r) => r.status === 'approved').length, rejected: rs.filter((r) => r.status === 'rejected').length, cancelled: rs.filter((r) => r.status === 'cancelled').length,
        };
      });
      return { year, types: types.map((t) => ({ id: t.id as string, code: t.code as string, name: t.name as string, color: t.color as string })), byType: typeRows, byDepartment: deptRows, employees };
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // HR operations
  // ---------------------------------------------------------------------------------------------------------

  async adjust(input: z.infer<typeof leaveAdjustmentInput>) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, input.employeeId);
      const s = await this.authz.subject(tx);
      // Issue #93: the balances page lists everyone the person may see (leave:read), so a narrower approve scope used
      // to answer "Resource not found" for someone shown right there. Assigning or approving leave for the person lets
      // them adjust it; seeing a balance they may not change gets a plain answer instead of a missing record.
      if (!grantsFor(s, 'leave:read').some((g) => grantCovers(s, g, this.attrsOf(e)))) throw Errors.notFound('Employee');
      if (s.employeeId === e.id) throw Errors.forbidden('You cannot adjust your own leave balance');
      if (!this.mayAdjust(s, e)) throw Errors.forbidden(`You can see this person's balance but may not adjust it. Ask the Super Workspace to give you leave allocation for them.`);
      const adjType = await tx.collection('leave_types').findOne({ id: input.leaveTypeId });
      if (!adjType) throw Errors.badRequest('invalid_leave_type', 'Leave type not found');
      if (isLopType(adjType)) throw Errors.badRequest('quota_free', `${adjType.name as string} needs no leave quota, so there is no balance to adjust.`);
      const year = yearOf(today());
      await tx.collection('leave_ledger').insert({ employee_id: e.id, leave_type_id: input.leaveTypeId, leave_year: year, kind: 'adjustment', quantity: input.quantity, effective_on: today(), note: input.note, created_by: actor.userId });
      await this.audit.record(tx, { action: 'leave_balance.adjusted', resourceType: 'employee', resourceId: e.id, changes: { leaveTypeId: input.leaveTypeId, quantity: input.quantity, note: input.note } });
      await this.notifications.notify(tx, { membershipIds: [e.membership_id], kind: 'leave.adjusted', title: `Your leave balance was adjusted by ${input.quantity} days`, body: input.note, link: '/leave' });
      return { employeeId: e.id, year, balances: await this.balanceRows(tx, e, year) };
    });
  }

  /**
   * Issue #102: other people's leave balances are for the Super Workspace and HR Workspaces only. A team lead in the
   * Employee Workspace approves their team's leave in My Approvals, but does not see or change their balances.
   */
  private employeeLevelOnly(s: Subject) {
    return !s.grants.some((g) => {
      const key = g.roleKey ?? '';
      const level = key === 'super_workspace' ? 'super' : key === 'hr_workspace' ? 'hr' : LEGACY_ROLE_LEVEL[key];
      return level === 'super' || level === 'hr';
    });
  }

  private refuseOthersBalances(s: Subject) {
    if (this.employeeLevelOnly(s)) throw Errors.forbiddenCode('leave_balances_hr_only', 'Leave balances of other people are for HR Workspace and Super Workspace. You can see your own on Leave Management.');
  }

  /** Whether the person may add or deduct days on this employee's balance (assign or approve leave for them). */
  private mayAdjust(s: Subject, e: EmployeeLite) {
    if (s.employeeId === e.id) return false;
    if (this.employeeLevelOnly(s)) return false;
    return (['leave:allocate', 'leave:approve'] as const).some((perm) => grantsFor(s, perm).some((g) => grantCovers(s, g, this.attrsOf(e))));
  }

  async adjustments(q: z.infer<typeof leaveAdjustmentsQuery>) {
    return this.db.tenant(async (tx) => {
      const me = await this.authz.subject(tx);
      // An Employee Workspace sees only its own adjustments (issue #102), also a team lead.
      const visible = (await this.visibleEmployeeIds(tx, 'leave:read')).filter((v) => !this.employeeLevelOnly(me) || v === me.employeeId);
      const filter: Record<string, unknown> = { kind: 'adjustment', employee_id: { $in: q.employeeId ? visible.filter((v) => v === q.employeeId) : visible } };
      if (q.leaveTypeId) filter.leave_type_id = q.leaveTypeId;
      if (q.year) filter.leave_year = q.year;
      const lines = await tx.collection('leave_ledger').find(filter, { sort: { created_at: -1 }, limit: q.limit });
      const people = await employeeNames(tx, lines.map((l) => l.employee_id));
      const types = await fieldById(tx, 'leave_types', lines.map((l) => l.leave_type_id));
      const users = await (await usersTable(tx)).find({ id: { $in: [...new Set(lines.map((l) => l.created_by).filter(Boolean))] } }, { projection: { full_name: 1 } });
      const by = new Map(users.map((u) => [u.id, u.full_name ?? null]));
      return lines.filter((l) => people.has(l.employee_id)).map((l) => ({
        id: l.id as string, employeeId: l.employee_id as string, employeeName: people.get(l.employee_id)!.name, employeeCode: people.get(l.employee_id)!.doc.employee_code as string,
        leaveTypeId: l.leave_type_id as string, leaveTypeName: types.get(l.leave_type_id) ?? null, year: l.leave_year as number, quantity: l.quantity as string,
        note: (l.note as string | null) ?? null, opening: typeof l.accrual_key === 'string' && l.accrual_key.startsWith('OPEN'), by: by.get(l.created_by) ?? null, createdAt: l.created_at,
      }));
    });
  }

  /** Balances of everyone the caller may see, one row per person and one column per leave type they hold. */
  async balanceOverview(q: z.infer<typeof leaveBalanceOverviewQuery>) {
    const year = q.year ?? yearOf(today());
    return this.db.tenant(async (tx) => {
      const scope = await this.authz.filter('leave:read', EMPLOYEE_FIELDS, tx);
      const subject = await this.authz.subject(tx);
      const and: Record<string, unknown>[] = [scope, { status: { $ne: 'exited' } }];
      // An Employee Workspace sees only its own row (issue #102), also a team lead.
      if (this.employeeLevelOnly(subject)) and.push({ id: subject.employeeId ?? '__none__' });
      if (q.departmentId) and.push({ current_department_id: q.departmentId });
      if (q.hrWorkspaceId) and.push({ hr_workspace_id: q.hrWorkspaceId });
      if (q.q) {
        const rx = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        and.push({ $or: [{ first_name: rx }, { last_name: rx }, { preferred_name: rx }, { employee_code: rx }] });
      }
      const all = await loadPeople(tx, { $and: and }, { sort: { first_name: 1, last_name: 1 }, limit: 501 });
      const truncated = all.length > 500;
      const people = all.slice(0, 500);
      const ids = people.map((p) => p.id);
      const book = await loadBook(tx);
      const ledger = await tx.collection('leave_ledger').find({ employee_id: { $in: ids }, leave_year: year }, { projection: { employee_id: 1, leave_type_id: 1, kind: 1, quantity: 1 } });
      const open = await tx.collection('leave_requests').find({ employee_id: { $in: ids }, status: 'pending', unpaid: { $ne: true }, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { employee_id: 1, leave_type_id: 1, days: 1 } });
      const departments = await fieldById(tx, 'departments', people.map((p) => p.department_id));
      const sums = new Map<string, number>();
      // Only typed quantities ('adjustment') and leave taken or given back count; old automatic lines are history.
      const assigned = new Set<string>();
      for (const l of ledger) {
        const k = `${l.employee_id}|${l.leave_type_id}`;
        if (l.kind === 'adjustment') assigned.add(k);
        else if (l.kind !== 'taken' && l.kind !== 'reversal') continue;
        sums.set(k, (sums.get(k) ?? 0) + toH(l.quantity as string));
        if (l.kind === 'taken' || l.kind === 'reversal') sums.set(`${k}|taken`, (sums.get(`${k}|taken`) ?? 0) - toH(l.quantity as string));
      }
      for (const r of open) sums.set(`${r.employee_id}|${r.leave_type_id}|pending`, (sums.get(`${r.employee_id}|${r.leave_type_id}|pending`) ?? 0) + toH(r.days as string));
      const shown = new Set<string>();
      const rows = people.map((e) => {
        const balances: Record<string, { balance: string | null; available: string | null; taken: string; pending: string }> = {};
        for (const [typeId, ent] of entitlementsOf(book, e)) {
          if (isLopType(ent.type)) continue; // no balance: the unpaid leave template needs no quota
          shown.add(typeId);
          const k = `${e.id}|${typeId}`;
          const tracked = assigned.has(k);
          const bal = sums.get(k) ?? 0;
          const pend = sums.get(`${k}|pending`) ?? 0;
          balances[typeId] = { balance: tracked ? fromH(bal) : null, available: tracked ? fromH(bal - pend) : null, taken: fromH(sums.get(`${k}|taken`) ?? 0), pending: fromH(pend) };
        }
        return { employeeId: e.id, name: e.name, code: e.code, departmentId: e.department_id, departmentName: (e.department_id && departments.get(e.department_id)) || null, balances, canAdjust: this.mayAdjust(subject, e) };
      });
      return {
        year, truncated,
        types: book.types.filter((t) => shown.has(t.id)).map((t) => ({ id: t.id as string, code: t.code as string, name: t.name as string, color: t.color as string, kind: (t.kind as string | undefined) ?? 'standard' })),
        rows,
      };
    });
  }

  /**
   * Opening balances for someone already working here when their record is added: one adjustment per leave type
   * that brings this year's balance to what they have available today. Keyed per year, so it is posted once.
   */
  async setOpeningBalances(tx: TenantTx, employeeId: string, balances: { leaveTypeId: string; days: string }[]): Promise<{ leaveTypeId: string; days: string; adjustment: string }[]> {
    const actor = requestContext.tenantActor();
    const on = today();
    const year = yearOf(on);
    const out = [];
    for (const b of balances) {
      const ot = await tx.collection('leave_types').findOne({ id: b.leaveTypeId, archived_at: null }, { projection: { system_key: 1 } });
      if (!ot) throw Errors.badRequest('invalid_leave_type', 'Leave type not found');
      if (isLopType(ot)) continue; // the unpaid leave template has no opening quantity
      const lines = await tx.collection('leave_ledger').find({ employee_id: employeeId, leave_type_id: b.leaveTypeId, leave_year: year, kind: 'adjustment' }, { projection: { quantity: 1 } });
      const delta = toH(b.days) - sumBy(lines, (l) => l.quantity);
      out.push({ leaveTypeId: b.leaveTypeId, days: b.days, adjustment: fromH(delta) });
      if (delta === 0 && lines.length) continue;
      await tx.collection('leave_ledger').insert({
        employee_id: employeeId, leave_type_id: b.leaveTypeId, leave_year: year, kind: 'adjustment', quantity: fromH(delta), effective_on: on,
        accrual_key: `OPEN${year}`, note: `Quantity of ${b.days} days entered when the record was added`, created_by: actor.userId,
      });
    }
    return out;
  }

  /**
   * The hourly leave job: credits set on leave types (every month, quarter or year), carry forward into the new year
   * where a leave rule asks for it, and escalation of applications waiting too long.
   */
  async runScheduled(tx: TenantTx, asOf: string): Promise<number> {
    const posted = await this.creditPeriodic(tx, asOf);
    await this.carryForwardIn(tx, { toYear: yearOf(asOf), automatic: true });
    const pending = await tx.collection('leave_requests').find({ status: 'pending', approval_request_id: { $ne: null }, 'policy_snapshot.approval.escalation.enabled': true });
    const now = Date.now();
    for (const r of pending) {
      const after = Number(r.policy_snapshot?.approval?.escalation?.afterDays ?? 0);
      if (!after || now - new Date(r.created_at).getTime() < after * 86_400_000) continue;
      await this.approvals.escalate(tx, r.approval_request_id, `Waiting more than ${after} days`);
    }
    return posted;
  }

  /**
   * Leave credit every month, quarter or year (issue #83 monthly; quarterly and yearly from 3 December 2026), opt-in
   * per leave type. On the first run of each period, everyone who can use the type and works here gets the type's days
   * as an adjustment line. Someone who joins during a quarter or year gets the share of the months left (counting the
   * month they join) once they are here. Keyed per person, type and period (MONTH2026-12, QTR2026-Q4, YEAR2026), so
   * running again never credits twice; periods before the credit was switched on are skipped. People on probation
   * get nothing of a type the leave rules keep from probation.
   */
  async creditPeriodic(tx: TenantTx, asOf: string): Promise<number> {
    const types = (await tx.collection('leave_types').find({ archived_at: null, $or: [{ credit_days: { $nin: [null, ''] } }, { monthly_credit: { $nin: [null, ''] } }] }))
      .filter((t) => approvalStateOf(t) === 'approved');
    if (!types.length) return 0;
    const book = await loadBook(tx);
    const people = await loadPeople(tx, { status: { $ne: 'exited' }, date_of_joining: { $lte: asOf } });
    let posted = 0;
    const noProbation = new Set(await tx.collection('leave_status_rules').distinct<string>('leave_type_id', { probation: 'no_leave' }));
    for (const t of types) {
      const rule = creditRuleOf(t);
      if (!rule.frequency || !rule.days) continue;
      const period = creditPeriod(rule.frequency, asOf);
      if (rule.from && period < rule.from) continue;
      const { start } = creditPeriodBounds(rule.frequency, asOf);
      const key = creditKey(rule.frequency, period);
      const done = new Set(await tx.collection('leave_ledger').distinct<string>('employee_id', { leave_type_id: t.id, accrual_key: key }));
      const every = rule.frequency === 'monthly' ? 'month' : rule.frequency === 'quarterly' ? 'quarter' : 'year';
      for (const e of people) {
        if (done.has(e.id) || !entitlementsOf(book, e).has(t.id as string)) continue;
        if (e.status === 'probation' && noProbation.has(t.id as string)) continue;
        if (e.last_working_day && e.last_working_day < start) continue;
        const days = creditFor(rule.frequency, rule.days, e.date_of_joining, asOf);
        if (Number(days) <= 0) continue;
        await tx.collection('leave_ledger').insert({
          employee_id: e.id, leave_type_id: t.id, leave_year: yearOf(asOf), kind: 'adjustment', quantity: fromH(toH(days)), effective_on: start < e.date_of_joining ? e.date_of_joining : start,
          accrual_key: key, note: `${rule.frequency === 'monthly' ? 'Monthly' : rule.frequency === 'quarterly' ? 'Quarterly' : 'Yearly'} credit: ${days.replace(/\.00$/, '')} days of ${t.name as string} for the ${every} ${period}${Number(days) < Number(rule.days) ? ' (share of the months left after joining)' : ''}`,
          created_by: null,
        });
        posted++;
      }
    }
    return posted;
  }

  /** Runs escalation now (also hourly), for testing and for an administrator who does not want to wait. */
  async escalateNow() {
    return this.db.tenant(async (tx) => {
      const before = await tx.collection('approval_steps').count({ escalated_at: { $ne: null } });
      await this.runScheduled(tx, today());
      return { escalated: (await tx.collection('approval_steps').count({ escalated_at: { $ne: null } })) - before };
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Manual leave quantities
  // ---------------------------------------------------------------------------------------------------------

  /**
   * Assign Leave Quantities: the people the caller assigns for, one row each, with each leave type they can apply for
   * and the quantity entered by hand for the year (null: Not Assigned).
   */
  quantities(q: { year?: number; leaveTypeId?: string; hrWorkspaceId?: string; q?: string }) {
    const year = q.year ?? yearOf(today());
    return this.db.tenant(async (tx) => {
      const scope = await this.authz.filter('leave:assign', EMPLOYEE_FIELDS, tx);
      const and: Doc[] = [scope, { status: { $ne: 'exited' } }];
      if (q.hrWorkspaceId) and.push({ hr_workspace_id: q.hrWorkspaceId === 'central' ? null : q.hrWorkspaceId });
      if (q.q) {
        const rx = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        and.push({ $or: [{ first_name: rx }, { last_name: rx }, { preferred_name: rx }, { employee_code: rx }] });
      }
      const all = await loadPeople(tx, { $and: and }, { sort: { first_name: 1, last_name: 1 }, limit: 501 });
      const people = all.slice(0, 500);
      const book = await loadBook(tx);
      const visibleTypes = new Set((await this.listTypesIn(tx, false)).map((t) => t.id as string));
      const ids = people.map((p) => p.id);
      const manual = await tx.collection('leave_ledger').find({ employee_id: { $in: ids }, leave_year: year, kind: 'adjustment' }, { projection: { employee_id: 1, leave_type_id: 1, quantity: 1 } });
      const used = await tx.collection('leave_requests').find({ employee_id: { $in: ids }, status: 'approved', unpaid: { $ne: true }, start_date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, { projection: { employee_id: 1, leave_type_id: 1, days: 1 } });
      const departments = await fieldById(tx, 'departments', people.map((p) => p.department_id));
      const hrNames = await fieldById(tx, 'hr_workspaces', people.map((p) => p.hr_workspace_id));
      const shown = new Set<string>();
      const rows = people.map((e) => {
        const cells: Record<string, { assigned: string | null; used: string; remaining: string | null }> = {};
        for (const typeId of entitlementsOf(book, e).keys()) {
          if (!visibleTypes.has(typeId) || (q.leaveTypeId && typeId !== q.leaveTypeId)) continue;
          // The unpaid leave template has no quantity to assign.
          if (isLopType(book.types.find((x) => x.id === typeId))) continue;
          shown.add(typeId);
          const lines = manual.filter((l) => l.employee_id === e.id && l.leave_type_id === typeId);
          const a = lines.length ? sumBy(lines, (l) => l.quantity) : null;
          const u = sumBy(used.filter((r) => r.employee_id === e.id && r.leave_type_id === typeId), (r) => r.days);
          cells[typeId] = { assigned: a === null ? null : fromH(a), used: fromH(u), remaining: a === null ? null : fromH(a - u) };
        }
        return { employeeId: e.id, name: e.name, code: e.code, departmentName: e.department_id ? departments.get(e.department_id) ?? null : null, hrWorkspaceName: e.hr_workspace_id ? hrNames.get(e.hr_workspace_id) ?? null : null, cells };
      });
      return {
        year, truncated: all.length > 500,
        types: book.types.filter((t) => shown.has(t.id)).map((t) => ({ id: t.id as string, code: t.code as string, name: t.name as string, color: t.color as string, visibility: (t.visibility as string | undefined) ?? 'both' })),
        rows,
      };
    });
  }

  /**
   * Sets the quantity of a leave type an employee has for a year, as typed by an administrator. Stored as one
   * adjustment line for the difference, so the ledger keeps the whole history; nothing else ever changes it.
   */
  assignQuantity(input: LeaveQuantityInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, input.employeeId);
      await this.authz.require('leave:assign', this.attrsOf(e), tx);
      const s = await this.authz.subject(tx);
      if (s.employeeId === e.id) throw Errors.forbidden('You cannot assign leave to yourself');
      const book = await loadBook(tx);
      const t = book.types.find((x) => x.id === input.leaveTypeId);
      const visible = new Set((await this.listTypesIn(tx, false)).map((x) => x.id as string));
      if (!t || !visible.has(t.id)) throw Errors.badRequest('invalid_leave_type', 'Leave type not found');
      if (isLopType(t)) throw Errors.badRequest('quota_free', `${t.name} needs no leave quota: people it is switched on for apply for it directly, and every day is unpaid.`);
      if (!entitlementsOf(book, e).has(t.id)) throw Errors.badRequest('not_eligible', `${t.name} is not available to ${e.name}, so there is nothing to assign`);
      await tx.collection('employees').lock({ id: e.id });
      const lines = await tx.collection('leave_ledger').find({ employee_id: e.id, leave_type_id: t.id, leave_year: input.year, kind: 'adjustment' }, { projection: { quantity: 1 } });
      const before = lines.length ? sumBy(lines, (l) => l.quantity) : null;
      const delta = toH(input.quantity) - (before ?? 0);
      if (before !== null && delta === 0) return this.quantityOf(tx, e, t, input.year);
      const name = await this.actorName(tx);
      const note = input.note || `Assigned ${input.quantity} days by ${name ?? 'an administrator'}`;
      await tx.collection('leave_ledger').insert({
        employee_id: e.id, leave_type_id: t.id, leave_year: input.year, kind: 'adjustment', quantity: fromH(delta), effective_on: today(),
        note, created_by: actor.userId,
      });
      await this.audit.record(tx, {
        action: 'leave_quantity.assigned', resourceType: 'employee', resourceId: e.id,
        changes: { quantity: { from: before === null ? null : fromH(before), to: input.quantity } },
        metadata: { leaveTypeId: t.id, leaveType: t.code, year: input.year, byName: name, note: input.note || null },
      });
      await this.notifications.notify(tx, {
        membershipIds: [e.membership_id], kind: 'leave.quantity_assigned', title: `${t.name}: ${input.quantity} days assigned for ${input.year}`,
        body: input.note || `${name ?? 'HR'} assigned you ${input.quantity} days of ${t.name} for ${input.year}.`, link: '/leave',
      });
      return this.quantityOf(tx, e, t, input.year);
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Leave by employment status (issue #89)
  // ---------------------------------------------------------------------------------------------------------

  /** Each leave type's rule by employment status, for the types the caller may assign. */
  statusRules() {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!hasPermission(s, 'leave:assign')) throw Errors.forbidden('Only the Super Workspace and HR set leave rules');
      const types = await this.listTypesIn(tx, false);
      const rules = new Map((await tx.collection('leave_status_rules').find({})).map((r) => [r.leave_type_id as string, r]));
      return types.filter((t) => t.status !== 'inactive' && !isLopType(t)).map((t) => {
        const r = rules.get(t.id as string);
        return {
          leaveTypeId: t.id as string, code: t.code as string, name: t.name as string, kind: (t.kind as string | undefined) ?? 'standard',
          probation: ((r?.probation as string | undefined) ?? (configOf(t).policy.availableDuringProbation ? 'allowed' : 'no_leave')) as 'allowed' | 'no_leave',
          onConfirmationDays: r?.on_confirmation_days != null ? String(r.on_confirmation_days) : null, prorate: !!r?.prorate, updatedAt: iso(r?.updated_at),
          carryForwardPercent: r?.carry_forward_percent ? Number(r.carry_forward_percent) : null,
          carryForwardMaxDays: r?.carry_forward_max_days != null ? String(Number(r.carry_forward_max_days)) : null,
          carryForwardProbation: ((r?.carry_forward_probation as string | undefined) ?? 'exclude') as 'include' | 'exclude',
          carryForwardFromYear: (r?.carry_forward_from_year as number | null | undefined) ?? null,
          approvalState: approvalStateOf(t),
        };
      });
    });
  }

  /** Sets a leave type's rule by employment status (Super Workspace or HR with leave assignment), audited. */
  setStatusRule(leaveTypeId: string, input: LeaveStatusRuleInput) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!hasPermission(s, 'leave:assign')) throw Errors.forbidden('Only the Super Workspace and HR set leave rules');
      const visible = new Set((await this.listTypesIn(tx, false)).map((x) => x.id as string));
      const t = await tx.collection('leave_types').findOne({ id: leaveTypeId, archived_at: null });
      if (!t || !visible.has(t.id)) throw Errors.notFound('Leave type');
      if (isLopType(t)) throw Errors.badRequest('quota_free', `${t.name as string} is unpaid and needs no quota, so it has no probation, confirmation or carry forward rule.`);
      const before = await tx.collection('leave_status_rules').findOne({ leave_type_id: leaveTypeId });
      // Issue #140: each part changed needs its Workspace Permissions switch (unchanged parts may be sent back as they are).
      const wasProbation = (before?.probation as string | undefined) ?? (configOf(t).policy.availableDuringProbation ? 'allowed' : 'no_leave');
      if (input.probation !== wasProbation) await this.requireLeaveSwitch(tx, s, 'unpaid', 'change unpaid leave rules');
      const wasDays = before?.on_confirmation_days != null ? Number(before.on_confirmation_days) : null;
      if ((input.onConfirmationDays === null ? null : Number(input.onConfirmationDays)) !== wasDays || input.prorate !== !!before?.prorate) await this.requireLeaveSwitch(tx, s, 'rules', 'change leave rules');
      const carryTouched = (input.carryForwardPercent !== undefined && (input.carryForwardPercent || null) !== ((before?.carry_forward_percent as number | null | undefined) || null))
        || (input.carryForwardMaxDays !== undefined && (input.carryForwardMaxDays === null ? null : Number(input.carryForwardMaxDays)) !== (before?.carry_forward_max_days != null ? Number(before.carry_forward_max_days) : null))
        || (input.carryForwardProbation !== undefined && input.carryForwardProbation !== ((before?.carry_forward_probation as string | undefined) ?? 'exclude'));
      if (carryTouched) await this.requireLeaveSwitch(tx, s, 'carryForward', 'configure carry forward');
      const row: Doc = { probation: input.probation, on_confirmation_days: input.onConfirmationDays, prorate: input.prorate, updated_by_membership_id: s.membershipId };
      // Carry forward (3 December 2026, item 11): left out of the body means unchanged.
      const carryChanges: Record<string, { from: unknown; to: unknown }> = {};
      if (input.carryForwardPercent !== undefined) {
        const pct = input.carryForwardPercent || null;
        row.carry_forward_percent = pct;
        // Switched on now: the first automatic carry is into next year (last year's days can be carried now with
        // "Carry forward now"). Kept while it stays on.
        row.carry_forward_from_year = pct ? (before?.carry_forward_percent ? before.carry_forward_from_year ?? yearOf(today()) + 1 : yearOf(today()) + 1) : null;
        if ((before?.carry_forward_percent ?? null) !== pct) carryChanges.carryForwardPercent = { from: before?.carry_forward_percent ?? null, to: pct };
      }
      if (input.carryForwardMaxDays !== undefined) {
        row.carry_forward_max_days = input.carryForwardMaxDays;
        const was = before?.carry_forward_max_days != null ? String(Number(before.carry_forward_max_days)) : null;
        if (was !== (input.carryForwardMaxDays === null ? null : String(Number(input.carryForwardMaxDays)))) carryChanges.carryForwardMaxDays = { from: was, to: input.carryForwardMaxDays };
      }
      if (input.carryForwardProbation !== undefined) {
        row.carry_forward_probation = input.carryForwardProbation;
        if ((before?.carry_forward_probation ?? 'exclude') !== input.carryForwardProbation) carryChanges.carryForwardProbation = { from: before?.carry_forward_probation ?? 'exclude', to: input.carryForwardProbation };
      }
      if (before) await tx.collection('leave_status_rules').updateOne({ id: before.id }, { $set: row });
      else await tx.collection('leave_status_rules').insert({ leave_type_id: leaveTypeId, ...row });
      await this.audit.record(tx, {
        action: 'leave_status_rule.changed', resourceType: 'leave_type', resourceId: leaveTypeId,
        changes: { probation: { from: before?.probation ?? null, to: input.probation }, onConfirmationDays: { from: before?.on_confirmation_days != null ? String(before.on_confirmation_days) : null, to: input.onConfirmationDays }, prorate: { from: before?.prorate ?? null, to: input.prorate }, ...carryChanges },
      });
      return { leaveTypeId, ...input, carryForwardFromYear: (row.carry_forward_from_year as number | null | undefined) ?? (before?.carry_forward_from_year as number | null | undefined) ?? null };
    });
  }

  /**
   * The person became permanent (confirmed, or hired with no probation): each leave type with days on confirmation
   * is credited once (keyed CONF<year>), as the rule HR set says. Only types the person can use.
   */
  async creditOnConfirmation(tx: TenantTx, employeeId: string, confirmedOn: string): Promise<{ leaveTypeId: string; days: string }[]> {
    const rules = await tx.collection('leave_status_rules').find({ on_confirmation_days: { $ne: null } });
    if (!rules.length) return [];
    const e = await this.employee(tx, employeeId);
    const book = await loadBook(tx);
    const can = entitlementsOf(book, e);
    const year = yearOf(confirmedOn);
    const out: { leaveTypeId: string; days: string }[] = [];
    for (const r of rules) {
      const t = book.types.find((x) => x.id === r.leave_type_id);
      if (!t || !can.has(t.id)) continue;
      if (await tx.collection('leave_ledger').exists({ employee_id: e.id, leave_type_id: t.id, leave_year: year, accrual_key: `CONF${year}` })) continue;
      const days = confirmationCredit(String(r.on_confirmation_days), confirmedOn, !!r.prorate);
      if (Number(days) <= 0) continue;
      await tx.collection('leave_ledger').insert({
        employee_id: e.id, leave_type_id: t.id, leave_year: year, kind: 'adjustment', quantity: days, effective_on: confirmedOn,
        accrual_key: `CONF${year}`, note: `Credited on becoming permanent: ${days} days of ${t.name as string}${r.prorate ? ' (for the rest of the year)' : ''}`, created_by: null,
      });
      out.push({ leaveTypeId: t.id as string, days });
    }
    if (out.length) {
      await this.audit.record(tx, { action: 'leave.credited_on_confirmation', resourceType: 'employee', resourceId: e.id, metadata: { confirmedOn, credits: out } });
      const names = new Map(book.types.map((t) => [t.id as string, t.name as string]));
      await this.notifications.notify(tx, { membershipIds: [e.membership_id], kind: 'leave.quantity_assigned', title: 'Leave credited now that you are permanent', body: out.map((c) => `${names.get(c.leaveTypeId)}: ${c.days} days`).join(', '), link: '/leave' });
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Carry forward (3 December 2026, item 11)
  // ---------------------------------------------------------------------------------------------------------

  /**
   * "Carry forward now" (HR with leave assignment, Super Workspace): moves the share of last year's unused quantity
   * into the year asked for (default this year), for the people the caller assigns leave for. dryRun shows what would
   * be carried and saves nothing. Each person and type is carried once a year, also when the hourly job ran before.
   */
  runCarryForward(input: CarryForwardRunInput) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!hasPermission(s, 'leave:assign').allowed) throw Errors.forbidden('Only the Super Workspace and HR carry leave forward');
      await this.requireLeaveSwitch(tx, s, 'carryForward', 'carry leave forward');
      const scope = await this.authz.filter('leave:assign', EMPLOYEE_FIELDS, tx);
      const visible = new Set((await this.listTypesIn(tx, false)).map((t) => t.id as string));
      if (input.leaveTypeId && !visible.has(input.leaveTypeId)) throw Errors.notFound('Leave type');
      const toYear = input.toYear ?? yearOf(today());
      if (toYear > yearOf(today())) throw Errors.badRequest('future_year', `${toYear - 1} has not ended yet, so there is nothing to carry forward into ${toYear}`);
      const out = await this.carryForwardIn(tx, { toYear, leaveTypeId: input.leaveTypeId, scope, typeIds: visible, dryRun: input.dryRun, self: s.employeeId ?? null });
      if (!input.dryRun && out.rows.length) {
        await this.audit.record(tx, { action: 'leave.carried_forward', resourceType: 'leave_type', resourceId: input.leaveTypeId ?? null, metadata: { toYear, people: out.rows.length, days: out.total } });
      }
      return out;
    });
  }

  /**
   * Carries forward into toYear from the year before, for every leave type with a carry forward rule: the share of
   * what is left (assigned minus approved leave of that year) rounded down to a half day, at most the cap. People
   * still on probation get it only when the rule includes them; people with no quantity assigned last year get
   * nothing (there is nothing left to carry). Posted as an adjustment line keyed CF<year>, so it is never doubled.
   * automatic: the hourly job, only from the year the rule says (switching it on never back-dates).
   */
  async carryForwardIn(tx: TenantTx, o: { toYear: number; automatic?: boolean; leaveTypeId?: string; scope?: Doc; typeIds?: Set<string>; dryRun?: boolean; self?: string | null }) {
    type Row = { employeeId: string; name: string; code: string; leaveTypeId: string; leaveTypeName: string; left: string; percent: number; days: string; probation: boolean };
    const rows: Row[] = [];
    const skipped: { employeeId: string; name: string; leaveTypeName: string; reason: string }[] = [];
    const rules = (await tx.collection('leave_status_rules').find({ carry_forward_percent: { $gt: 0 }, ...(o.leaveTypeId ? { leave_type_id: o.leaveTypeId } : {}) }))
      .filter((r) => (!o.typeIds || o.typeIds.has(r.leave_type_id as string)) && (!o.automatic || (r.carry_forward_from_year ?? 0) <= o.toYear));
    if (!rules.length) return { toYear: o.toYear, fromYear: o.toYear - 1, rows, skipped, total: '0', dryRun: Boolean(o.dryRun) };
    const fromYear = o.toYear - 1;
    const key = `CF${o.toYear}`;
    const book = await loadBook(tx);
    const people = await loadPeople(tx, { $and: [o.scope ?? {}, { status: { $ne: 'exited' } }, { date_of_joining: { $lte: `${fromYear}-12-31` } }] });
    const ids = people.map((p) => p.id);
    const typeIds = rules.map((r) => r.leave_type_id as string);
    const ledger = await tx.collection('leave_ledger').find({ employee_id: { $in: ids }, leave_type_id: { $in: typeIds }, $or: [{ leave_year: fromYear, kind: 'adjustment' }, { leave_year: o.toYear, accrual_key: key }] }, { projection: { employee_id: 1, leave_type_id: 1, quantity: 1, leave_year: 1, accrual_key: 1 } });
    const used = await tx.collection('leave_requests').find({ employee_id: { $in: ids }, leave_type_id: { $in: typeIds }, status: 'approved', unpaid: { $ne: true }, start_date: { $gte: `${fromYear}-01-01`, $lte: `${fromYear}-12-31` } }, { projection: { employee_id: 1, leave_type_id: 1, days: 1 } });
    let total = 0;
    for (const r of rules) {
      const t = book.types.find((x) => x.id === r.leave_type_id);
      if (!t || approvalStateOf(t) !== 'approved') continue;
      const pct = Number(r.carry_forward_percent);
      const cap = r.carry_forward_max_days != null ? Number(r.carry_forward_max_days) : null;
      const withProbation = r.carry_forward_probation === 'include';
      for (const e of people) {
        if (!entitlementsOf(book, e).has(t.id as string)) continue;
        const mine = ledger.filter((l) => l.employee_id === e.id && l.leave_type_id === t.id);
        if (mine.some((l) => l.leave_year === o.toYear && l.accrual_key === key)) continue;
        const assigned = mine.filter((l) => l.leave_year === fromYear);
        if (!assigned.length) continue;
        if (e.id === o.self) continue;
        const left = sumBy(assigned, (l) => l.quantity) - sumBy(used.filter((u) => u.employee_id === e.id && u.leave_type_id === t.id), (u) => u.days);
        if (e.status === 'probation' && !withProbation) {
          if (left > 0) skipped.push({ employeeId: e.id, name: e.name, leaveTypeName: t.name as string, reason: 'On probation: the rule does not carry forward for people on probation' });
          continue;
        }
        const days = carryForwardDays(left / 100, pct, cap);
        if (days <= 0) continue;
        const qty = fromH(Math.round(days * 100));
        rows.push({ employeeId: e.id, name: e.name, code: e.code, leaveTypeId: t.id as string, leaveTypeName: t.name as string, left: fromH(left), percent: pct, days: qty, probation: e.status === 'probation' });
        total += days;
        if (o.dryRun) continue;
        await tx.collection('leave_ledger').insert({
          employee_id: e.id, leave_type_id: t.id, leave_year: o.toYear, kind: 'adjustment', quantity: qty, effective_on: `${o.toYear}-01-01`, accrual_key: key,
          note: `Carried forward from ${fromYear}: ${qty} of ${fromH(left)} days left (${pct}%${cap !== null ? `, at most ${cap}` : ''})`, created_by: null,
        });
        await this.notifications.notify(tx, { membershipIds: [e.membership_id], kind: 'leave.quantity_assigned', title: `${t.name as string}: ${qty} days carried forward into ${o.toYear}`, body: `${pct}% of the ${fromH(left)} days you had left in ${fromYear}.`, link: '/leave' });
      }
    }
    return { toYear: o.toYear, fromYear, rows, skipped, total: total.toFixed(2), dryRun: Boolean(o.dryRun) };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Comp-off requests (issue #89)
  // ---------------------------------------------------------------------------------------------------------

  private async compOffType(tx: TenantTx) {
    const t = await tx.collection('leave_types').findOne({ kind: 'comp_off', archived_at: null, status: { $ne: 'inactive' } });
    if (!t) throw Errors.badRequest('no_comp_off_type', 'Comp-off is not set up yet: ask HR to add the Compensatory Off leave type in Leave management');
    return t;
  }

  /** The employee asks for comp-off for a weekly off or holiday they worked. Their manager (or HR) approves it. */
  requestCompOff(input: CompOffRequestInput) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const e = await this.employee(tx, await this.myEmployeeId(tx));
      if (e.status === 'exited') throw Errors.badRequest('employee_exited', 'You have left');
      const day = today();
      if (input.workDate > day) throw Errors.badRequest('future_date', 'Ask for comp-off after the day you worked');
      if (input.workDate < addDays(day, -COMP_OFF_WINDOW_DAYS)) throw Errors.badRequest('too_old', `Comp-off can be asked for within ${COMP_OFF_WINDOW_DAYS} days of the day worked`);
      if (input.workDate < e.date_of_joining) throw Errors.badRequest('before_joining', 'That day is before you joined');
      const cal = await this.baseCalendarFor(tx, e);
      // 3 December 2026: with attendance on, the day's attendance record decides (weekly off settings, the person's own
      // WO days, schedule entries and holidays are all in it) and an actual check-in that day is needed.
      const tracked = (await loadEntitlements(tx)).features.has('attendance_basic');
      if (tracked) await this.attendance.recomputeFor(tx, e.id, input.workDate, input.workDate);
      const att = await tx.collection('attendance_days').findOne({ employee_id: e.id, work_date: input.workDate }, { projection: { worked_minutes: 1, first_in: 1, day_type: 1 } }).catch(() => undefined);
      let holiday: boolean;
      let weeklyOff: boolean;
      // A work schedule entry for the day (issue #93) decides before the calendar.
      const found = personSchedule(await loadScheduleRules(tx, input.workDate, input.workDate), { id: e.id, hrWorkspaceId: e.hr_workspace_id ?? null })(input.workDate);
      // Work from home alone does not change whether the day is off (issue #191).
      const entry = found && !wfhOnly(found) ? found : null;
      if (tracked && att) {
        holiday = att.day_type === 'holiday';
        weeklyOff = att.day_type === 'weekly_off';
      } else {
        const weekday = new Date(`${input.workDate}T00:00:00Z`).getUTCDay();
        holiday = entry ? entry.day_type === 'holiday' : cal.holidays.has(input.workDate);
        weeklyOff = entry ? entry.day_type === 'weekly_off' : cal.weeklyOffs.includes(weekday);
      }
      if (!holiday && !weeklyOff) throw Errors.badRequest('working_day', 'Comp-off is for working on a weekly off (such as Sunday) or a holiday; that day is a working day');
      const t = await this.compOffType(tx);
      if (tracked && !(att?.first_in || (att?.worked_minutes as number | undefined))) {
        throw Errors.badRequest('not_worked', 'There is no check-in from you on that day. Comp-off is given for a weekly off or holiday you actually worked; ask HR to correct your attendance first if you worked.');
      }
      const holidayName = holiday && entry?.day_type === 'holiday' ? entry.reason : holiday && cal.id ? ((await tx.collection('holidays').findOne({ calendar_id: cal.id, holiday_date: input.workDate }))?.name as string | undefined) ?? null : null;
      const id = (await tx.collection('comp_off_requests').insert({
        employee_id: e.id, leave_type_id: t.id, work_date: input.workDate, day_kind: holiday ? 'holiday' : 'weekly_off', holiday_name: holidayName, days: input.days, reason: input.reason,
        worked_minutes: (att?.worked_minutes as number | undefined) ?? null, requested_by_membership_id: actor.membershipId,
      }).catch(conflictOn('23505', 'already_requested', 'You already asked for comp-off for that day'))).id as string;
      const approvalId = await this.approvals.start(tx, { resourceType: 'comp_off', resourceId: id, subjectEmployeeId: e.id, summary: `Comp-off: ${input.days === '1' ? '1 day' : 'half a day'} for working on ${input.workDate}${holidayName ? ` (${holidayName})` : ''}` });
      await tx.collection('comp_off_requests').updateOne({ id }, { $set: { approval_request_id: approvalId } });
      await this.audit.record(tx, { action: 'comp_off.requested', resourceType: 'employee', resourceId: e.id, metadata: { compOffId: id, workDate: input.workDate, days: input.days } });
      return this.compOffView(tx, (await tx.collection('comp_off_requests').findOne({ id }))!);
    });
  }

  /**
   * Weekly offs and holidays I worked in the comp-off window and have not asked comp-off for (3 December 2026): the
   * dashboard offers to apply for each. Empty when comp-off is not set up or attendance is not used.
   */
  compOffEligible(): Promise<{ available: boolean; days: CompOffEligibleDay[] }> {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!s.employeeId) return { available: false, days: [] };
      const e = await this.employee(tx, s.employeeId);
      if (e.status === 'exited' || !(await loadEntitlements(tx)).features.has('attendance_basic')) return { available: false, days: [] };
      if (!(await tx.collection('leave_types').exists({ kind: 'comp_off', archived_at: null, status: { $ne: 'inactive' } }))) return { available: false, days: [] };
      const tz = ((await tx.collection('tenants').findOne({}, { projection: { timezone: 1 } }))?.timezone as string | undefined) ?? 'UTC';
      const day = zonedTime.localToday(tz);
      const from = addDays(day, -COMP_OFF_WINDOW_DAYS) < e.date_of_joining ? e.date_of_joining : addDays(day, -COMP_OFF_WINDOW_DAYS);
      if (from > day) return { available: true, days: [] };
      // Yesterday and today are brought up to date first (an hourly job keeps the rest current).
      await this.attendance.recomputeFor(tx, e.id, addDays(day, -1) < from ? from : addDays(day, -1), day);
      const worked = await tx.collection('attendance_days').find(
        { employee_id: e.id, work_date: { $gte: from, $lte: day }, day_type: { $in: ['weekly_off', 'holiday'] }, $or: [{ first_in: { $ne: null } }, { worked_minutes: { $gt: 0 } }] },
        { sort: { work_date: -1 }, projection: { work_date: 1, day_type: 1, first_in: 1, last_out: 1, worked_minutes: 1, explanation: 1, shift_template_id: 1 } },
      );
      if (!worked.length) return { available: true, days: [] };
      const dates = worked.map((w) => w.work_date as string);
      // Asked already, here or as a comp-off request in the Requests section.
      const asked = new Set([
        ...(await tx.collection('comp_off_requests').distinct<string>('work_date', { employee_id: e.id, work_date: { $in: dates }, status: { $in: ['pending', 'approved'] } })),
        ...(await tx.collection('staff_requests').distinct<string>('worked_on', { employee_id: e.id, kind: 'comp_off', worked_on: { $in: dates }, status: { $in: ['pending', 'changes_requested', 'approved'] } })),
      ]);
      const shifts = new Map((await tx.collection('shift_templates').find({ id: { $in: [...new Set(worked.map((w) => w.shift_template_id).filter(Boolean))] } }, { projection: { full_day_minutes: 1 } })).map((x) => [x.id as string, x.full_day_minutes as number]));
      const days: CompOffEligibleDay[] = worked.filter((w) => !asked.has(w.work_date as string)).map((w) => {
        const holidayLine = ((w.explanation as string[] | undefined) ?? []).find((x) => x.startsWith('Holiday: '));
        const minutes = (w.worked_minutes as number | null) ?? 0;
        return {
          workDate: w.work_date as string,
          dayKind: w.day_type as 'weekly_off' | 'holiday',
          label: w.day_type === 'holiday' ? (holidayLine ? holidayLine.slice(9).replace(/\.$/, '') : 'Holiday') : WEEKDAY_NAMES[new Date(`${w.work_date as string}T00:00:00Z`).getUTCDay()]!,
          firstIn: w.first_in ? new Date(w.first_in as Date).toISOString() : null,
          lastOut: w.last_out ? new Date(w.last_out as Date).toISOString() : null,
          workedMinutes: minutes,
          suggestedDays: compOffSuggestion(minutes, w.shift_template_id ? shifts.get(w.shift_template_id as string) : undefined),
        };
      });
      return { available: true, days };
    });
  }

  /** My comp-off requests, or (for a manager or HR) the ones of people they approve for. */
  compOffs(q: { scope: 'mine' | 'team' }) {
    return this.db.tenant(async (tx) => {
      if (q.scope === 'mine') {
        const me = await this.myEmployeeId(tx);
        const rows = await tx.collection('comp_off_requests').find({ employee_id: me }, { sort: { created_at: -1 }, limit: 100 });
        return Promise.all(rows.map((r) => this.compOffView(tx, r)));
      }
      const visible = await this.visibleEmployeeIds(tx, 'leave:approve');
      const rows = await tx.collection('comp_off_requests').find({ employee_id: { $in: visible } }, { sort: { status: 1, created_at: -1 }, limit: 300 });
      return Promise.all(rows.map((r) => this.compOffView(tx, r)));
    });
  }

  /**
   * The manager decides from Approvals (or here); HR may decide any comp-off of people it looks after, also when it is
   * waiting for the manager. Approving credits the days to Compensatory Off.
   */
  decideCompOff(id: string, input: z.infer<typeof compOffDecisionInput>) {
    return this.db.tenant(async (tx) => {
      const r = await tx.collection('comp_off_requests').findOne({ id });
      if (!r) throw Errors.notFound('Comp-off request');
      if (r.status !== 'pending') throw Errors.conflict('already_decided', 'This comp-off request was already decided');
      const e = await this.employee(tx, r.employee_id);
      const s = await this.authz.subject(tx);
      if (s.employeeId === e.id) throw Errors.forbidden('You cannot decide your own comp-off');
      const approvers = r.approval_request_id ? await this.approvals.approversOf(tx, r.approval_request_id) : [];
      if (approvers.includes(s.membershipId)) return { via: 'approval' as const, approvalId: r.approval_request_id as string };
      await this.authz.require('leave:approve', this.attrsOf(e), tx);
      if (!hasPermission(s, 'leave:assign')) throw Errors.forbidden('Only the manager or HR decides comp-off');
      if (r.approval_request_id) await this.approvals.cancel(tx, r.approval_request_id);
      await this.closeCompOff(tx, id, input.decision, input.comment ?? null, s.membershipId);
      return { via: 'direct' as const, approvalId: null };
    }).then(async (res) => {
      if (res.via === 'approval') await this.approvals.decide(res.approvalId, input.decision, input.comment ?? undefined);
      return this.db.tenant(async (tx) => this.compOffView(tx, (await tx.collection('comp_off_requests').findOne({ id }))!));
    });
  }

  private async closeCompOff(tx: TenantTx, id: string, decision: 'approve' | 'reject', comment: string | null, by: string | null) {
    const r = await tx.collection('comp_off_requests').findOne({ id, status: 'pending' });
    if (!r) return;
    if (decision === 'reject' && (comment ?? '').trim().length < 3) throw Errors.badRequest('reason_required', 'Give the reason for rejecting the comp-off');
    const now = new Date();
    let ledgerId: string | null = null;
    if (decision === 'approve') {
      const year = yearOf(r.work_date as string);
      const line = await tx.collection('leave_ledger').insert({
        employee_id: r.employee_id, leave_type_id: r.leave_type_id, leave_year: year, kind: 'adjustment', quantity: fromH(toH(String(r.days))), effective_on: today(),
        accrual_key: `COMP${r.work_date as string}`, note: `Comp-off for working on ${r.work_date as string}${r.holiday_name ? ` (${r.holiday_name as string})` : ''}`, created_by: null,
      });
      ledgerId = line.id as string;
    }
    await tx.collection('comp_off_requests').updateOne({ id }, { $set: { status: decision === 'approve' ? 'approved' : 'rejected', decided_by_membership_id: by, decided_comment: comment, decided_at: now, ledger_id: ledgerId } });
    await this.audit.record(tx, { action: `comp_off.${decision === 'approve' ? 'approved' : 'rejected'}`, resourceType: 'employee', resourceId: r.employee_id, metadata: { compOffId: id, workDate: r.work_date, days: String(r.days), comment } });
    await this.notifications.notify(tx, {
      membershipIds: [r.requested_by_membership_id], kind: `comp_off.${decision === 'approve' ? 'approved' : 'rejected'}`,
      title: decision === 'approve' ? `Comp-off approved: ${String(r.days) === '1' || String(r.days) === '1.00' ? '1 day' : 'half a day'} added to your leave` : `Comp-off for ${r.work_date as string} was not approved`,
      body: comment ?? undefined, link: '/leave?tab=comp-off',
    });
  }

  private async compOffView(tx: TenantTx, r: Doc) {
    const e = await tx.collection('employees').findOne({ id: r.employee_id });
    const people = await membershipUserNames(tx, [r.decided_by_membership_id].filter(Boolean));
    const approvers = r.status === 'pending' && r.approval_request_id ? await this.approvals.approversOf(tx, r.approval_request_id) : [];
    const me = requestContext.tenantActor().membershipId;
    return {
      id: r.id as string, employeeId: r.employee_id as string, employeeName: e ? (await employeeNames(tx, [e.id])).get(e.id)?.name ?? '' : '', workDate: r.work_date as string,
      dayKind: r.day_kind as 'weekly_off' | 'holiday', holidayName: (r.holiday_name ?? null) as string | null, days: String(Number(r.days)), reason: r.reason as string,
      workedMinutes: (r.worked_minutes ?? null) as number | null, status: r.status as string, decidedBy: r.decided_by_membership_id ? people.get(r.decided_by_membership_id) ?? null : null,
      comment: (r.decided_comment ?? null) as string | null, decidedAt: iso(r.decided_at), createdAt: iso(r.created_at)!, canDecide: r.status === 'pending' && (approvers.includes(me) || r.requested_by_membership_id !== me),
    };
  }

  private async quantityOf(tx: TenantTx, e: EmployeeLite, t: Doc, year: number) {
    const row = (await this.balanceRows(tx, e, year)).find((b) => b.leaveTypeId === t.id);
    return { employeeId: e.id, leaveTypeId: t.id as string, year, assigned: row?.assigned ?? null, used: row?.used ?? '0', remaining: row?.balance ?? null };
  }
}

function conflictOn(pgCode: string, code: string, message: string) {
  return (err: unknown): never => {
    if ((err as { code?: string }).code === pgCode) throw Errors.conflict(code, message);
    throw err;
  };
}
