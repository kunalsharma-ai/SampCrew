import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Query } from '@nestjs/common';
import {
  BULK_DELETE_MAX, bulkDeleteInput, clearEmployeeFieldsInput, customFieldKey, DELETE_AREA_INFO, deleteCentreListQuery, EMPLOYEE_CLEARABLE_FIELD, EMPLOYEE_CLEARABLE_FIELDS,
  EMPLOYEE_KEPT_FIELDS, mask, RECORD_DELETE_KIND,
  type BulkDeleteInput, type BulkDeleteResult, type ClearEmployeeFieldsInput, type ClearEmployeeFieldsResult, type DeleteArea, type DeleteCentreListQuery,
  type DeletedBatchView, type EmployeeFieldsView, type RestoreResult,
} from '@crew/contracts';
import { mongo } from '@crew/db';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { StorageService } from '../../platform/storage/storage.service';
import { isSuperWorkspace } from '../communication/identity';
import { EMPLOYEE_FIELDS, employeeAttrs } from '../employees/employee-attrs';

const attrsOf = (e: Row) => employeeAttrs({ id: e.id, membershipId: e.membership_id ?? null, legalEntityId: e.current_legal_entity_id ?? null, departmentId: e.current_department_id ?? null, locationId: e.current_location_id ?? null });
import { RecordDeletesService, tableLabelOf } from './record-deletes.service';

type Row = mongo.Row;

/**
 * Delete centre and Recently deleted (1 December 2026, Kunal): see contracts delete-centre.ts.
 *
 * Every route that deletes here is a delete action of the registry (contracts delete-permissions.ts), so the AuthGuard
 * has already checked the level above gave the person's level the area, and used up their password confirmation; it
 * also opened the Recently deleted batch the database layer copies into.
 */
