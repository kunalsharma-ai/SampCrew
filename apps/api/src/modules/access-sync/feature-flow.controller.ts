import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { companyFeatureInput, featureLabelInput, featureLockInput, flowQuery, flowSwitchInput, menuLabelsInput, personFlowQuery } from '@crew/contracts';
import { z } from 'zod';
import { PlatformRealm, RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { AccessControlsService } from '../platform-admin/access-controls.service';
import { FeatureFlowService } from './feature-flow.service';

/**
 * Feature flow in the workspace (17 December 2026): every module and page with its state for the company, the HR
 * Workspace level and the Employee Workspace level, the first setting in the way, and the Super Workspace's one switch.
 */
@Controller('access/flow')
export class FeatureFlowController {
  constructor(private readonly flow: FeatureFlowService) {}

  @Get()
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Every module and page at each level (company, HR Workspace, Employee Workspace) and the first setting in the way', query: flowQuery })
  view(@Query(new ZodPipe(flowQuery)) q: z.infer<typeof flowQuery>) {
    return this.flow.view(q.hrWorkspaceId);
  }

  @Get('trace')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Every setting a module or page passes on its way to a level, in order, with who owns it and where it is changed', query: flowQuery })
  trace(@Query(new ZodPipe(flowQuery)) q: z.infer<typeof flowQuery>) {
    return this.flow.trace(q.key ?? '', q.level ?? 'employee', q.hrWorkspaceId);
  }

  @Get('person')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Issue #190: one person\u2019s path to a module or page: the level settings as they meet them, what was set for them alone and what their access gives', query: personFlowQuery })
  person(@Query(new ZodPipe(personFlowQuery)) q: z.infer<typeof personFlowQuery>) {
    return this.flow.personTrace(q.employeeId, q.key);
  }

  @Post('switch')
  @RequirePermission('modules:manage')
  @Doc({ summary: 'Super Workspace: turn a module or page on for a level through every setting below the Console, or off in one place', body: flowSwitchInput })
  switch(@Body(new ZodPipe(flowSwitchInput)) body: z.infer<typeof flowSwitchInput>) {
    return this.flow.switch(body);
  }

  @Get('menu-labels')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: "The company's own names for its menu tabs" })
  menuLabels() {
    return this.flow.menuLabels();
  }

  @Put('menu-labels')
  @RequirePermission('hierarchy:manage')
  @Doc({ summary: 'Super Workspace: rename menu tabs for its own company (an empty name puts the usual one back)', body: menuLabelsInput })
  setMenuLabels(@Body(new ZodPipe(menuLabelsInput)) body: z.infer<typeof menuLabelsInput>) {
    return this.flow.setMenuLabels(body);
  }
}

/** Console > Master configuration: one company's feature flow, with names, locks, archive and the Console's switches. */
@Controller('platform/configuration')
export class PlatformConfigurationController {
  constructor(private readonly flow: FeatureFlowService, private readonly controls: AccessControlsService) {}

  @Put('labels')
  @PlatformRealm('access:manage')
  @Doc({ summary: 'Rename, describe, archive or restore a module or page for every company', body: featureLabelInput })
  setLabel(@Body(new ZodPipe(featureLabelInput)) body: z.infer<typeof featureLabelInput>) {
    return this.flow.setLabel(body);
  }

  @Get(':tenantId')
  @PlatformRealm('tenants:read')
  @Doc({ summary: 'One company: every module and page from the Console down to Employee Workspace', query: flowQuery })
  view(@Param('tenantId', UuidPipe) tenantId: string, @Query(new ZodPipe(flowQuery)) q: z.infer<typeof flowQuery>) {
    return this.flow.consoleView(tenantId, q.hrWorkspaceId);
  }

  @Get(':tenantId/trace')
  @PlatformRealm('tenants:read')
  @Doc({ summary: 'One company: every setting a module or page passes on its way to a level', query: flowQuery })
  trace(@Param('tenantId', UuidPipe) tenantId: string, @Query(new ZodPipe(flowQuery)) q: z.infer<typeof flowQuery>) {
    return this.flow.consoleTrace(tenantId, q.key ?? '', q.level ?? 'employee', q.hrWorkspaceId);
  }

  @Put(':tenantId/lock')
  @PlatformRealm('access:manage')
  @Doc({ summary: 'Lock a module or page for a company (no level below the Console can change it), or unlock it', body: featureLockInput })
  lock(@Param('tenantId', UuidPipe) tenantId: string, @Body(new ZodPipe(featureLockInput)) body: z.infer<typeof featureLockInput>) {
    return this.flow.setLock(tenantId, body.key, body.locked);
  }

  @Put(':tenantId/company')
  @PlatformRealm('access:manage')
  @Doc({ summary: "This company's Console switch for a module or page: on beyond the plan, off, or back to the plan (null)", body: companyFeatureInput })
  company(@Param('tenantId', UuidPipe) tenantId: string, @Body(new ZodPipe(companyFeatureInput)) body: z.infer<typeof companyFeatureInput>) {
    return this.controls.setFeatures(tenantId, [{ key: body.key, state: body.on === null ? 'plan' : body.on ? 'on' : 'off' }]);
  }

  @Post(':tenantId/switch')
  @PlatformRealm('access:manage')
  @Doc({ summary: 'Turn a module or page on (or off) for a level of a company through every setting below the Console', body: flowSwitchInput })
  switch(@Param('tenantId', UuidPipe) tenantId: string, @Body(new ZodPipe(flowSwitchInput)) body: z.infer<typeof flowSwitchInput>) {
    return this.flow.consoleSwitch(tenantId, body);
  }
}
