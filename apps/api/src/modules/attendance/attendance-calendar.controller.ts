import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { attendanceCalendarQuery, weeklyOffInput } from '@crew/contracts';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { AttendanceCalendarService } from './attendance-calendar.service';
import { WeeklyOffService } from './weekly-off.service';

const teamQuery = attendanceCalendarQuery.pick({ month: true });

/**
 * The attendance calendar and weekly offs (1 December 2026, contracts attendance-calendar.ts). Every level reads its
 * own month (and Super and HR Workspace the months of the people they may see); the Super Workspace sets the company
 * weekly off and HR Workspaces their own people's. Who may do what is decided in the services.
 */
@Controller('attendance')
export class AttendanceCalendarController {
  constructor(
    private readonly calendar: AttendanceCalendarService,
    private readonly weeklyOff: WeeklyOffService,
  ) {}

  @Get('calendar')
  @Doc({ summary: 'One person\'s month: check-in, check-out, hours against the target, breaks, holidays, festivals, weekly offs and the colour of each day', query: attendanceCalendarQuery })
  month(@Query(new ZodPipe(attendanceCalendarQuery)) q: z.infer<typeof attendanceCalendarQuery>) {
    return this.calendar.month(q);
  }

  @Get('calendar/team')
  @Doc({ summary: 'The month for everyone the Super or HR Workspace looks after: days off and how many were on time, late, absent and on leave each day', query: teamQuery })
  team(@Query(new ZodPipe(teamQuery)) q: z.infer<typeof teamQuery>) {
    return this.calendar.team(q);
  }

  @Get('weekly-off')
  @Doc({ summary: 'The company weekly off and each HR Workspace\'s, with history and what you may change' })
  weeklyOffView() {
    return this.weeklyOff.view();
  }

  @Put('weekly-off')
  @Doc({ summary: 'Set the company (Super Workspace) or an HR Workspace\'s weekly off days from a date', body: weeklyOffInput })
  saveWeeklyOff(@Body(new ZodPipe(weeklyOffInput)) body: z.infer<typeof weeklyOffInput>) {
    return this.weeklyOff.save(body);
  }
}
