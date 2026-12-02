import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { orgChartGenerateInput, orgChartSettingsInput, orgNodeInput, orgNodeMoveInput, roleTagCatalogueInput, roleTagSettings, roleTagsInput } from '@crew/contracts';
import { z } from 'zod';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { OrgHierarchyService } from './org-hierarchy.service';

const candidatesQuery = z.object({ q: z.string().trim().max(80).optional() });
const removeQuery = z.object({ branch: z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true') });

/**
 * Organization Hierarchy (1 December 2026): every workspace reads the company tree; the Super Workspace builds it, and
 * an HR Workspace it handed the hierarchy to. Role tags (shown next to names everywhere) are set here too.
 */
@Controller('org-hierarchy')
export class OrgHierarchyController {
  constructor(private readonly chart: OrgHierarchyService) {}

  @Get()
  @Doc({ summary: 'The Organization Hierarchy: every box of the company tree with the people in it, and whether you may change it' })
  view() {
    return this.chart.view();
  }

  @Get('can-edit')
  @Doc({ summary: 'Whether you may change the Organization Hierarchy and role tags' })
  canEdit() {
    return this.chart.canEdit();
  }

  @Get('candidates')
  @Doc({ summary: 'Employees to place on the hierarchy (editors only)', query: candidatesQuery })
  candidates(@Query(new ZodPipe(candidatesQuery)) q: z.infer<typeof candidatesQuery>) {
    return this.chart.candidates(q.q);
  }

  @Post('nodes')
  @Doc({ summary: 'Add a box (a person or a department) to the hierarchy', body: orgNodeInput })
  create(@Body(new ZodPipe(orgNodeInput)) body: z.infer<typeof orgNodeInput>) {
    return this.chart.create(body);
  }

  @Put('nodes/:id')
  @Doc({ summary: 'Change a box: who or what it shows, its title, colour and parent', body: orgNodeInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(orgNodeInput)) body: z.infer<typeof orgNodeInput>) {
    return this.chart.update(id, body);
  }

  @Put('nodes/:id/move')
  @Doc({ summary: 'Move a box, with everything under it, to another parent and position', body: orgNodeMoveInput })
  move(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(orgNodeMoveInput)) body: z.infer<typeof orgNodeMoveInput>) {
    return this.chart.move(id, body);
  }

  @Delete('nodes/:id')
  @Doc({ summary: 'Remove a box; the boxes under it move up a level (branch=1 removes the whole branch)', query: removeQuery })
  remove(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(removeQuery)) q: z.infer<typeof removeQuery>) {
    return this.chart.remove(id, q.branch);
  }

  @Put('settings')
  @Doc({ summary: 'The hierarchy title and tagline', body: orgChartSettingsInput })
  settings(@Body(new ZodPipe(orgChartSettingsInput)) body: z.infer<typeof orgChartSettingsInput>) {
    return this.chart.settings(body);
  }

  @Post('generate')
  @Doc({ summary: 'Start the hierarchy from departments and reporting lines (replaces the boxes there are)', body: orgChartGenerateInput })
  generate(@Body(new ZodPipe(orgChartGenerateInput)) body: z.infer<typeof orgChartGenerateInput>) {
    return this.chart.generate(body.groupByDepartment);
  }

  @Get('role-tags')
  @Doc({ summary: 'Everyone with a leadership tag (given, or from the hierarchy), for showing next to names on every screen' })
  tagDirectory() {
    return this.chart.tagDirectory();
  }

  @Get('role-tags/setup')
  @Doc({ summary: 'The leadership designations the Super Workspace allows, the automatic-tag switches, and what the caller may do' })
  tagSetup() {
    return this.chart.tagSetupView();
  }

  @Put('role-tags/catalogue')
  @Doc({ summary: 'Super Workspace: the leadership designations people may be given', body: roleTagCatalogueInput })
  saveCatalogue(@Body(new ZodPipe(roleTagCatalogueInput)) body: z.infer<typeof roleTagCatalogueInput>) {
    return this.chart.saveCatalogue(body.items);
  }

  @Put('role-tags/settings')
  @Doc({ summary: 'Super Workspace: the tags SampCrew gives from the hierarchy, and whether HR picks from the list', body: roleTagSettings })
  saveTagSettings(@Body(new ZodPipe(roleTagSettings)) body: z.infer<typeof roleTagSettings>) {
    return this.chart.saveTagSettings(body);
  }

  @Get('role-tags/:employeeId/history')
  @Doc({ summary: 'Who changed a person\'s leadership tags, and when' })
  tagHistory(@Param('employeeId', UuidPipe) employeeId: string) {
    return this.chart.tagHistory(employeeId);
  }

  @Put('role-tags/:employeeId')
  @Doc({ summary: 'A person\'s role tags (up to three), shown next to their name everywhere', body: roleTagsInput })
  roleTags(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(roleTagsInput)) body: z.infer<typeof roleTagsInput>) {
    return this.chart.setRoleTags(employeeId, body);
  }
}
