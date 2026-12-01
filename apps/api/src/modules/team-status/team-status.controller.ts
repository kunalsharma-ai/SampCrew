import { Controller, Get, Query } from '@nestjs/common';
import { TEAM_GROUPS, TEAM_STATUSES } from '@crew/contracts';
import { z } from 'zod';
import { RequireFeature } from '../../platform/authz/decorators';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { TeamStatusService } from './team-status.service';

const teamStatusQuery = z.object({
  department: z.union([z.uuid(), z.literal('none')]).optional(),
  status: z.enum(TEAM_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  mine: z.enum(['1', 'true']).optional().transform((v) => Boolean(v)),
  group: z.enum(TEAM_GROUPS).optional(),
});

/**
 * Team Status: who is checked in, on a break, working from home, on leave, not in yet, absent or checked out today.
 * Employee Workspace: their own department. HR and Super Workspace: every department they may see, as cards.
 */
@Controller('team-status')
@RequireFeature('attendance_basic')
export class TeamStatusController {
  constructor(private readonly team: TeamStatusService) {}

  @Get()
  @Doc({ summary: 'Team Status: live availability by department (your own department in an Employee Workspace; every department you may see in an HR or Super Workspace)', query: teamStatusQuery })
  read(@Query(new ZodPipe(teamStatusQuery)) q: z.infer<typeof teamStatusQuery>) {
    return this.team.read(q);
  }
}
