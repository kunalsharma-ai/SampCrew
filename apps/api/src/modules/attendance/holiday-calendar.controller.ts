import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { calendarMarkInput, calendarYearQuery, holidayCalendarSettingsInput } from '@crew/contracts';
import { z } from 'zod';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { HolidayCalendarService } from './holiday-calendar.service';

/**
 * The holiday calendar (1 December 2026, contracts holiday-calendar.ts): every level reads the full year and its
 * dashboard greeting; the Super Workspace, HR Workspaces (while allowed) and Employee Workspaces (only when allowed)
 * mark festivals, holidays, company events and extra weekend days. Who may do what is decided in the service.
 */
@Controller('holiday-calendar')
export class HolidayCalendarController {
  constructor(private readonly calendar: HolidayCalendarService) {}

  @Get()
  @Doc({ summary: 'The holiday calendar for a year: holidays, festivals, company events and weekends, the marks you see and whether you may mark days', query: calendarYearQuery })
  year(@Query(new ZodPipe(calendarYearQuery)) q: z.infer<typeof calendarYearQuery>) {
    return this.calendar.year(q.year);
  }

  @Get('greetings')
  @Doc({ summary: 'The dashboard greeting for today (a holiday or weekend) and the reminder for tomorrow' })
  greetings() {
    return this.calendar.greetings();
  }

  @Get('settings')
  @Doc({ summary: 'Who may mark days on the holiday calendar, and which greetings show' })
  settings() {
    return this.calendar.settings();
  }

  @Put('settings')
  @Doc({ summary: 'Super Workspace: allow HR Workspaces and Employee Workspaces to mark days, and choose the greetings', body: holidayCalendarSettingsInput })
  saveSettings(@Body(new ZodPipe(holidayCalendarSettingsInput)) body: z.infer<typeof holidayCalendarSettingsInput>) {
    return this.calendar.saveSettings(body);
  }

  @Post('marks')
  @Doc({ summary: 'Mark a festival, holiday, company event or extra weekend day (one day or a few)', body: calendarMarkInput })
  create(@Body(new ZodPipe(calendarMarkInput)) body: z.infer<typeof calendarMarkInput>) {
    return this.calendar.create(body);
  }

  @Put('marks/:id')
  @Doc({ summary: 'Change a marked day (name, kind, dates or emoji); attendance follows the change', body: calendarMarkInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(calendarMarkInput)) body: z.infer<typeof calendarMarkInput>) {
    return this.calendar.update(id, body);
  }

  @Delete('marks/:id')
  @HttpCode(204)
  @Doc({ summary: 'Remove a marked day (kept in the history); the day goes back to normal' })
  async remove(@Param('id', UuidPipe) id: string) {
    await this.calendar.remove(id);
  }
}
