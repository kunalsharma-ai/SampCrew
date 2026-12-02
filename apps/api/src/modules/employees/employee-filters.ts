import { Body, Controller, Get, HttpCode, Injectable, Post, Put } from '@nestjs/common';
import {
  DEFAULT_EMPLOYEE_FILTERS, EMPLOYEE_FILTER_DROPDOWNS, EMPLOYEE_FILTER_PARAM, EMPLOYEE_FILTERS_SWITCH, effectiveOptions, employeeFilterDropdown,
  employeeFiltersInput, employeeFiltersResetInput, type EmployeeFilterDropdown, type EmployeeFiltersSettings, type EmployeeFiltersView,
} from '@crew/contracts';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { RequirePermission } from '../../platform/authz/decorators';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { mayManageArea, requireArea } from '../workspace-control/hand-over';

/**
 * Employees list filters (1 December 2026, Kunal): the staff status, department and workspace dropdowns of the
 * Employees list. Everyone who sees the list uses them; the Super Workspace changes them (and an HR Workspace it handed
 * the "Employees list filters" area to). Rules and defaults live in contracts employee-filters.ts.
 */

const NOT_HANDED = 'Only the Super Workspace changes the Employees list filters, or an HR Workspace it handed them to';

/** The saved settings, each dropdown falling back to SampCrew's defaults when it was never saved (or no longer reads). */
function savedSettings(row: { settings?: unknown } | undefined): EmployeeFiltersSettings {
  const raw = (row?.settings ?? {}) as Record<string, unknown>;
  const out = {} as EmployeeFiltersSettings;
  for (const key of EMPLOYEE_FILTER_DROPDOWNS) {
    const parsed = raw[key] ? employeeFilterDropdown.safeParse(raw[key]) : null;
    out[key] = parsed?.success ? parsed.data : DEFAULT_EMPLOYEE_FILTERS[key];
  }
  return out;
}

/** The company's departments and HR Workspaces, the sources of the automatic options. */
async function filterSources(tx: TenantTx) {
  const [departments, spaces] = await Promise.all([
    tx.collection('departments').find({}, { projection: { id: 1, name: 1, archived_at: 1 } }),
    tx.collection('hr_workspaces').find({}, { projection: { id: 1, name: 1, status: 1 } }),
  ]);
  return {
    departments: departments.map((d) => ({ id: d.id as string, name: d.name as string, archived: !!d.archived_at })),
    hrWorkspaces: spaces.map((w) => ({ id: w.id as string, name: w.name as string, archived: w.status === 'archived' })),
  };
}

/** The three dropdowns as the Employees list (or, withArchived, the editor) shows them. */
export async function loadEmployeeFilters(tx: TenantTx, withArchived = false): Promise<Omit<EmployeeFiltersView, 'canEdit'>> {
  const [row, sources] = await Promise.all([tx.collection('employee_list_filters').findOne({}), filterSources(tx)]);
  const settings = savedSettings(row);
  const names = row?.updated_by ? await membershipUserNames(tx, [row.updated_by]) : new Map<string, string | null>();
  return {
    dropdowns: EMPLOYEE_FILTER_DROPDOWNS.map((key) => ({
      ...settings[key],
      key,
      param: EMPLOYEE_FILTER_PARAM[key],
      options: effectiveOptions(key, settings[key], sources, withArchived),
    })),
    rev: (row?.rev as number | undefined) ?? 0,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
    updatedBy: row?.updated_by ? (names.get(row.updated_by) ?? null) : null,
  };
}

