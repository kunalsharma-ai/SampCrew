import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { accessSyncQuery, FEATURE_PARTS, type AccessSyncQuery, type EffectiveAccessView } from '@crew/contracts';
import { AuthzService } from '../../platform/authz/authz.service';
import { PlatformRealm, RequirePermission } from '../../platform/authz/decorators';
import { hasPermission } from '../../platform/authz/policy';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { loadEntitlements, workLevelOf } from '../../platform/entitlements/entitlements.service';
import { levelReach } from '../../platform/entitlements/feature-flow';
import { requestContext } from '../../platform/context/request-context';
import { Errors } from '../../platform/http/errors';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { AccessSyncService } from './access-sync.service';

/**
 * Access sync in the workspace: the access version phones compare, what the signed-in person may use right now (the
 * one resolver every check uses), and the sync status of every change (Super Workspace: the company's; HR Workspace:
 * company-wide changes and those that reached their own HR Workspaces), with Retry for the Super Workspace.
 */
@Controller('access')
export class AccessSyncController {
  constructor(private readonly sync: AccessSyncService, private readonly db: DatabaseService, private readonly authz: AuthzService) {}

  @Get('version')
  @Doc({ summary: "The workspace's access version: it goes up each time a change to what people may use is delivered" })
  async version() {
    return { version: await this.sync.version() };
  }

  @Get('effective')
  @Doc({ summary: 'What the signed-in person may use right now: features, why others are off, limits, and the access version' })
  effective(): Promise<EffectiveAccessView> {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const client = actor.apiKey ? undefined : actor.client === 'web' || actor.client === 'mobile' ? actor.client : undefined;
      const e = await loadEntitlements(tx, actor.membershipId, client);
      const level = await workLevelOf(tx, actor.membershipId);
      const version = ((await tx.collection('access_versions').findOne({}))?.version as number | undefined) ?? 0;
      return { version, level, features: [...e.features].sort(), blocked: e.blocked, limits: e.limits };
    });
  }

  @Get('level-reach')
  @Doc({ summary: 'Issue #174: whether a page reaches the Employee Workspace and HR Workspace levels, and where it is switched off if not' })
  levelReach(@Query('part') part: string, @Query('permission') permission?: string) {
    if (!FEATURE_PARTS.some((p) => p.key === part)) throw Errors.validation('Unknown page');
    if (permission !== undefined && !/^[a-z_]+(:[a-z_]+)+$/.test(permission)) throw Errors.validation('Unknown permission');
    return this.db.tenant((tx) => levelReach(tx, part));
  }

  @Get('sync')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Sync status of changes to what people may use: who, what, when, which workspaces were reached, delivered or retrying', query: accessSyncQuery })
  async list(@Query(new ZodPipe(accessSyncQuery)) q: AccessSyncQuery) {
    return this.sync.list(q, await this.visible());
  }

  @Post('sync/:id/retry')
  @RequirePermission('hierarchy:manage')
  @Doc({ summary: 'Send a failed or waiting change again now (Super Workspace)' })
  async retry(@Param('id', UuidPipe) id: string) {
    if ((await this.visible()) !== 'all') throw Errors.forbidden('Only the Super Workspace sends a change again');
    return this.sync.retry(id, requestContext.tenantActor().tenantId);
  }

  /** Every record for the Super Workspace; for HR Workspace people, the HR Workspaces they administer. */
  private async visible(): Promise<string[] | 'all'> {
    const s = await this.db.tenant((tx) => this.authz.subject(tx));
    if (s.grants.some((g) => g.roleKey === 'super_workspace') && hasPermission(s, 'hierarchy:manage').allowed) return 'all';
    const hr = s.grants.filter((g) => g.roleKey === 'hr_workspace');
    if (!hr.length) throw Errors.forbidden();
    if (hr.some((g) => !((g.constraints.hrWorkspaceIds ?? []) as string[]).length)) return 'all';
    return [...new Set(hr.flatMap((g) => (g.constraints.hrWorkspaceIds ?? []) as string[]))];
  }
}

/** The Console's view: every company's sync records, failed ones first to act on, with Retry. */
@Controller('platform/access-sync')
export class PlatformAccessSyncController {
  constructor(private readonly sync: AccessSyncService) {}

  @Get()
  @PlatformRealm('tenants:read')
  @Doc({ summary: 'Sync status across companies (or one company): delivered, retrying or failed changes and the workspaces they reached', query: accessSyncQuery })
  list(@Query(new ZodPipe(accessSyncQuery)) q: AccessSyncQuery) {
    return this.sync.listAll(q);
  }

  @Post(':id/retry')
  @PlatformRealm('access:manage')
  @Doc({ summary: 'Send a failed or waiting change again now' })
  retry(@Param('id', UuidPipe) id: string) {
    return this.sync.retry(id, null);
  }
}
