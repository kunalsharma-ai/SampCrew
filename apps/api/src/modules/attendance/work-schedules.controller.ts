import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { workScheduleCalendarQuery, workScheduleInput, workScheduleListQuery } from '@crew/contracts';
import { z } from 'zod';
import { RequireFeature, RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { WorkSchedulesService } from './work-schedules.service';

const peopleQuery = z.object({ q: z.string().trim().max(120).optional() }).strict();

/**
 * Work schedule & holiday management (issue #93): holidays, weekly offs, work from home and special working days for
 * everyone, selected people or one person. Managed by HR Workspace and the Super Workspace (shift management); each
 * person's planned days are read by their own calendars and by HR's.
 */
@Controller('attendance/schedules')
@RequireFeature('attendance_basic')
export class WorkSchedulesController {
  constructor(private readonly schedules: WorkSchedulesService) {}

  @Get()
  @RequirePermission('shifts:manage')
  @Doc({ summary: 'Work schedule entries (holidays, weekly offs, WFH and special working days) for the people you look after', query: workScheduleListQuery })
  list(@Query(new ZodPipe(workScheduleListQuery)) q: z.infer<typeof workScheduleListQuery>) {
    return this.schedules.list(q);
  }

  @Get('people')
  @RequirePermission('shifts:manage')
  @Doc({ summary: 'People you may give a schedule entry to (search by name or employee code)', query: peopleQuery })
  people(@Query(new ZodPipe(peopleQuery)) q: z.infer<typeof peopleQuery>) {
    return this.schedules.people(q.q);
  }

  @Get('calendar')
  @RequirePermission('attendance:read')
  @Doc({ summary: 'Your planned days (or those of someone whose attendance you see): working, weekly off, holiday or WFH, and why', query: workScheduleCalendarQuery })
  calendar(@Query(new ZodPipe(workScheduleCalendarQuery)) q: z.infer<typeof workScheduleCalendarQuery>) {
    return this.schedules.calendar(q);
  }

  @Post()
  @RequirePermission('shifts:manage')
  @Doc({ summary: 'Add a holiday, weekly off, work from home or special working day for everyone, selected people or one person', body: workScheduleInput })
  create(@Body(new ZodPipe(workScheduleInput)) body: z.infer<typeof workScheduleInput>) {
    return this.schedules.create(body);
  }

  @Put(':id')
  @RequirePermission('shifts:manage')
  @Doc({ summary: 'Change a schedule entry (every field); the attendance days it touches are recomputed', body: workScheduleInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(workScheduleInput)) body: z.infer<typeof workScheduleInput>) {
    return this.schedules.update(id, body);
  }

  @Delete(':id')
  @RequirePermission('shifts:manage')
  @HttpCode(204)
  @Doc({ summary: 'Remove a schedule entry (kept in the history); its days go back to the holiday calendar and weekly offs' })
  async remove(@Param('id', UuidPipe) id: string) {
    await this.schedules.remove(id);
  }
}
