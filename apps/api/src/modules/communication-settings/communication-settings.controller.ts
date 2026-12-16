import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { commActivityQuery, commSendingInput, commSmtpInput, commStatusInput, type CommSendingInput, type CommSmtpInput } from '@crew/contracts';
import { z } from 'zod';
import { RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { CommActivityMailService } from './comm-activity-mail.service';
import { CommAdminService } from './comm-admin.service';

/**
 * Mail setup (16 December 2026, Kunal): the company's SMTP connections, the connection of each mail category and the
 * activity log email. Super Workspace only (checked in the services on every call). SampCrew only sends mail: there
 * are no mailboxes, nothing is received.
 */
@Controller('communication-settings')
@RequirePermission('comms:admin')
export class CommunicationSettingsController {
  constructor(private readonly admin: CommAdminService, private readonly activityMail: CommActivityMailService) {}

  @Get('activity')
  @Doc({ summary: 'Delivery log: connection changes, tests and sends, and the latest emails of the outgoing queue (no bodies)', query: commActivityQuery })
  activity(@Query(new ZodPipe(commActivityQuery)) q: z.infer<typeof commActivityQuery>) {
    return this.admin.activity(q);
  }

  @Get('discover')
  @Doc({ summary: 'The provider and its SMTP server for an address (from its domain and MX records), to fill the form' })
  discover(@Query(new ZodPipe(z.object({ email: z.email().max(200) }))) q: { email: string }) {
    return this.admin.discover(q.email);
  }

  // Mail categories and the activity log email ---------------------------------------------------------------------

  @Get('sending')
  @Doc({ summary: 'Mail categories: the company connection, the connection of each category, and the activity log email' })
  sending() {
    return this.activityMail.view();
  }

  @Put('sending')
  @Doc({ summary: 'Save the connection of each mail category and the activity log email. Switching the log on starts it from now.', body: commSendingInput })
  saveSending(@Body(new ZodPipe(commSendingInput)) body: CommSendingInput) {
    return this.activityMail.save(body);
  }

  @Post('sending/test')
  @HttpCode(200)
  @Doc({ summary: 'Queue a test email to the activity log address through the log’s SMTP connection' })
  testSending() {
    return this.activityMail.sendTest();
  }

  // SMTP connections -----------------------------------------------------------------------------------------------

  @Get('smtp')
  @Doc({ summary: 'SMTP connections, with their health and the mail categories they send' })
  smtp() {
    return this.admin.listSmtp();
  }

  @Post('smtp')
  @Doc({ summary: 'Add an SMTP connection (password encrypted), then test it. The first one becomes the company connection.', body: commSmtpInput })
  createSmtp(@Body(new ZodPipe(commSmtpInput)) body: CommSmtpInput) {
    return this.admin.createSmtp(body);
  }

  @Put('smtp/:id')
  @Doc({ summary: 'Change an SMTP connection (empty password keeps the saved one), then test it', body: commSmtpInput })
  updateSmtp(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commSmtpInput)) body: CommSmtpInput) {
    return this.admin.updateSmtp(id, body);
  }

  @Post('smtp/:id/test')
  @HttpCode(200)
  @Doc({ summary: 'Sign in again; with sendTo also send a real test email', body: z.object({ sendTo: z.email().max(200).optional() }) })
  testSmtp(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(z.object({ sendTo: z.email().max(200).optional() }).strict())) body: { sendTo?: string }) {
    return this.admin.testSmtp(id, body.sendTo);
  }

  @Post('smtp/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Switch an SMTP connection on or off without deleting it', body: commStatusInput })
  smtpStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commStatusInput)) body: z.infer<typeof commStatusInput>) {
    return this.admin.setSmtpStatus(id, body.status);
  }

  @Post('smtp/:id/default')
  @HttpCode(200)
  @Doc({ summary: 'Make this the company connection: every email without a category connection goes out from it' })
  smtpDefault(@Param('id', UuidPipe) id: string) {
    return this.admin.makeDefaultSmtp(id);
  }

  @Delete('smtp/:id')
  @Doc({ summary: 'Delete an SMTP connection and erase its saved sign-in (its categories go back to the company connection)' })
  deleteSmtp(@Param('id', UuidPipe) id: string) {
    return this.admin.deleteSmtp(id);
  }
}
