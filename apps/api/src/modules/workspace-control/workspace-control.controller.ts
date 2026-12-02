import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { accessMapQuery, employeeDefaultsInput, employeeWorkspacesQuery, type AccessMapQuery, fieldRulesInput, personSectionsInput, workspaceMenuInput, type EmployeeDefaultsInput, type FieldRulesInput, type PersonSectionsInput, type WorkspaceMenuInput } from '@crew/contracts';
import { z } from 'zod';
import { RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { WorkspaceControlService } from './workspace-control.service';

const hrFeaturesInput = z.object({ features: z.array(z.string().trim().min(1).max(80)).max(200), version: z.number().int().min(1) }).strict();
const scopeQuery = z.object({ scope: z.union([z.literal('all'), z.uuid()]).default('all') });

/**
 * Workspaces: the Super Workspace's view of every HR Workspace and Employee Workspace, what each gets, who changed it
 * and when, and the place to change it. Every route is refused (and audited) for anyone but the Super Workspace.
 */
@Controller('workspace-control')
export class WorkspaceControlController {
  constructor(private readonly control: WorkspaceControlService) {}

  @Get('overview')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: HR Workspaces, Employee Workspaces, features and overrides in numbers, with the latest changes' })
  overview() {
    return this.control.overview();
  }

  @Get('access-map')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: what a person of one HR Workspace (or the Employee Workspaces) gets: features, permissions, sections, menu settings, every module given or not, and sync', query: accessMapQuery })
  accessMap(@Query(new ZodPipe(accessMapQuery)) q: AccessMapQuery) {
    return this.control.accessMap(q);
  }

  @Get('hr-workspaces')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: every HR Workspace with its members, features and admins' })
  hrWorkspaces() {
    return this.control.hrWorkspaces();
  }

  @Get('hr-workspaces/:id')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: one HR Workspace with its admins (login details, never passwords), feature badges (default, added, off) with who and when, employees and field rules' })
  hrWorkspace(@Param('id', UuidPipe) id: string) {
    return this.control.hrWorkspace(id);
  }

  @Put('hr-workspaces/:id/features')
  @RequirePermission('hierarchy:manage')
  @Doc({ summary: 'Super Workspace: the modules an HR Workspace gets (never beyond what the Console gave the company)', body: hrFeaturesInput })
  setHrFeatures(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hrFeaturesInput)) body: z.infer<typeof hrFeaturesInput>) {
    return this.control.setHrFeatures(id, body);
  }

  @Get('employees')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: Employee Workspaces with their HR Workspace, login status and default / added / removed section counts', query: employeeWorkspacesQuery })
  employees(@Query(new ZodPipe(employeeWorkspacesQuery)) q: z.infer<typeof employeeWorkspacesQuery>) {
    return this.control.employees(q);
  }

  @Get('employees/:employeeId')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: one Employee Workspace with login details and every section (basic, default, added, removed) with who and when' })
  employee(@Param('employeeId', UuidPipe) id: string) {
    return this.control.employee(id);
  }

  @Put('employees/:employeeId/sections')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: give one person sections beyond the predefined set, or take some away', body: personSectionsInput })
  setSections(@Param('employeeId', UuidPipe) id: string, @Body(new ZodPipe(personSectionsInput)) body: PersonSectionsInput) {
    return this.control.setSections(id, body);
  }

  @Get('employee-defaults')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: the predefined set of sections every Employee Workspace (and My Day) gets' })
  defaults() {
    return this.control.defaults();
  }

  @Put('employee-defaults')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: change the predefined Employee Workspace set (null resets to SampCrew defaults)', body: employeeDefaultsInput })
  setDefaults(@Body(new ZodPipe(employeeDefaultsInput)) body: EmployeeDefaultsInput) {
    return this.control.setDefaults(body);
  }

  @Get('menu')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: the HR Workspace and Employee Workspace menus (tabs opened or switched off)' })
  menu() {
    return this.control.menu();
  }

  @Put('menu')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: change the Employee Workspace sections and extra tabs, and the HR Workspace tabs switched off', body: workspaceMenuInput })
  setMenu(@Body(new ZodPipe(workspaceMenuInput)) body: WorkspaceMenuInput) {
    return this.control.setMenu(body);
  }

  @Get('field-rules')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: Add Employee field rules for every HR Workspace (scope=all) or one', query: scopeQuery })
  fieldRules(@Query(new ZodPipe(scopeQuery)) q: z.infer<typeof scopeQuery>) {
    return this.control.fieldRules(q.scope);
  }

  @Put('field-rules')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: hide, require or lock Add Employee fields for every HR Workspace or one (null follows the company form)', query: scopeQuery, body: fieldRulesInput })
  setFieldRules(@Query(new ZodPipe(scopeQuery)) q: z.infer<typeof scopeQuery>, @Body(new ZodPipe(fieldRulesInput)) body: FieldRulesInput) {
    return this.control.setFieldRules(q.scope, body);
  }

  @Post('logins/:membershipId/password-reset')
  @RequirePermission('hierarchy:read')
  @Doc({ summary: 'Super Workspace: email a person a link to choose a new password (passwords are never shown or set here)' })
  passwordReset(@Param('membershipId', UuidPipe) id: string) {
    return this.control.sendPasswordReset(id);
  }
}
