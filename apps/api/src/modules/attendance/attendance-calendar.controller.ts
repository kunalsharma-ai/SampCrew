import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { attendanceCalendarQuery, personWeeklyOffInput, weeklyOffInput } from '@crew/contracts';
import { z } from 'zod';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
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
  @Doc({ summary: 'The company weekly off and each HR Workspace\'s, with history and what you may change (people=1: also the people with their own weekly off)' })
  weeklyOffView(@Query('people') people?: string) {
    return this.weeklyOff.view({ people: people === '1' || people === 'true' });
  }

  @Put('weekly-off')
  @Doc({ summary: 'Set the company (Super Workspace) or an HR Workspace\'s weekly off days from a date', body: weeklyOffInput })
  saveWeeklyOff(@Body(new ZodPipe(weeklyOffInput)) body: z.infer<typeof weeklyOffInput>) {
    return this.weeklyOff.save(body);
  }

  @Get('weekly-off/mine')
  @Doc({ summary: 'Your own weekly off (view only): the default you follow and your own exception, if HR gave you one' })
  myWeeklyOff() {
    return this.weeklyOff.mine();
  }

  @Get('weekly-off/people/:employeeId')
  @Doc({ summary: 'One person\'s weekly off: the default they follow, their own exception and whether you may change it' })
  personWeeklyOff(@Param('employeeId', UuidPipe) employeeId: string) {
    return this.weeklyOff.person(employeeId);
  }

  @Put('weekly-off/people/:employeeId')
  @Doc({ summary: 'Give one person their own weekly off from a date, or (offDays null) make them follow the default again', body: personWeeklyOffInput })
  savePersonWeeklyOff(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(personWeeklyOffInput)) body: z.infer<typeof personWeeklyOffInput>) {
    return this.weeklyOff.savePerson(employeeId, body);
  }
}
