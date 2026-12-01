import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { emailConnectInput, emailConnectionsAccessInput, emailConnectionsQuery, emailConnectionTestInput, type EmailConnectInput } from '@crew/contracts';
import { z } from 'zod';
import { RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { EmailConnectionsService } from './email-connections.service';

/**
 * Email connections: every employee's own work mailbox, so their emails to HR and their reporting manager go out from
 * their own address. Super Workspace for everyone; an HR Workspace for its own people while the Super Workspace allows it.
 */
@Controller('email-connections')
export class EmailConnectionsController {
  constructor(private readonly connections: EmailConnectionsService) {}

  @Get()
  @RequirePermission('mail:connect')
  @Doc({ summary: "Every employee in reach with their work email (from Add Employee) and whether their mailbox is connected (never the password)" })
  list(@Query(new ZodPipe(emailConnectionsQuery)) q: z.infer<typeof emailConnectionsQuery>) {
    return this.connections.list(q);
  }

  @Post('check-all')
  @HttpCode(200)
  @RequirePermission('mail:connect')
  @Doc({ summary: 'Sign in to every connected mailbox again and update each status' })
  checkAll() {
    return this.connections.checkAll();
  }

  @Put('hr-access')
  @RequirePermission('mail:connect')
  @Doc({ summary: 'Super Workspace: let an HR Workspace connect its own employees\' work email, or stop it', body: emailConnectionsAccessInput })
  hrAccess(@Body(new ZodPipe(emailConnectionsAccessInput)) body: z.infer<typeof emailConnectionsAccessInput>) {
    return this.connections.setHrAccess(body.groupId, body.allowed);
  }

  @Put(':employeeId')
  @RequirePermission('mail:connect')
  @Doc({ summary: "Connect an employee's work mailbox: saves the password encrypted and signs in once to check it", body: emailConnectInput })
  connect(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(emailConnectInput)) body: EmailConnectInput) {
    return this.connections.connect(employeeId, body);
  }

  @Post(':employeeId/test')
  @HttpCode(200)
  @RequirePermission('mail:connect')
  @Doc({ summary: "Check the mailbox again; with sendTo (empty: the person's own address) also send a real test email from it", body: emailConnectionTestInput })
  test(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(emailConnectionTestInput)) body: z.infer<typeof emailConnectionTestInput>) {
    return this.connections.test(employeeId, body.sendTo);
  }

  @Delete(':employeeId')
  @RequirePermission('mail:connect')
  @Doc({ summary: "Disconnect an employee's mailbox (the password is deleted)" })
  disconnect(@Param('employeeId', UuidPipe) employeeId: string) {
    return this.connections.disconnect(employeeId);
  }
}
