import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { WFH_BULK_PERMISSION, WFH_PERMISSION, wfhBulkInput, wfhPeopleQuery, wfhRangeInput, wfhWeeklyInput } from '@crew/contracts';
import { z } from 'zod';
import { RequireFeature, RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { WfhAssignmentsService } from './wfh-assignments.service';

/**
 * Work from home assignments (issue #191): recurring weekdays or a date range for one person (their profile) or for
 * many at once (Employees list). The Super Workspace always; an HR Workspace with its Workspace Permissions switches,
 * for the people it looks after. Everyone sees their own days, read only.
 */
@Controller('attendance/wfh')
@RequireFeature('attendance_basic')
export class WfhAssignmentsController {
  constructor(private readonly wfh: WfhAssignmentsService) {}

  @Get('mine')
  @RequirePermission('attendance:read')
  @Doc({ summary: 'Your own work from home days (weekly and date ranges), read only' })
  mine() {
    return this.wfh.mine();
  }

  @Get('people')
  @RequirePermission(WFH_BULK_PERMISSION)
  @Doc({ summary: 'People you may assign work from home to in bulk', query: wfhPeopleQuery })
  people(@Query(new ZodPipe(wfhPeopleQuery)) q: z.infer<typeof wfhPeopleQuery>) {
    return this.wfh.candidates(q);
  }

  @Post('bulk')
  @RequirePermission(WFH_BULK_PERMISSION)
  @Doc({ summary: 'Add, replace or remove work from home for many people at once (dryRun: preview with conflicts; apply: all or none)', body: wfhBulkInput })
  bulk(@Body(new ZodPipe(wfhBulkInput)) body: z.output<typeof wfhBulkInput>) {
    return this.wfh.bulk(body);
  }

  @Get('employees/:id')
  @RequirePermission('attendance:read')
  @Doc({ summary: 'One person\'s work from home days, and whether you may change them' })
  person(@Param('id', UuidPipe) id: string) {
    return this.wfh.person(id);
  }

  @Put('employees/:id/weekly')
  @RequirePermission(WFH_PERMISSION)
  @Doc({ summary: 'Set a person\'s recurring work from home weekdays from a date (none ends them)', body: wfhWeeklyInput })
  weekly(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(wfhWeeklyInput)) body: z.infer<typeof wfhWeeklyInput>) {
    return this.wfh.setWeekly(id, body);
  }

  @Post('employees/:id/ranges')
  @RequirePermission(WFH_PERMISSION)
  @Doc({ summary: 'Give a person a date range of work from home, with a reason', body: wfhRangeInput })
  range(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(wfhRangeInput)) body: z.infer<typeof wfhRangeInput>) {
    return this.wfh.addRange(id, body);
  }

  // Ending keeps the entry in the history (days already worked stay as they were), so it is not a delete.
  @Post('employees/:id/entries/:entryId/end')
  @HttpCode(200)
  @RequirePermission(WFH_PERMISSION)
  @Doc({ summary: 'End one work from home entry from today (one that has not started yet is removed)' })
  end(@Param('id', UuidPipe) id: string, @Param('entryId', UuidPipe) entryId: string) {
    return this.wfh.end(id, entryId);
  }
}