@Injectable()
export class EmployeeFiltersService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  view() {
    return this.db.tenant(async (tx) => {
      const canEdit = await mayManageArea(tx, EMPLOYEE_FILTERS_SWITCH);
      return { ...(await loadEmployeeFilters(tx, canEdit)), canEdit } satisfies EmployeeFiltersView;
    });
  }

  save(input: z.infer<typeof employeeFiltersInput>) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, EMPLOYEE_FILTERS_SWITCH, NOT_HANDED);
      const row = await tx.collection('employee_list_filters').findOne({});
      const rev = (row?.rev as number | undefined) ?? 0;
      if (input.rev !== undefined && input.rev !== rev) throw Errors.conflict('edit_conflict', 'Someone saved the Employees list filters while you were editing. Reload to see their changes.');
      const { rev: _r, ...settings } = input;
      // Options that follow a department or HR Workspace keep only their words and place: the rule is always theirs.
      for (const key of EMPLOYEE_FILTER_DROPDOWNS) {
        settings[key] = { ...settings[key], options: settings[key].options.map((o) => (o.id.startsWith('dept:') || o.id.startsWith('hrw:') ? { ...o, rule: {} } : o)) };
      }
      await this.write(tx, row, settings, rev, savedSettings(row));
      return this.viewIn(tx);
    });
  }

  /** Back to SampCrew's defaults: one dropdown, or all three. */
  reset(input: z.infer<typeof employeeFiltersResetInput>) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, EMPLOYEE_FILTERS_SWITCH, NOT_HANDED);
      const row = await tx.collection('employee_list_filters').findOne({});
      const before = savedSettings(row);
      const keys: EmployeeFilterDropdown[] = input.dropdown ? [input.dropdown] : [...EMPLOYEE_FILTER_DROPDOWNS];
      const next = { ...before };
      for (const k of keys) next[k] = DEFAULT_EMPLOYEE_FILTERS[k];
      await this.write(tx, row, next, (row?.rev as number | undefined) ?? 0, before, keys);
      return this.viewIn(tx);
    });
  }

  private async viewIn(tx: TenantTx): Promise<EmployeeFiltersView> {
    return { ...(await loadEmployeeFilters(tx, true)), canEdit: true };
  }

  private async write(tx: TenantTx, row: { id?: string } | undefined, settings: EmployeeFiltersSettings, rev: number, before: EmployeeFiltersSettings, reset?: EmployeeFilterDropdown[]) {
    const me = requestContext.tenantActor().membershipId;
    const set = { settings, rev: rev + 1, updated_by: me };
    if (row) {
      // Only the revision read above is replaced, so two saves at the same moment cannot both win.
      if (!(await tx.collection('employee_list_filters').updateOne({ id: row.id, rev }, { $set: set }))) {
        throw Errors.conflict('edit_conflict', 'Someone saved the Employees list filters while you were editing. Reload to see their changes.');
      }
    } else await tx.collection('employee_list_filters').insert(set);
    const changed = EMPLOYEE_FILTER_DROPDOWNS.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(settings[k]));
    await this.audit.record(tx, {
      action: reset ? 'employee_filters.reset' : 'employee_filters.changed',
      resourceType: 'employee_list_filters',
      resourceId: null,
      changes: {
        dropdowns: reset ?? changed,
        ...Object.fromEntries(changed.map((k) => [k, { label: settings[k].label, enabled: settings[k].enabled, options: settings[k].options.map((o) => `${o.label}${o.hidden ? ' (hidden)' : ''}`) }])),
      },
    });
  }
}

@Controller('employee-filters')
export class EmployeeFiltersController {
  constructor(private readonly filters: EmployeeFiltersService) {}

  @Get()
  @RequirePermission('employees:read')
  @Doc({ summary: 'The Employees list filters (staff status, department, workspace) and whether you may change them' })
  view() {
    return this.filters.view();
  }

  @Put()
  @RequirePermission('employees:read')
  @Doc({ summary: 'Change the Employees list filters (Super Workspace, or an HR Workspace it handed them to)', body: employeeFiltersInput })
  save(@Body(new ZodPipe(employeeFiltersInput)) body: z.infer<typeof employeeFiltersInput>) {
    return this.filters.save(body);
  }

  @Post('reset')
  @HttpCode(200)
  @RequirePermission('employees:read')
  @Doc({ summary: 'Put one dropdown (or all three) of the Employees list filters back to the SampCrew defaults', body: employeeFiltersResetInput })
  reset(@Body(new ZodPipe(employeeFiltersResetInput)) body: z.infer<typeof employeeFiltersResetInput>) {
    return this.filters.reset(body);
  }
}