@Injectable()
export class DeleteCentreService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeleteCentreService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly records: RecordDeletesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true' || this.config.CREW_ENV === 'test') return;
    // Batches past their restore window are removed for good (with their files) once an hour.
    this.timer = setInterval(() => void this.purgeExpired().catch((err: Error) => this.logger.error(`Recently deleted purge failed: ${err.message}`)), 3_600_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------------------------------------------------------------------------------------------- bulk delete

  /** Deletes the ticked records of one kind, or all of them, each with what goes with it. One password for all. */
  async bulkDelete(input: BulkDeleteInput): Promise<BulkDeleteResult> {
    const kind = RECORD_DELETE_KIND[input.kind];
    if (!kind || kind.ownOnly) throw Errors.notFound('Kind of record');
    const batch = requestContext.get()?.deleteBatch;
    const ids = input.all ? await this.records.allIds(kind.kind, input.q, BULK_DELETE_MAX) : [...new Set(input.ids ?? [])];
    if (batch) batch.label = `${ids.length} ${kind.label.toLowerCase()} record${ids.length === 1 ? '' : 's'}${input.all ? ' (all)' : ''}`;
    let deleted = 0;
    const failed: BulkDeleteResult['failed'] = [];
    for (const id of ids) {
      try {
        await this.records.remove(kind.kind, id);
        deleted++;
      } catch (err) {
        const e = err as { message?: string; response?: { message?: string; error?: { message?: string } } };
        const message = e.response?.error?.message ?? e.response?.message ?? e.message ?? 'Could not be deleted';
        failed.push({ id, name: null, message: typeof message === 'string' ? message : 'Could not be deleted' });
      }
    }
    if (failed.length) {
      // Names for the failures, read after the deletes (what failed is still there).
      await this.db.tenant(async (tx) => {
        const table = this.records.tableOf(kind.kind);
        if (!table) return;
        const rows = await tx.collection(table).find({ id: { $in: failed.map((f) => f.id).filter((x) => /^[0-9a-f-]{36}$/.test(x)) } });
        for (const f of failed) f.name = this.records.nameOf(kind.kind, rows.find((r) => r.id === f.id));
      }).catch(() => undefined);
    }
    await this.db.tenant((tx) => this.audit.record(tx, {
      action: 'record.bulk_deleted', resourceType: kind.kind, resourceId: batch?.id ?? null,
      metadata: { kind: kind.kind, what: kind.label, all: Boolean(input.all), search: input.q ?? null, asked: ids.length, deleted, failed: failed.length },
    }));
    return { kind: kind.kind, asked: ids.length, deleted, failed, batchId: deleted && batch?.items ? batch.id : deleted && batch ? batch.id : null };
  }

  // ---------------------------------------------------------------------------------------------- employee fields

  /** The fields that can be cleared on employee records (and the custom fields of employees), and those that stay. */
  employeeFieldCatalogue() {
    return this.db.tenant(async (tx) => {
      const custom = await tx.collection('custom_fields').find({ entity: 'employee' }, { sort: { position: 1 }, projection: { key: 1, label: 1, type: 1, archived_at: 1 } });
      return {
        fields: [
          ...EMPLOYEE_CLEARABLE_FIELDS.map((f) => ({ key: f.key, label: f.label, group: f.group, sensitive: Boolean(f.sensitive) })),
          ...custom.map((c) => ({ key: customFieldKey(c.key as string), label: `${c.label as string}${c.archived_at ? ' (archived)' : ''}`, group: 'Custom fields', sensitive: false })),
        ],
        kept: EMPLOYEE_KEPT_FIELDS,
      };
    });
  }

  /** One employee's clearable fields with what is saved in them now (bank and identity numbers masked). */
  employeeFields(employeeId: string): Promise<EmployeeFieldsView> {
    return this.db.tenant(async (tx) => {
      const e = await tx.collection('employees').findOne({ id: employeeId });
      if (!e) throw Errors.notFound('Employee');
      await this.authz.require('employees:update', attrsOf(e), tx);
      const canSensitive = await this.authz.require('employees:sensitive:read', attrsOf(e), tx).then(() => true, () => false);
      const p = (await tx.collection('employee_profiles').findOne({ employee_id: e.id })) ?? {};
      const sens = (await tx.collection('employee_sensitive').findOne({ employee_id: e.id })) ?? {};
      const show = (v: unknown): string | null => {
        if (v === null || v === undefined || v === '') return null;
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (Array.isArray(v)) return v.length ? `${v.length} item${v.length === 1 ? '' : 's'}` : null;
        if (typeof v === 'object') {
          const filled = Object.values(v as Record<string, unknown>).filter((x) => x !== null && x !== undefined && x !== '' && !(Array.isArray(x) && !x.length));
          return filled.length ? 'Saved' : null;
        }
        return String(v);
      };
      const names = await this.idNames(tx, e);
      const fields: EmployeeFieldsView['fields'] = EMPLOYEE_CLEARABLE_FIELDS.map((f) => {
        const src: Row = f.store === 'employee' ? e : f.store === 'profile' ? p : sens;
        const first = src[f.columns[0]!];
        let value = names.get(String(first)) ?? show(first);
        if (f.key === 'photo') value = e.photo_key ? 'Saved' : null;
        if (f.sensitive && value) value = canSensitive && f.columns[0]!.endsWith('_enc') ? mask(value.slice(-4)) ?? 'Saved' : 'Saved';
        if (f.key === 'bank') value = sens.bank_account_enc || sens.bank_name ? 'Saved' : null;
        return { key: f.key, label: f.label, group: f.group, value, sensitive: Boolean(f.sensitive) };
      });
      const custom = await tx.collection('custom_fields').find({ entity: 'employee' }, { sort: { position: 1 } });
      const values = await tx.collection('custom_field_values').find({ entity: 'employee', record_id: e.id });
      const files = await tx.collection('custom_field_files').find({ record_id: e.id }, { projection: { field_id: 1 } });
      for (const c of custom) {
        const v = values.find((x) => x.field_id === c.id)?.value;
        const hasFile = files.some((x) => x.field_id === c.id);
        fields.push({ key: customFieldKey(c.key as string), label: c.label as string, group: 'Custom fields', value: hasFile ? 'File saved' : show(v), sensitive: false });
      }
      return { employee: { id: e.id as string, name: [e.first_name, e.last_name].filter(Boolean).join(' '), code: e.employee_code as string }, fields };
    });
  }

  private async idNames(tx: TenantTx, e: Row): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const look = async (table: string, id: unknown, field = 'name') => {
      if (!id) return;
      const r = await tx.collection(table).findOne({ id }, { projection: { [field]: 1, first_name: 1, last_name: 1 } });
      if (r) out.set(String(id), table === 'employees' ? [r.first_name, r.last_name].filter(Boolean).join(' ') : String(r[field] ?? ''));
    };
    await look('departments', e.current_department_id);
    await look('designations', e.current_designation_id);
    await look('locations', e.current_location_id);
    await look('shift_templates', e.default_shift_id);
    await look('employees', e.current_manager_employee_id);
    await look('employees', e.hr_manager_employee_id);
    return out;
  }

  /** Clears the chosen fields on the chosen employees (or everyone the person reaches). One password for all. */
  async clearEmployeeFields(input: ClearEmployeeFieldsInput): Promise<ClearEmployeeFieldsResult> {
    const builtIn = input.fields.filter((k) => !k.startsWith('custom:')).map((k) => {
      const f = EMPLOYEE_CLEARABLE_FIELD[k];
      if (!f) throw Errors.badRequest('unknown_field', `${k} cannot be cleared. ${EMPLOYEE_KEPT_FIELDS.map((x) => x.label).join(', ')} stay on every employee.`);
      return f;
    });
    const customKeys = input.fields.filter((k) => k.startsWith('custom:')).map((k) => k.slice('custom:'.length));
    const batch = requestContext.get()?.deleteBatch;
    const ids = input.all
      ? await this.db.tenant(async (tx) => (await tx.collection('employees').find(await this.authz.filter('employees:update', EMPLOYEE_FIELDS, tx), { projection: { id: 1 }, limit: BULK_DELETE_MAX })).map((e) => e.id as string))
      : [...new Set(input.employeeIds ?? [])];
    const labels = [...builtIn.map((f) => f.label), ...customKeys];
    if (batch) batch.label = `${labels.slice(0, 3).join(', ')}${labels.length > 3 ? ` and ${labels.length - 3} more` : ''} cleared on ${ids.length} employee${ids.length === 1 ? '' : 's'}`;
    let cleared = 0;
    let employees = 0;
    const failed: ClearEmployeeFieldsResult['failed'] = [];
    for (const id of ids) {
      try {
        const n = await this.db.tenant(async (tx) => {
          const e = await tx.collection('employees').findOne({ id });
          if (!e) throw Errors.notFound('Employee');
          await this.authz.require('employees:update', attrsOf(e), tx);
          if (builtIn.some((f) => f.sensitive)) await this.authz.require('employees:sensitive:read', attrsOf(e), tx);
          let count = 0;
          const nulls = (cols: readonly string[]) => Object.fromEntries(cols.map((c) => [c, null]));
          const empCols = builtIn.filter((f) => f.store === 'employee').flatMap((f) => f.columns);
          if (empCols.length) {
            const files = builtIn.some((f) => f.file) && e.photo_key ? [e.photo_key as string] : [];
            count += await tx.collection('employees').updateOne({ id }, { $set: nulls(empCols) });
            for (const k of files) await this.storage.remove(k);
          }
          const profCols = builtIn.filter((f) => f.store === 'profile').flatMap((f) => f.columns);
          if (profCols.length) {
            count += await tx.collection('employee_profiles').updateOne({ employee_id: id }, { $set: nulls(profCols) });
          }
          const sensCols = builtIn.filter((f) => f.store === 'sensitive').flatMap((f) => f.columns);
          if (sensCols.length) count += await tx.collection('employee_sensitive').updateOne({ employee_id: id }, { $set: { ...nulls(sensCols), updated_at: new Date() } });
          if (customKeys.length) {
            const defs = await tx.collection('custom_fields').find({ entity: 'employee', key: { $in: customKeys } }, { projection: { id: 1 } });
            const fieldIds = defs.map((d) => d.id);
            if (fieldIds.length) {
              count += await tx.collection('custom_field_values').delete({ entity: 'employee', record_id: id, field_id: { $in: fieldIds } });
              const files = await tx.collection('custom_field_files').find({ record_id: id, field_id: { $in: fieldIds } }, { projection: { storage_key: 1 } });
              if (files.length) {
                count += await tx.collection('custom_field_files').delete({ record_id: id, field_id: { $in: fieldIds } });
                for (const f of files) await this.storage.remove(f.storage_key as string);
              }
            }
          }
          await this.audit.record(tx, { action: 'employee.fields_cleared', resourceType: 'employee', resourceId: id, metadata: { fields: input.fields, restorable: batch?.id ?? null } });
          // Issue #173: the employee's own open screens (web and phone) reload at once, so the cleared value is gone there
          // too, not only on the next visit. Device sync follows sync.changed from another session.
          if (e.membership_id) await tx.collection('live_events').insert({ tenant_id: tx.tenantId, membership_ids: [e.membership_id], type: 'sync.changed', data: { area: 'profile', route: 'delete-centre/employee-fields/clear', origin: null } });
          return count;
        });
        employees++;
        cleared += n;
      } catch (err) {
        const e = err as { message?: string; response?: { error?: { message?: string } } };
        failed.push({ id, name: null, message: e.response?.error?.message ?? e.message ?? 'Could not be cleared' });
      }
    }
    return { employees, cleared, failed, batchId: batch?.items ? batch.id : null };
  }

  // ---------------------------------------------------------------------------------------------- recently deleted

  /** The deletes the person may see: every delete of the company for the Super Workspace, their own for anyone else. */
  recent(): Promise<DeletedBatchView[]> {
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      const isSuper = await isSuperWorkspace(tx, me);
      const rows = await tx.collection('delete_batches').find(isSuper ? {} : { deleted_by_membership_id: me }, { sort: { deleted_at: -1 }, limit: 300 });
      const names = await membershipUserNames(tx, rows.flatMap((r) => [r.deleted_by_membership_id, r.restored_by_membership_id]).filter(Boolean) as string[]);
      return rows.map((r) => this.batchView(r, names, isSuper, me));
    });
  }

  private batchView(r: Row, names: Map<string, string | null>, isSuper: boolean, me: string): DeletedBatchView {
    const summary = Object.entries((r.summary ?? {}) as Record<string, number>).map(([table, count]) => ({ table, label: tableLabelOf(table), count })).sort((a, b) => b.count - a.count);
    const live = r.status === 'in_bin' && new Date(r.expires_at) > new Date();
    return {
      id: r.id, label: r.label, area: r.area ?? null, areaLabel: r.area && DELETE_AREA_INFO[r.area as DeleteArea] ? DELETE_AREA_INFO[r.area as DeleteArea].label : null, kind: r.kind ?? null,
      source: r.source, level: r.level ?? null, deletedBy: (r.deleted_by_membership_id && names.get(r.deleted_by_membership_id)) || r.deleted_by_name || null,
      deletedAt: new Date(r.deleted_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(), status: r.status, items: r.items ?? 0, summary,
      files: ((r.files ?? []) as string[]).length, restoredAt: r.restored_at ? new Date(r.restored_at).toISOString() : null,
      restoredBy: r.restored_by_membership_id ? names.get(r.restored_by_membership_id) ?? null : null,
      canRestore: live && (isSuper || r.deleted_by_membership_id === me), canPurge: r.status === 'in_bin' && isSuper,
    };
  }

  /** Puts a delete back: everything it removed comes back with its own ids, everything it changed gets its old values. */
  async restore(id: string): Promise<RestoreResult> {
    const me = requestContext.tenantActor().membershipId;
    try {
      return await this.db.tenant(async (tx) => {
        const b = await tx.collection('delete_batches').findOne({ id });
        if (!b) throw Errors.notFound('Deleted item');
        const isSuper = await isSuperWorkspace(tx, me);
        if (!isSuper && b.deleted_by_membership_id !== me) throw Errors.forbidden('Only the Super Workspace restores what someone else deleted');
        if (b.status === 'restored') throw Errors.conflict('already_restored', 'This was restored already');
        if (b.status === 'purged' || new Date(b.expires_at) <= new Date()) throw Errors.conflict('purged', 'This was deleted for good and cannot be restored');
        // Taken first, so two restores of the same batch cannot both run.
        await tx.collection('delete_batches').updateOne({ id, status: 'in_bin' }, { $set: { status: 'restored', restored_at: new Date(), restored_by_membership_id: me } });
        const out = await tx.restoreDeleted(id);
        await tx.collection('deleted_items').delete({ batch_id: id });
        await this.audit.record(tx, { action: 'delete.restored', resourceType: 'delete_batch', resourceId: id, metadata: { label: b.label, area: b.area ?? null, ...out } });
        return out;
      });
    } catch (err) {
      if (err instanceof mongo.RestoreConflictError) throw Errors.conflict('restore_conflict', err.message);
      throw err;
    }
  }

  /** Deletes a batch for good now (Super Workspace): its copy and its files. */
  async purge(id: string) {
    const files = await this.db.tenant(async (tx) => {
      if (!(await isSuperWorkspace(tx, requestContext.tenantActor().membershipId))) throw Errors.forbidden('Only the Super Workspace deletes for good before the 30 days are over');
      const b = await tx.collection('delete_batches').findOne({ id });
      if (!b) throw Errors.notFound('Deleted item');
      if (b.status !== 'in_bin') throw Errors.conflict('not_in_bin', b.status === 'restored' ? 'This was restored; delete it again to remove it' : 'This was deleted for good already');
      await tx.collection('deleted_items').delete({ batch_id: id });
      await tx.collection('delete_batches').updateOne({ id }, { $set: { status: 'purged', purged_at: new Date(), purged_by_membership_id: requestContext.tenantActor().membershipId, files: [] } });
      await this.audit.record(tx, { action: 'delete.purged', resourceType: 'delete_batch', resourceId: id, metadata: { label: b.label, items: b.items ?? 0, files: ((b.files ?? []) as string[]).length } });
      return (b.files ?? []) as string[];
    });
    for (const f of files) await this.storage.purge(f).catch(() => undefined);
    return { purged: true };
  }

  /** Removes every batch past its restore window, with its files (hourly; tests call it directly). */
  async purgeExpired(now = new Date()): Promise<number> {
    const due = await this.db.platform((tx) => tx.collection('delete_batches').find({ status: 'in_bin', expires_at: { $lte: now } }, { projection: { tenant_id: 1, files: 1 }, limit: 500 }));
    for (const b of due) {
      await this.db.tenant(async (tx) => {
        await tx.collection('deleted_items').delete({ batch_id: b.id });
        await tx.collection('delete_batches').updateOne({ id: b.id, status: 'in_bin' }, { $set: { status: 'purged', purged_at: new Date(), files: [] } });
        await this.audit.record(tx, { tenantId: b.tenant_id as string, actorLabel: 'Recently deleted (30 days over)', action: 'delete.expired', resourceType: 'delete_batch', resourceId: b.id as string, metadata: { files: ((b.files ?? []) as string[]).length } });
      }, { tenantId: b.tenant_id as string });
      for (const f of (b.files ?? []) as string[]) await this.storage.purge(f).catch(() => undefined);
    }
    return due.length;
  }
}

