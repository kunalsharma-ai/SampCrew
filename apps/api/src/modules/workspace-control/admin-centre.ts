import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import {
  ADMIN_AREAS, ADMIN_SWITCHES, adminHandOverInput, BOOLEAN_FEATURES, CENTRAL_GROUP, DASHBOARD_CARDS, dashboardDesignInput, defaultRequestCategories,
  normaliseDashboardDesign, workspacePermissionItems, workspacePermissionOn,
  type AdminAreaView, type AdminCentreView, type AdminHandOverInput, type DashboardDesignInput, type DashboardDesignView,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { loadEntitlements } from '../../platform/entitlements/entitlements.service';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { NotificationService } from '../../platform/notify/notification.service';
import { Doc } from '../../platform/openapi/openapi';
import { isSuperWorkspace } from '../communication/identity';
import { WorkspacePermissionsService } from '../workspace-permissions/workspace-permissions.service';
import { hrGroupsOf, mayManageArea, requireArea } from './hand-over';

/**
 * Admin Control Centre (1 December 2026, Kunal): the Super Workspace's first page. It lists what the Super Workspace
 * controls for its HR Workspaces and Employee Workspaces, only for the services the Console gave the company, and
 * hands any area to an HR Workspace (a Workspace Permissions switch, so both pages agree). An HR Workspace person sees
 * the areas handed to their HR Workspace, read only.
 *
 * Dashboard design lives here too: the HR Workspace and Employee Workspace dashboard cards for the whole company.
 */
@Injectable()
export class AdminCentreService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly permissions: WorkspacePermissionsService,
  ) {}

  view(): Promise<AdminCentreView> {
    return this.db.tenant(async (tx) => {
      const me = requestContext.tenantActor().membershipId;
      const isSuper = await isSuperWorkspace(tx, me);
      const myGroups = isSuper ? [] : await hrGroupsOf(tx, me);
      if (!isSuper && !myGroups.length) throw Errors.forbidden('The Admin Control Centre belongs to the Super Workspace');
      const ent = await loadEntitlements(tx);
      const spaces = await tx.collection('hr_workspaces').find({ status: { $ne: 'archived' } }, { sort: { name: 1 }, projection: { name: 1 } });
      const groups = [{ id: CENTRAL_GROUP, name: 'Company HR team (central)' }, ...spaces.map((w) => ({ id: w.id as string, name: w.name as string }))]
        .filter((g) => isSuper || myGroups.includes(g.id));
      const saved = await tx.collection('level_permissions').find({ subject_type: 'hr_workspace', subject_id: { $in: groups.map((g) => g.id) } }, { projection: { subject_id: 1, permissions: 1 } });
      const items = workspacePermissionItems('hr');
      const summaries = await this.summaries(tx);
      const areas: AdminAreaView[] = ADMIN_AREAS.map((a) => {
        const it = a.hrSwitch ? items.find((i) => i.key === a.hrSwitch) : undefined;
        return {
          key: a.key, title: a.title, description: a.description, group: a.group, href: a.href, links: [...(a.links ?? [])],
          available: !a.features.length || a.features.some((f) => ent.features.has(f)),
          hrSwitch: it ? it.key : null,
          superOnlyReason: a.superOnlyReason ?? null,
          handOver: it ? groups.map((g) => ({ groupId: g.id, name: g.name, on: workspacePermissionOn(it, saved.find((r) => r.subject_id === g.id)?.permissions as Record<string, unknown> | undefined) })) : [],
          switches: (a.hrSwitches ?? []).flatMap((sw) => {
            const swItem = items.find((i) => i.key === sw.key);
            if (!swItem) return [];
            return [{ ...sw, handOver: groups.map((g) => ({ groupId: g.id, name: g.name, on: workspacePermissionOn(swItem, saved.find((r) => r.subject_id === g.id)?.permissions as Record<string, unknown> | undefined) })) }];
          }),
          summary: summaries[a.key] ?? null,
        };
      });
      const company = (await tx.collection('tenants').findOne({ id: tx.tenantId }, { projection: { name: 1 } }))?.name as string | undefined;
      return {
        company: company ?? 'Your company',
        // An HR Workspace sees only the areas handed to it, and only for the services the company has.
        areas: isSuper ? areas : areas.filter((a) => a.available && (a.handOver.some((h) => h.on) || a.switches.some((sw) => sw.handOver.some((h) => h.on)))),
        services: BOOLEAN_FEATURES.map((f) => ({ key: f.key, name: f.name, module: f.module, on: ent.features.has(f.key) })),
        viewer: isSuper ? 'super' : 'hr',
      };
    });
  }

  /** A short figure for some areas. */
  private async summaries(tx: TenantTx): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const req = (await tx.collection('request_settings').findOne({}))?.settings as { categories?: { key: string; enabled: boolean; deleted?: boolean; custom?: boolean }[] } | undefined;
    const builtIn = defaultRequestCategories();
    const saved = req?.categories ?? [];
    const cats = [
      ...builtIn.map((d) => { const s = saved.find((c) => c.key === d.key); return { enabled: s ? s.enabled : d.enabled, deleted: Boolean(s?.deleted) }; }),
      ...saved.filter((c) => c.custom && !builtIn.some((d) => d.key === c.key)).map((c) => ({ enabled: c.enabled, deleted: Boolean(c.deleted) })),
    ].filter((c) => !c.deleted);
    out.requests = `${cats.filter((c) => c.enabled).length} of ${cats.length} request types on`;
    const templates = await tx.collection('email_templates').count({ active: true });
    out.email_templates = templates ? `${templates} of your own template${templates === 1 ? '' : 's'} in use` : 'SampCrew standard emails';
    const design = normaliseDashboardDesign((await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { dashboard_design: 1 } }))?.dashboard_design);
    const changed = Object.keys(design.hr).length + Object.keys(design.employee).length;
    out.dashboards = changed ? `${changed} card${changed === 1 ? '' : 's'} designed by your company` : 'SampCrew standard cards';
    const forms = await tx.collection('form_settings').count({ form_key: { $regex: '^(form:|employee_create$)' } });
    out.forms = forms ? `${forms} form${forms === 1 ? '' : 's'} set up by your company` : 'Every form as SampCrew made it';
    const types = await tx.collection('leave_types').count({ archived_at: null });
    if (types) out.leave_types = `${types} leave type${types === 1 ? '' : 's'}`;
    // Organization Hierarchy (1 December 2026): how big the tree is and how many people carry a role tag.
    const boxes = await tx.collection('org_chart_nodes').count({});
    const tagged = await tx.collection('employees').count({ status: { $ne: 'exited' }, 'role_tags.0': { $exists: true } });
    const deletes = await tx.collection('delete_batches').count({ status: 'in_bin' });
    out.deletes = deletes ? `${deletes} delete${deletes === 1 ? '' : 's'} can still be restored` : 'Nothing deleted in the last 30 days';
    out.hierarchy = boxes ? `${boxes} ${boxes === 1 ? 'box' : 'boxes'} on the tree, ${tagged} ${tagged === 1 ? 'person' : 'people'} tagged` : 'Not built yet';
    return out;
  }

  /** Hands an area to an HR Workspace (or takes it back). The Super Workspace only. */
  handOver(input: AdminHandOverInput) {
    return this.db.tenant(async (tx) => {
      if (!(await isSuperWorkspace(tx, requestContext.tenantActor().membershipId))) {
        await this.db.tenant((t) => this.audit.record(t, { action: 'delegation.denied', resourceType: 'admin_area', resourceId: input.area, metadata: { reason: 'not_super_workspace' } })).catch(() => undefined);
        throw Errors.forbidden('Only the Super Workspace hands areas to HR Workspaces');
      }
      const area = ADMIN_AREAS.find((a) => a.key === input.area);
      if (!area) throw Errors.notFound('Area');
      if (area.hrSwitches) {
        const part = area.hrSwitches.find((sw) => sw.key === input.switch);
        if (!part) throw Errors.badRequest('unknown_switch', `Choose which part of ${area.title} to hand over`);
        return part.key;
      }
      if (!area.hrSwitch) throw Errors.badRequest('super_only', `${area.title} stays with the Super Workspace. ${area.superOnlyReason ?? ''}`.trim());
      const ent = await loadEntitlements(tx);
      if (area.features.length && !area.features.some((f) => ent.features.has(f))) throw Errors.badRequest('not_in_plan', `${area.title} is not among the services SampCrew switched on for your company`);
      return area.hrSwitch;
    }).then(async (key) => {
      await this.permissions.save({ level: 'hr', groupId: input.groupId, permissions: { [key]: input.on } });
      return this.view();
    });
  }

  // Dashboard design ----------------------------------------------------------------------------------------------

  /** The company's dashboard design: read by every dashboard (any signed-in member), changed by its owners. */
  design(): Promise<DashboardDesignView> {
    return this.db.tenant(async (tx) => {
      const row = await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { dashboard_design: 1, dashboard_design_at: 1, dashboard_design_by_membership_id: 1 } });
      const byId = row?.dashboard_design_by_membership_id as string | undefined;
      const by = byId ? (await membershipUserNames(tx, [byId])).get(byId) ?? null : null;
      return {
        design: normaliseDashboardDesign(row?.dashboard_design), cards: DASHBOARD_CARDS, canChange: await mayManageArea(tx, ADMIN_SWITCHES.dashboards),
        updatedAt: row?.dashboard_design_at ? new Date(row.dashboard_design_at as Date).toISOString() : null, updatedBy: by,
      };
    });
  }

  saveDesign(input: DashboardDesignInput) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, ADMIN_SWITCHES.dashboards, 'Only the Super Workspace designs the dashboards, or an HR Workspace it handed them to');
      const me = requestContext.tenantActor().membershipId;
      const row = await tx.collection('workspace_modules').findOne({ key: 'workspace' });
      const before = normaliseDashboardDesign(row?.dashboard_design);
      // Only what differs from SampCrew's own card is kept, so "Back to standard" is an empty entry.
      const cards = Object.fromEntries(Object.entries(input.cards).map(([k, v]) => {
        const def = DASHBOARD_CARDS[input.level].find((c) => c.key === k)!;
        const d = { ...(v.hidden ? { hidden: true } : {}), ...(v.label && v.label !== def.label ? { label: v.label } : {}), ...(v.color && v.color.toLowerCase() !== def.color ? { color: v.color.toLowerCase() } : {}) };
        return [k, d];
      }).filter(([, d]) => Object.keys(d as object).length));
      const next = { ...before, [input.level]: cards };
      const set = { dashboard_design: next, dashboard_design_by_membership_id: me, dashboard_design_at: new Date() };
      if (row) await tx.collection('workspace_modules').updateOne({ id: row.id }, { $set: set });
      else await tx.collection('workspace_modules').insert({ key: 'workspace', disabled_features: [], employee_level_off: [], employee_level_off_by_hr: [], hr_level_off: [], ...set });
      await this.audit.record(tx, { action: 'dashboard_design.updated', resourceType: 'workspace_modules', resourceId: (row?.id as string | undefined) ?? null, changes: { [input.level]: { from: before[input.level], to: cards } } });
      // Everyone's open dashboard reloads with the new cards.
      const members = (await tx.collection('memberships').find({ status: 'active' }, { projection: { _id: 1 }, limit: 5000 })).map((m) => m.id as string);
      await this.notifications.signal(tx, members, 'access.changed', {});
    }).then(() => this.design());
  }
}

