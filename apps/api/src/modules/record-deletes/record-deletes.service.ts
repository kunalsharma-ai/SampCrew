import { Injectable } from '@nestjs/common';
import { CENTRAL_GROUP, DELETE_AREA_INFO, deleteSwitchKey, HIERARCHY_SWITCH, RECORD_DELETE_KIND, RECORD_DELETE_KINDS, type DeleteCentreItem, type DeleteCentreKind, type DeleteCentreListQuery, type PermissionKey, type RecordDeleteKind } from '@crew/contracts';
import { EMPLOYEE_FIELDS } from '../employees/employee-attrs';
import { mongo } from '@crew/db';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import type { Subject } from '../../platform/authz/policy';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { StorageService } from '../../platform/storage/storage.service';
import { AttendanceDaysService, lockedDates } from '../attendance/attendance-days.service';
import { mayManageArea } from '../workspace-control/hand-over';

const { ConstraintError, RECORD_DELETE_FLAG, referencing, TABLES } = mongo;
type Row = mongo.Row;

/** What a record delete knows about one kind of record. */
interface KindSpec {
  table: string;
  /** The permission the person needs on this record (checked against its employee or HR Workspace); null: their own record. */
  permission: PermissionKey | null;
  /** Finds the record; default: by id. */
  find?: (tx: TenantTx, id: string) => Promise<Row | undefined>;
  /** The filter that deletes it; default: { id }. */
  key?: (row: Row) => Record<string, unknown>;
  /** The employee the record belongs to (scope and HR Workspace), default employee_id. */
  employeeId?: (row: Row) => string | null | undefined;
  /** The HR Workspace of a record without an employee (default hr_workspace_id). */
  hrWorkspaceId?: (row: Row) => string | null | undefined;
  /** A reason the record cannot be deleted, or null. */
  blocker?: (tx: TenantTx, row: Row) => Promise<string | null>;
  /** What else goes, or is put back, before the record itself is removed. Returns storage keys to remove after commit. */
  before?: (tx: TenantTx, row: Row, ctx: DeleteCtx) => Promise<void>;
  /** After the record is gone (recompute what depended on it). */
  after?: (tx: TenantTx, row: Row, ctx: DeleteCtx) => Promise<void>;
  /** Storage keys of the record's own files. */
  files?: (row: Row) => (string | null | undefined)[];
  /** A short name for the audit trail. */
  name?: (row: Row) => string | null | undefined;
  /** Delete centre: a line under the name (a date, a code, whose it is). */
  detail?: (row: Row) => string | null | undefined;
  /** Delete centre: only these rows are listed and deleted all at once (e.g. not finalised payroll runs). */
  listFilter?: Record<string, unknown>;
  /** Delete centre: the id a listed row is deleted by (default its id). */
  listId?: (row: Row) => string;
  /** An Admin Control Centre area an HR Workspace must also have been handed (Organization Hierarchy). */
  handOver?: string;
}

interface DeleteCtx {
  files: string[];
  removed: Record<string, number>;
}

const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

/**
 * Delete anything (2026-11-28): the records that had no delete of their own, through DELETE /records/<kind>/<id>.
 *
 * The AuthGuard has already checked, as for every delete, that the level above gave the person's level this area and
 * that they typed their password in the last two minutes. This service adds what depends on the record:
 *  - the person's permission on that record (an HR Workspace person only reaches the people of their HR Workspace);
 *  - for HR Workspace people, that the Super Workspace switched the area on for the HR Workspace the record belongs to
 *    (not only for one of theirs);
 *  - the record goes with what only exists because of it (approval requests, balance entries, messages, files), and
 *    what it changed is put back (leave balances, an asset's holder, attendance days).
 * Kept whatever: the audit trail, finalised payroll and issued invoices.
 */