@Controller('delete-centre')
export class DeleteCentreController {
  constructor(private readonly centre: DeleteCentreService, private readonly records: RecordDeletesService) {}

  @Get('kinds')
  @Doc({ summary: 'Delete centre: every kind of record the person may delete, with how many they reach' })
  kinds() {
    return this.records.kindsWithCounts();
  }

  @Get('kinds/:kind')
  @Doc({ summary: 'Delete centre: one page of the records of a kind (search with q)' })
  list(@Param('kind') kind: string, @Query(new ZodPipe(deleteCentreListQuery)) q: DeleteCentreListQuery) {
    return this.records.listKind(kind, q);
  }

  @Post('delete')
  @HttpCode(200)
  @Doc({ summary: 'Delete the ticked records of a kind, or all of them (one password; restorable for 30 days from Recently deleted)', body: bulkDeleteInput })
  bulk(@Body(new ZodPipe(bulkDeleteInput)) body: BulkDeleteInput) {
    return this.centre.bulkDelete(body);
  }

  @Get('employee-fields')
  @Doc({ summary: 'The fields that can be cleared on employee records (and custom fields), and the ones that stay' })
  fieldCatalogue() {
    return this.centre.employeeFieldCatalogue();
  }

  @Get('employee-fields/:employeeId')
  @Doc({ summary: "One employee's clearable fields and what is saved in them (bank and identity numbers masked)" })
  employeeFields(@Param('employeeId', UuidPipe) employeeId: string) {
    return this.centre.employeeFields(employeeId);
  }

  @Post('employee-fields/clear')
  @HttpCode(200)
  @Doc({ summary: 'Clear fields on chosen employees or everyone (one password; restorable for 30 days)', body: clearEmployeeFieldsInput })
  clear(@Body(new ZodPipe(clearEmployeeFieldsInput)) body: ClearEmployeeFieldsInput) {
    return this.centre.clearEmployeeFields(body);
  }
}

@Controller('deleted')
export class RecentlyDeletedController {
  constructor(private readonly centre: DeleteCentreService) {}

  @Get()
  @Doc({ summary: 'Recently deleted: every delete of the company (Super Workspace) or your own, restorable for 30 days' })
  list() {
    return this.centre.recent();
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Doc({ summary: 'Restore a delete: what it removed comes back, what it changed gets its old values' })
  restore(@Param('id', UuidPipe) id: string) {
    return this.centre.restore(id);
  }

  @Delete(':id')
  @Doc({ summary: 'Delete for good now, before the 30 days are over (Super Workspace, password)' })
  purge(@Param('id', UuidPipe) id: string) {
    return this.centre.purge(id);
  }
}