/** Admin Control Centre and dashboard design. */
@Controller('admin-centre')
export class AdminCentreController {
  constructor(private readonly centre: AdminCentreService) {}

  @Get()
  @Doc({ summary: 'Super Workspace: every area it controls (only the services the Console gave the company), and which HR Workspaces may change each; an HR Workspace sees the areas handed to it' })
  view() {
    return this.centre.view();
  }

  @Put('hand-over')
  @Doc({ summary: 'Super Workspace: let an HR Workspace (or the central HR team) change an area too, or take it back. Saved as its Workspace Permissions switch.', body: adminHandOverInput })
  handOver(@Body(new ZodPipe(adminHandOverInput)) body: AdminHandOverInput) {
    return this.centre.handOver(body);
  }

  @Get('dashboard-design')
  @Doc({ summary: 'The company design of the HR Workspace and Employee Workspace dashboard cards (removed, renamed, coloured)' })
  design() {
    return this.centre.design();
  }

  @Put('dashboard-design')
  @Doc({ summary: 'Design the cards of one dashboard (Super Workspace, or an HR Workspace it handed Dashboard cards to)', body: dashboardDesignInput })
  saveDesign(@Body(new ZodPipe(dashboardDesignInput)) body: DashboardDesignInput) {
    return this.centre.saveDesign(body);
  }
}