@Injectable()
export class RecordDeletesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly days: AttendanceDaysService,
  ) {}

  /** A table of this transaction that may delete any of the workspace's rows (see @crew/db Table.delete). */
  private t(tx: TenantTx, name: string) {
    return tx.collection(name, { flags: [RECORD_DELETE_FLAG] });
  }

  private async purge(tx: TenantTx, ctx: DeleteCtx, table: string, filter: Record<string, unknown>) {
    const n = await this.t(tx, table).delete(filter);
    if (n) ctx.removed[table] = (ctx.removed[table] ?? 0) + n;
    return n;
  }

  /** Removes an approval request (and its steps) a record was waiting on or was decided by. */
  private async approval(tx: TenantTx, ctx: DeleteCtx, id: unknown) {
    if (id) await this.purge(tx, ctx, 'approval_requests', { id });
  }

  async remove(kindKey: string, id: string): Promise<{ deleted: true; kind: string; removed: Record<string, number> }> {
    const kind = RECORD_DELETE_KIND[kindKey];
    const spec = this.kinds[kindKey];
    if (!kind || !spec) throw Errors.notFound('Kind of record');
    const ctx: DeleteCtx = { files: [], removed: {} };
    await this.db.tenant(async (tx) => {
      const row = spec.find ? await spec.find(tx, id) : await tx.collection(spec.table).findOne({ id });
      if (!row) throw Errors.notFound(kind.label);
      await this.allowed(tx, kind, spec, row);
      const blocked = spec.blocker ? await spec.blocker(tx, row) : null;
      if (blocked) throw Errors.conflict('cannot_delete', blocked);
      await spec.before?.(tx, row, ctx);
      try {
        await this.purge(tx, ctx, spec.table, spec.key ? spec.key(row) : { id: row.id });
      } catch (err) {
        if (err instanceof ConstraintError && err.code === '23503') {
          throw Errors.conflict('cannot_delete', `This ${kind.label.toLowerCase()} is still used by ${tableLabel(err.table)}. Delete those first.`);
        }
        throw err;
      }
      if (row.approval_request_id) await this.approval(tx, ctx, row.approval_request_id);
      if (row.id) await this.purge(tx, ctx, 'notifications', { resource_id: String(row.id) });
      await spec.after?.(tx, row, ctx);
      for (const f of spec.files?.(row) ?? []) if (f) ctx.files.push(f);
      await this.audit.record(tx, {
        action: 'record.deleted', resourceType: spec.table, resourceId: str(row.id) ?? id,
        metadata: { kind: kind.kind, what: kind.label, name: spec.name?.(row) ?? null, employeeId: str((spec.employeeId ?? defaultEmployee)(row)), removed: ctx.removed, files: ctx.files.length },
      });
    });
    // Files go once the records are gone for good (a rolled back delete keeps them).
    for (const key of ctx.files) await this.storage.remove(key).catch(() => undefined);
    return { deleted: true, kind: kind.kind, removed: ctx.removed };
  }

  // ---------------------------------------------------------------------------------------- Delete centre

  /** The kinds the person may delete (their level was given the area), with how many records of each they reach. */
  async kindsWithCounts(): Promise<DeleteCentreKind[]> {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const out: DeleteCentreKind[] = [];
      for (const kind of RECORD_DELETE_KINDS) {
        const spec = this.kinds[kind.kind];
        if (!spec || kind.ownOnly || !s.deleteAreas?.has(kind.area)) continue;
        const filter = await this.reach(tx, kind, spec, undefined);
        if (!filter) continue;
        out.push({ kind: kind.kind, area: kind.area, areaLabel: DELETE_AREA_INFO[kind.area].label, label: kind.label, alsoDeletes: kind.alsoDeletes ?? null, count: await tx.collection(spec.table).count(filter) });
      }
      return out;
    });
  }

  /** One page of a kind's records, newest first, optionally matching `q`. */
  async listKind(kindKey: string, q: DeleteCentreListQuery): Promise<{ kind: DeleteCentreKind; items: DeleteCentreItem[]; total: number; page: number; pageSize: number }> {
    const kind = RECORD_DELETE_KIND[kindKey];
    const spec = this.kinds[kindKey];
    if (!kind || !spec || kind.ownOnly) throw Errors.notFound('Kind of record');
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      if (!s.deleteAreas?.has(kind.area)) throw Errors.deleteNotPermitted(`Your level may not delete ${DELETE_AREA_INFO[kind.area].label.toLowerCase()}.`);
      const filter = await this.reach(tx, kind, spec, q.q);
      if (!filter) throw Errors.forbidden(`You cannot reach ${kind.label.toLowerCase()} records`);
      const total = await tx.collection(spec.table).count(filter);
      const rows = await tx.collection(spec.table).find(filter, { sort: sortOf(spec.table), skip: (q.page - 1) * q.pageSize, limit: q.pageSize });
      return {
        kind: { kind: kind.kind, area: kind.area, areaLabel: DELETE_AREA_INFO[kind.area].label, label: kind.label, alsoDeletes: kind.alsoDeletes ?? null, count: total },
        items: rows.map((r) => this.item(kind, spec, r)),
        total, page: q.page, pageSize: q.pageSize,
      };
    });
  }

  /** The ids of every record of a kind the person reaches (select all), at most `max`. */
  async allIds(kindKey: string, search: string | undefined, max: number): Promise<string[]> {
    const kind = RECORD_DELETE_KIND[kindKey];
    const spec = this.kinds[kindKey];
    if (!kind || !spec || kind.ownOnly) throw Errors.notFound('Kind of record');
    return this.db.tenant(async (tx) => {
      const filter = await this.reach(tx, kind, spec, search);
      if (!filter) return [];
      const rows = await tx.collection(spec.table).find(filter, { sort: sortOf(spec.table), limit: max });
      return rows.map((r) => (spec.listId ? spec.listId(r) : String(r.id)));
    });
  }

  /** The table a kind's records are in. */
  tableOf(kindKey: string): string | null {
    return this.kinds[kindKey]?.table ?? null;
  }

  /** A record's name for messages (bulk delete failures). */
  nameOf(kindKey: string, row: Row | undefined): string | null {
    const spec = this.kinds[kindKey];
    return row && spec?.name ? str(spec.name(row)) : null;
  }

  private item(kind: RecordDeleteKind, spec: KindSpec, r: Row): DeleteCentreItem {
    const name = str(spec.name?.(r)) ?? str(r.name) ?? str(r.title) ?? str(r.label) ?? `${kind.label} ${String(r.id ?? '').slice(0, 8)}`;
    const created = r.created_at instanceof Date ? r.created_at.toISOString() : str(r.created_at);
    return { id: spec.listId ? spec.listId(r) : String(r.id), name, detail: str(spec.detail?.(r)) ?? null, createdAt: created };
  }

  /**
   * What of a kind the person reaches: the Super Workspace everything; HR Workspace people the records of the
   * employees they manage, or of their HR Workspace. null: none (no permission on the kind).
   */
  private async reach(tx: TenantTx, kind: RecordDeleteKind, spec: KindSpec, search: string | undefined): Promise<Record<string, unknown> | null> {
    const parts: Record<string, unknown>[] = [];
    if (spec.listFilter) parts.push(spec.listFilter);
    const cols = TABLES[spec.table]?.columns ?? {};
    if (search) {
      const rx = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      const fields = SEARCH_FIELDS.filter((f) => cols[f] && ['string', 'citext'].includes(cols[f]!.type));
      parts.push(fields.length ? { $or: fields.map((f) => ({ [f]: rx })) } : { _id: { $in: [] } });
    }
    const s = await this.authz.subject(tx);
    if (!s.grants.some((g) => g.roleKey === 'super_workspace')) {
      if (spec.permission && !s.grants.some((g) => g.permission === spec.permission)) return null;
      if (spec.handOver && !(await mayManageArea(tx, spec.handOver))) return null;
      const byEmployee = spec.employeeId ? null : cols.employee_id ? 'employee_id' : null;
      const employeeCol = spec.table === 'employees' ? '_id' : byEmployee;
      if (employeeCol && spec.permission) {
        const scope = await this.authz.filter(spec.permission, EMPLOYEE_FIELDS, tx);
        const ids = (await tx.collection('employees').find(scope, { projection: { id: 1 } })).map((e) => e.id as string);
        parts.push({ [employeeCol === '_id' ? 'id' : employeeCol]: { $in: ids } });
      } else {
        const groups = hrGroups(s);
        const col = HR_COLUMN[kind.kind] ?? (cols.hr_workspace_id ? 'hr_workspace_id' : null);
        if (col && groups.length && !groups.includes(CENTRAL_GROUP)) parts.push({ [col]: { $in: [...groups, null] } });
      }
    }
    return parts.length ? (parts.length === 1 ? parts[0]! : { $and: parts }) : {};
  }

  /** The person's permission on this record, and the HR Workspace switch of the record's own HR Workspace. */
  private async allowed(tx: TenantTx, kind: RecordDeleteKind, spec: KindSpec, row: Row) {
    const employeeId = str((spec.employeeId ?? defaultEmployee)(row));
    if (spec.permission) {
      if (employeeId) await this.authz.require(spec.permission, { employeeId }, tx);
      else await this.authz.require(spec.permission, undefined, tx);
    }
    const s = await this.authz.subject(tx);
    if (s.grants.some((g) => g.roleKey === 'super_workspace')) return;
    if (spec.handOver && !(await mayManageArea(tx, spec.handOver))) {
      throw Errors.deleteNotPermitted(`Your Super Workspace has not handed ${kind.label.toLowerCase()} records to your HR Workspace (Admin Control Centre).`);
    }
    const hrGrants = s.grants.filter((g) => g.roleKey === 'hr_workspace');
    if (!hrGrants.length) return; // Employee Workspace: the area switch (AuthGuard) and the permission above decide.
    let group: string | null | undefined;
    if (employeeId) group = (await tx.collection('employees').findOne({ id: employeeId }, { projection: { hr_workspace_id: 1 } }))?.hr_workspace_id ?? CENTRAL_GROUP;
    else group = str((spec.hrWorkspaceId ?? ((r: Row) => r.hr_workspace_id))(row));
    // A record of no HR Workspace (company settings): any of the person's HR Workspaces with the area on is enough,
    // which the AuthGuard checked already.
    if (!group) return;
    // A record of another HR Workspace (no employee to scope it by): out of reach unless the person is company-wide HR.
    const mine = hrGroups(s);
    if (!employeeId && !mine.includes(group) && !mine.includes(CENTRAL_GROUP)) throw Errors.notFound(kind.label);
    if (employeeId && !mine.includes(CENTRAL_GROUP)) {
      // Every HR Workspace sees every employee (2 December 2026), but another HR Workspace's people stay out of
      // reach for deletes; someone in no HR Workspace follows the person's own HR Workspace switch.
      if (group !== CENTRAL_GROUP && !mine.includes(group)) throw Errors.notFound(kind.label);
      if (group === CENTRAL_GROUP) group = mine.find((g) => g !== CENTRAL_GROUP) ?? group;
    }
    const saved = await tx.collection('level_permissions').findOne({ subject_type: 'hr_workspace', subject_id: group }, { projection: { permissions: 1 } });
    if ((saved?.permissions as Record<string, unknown> | undefined)?.[deleteSwitchKey(kind.area)] !== true) {
      throw Errors.deleteNotPermitted(`Your Super Workspace has not given this HR Workspace permission to delete ${kind.label.toLowerCase()} records. Ask your Super Workspace to switch it on in Settings > Workspace Permissions.`);
    }
  }

  // ------------------------------------------------------------------------------------------------- the kinds

  private readonly kinds: Record<string, KindSpec> = {
    // people ------------------------------------------------------------------------------------------------
    employee: {
      table: 'employees', permission: 'employees:lifecycle', employeeId: (r) => r.id,
      name: (r) => [r.first_name, r.last_name].filter(Boolean).join(' '), detail: (r) => [r.employee_code, r.status].filter(Boolean).join(' · '),
      files: (r) => [r.photo_key],
      blocker: async (tx, r) => {
        const finalised = await tx.collection('payroll_runs').find({ status: 'finalised' }, { projection: { id: 1 } });
        if (finalised.length && (await tx.collection('payroll_items').exists({ employee_id: r.id, run_id: { $in: finalised.map((x) => x.id) } }))) {
          return 'This employee is in a finalised payroll run, which the law needs kept. Mark them as exited, or erase their personal data from Privacy requests instead.';
        }
        const self = await this.authz.subject(tx);
        if (self.employeeId === r.id) return 'You cannot delete your own employee record.';
        return null;
      },
      before: async (tx, r, ctx) => this.employeeCleanup(tx, r, ctx),
    },
    'employee-task': { table: 'employee_tasks', permission: 'tasks:hr', name: (r) => r.title },
    'bgv-case': {
      table: 'bgv_cases', permission: 'bgv:delete', name: (r) => r.reference,
      before: async (tx, r, ctx) => {
        for (const f of await tx.collection('bgv_files').find({ case_id: r.id }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key);
        await this.purge(tx, ctx, 'bgv_agency_links', { case_id: r.id });
      },
    },
    'bgv-agency': {
      table: 'bgv_agencies', permission: 'bgv:manage', name: (r) => r.name,
      blocker: async (tx, r) => ((await tx.collection('bgv_cases').exists({ agency_id: r.id })) ? 'Verifications were sent to this agency. Delete those verifications first, or switch the agency off.' : null),
    },
    'onboarding-checklist': {
      table: 'onboarding_checklists', permission: 'documents:manage', name: (r) => r.template_name,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'document_requests', { checklist_id: r.id }); },
    },
    'onboarding-library-request': { table: 'onboarding_library_requests', permission: 'documents:manage', employeeId: () => null, name: (r) => r.name },
    'privacy-request': {
      table: 'privacy_requests', permission: 'privacy:manage', files: (r) => [r.export_storage_key], name: (r) => r.kind,
    },
    // organization ------------------------------------------------------------------------------------------
    'master-value': { table: 'master_values', permission: 'masterdata:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => `${r.list}: ${r.label}` },
    // leave -------------------------------------------------------------------------------------------------
    'leave-request': {
      table: 'leave_requests', permission: 'leave:approve',
      name: (r) => `${r.start_date} to ${r.end_date}`,
      blocker: async (tx, r) => ((await tx.collection('leave_requests').exists({ replaces_request_id: r.id })) ? 'A later change of this leave replaced it. Delete that request first.' : null),
      before: async (tx, r, ctx) => {
        // The days it took (and gave back when cancelled) leave the ledger with it, so the balance is as if it never was.
        await this.purge(tx, ctx, 'leave_ledger', { leave_request_id: r.id });
        await this.purge(tx, ctx, 'attendance_penalties', { leave_request_id: r.id });
      },
      after: async (tx, r) => { await this.recomputeDays(tx, r.employee_id, r.start_date, r.end_date); },
    },
    'leave-adjustment': {
      table: 'leave_ledger', permission: 'leave:allocate', name: (r) => `${r.quantity} days`, listFilter: { kind: 'adjustment', leave_request_id: null },
      blocker: async (_tx, r) => (r.leave_request_id ? 'This balance entry belongs to a leave request. Delete the leave request instead.' : r.kind !== 'adjustment' ? 'Only manual balance adjustments can be deleted one by one (credits and carry-forwards are worked out again by the leave rules).' : null),
    },
    'leave-allocation': { table: 'leave_allocations', permission: 'leave:allocate', employeeId: () => null, name: (r) => r.note },
    'leave-policy': { table: 'leave_policies', permission: 'leave:configure', employeeId: () => null, hrWorkspaceId: () => null },
    'comp-off-request': {
      table: 'comp_off_requests', permission: 'leave:approve', name: (r) => r.work_date,
      before: async (tx, r, ctx) => { if (r.ledger_id) await this.purge(tx, ctx, 'leave_ledger', { id: r.ledger_id }); },
    },
    // attendance --------------------------------------------------------------------------------------------
    'attendance-day': {
      table: 'attendance_days', permission: 'attendance:correct',
      // id: <employee id>_<YYYY-MM-DD>
      find: async (tx, id) => {
        const m = /^([0-9a-f-]{36})_(\d{4}-\d{2}-\d{2})$/.exec(id);
        return m ? tx.collection('attendance_days').findOne({ employee_id: m[1], work_date: m[2] }) : undefined;
      },
      key: (r) => ({ employee_id: r.employee_id, work_date: r.work_date }),
      name: (r) => r.work_date, listId: (r) => `${r.employee_id}_${r.work_date}`,
      blocker: async (tx, r) => ((await lockedDates(tx, r.employee_id, r.work_date, r.work_date)).has(r.work_date) ? 'Attendance for this date is locked for payroll. Unlock the period first.' : null),
      before: async (tx, r, ctx) => {
        const e = await this.days.employee(tx, r.employee_id);
        if (e) {
          const win = await this.days.window(tx, e, r.work_date);
          await this.purge(tx, ctx, 'attendance_events', { employee_id: r.employee_id, captured_at: { $gte: new Date(win.from), $lt: new Date(win.to) } });
        }
        await this.purge(tx, ctx, 'attendance_corrections', { employee_id: r.employee_id, work_date: r.work_date });
        await this.purge(tx, ctx, 'overtime_claims', { employee_id: r.employee_id, work_date: r.work_date });
        await this.purge(tx, ctx, 'work_mode_changes', { employee_id: r.employee_id, work_date: r.work_date });
      },
    },
    'attendance-correction': {
      table: 'attendance_corrections', permission: 'attendance:approve', name: (r) => r.work_date,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'attendance_events', { correction_id: r.id }); },
      after: async (tx, r) => { await this.recomputeDays(tx, r.employee_id, r.work_date, r.work_date); },
    },
    'overtime-claim': {
      table: 'overtime_claims', permission: 'attendance:approve', name: (r) => r.work_date,
      after: async (tx, r) => { await this.recomputeDays(tx, r.employee_id, r.work_date, r.work_date); },
    },
    'shift-swap': { table: 'shift_swap_requests', permission: 'shifts:manage', employeeId: (r) => r.requester_employee_id, name: (r) => r.work_date },
    'shift-assignment': {
      table: 'shift_assignments', permission: 'shifts:manage', name: (r) => r.work_date,
      after: async (tx, r) => { await this.recomputeDays(tx, r.employee_id, r.work_date, r.work_date); },
    },
    'late-reminder': { table: 'late_reminders', permission: 'attendance:approve', name: (r) => r.work_date },
    'attendance-penalty': { table: 'attendance_penalties', permission: 'attendance:approve', name: (r) => r.month },
    'attendance-kiosk': { table: 'attendance_kiosks', permission: 'devices:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    'attendance-lock': {
      table: 'attendance_periods', permission: 'attendance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => `${r.period_start} to ${r.period_end}`,
      blocker: async (tx, r) => {
        const runs = await tx.collection('payroll_runs').exists({ status: 'finalised', period_start: { $lte: r.period_end }, period_end: { $gte: r.period_start }, ...(r.legal_entity_id ? { legal_entity_id: r.legal_entity_id } : {}) });
        return runs ? 'Payroll for this period is finalised, so its attendance stays locked.' : null;
      },
    },
    // payroll -----------------------------------------------------------------------------------------------
    'payroll-run': {
      table: 'payroll_runs', permission: 'payroll:run', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => `${r.period_start} to ${r.period_end}`, detail: (r) => r.status, listFilter: { status: { $ne: 'finalised' } },
      blocker: async (_tx, r) => (r.status === 'finalised' ? 'A finalised payroll run is kept by law (payslips, statutory filings). It cannot be deleted.' : null),
      before: async (tx, r, ctx) => {
        // Expense claims it was going to pay are approved again, ready for the next run.
        const n = await tx.collection('expense_claims').update({ payroll_run_id: r.id }, { $set: { payroll_run_id: null, status: 'approved', paid_at: null } });
        if (n) ctx.removed.expense_claims_released = n;
        const g = await tx.collection('attendance_reward_grants').update({ payroll_run_id: r.id }, { $set: { payroll_run_id: null, paid_at: null } });
        if (g) ctx.removed.reward_grants_released = g;
      },
    },
    'expense-claim': {
      table: 'expense_claims', permission: 'expenses:approve', name: (r) => `${r.amount} ${r.currency}`, files: (r) => [r.receipt_key],
      blocker: async (tx, r) => (r.payroll_run_id && (await tx.collection('payroll_runs').exists({ id: r.payroll_run_id, status: 'finalised' })) ? 'This claim was paid in a finalised payroll run, which the law needs kept.' : null),
    },
    // recruitment -------------------------------------------------------------------------------------------
    requisition: {
      table: 'job_requisitions', permission: 'requisitions:approve', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title,
      blocker: async (tx, r) => this.hiredBlocker(tx, { requisition_id: r.id }),
      before: async (tx, r, ctx) => {
        for (const a of await tx.collection('applications').find({ requisition_id: r.id }, { projection: { id: 1, approval_request_id: 1 } })) await this.removeApplication(tx, ctx, a.id);
        await this.purge(tx, ctx, 'requisition_skills', { requisition_id: r.id });
      },
    },
    'job-posting': { table: 'job_postings', permission: 'recruitment:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.public_title },
    application: {
      table: 'applications', permission: 'candidates:manage', employeeId: () => null, hrWorkspaceId: () => null,
      blocker: async (tx, r) => this.hiredBlocker(tx, { id: r.id }),
      before: async (tx, r, ctx) => this.applicationChildren(tx, ctx, r.id),
    },
    interview: { table: 'interviews', permission: 'candidates:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title },
    offer: {
      table: 'offers', permission: 'offers:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.job_title,
    },
    candidate: {
      table: 'candidates', permission: 'candidates:manage', employeeId: () => null, hrWorkspaceId: (r) => r.crm_hr_workspace_id,
      name: (r) => [r.first_name, r.last_name].filter(Boolean).join(' '), files: (r) => [r.photo_storage_key],
      blocker: async (tx, r) => this.hiredBlocker(tx, { candidate_id: r.id }),
      before: async (tx, r, ctx) => {
        for (const a of await tx.collection('applications').find({ candidate_id: r.id }, { projection: { id: 1 } })) await this.removeApplication(tx, ctx, a.id);
        for (const f of await tx.collection('candidate_files').find({ candidate_id: r.id }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key);
        for (const t of ['candidate_activities', 'candidate_follow_ups', 'candidate_documents']) if (TABLES[t]) await this.purge(tx, ctx, t, { candidate_id: r.id });
      },
    },
    'career-site': {
      table: 'career_sites', permission: 'recruitment:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.slug,
      find: async (tx, id) => tx.collection('career_sites').findOne(/^[0-9a-f-]{36}$/.test(id) ? { id } : { slug: id }),
    },
    'candidate-activity': { table: 'candidate_activities', permission: 'candidates:manage', employeeId: () => null, name: (r) => r.subject },
    'candidate-follow-up': { table: 'candidate_follow_ups', permission: 'candidates:manage', employeeId: () => null, name: (r) => r.reason },
    'candidate-import': { table: 'candidate_imports', permission: 'candidates:manage', employeeId: () => null, name: (r) => r.file_name },
    // performance -------------------------------------------------------------------------------------------
    'appraisal-cycle': { table: 'appraisal_cycles', permission: 'performance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    appraisal: { table: 'appraisals', permission: 'performance:manage' },
    review: { table: 'reviews', permission: 'performance:manage' },
    recognition: { table: 'recognitions', permission: 'engagement:manage', employeeId: (r) => r.to_employee_id },
    'goal-checkin': {
      table: 'goal_checkins', permission: 'performance:manage',
      employeeId: () => null,
      find: async (tx, id) => {
        const c = await tx.collection('goal_checkins').findOne({ id });
        if (!c) return undefined;
        const g = await tx.collection('goals').findOne({ id: c.goal_id }, { projection: { employee_id: 1 } });
        return { ...c, goal_employee_id: g?.employee_id ?? null };
      },
      after: async (tx, r) => {
        // The goal's progress becomes that of its latest remaining check-in.
        const last = await tx.collection('goal_checkins').findOne({ goal_id: r.goal_id }, { sort: { created_at: -1 } });
        await tx.collection('goals').updateOne({ id: r.goal_id }, { $set: { progress: last?.progress ?? 0, last_checkin_at: last?.created_at ?? null } });
      },
    },
    // learning ----------------------------------------------------------------------------------------------
    'learning-file': { table: 'learning_files', permission: 'learning:manage', employeeId: () => null, hrWorkspaceId: () => null, files: (r) => [r.storage_key], name: (r) => r.name },
    'learning-enrolment': {
      table: 'course_assignments', permission: 'learning:manage',
      before: async (tx, r, ctx) => {
        await this.purge(tx, ctx, 'learning_quiz_attempts', { assignment_id: r.id });
        await this.purge(tx, ctx, 'learning_submissions', { assignment_id: r.id });
      },
    },
    // documents ---------------------------------------------------------------------------------------------
    'document-request': {
      table: 'document_requests', permission: 'documents:manage', name: (r) => r.title,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'document_activity', { request_id: r.id }); },
    },
    'document-category': {
      table: 'document_categories', permission: 'documents:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      // By id, or by key (the catalogue names custom entries by key).
      find: async (tx, id) => tx.collection('document_categories').findOne(/^[0-9a-f-]{36}$/.test(id) ? { id } : { key: id }),
      blocker: async (tx, r) => ((await tx.collection('employee_documents').exists({ doc_category: r.key })) || (await tx.collection('document_types').exists({ category: r.key })) ? 'Documents or document types still use this category. Move or delete them first, or switch the category off.' : null),
    },
    'document-type': {
      table: 'document_types', permission: 'documents:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      // By id, or by key (the catalogue names custom entries by key).
      find: async (tx, id) => tx.collection('document_types').findOne(/^[0-9a-f-]{36}$/.test(id) ? { id } : { key: id }),
      blocker: async (tx, r) => ((await tx.collection('employee_documents').exists({ type_key: r.key })) ? 'Documents of this type exist. Delete them first, or switch the type off.' : null),
    },
    // communication -----------------------------------------------------------------------------------------
    'chat-conversation': {
      table: 'chat_conversations', permission: 'announcements:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title ?? r.kind,
      before: async (tx, r, ctx) => {
        const messages = await tx.collection('chat_messages').find({ conversation_id: r.id }, { projection: { file_ids: 1, deleted_file_ids: 1 } });
        const fileIds = [...new Set(messages.flatMap((m) => [...((m.file_ids as string[] | null) ?? []), ...((m.deleted_file_ids as string[] | null) ?? [])]))];
        if (fileIds.length) {
          for (const f of await tx.collection('comm_files').find({ id: { $in: fileIds } }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key);
          await this.purge(tx, ctx, 'comm_files', { id: { $in: fileIds } });
        }
        await this.purge(tx, ctx, 'chat_messages', { conversation_id: r.id });
        await this.purge(tx, ctx, 'chat_members', { conversation_id: r.id });
      },
    },
    'helpdesk-case': {
      table: 'helpdesk_cases', permission: 'helpdesk:manage', name: (r) => r.subject,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'helpdesk_events', { case_id: r.id }); },
    },
    'help-query': {
      table: 'help_queries', permission: 'helpdesk:manage', employeeId: () => null, name: (r) => r.subject,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'help_query_messages', { query_id: r.id }); },
    },
    'email-template': {
      table: 'email_templates', permission: 'mail:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      // By id, or by its key (layout, or the kind of email): deleting it brings back the standard SampCrew email.
      find: async (tx, id) => tx.collection('email_templates').findOne(/^[0-9a-f-]{36}$/.test(id) ? { id } : { key: id }),
    },
    // assets ------------------------------------------------------------------------------------------------
    'asset-category': {
      table: 'asset_categories', permission: 'assets:delete', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      blocker: async (tx, r) => ((await tx.collection('assets').exists({ category_id: r.id })) ? 'Assets are in this category. Move or delete them first.' : null),
    },
    'asset-assignment': {
      table: 'asset_assignments', permission: 'assets:delete',
      after: async (tx, r) => {
        // An asset held under this assignment is free again.
        await tx.collection('assets').update({ id: r.asset_id, current_assignment_id: r.id }, { $set: { current_assignment_id: null, status: 'available' } });
      },
    },
    // settings ----------------------------------------------------------------------------------------------
    'api-key': {
      table: 'api_keys', permission: 'integrations:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
    },
    'integration-connection': {
      table: 'integration_connections', permission: 'integrations:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name ?? r.provider,
    },
    workflow: {
      table: 'workflows', permission: 'automation:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      before: async (tx, r, ctx) => {
        await tx.collection('workflows').updateOne({ id: r.id }, { $set: { active_version_id: null } });
        const runs = await tx.collection('workflow_runs').find({ workflow_id: r.id }, { projection: { id: 1 } });
        if (runs.length) await this.purge(tx, ctx, 'workflow_step_runs', { run_id: { $in: runs.map((x) => x.id) } });
        await this.purge(tx, ctx, 'workflow_runs', { workflow_id: r.id });
        await this.purge(tx, ctx, 'workflow_versions', { workflow_id: r.id });
      },
    },
    'import-job': {
      table: 'import_jobs', permission: 'imports:run', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.file_name,
      blocker: async (_tx, r) => (r.status === 'importing' ? 'This import is still running. Cancel it first.' : null),
    },
    // personal ----------------------------------------------------------------------------------------------
    notification: {
      table: 'notifications', permission: null, employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title,
      find: async (tx, id) => {
        const me = await this.authz.subject(tx);
        return tx.collection('notifications').findOne({ id, membership_id: me.membershipId });
      },
    },

    // ---------------------------------------------------------------------------------- added 1 December 2026
    // people
    'employee-document': {
      table: 'employee_documents', permission: 'documents:manage', name: (r) => r.title, detail: (r) => r.category, files: (r) => [r.storage_key],
      before: async (tx, r, ctx) => {
        await this.purge(tx, ctx, 'document_activity', { document_id: r.id });
        await tx.collection('document_requests').update({ document_id: r.id }, { $set: { document_id: null } });
        await tx.collection('employee_tasks').update({ document_id: r.id }, { $set: { document_id: null } });
      },
    },
    'employee-skill': { table: 'employee_skills', permission: 'employees:update' },
    'custom-field': {
      table: 'custom_fields', permission: 'fields:manage', employeeId: () => null, name: (r) => r.label, detail: (r) => r.key,
      before: async (tx, r, ctx) => {
        for (const f of await tx.collection('custom_field_files').find({ field_id: r.id }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key);
        await this.purge(tx, ctx, 'custom_field_files', { field_id: r.id });
        await this.purge(tx, ctx, 'custom_field_values', { field_id: r.id });
      },
    },
    // organization
    department: { table: 'departments', permission: 'org:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code },
    location: { table: 'locations', permission: 'org:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code },
    'business-unit': { table: 'business_units', permission: 'org:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code },
    'legal-entity': { table: 'legal_entities', permission: 'org:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    designation: { table: 'designations', permission: 'org:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code },
    'hierarchy-node': {
      table: 'org_chart_nodes', permission: null, employeeId: () => null, hrWorkspaceId: () => null, handOver: HIERARCHY_SWITCH,
      name: (r) => r.name ?? r.title ?? r.kind, detail: (r) => r.title ?? r.kind,
      // The box goes with every box under it; the people stay in Employees.
      before: async (tx, r, ctx) => {
        const all = await tx.collection('org_chart_nodes').find({}, { projection: { parent_id: 1 } });
        const gone = new Set<string>([r.id]);
        for (let grew = true; grew;) {
          grew = false;
          for (const n of all) if (n.parent_id && gone.has(n.parent_id) && !gone.has(n.id)) { gone.add(n.id); grew = true; }
        }
        gone.delete(r.id);
        if (gone.size) await this.purge(tx, ctx, 'org_chart_nodes', { id: { $in: [...gone] } });
      },
    },
    // leave
    'leave-type': { table: 'leave_types', permission: 'leave:configure', employeeId: () => null, hrWorkspaceId: (r) => r.owner_hr_workspace_id, name: (r) => r.name, detail: (r) => r.code },
    'holiday-calendar': { table: 'holiday_calendars', permission: 'leave:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    holiday: { table: 'holidays', permission: 'leave:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.holiday_date },
    // attendance
    'shift-template': { table: 'shift_templates', permission: 'shifts:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code },
    'work-site': { table: 'work_sites', permission: 'attendance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    // payroll
    'salary-component': {
      table: 'pay_components', permission: 'payroll:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.code,
      blocker: async (_tx, r) => (r.is_system ? 'SampCrew needs this salary component to work out pay. Switch it off instead.' : null),
    },
    'salary-structure': { table: 'salary_structures', permission: 'payroll:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    'expense-category': { table: 'expense_categories', permission: 'payroll:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    // recruitment
    'pipeline-stage': { table: 'recruitment_stages', permission: 'recruitment:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    'staffing-client': { table: 'clients', permission: 'bids:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    // performance
    goal: {
      table: 'goals', permission: 'performance:manage', name: (r) => r.title,
      before: async (tx, r) => { await tx.collection('goals').update({ parent_goal_id: r.id }, { $set: { parent_goal_id: null } }); },
    },
    'review-cycle': { table: 'review_cycles', permission: 'performance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.status },
    survey: { table: 'surveys', permission: 'engagement:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title, detail: (r) => r.status },
    'company-value': { table: 'company_values', permission: 'engagement:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    'appraisal-form': {
      table: 'appraisal_forms', permission: 'performance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      blocker: async (tx, r) => ((await tx.collection('appraisal_cycles').exists({ form_id: r.id })) ? 'Appraisal cycles use this form. Delete those cycles first.' : null),
    },
    // learning
    'learning-module': {
      table: 'courses', permission: 'learning:configure', employeeId: () => null, hrWorkspaceId: (r) => r.owner_hr_workspace_id, name: (r) => r.title, detail: (r) => r.status,
      before: async (tx, r, ctx) => {
        const enrolments = (await tx.collection('course_assignments').find({ course_id: r.id }, { projection: { id: 1 } })).map((a) => a.id);
        if (enrolments.length) {
          await this.purge(tx, ctx, 'learning_quiz_attempts', { assignment_id: { $in: enrolments } });
          await this.purge(tx, ctx, 'learning_submissions', { assignment_id: { $in: enrolments } });
        }
        await this.purge(tx, ctx, 'learning_submissions', { course_id: r.id });
        await this.purge(tx, ctx, 'course_assignments', { course_id: r.id });
        await this.purge(tx, ctx, 'learning_path_courses', { course_id: r.id });
        await this.purge(tx, ctx, 'learning_audiences', { course_id: r.id });
        await this.purge(tx, ctx, 'learning_module_versions', { course_id: r.id });
      },
    },
    'learning-path': {
      table: 'learning_paths', permission: 'learning:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'course_assignments', { path_id: r.id }); },
    },
    'learning-category': { table: 'learning_categories', permission: 'learning:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    // documents
    'onboarding-template': {
      table: 'onboarding_templates', permission: 'documents:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name,
      before: async (tx, r, ctx) => { await this.purge(tx, ctx, 'onboarding_tasks', { template_id: r.id }); },
    },
    // communication
    announcement: { table: 'announcements', permission: 'announcements:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title, detail: (r) => r.status },
    'helpdesk-article': { table: 'helpdesk_articles', permission: 'helpdesk:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.title },
    'communication-group': { table: 'comm_groups', permission: 'announcements:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    // assets
    asset: {
      table: 'assets', permission: 'assets:delete', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name, detail: (r) => r.status,
      before: async (tx, r, ctx) => { for (const f of await tx.collection('asset_files').find({ asset_id: r.id }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key); },
    },
    // settings
    webhook: { table: 'webhook_endpoints', permission: 'integrations:manage', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
    'reward-rule': { table: 'attendance_reward_rules', permission: 'attendance:configure', employeeId: () => null, hrWorkspaceId: () => null, name: (r) => r.name },
  };

  // ---------------------------------------------------------------------------------------------- helpers

  private async recomputeDays(tx: TenantTx, employeeId: string | null | undefined, from: string, to: string) {
    if (!employeeId || !from || !to) return;
    const today = new Date().toISOString().slice(0, 10);
    const end = to > today ? today : to;
    if (from <= end) await this.days.recompute(tx, employeeId, from, end);
  }

  private async hiredBlocker(tx: TenantTx, filter: Record<string, unknown>): Promise<string | null> {
    return (await tx.collection('applications').exists({ ...filter, employee_id: { $ne: null } }))
      ? 'Someone was hired through this. Their employee record stays; delete the employee first if you want everything gone.'
      : null;
  }

  private async applicationChildren(tx: TenantTx, ctx: DeleteCtx, applicationId: string) {
    const interviews = await tx.collection('interviews').find({ application_id: applicationId }, { projection: { id: 1 } });
    if (interviews.length) {
      await this.purge(tx, ctx, 'interview_feedback', { interview_id: { $in: interviews.map((i) => i.id) } });
      await this.purge(tx, ctx, 'interview_panelists', { interview_id: { $in: interviews.map((i) => i.id) } });
    }
    for (const o of await tx.collection('offers').find({ application_id: applicationId }, { projection: { id: 1, approval_request_id: 1 } })) {
      await this.purge(tx, ctx, 'offers', { id: o.id });
      await this.approval(tx, ctx, o.approval_request_id);
    }
    await this.purge(tx, ctx, 'application_events', { application_id: applicationId });
  }

  private async removeApplication(tx: TenantTx, ctx: DeleteCtx, applicationId: string) {
    await this.applicationChildren(tx, ctx, applicationId);
    await this.purge(tx, ctx, 'applications', { id: applicationId });
  }

  /**
   * Everything that belongs to one employee. Records that point at the employee are deleted with them (the database's
   * cascades, and the collections that hold an employee_id without one); references that may be empty are cleared
   * (a manager of others, a helpdesk case they were the subject of). Their sign-in to this workspace is suspended.
   */
  private async employeeCleanup(tx: TenantTx, e: Row, ctx: DeleteCtx) {
    const id = e.id as string;
    // Their requests' approvals.
    for (const table of ['leave_requests', 'attendance_corrections', 'overtime_claims', 'expense_claims', 'comp_off_requests']) {
      for (const r of await tx.collection(table).find({ employee_id: id, approval_request_id: { $ne: null } }, { projection: { approval_request_id: 1 } })) {
        await tx.collection(table).update({ approval_request_id: r.approval_request_id }, { $set: { approval_request_id: null } });
        await this.approval(tx, ctx, r.approval_request_id);
      }
    }
    for (const r of await tx.collection('approval_requests').find({ subject_employee_id: id }, { projection: { id: 1 } })) await this.approval(tx, ctx, r.id);
    // Files they own.
    for (const d of await tx.collection('employee_documents').find({ employee_id: id }, { projection: { storage_key: 1 } })) if (d.storage_key) ctx.files.push(d.storage_key);
    for (const c of await tx.collection('bgv_cases').find({ employee_id: id }, { projection: { id: 1 } })) {
      for (const f of await tx.collection('bgv_files').find({ case_id: c.id }, { projection: { storage_key: 1 } })) if (f.storage_key) ctx.files.push(f.storage_key);
      await this.purge(tx, ctx, 'bgv_agency_links', { case_id: c.id });
    }
    // Records that point at them through a reference the database does not cascade.
    for (const { table, fk } of referencing('employees')) {
      if (fk.onDelete === 'cascade' || fk.onDelete === 'set_null') continue;
      const col = fk.cols[fk.cols.length - 1]!;
      // Kept, with the reference cleared: things that are not theirs (an application they were hired through, a job
      // history row where they were the manager, a helpdesk case about them, a sign-in).
      if (CLEAR_ON_EMPLOYEE_DELETE.has(`${table}.${col}`) && !TABLES[table]!.columns[col]?.required) {
        const n = await this.t(tx, table).update({ [col]: id }, { $set: { [col]: null } });
        if (n) ctx.removed[`${table}.${col}_cleared`] = n;
      } else await this.purge(tx, ctx, table, { [col]: id });
    }
    // Collections that name the employee without a foreign key.
    for (const [table, spec] of Object.entries(TABLES)) {
      if (table === 'employees' || table === 'audit_events' || table === 'ai_interactions' || spec.access !== 'tenant') continue;
      if (!spec.columns.employee_id) continue;
      if (spec.fks.some((f) => f.ref === 'employees' && f.cols.includes('employee_id'))) continue;
      await this.purge(tx, ctx, table, { employee_id: id });
    }
    // Their sign-in to this workspace: suspended, and no longer linked to the employee record.
    if (e.membership_id) {
      await tx.collection('employees').updateOne({ id }, { $set: { membership_id: null } });
      await tx.collection('memberships').updateOne({ id: e.membership_id }, { $set: { status: 'suspended', employee_id: null } });
      ctx.removed.sign_in_suspended = 1;
    }
  }
}

/** References to a deleted employee that are cleared, not followed: the rows belong to someone or something else. */
const CLEAR_ON_EMPLOYEE_DELETE = new Set([
  'employees.current_manager_employee_id', 'employment_records.manager_employee_id', 'reviews.manager_employee_id', 'applications.employee_id',
  'memberships.employee_id', 'helpdesk_cases.employee_id', 'job_requisitions.replacing_employee_id', 'recognitions.from_employee_id',
]);

const defaultEmployee = (r: Row) => r.employee_id ?? r.goal_employee_id ?? null;

function hrGroups(s: Subject): string[] {
  const groups = new Set<string>();
  for (const g of s.grants) {
    if (g.roleKey !== 'hr_workspace') continue;
    const ids = (g.constraints.hrWorkspaceIds ?? []) as string[];
    if (!ids.length) groups.add(CENTRAL_GROUP);
    for (const x of ids) groups.add(x);
  }
  return [...groups];
}

/** Text columns the Delete centre searches, when the kind's table has them. */
const SEARCH_FIELDS = ['name', 'title', 'label', 'first_name', 'last_name', 'employee_code', 'code', 'subject', 'reference', 'key', 'file_name', 'public_title', 'work_email', 'email', 'note', 'reason', 'slug'];

/** The column that names a record's HR Workspace, where it is not hr_workspace_id. */
const HR_COLUMN: Record<string, string> = { candidate: 'crm_hr_workspace_id', 'leave-type': 'owner_hr_workspace_id', 'learning-module': 'owner_hr_workspace_id' };

function sortOf(table: string): Record<string, 1 | -1> {
  return TABLES[table]?.columns.created_at ? { created_at: -1 } : { _id: 1 };
}

export function tableLabelOf(table: string) {
  return tableLabel(table);
}

const TABLE_LABELS: Record<string, string> = {
  applications: 'applications', employees: 'employee records', payroll_items: 'payroll items', leave_ledger: 'leave balance entries',
  course_assignments: 'learning enrolments', expense_claims: 'expense claims', interviews: 'interviews', offers: 'offers',
};
function tableLabel(table: string | undefined) {
  return (table && TABLE_LABELS[table]) ?? (table ? table.replace(/_/g, ' ') : 'other records');
}

