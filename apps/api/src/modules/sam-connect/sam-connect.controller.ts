import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { samConnectCompanyInput, samConnectEventsQuery, samConnectLaunchInput } from '@crew/contracts';
import { z } from 'zod';
import { PlatformRealm, Public, RequirePermission } from '../../platform/authz/decorators';
import { requestContext } from '../../platform/context/request-context';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { SamConnectService } from './sam-connect.service';

/**
 * Sam Connect for the signed-in person, at every level (Super, HR and Employee Workspace): whether it is ready, and a
 * one-use address that opens it already signed in. Nothing here reads or sends a message.
 */
@Controller('sam-connect')
export class SamConnectController {
  constructor(private readonly sam: SamConnectService) {}

  @Get('status')
  @Doc({
    summary: 'Whether Sam Connect is on for this company and ready for me, and its address',
  })
  status() {
    return this.sam.status();
  }

  @Post('launch')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Doc({
    summary: 'A one-minute, one-use address that opens Sam Connect signed in as me (embed: inside SampCrew; tab: its own tab)',
    body: samConnectLaunchInput,
  })
  launch(
    @Body(new ZodPipe(samConnectLaunchInput))
    body: z.infer<typeof samConnectLaunchInput>,
  ) {
    return this.sam.launch(body.view);
  }

  /** Super Workspace: where the company's accounts stand (Settings > Integrations > Sam Connect). */
  @Get('company')
  @RequirePermission('integrations:manage')
  @Doc({
    summary: "This company's Sam Connect organization and accounts: counts, status and the last error",
  })
  company() {
    return this.sam.company(requestContext.tenantActor().tenantId);
  }

  @Get('company/people')
  @RequirePermission('integrations:manage')
  @Doc({
    summary: 'Every login of this company and where its Sam Connect account stands',
  })
  people() {
    return this.sam.people(requestContext.tenantActor().tenantId);
  }

  @Post('company/sync')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @RequirePermission('integrations:manage')
  @Doc({
    summary: 'Sync this company with Sam Connect now (failed accounts are tried again)',
  })
  async sync() {
    const tenantId = requestContext.tenantActor().tenantId;
    await this.sam.syncNow(tenantId);
    return this.sam.company(tenantId);
  }
}

/** The Web Portal's middleware reads Sam Connect's address for its Content Security Policy (frame-src). */
@Controller('public/sam-connect')
export class PublicSamConnectController {
  constructor(private readonly sam: SamConnectService) {}

  @Public()
  @Get('origin')
  @Doc({ summary: "Sam Connect's address when it is switched on, else null" })
  origin() {
    return this.sam.publicOrigin();
  }
}

/**
 * Console > Sam Connect: integration health, provisioning progress per company and level, failures and history, and
 * Sync now. Counts, names and errors only: Console Admin never reaches a conversation, message, call or file.
 */
@Controller('platform/sam-connect')
export class PlatformSamConnectController {
  constructor(private readonly sam: SamConnectService) {}

  @PlatformRealm('tenants:read')
  @Get()
  @Doc({
    summary: "Health, totals per level, every company's sync status and the latest history",
  })
  overview() {
    return this.sam.overview();
  }

  @PlatformRealm('tenants:read')
  @Get('events')
  @Doc({
    summary: 'Provisioning history (newest first), optionally one company or failures only',
  })
  events(
    @Query(new ZodPipe(samConnectEventsQuery))
    q: z.infer<typeof samConnectEventsQuery>,
  ) {
    return this.sam.events(q);
  }

  @PlatformRealm('users:read')
  @Get('companies/:id/people')
  @Doc({
    summary: "One company's logins and where each Sam Connect account stands",
  })
  people(@Param('id', UuidPipe) id: string) {
    return this.sam.people(id);
  }

  @PlatformRealm('integrations:manage')
  @Post('companies/:id/sync')
  @HttpCode(200)
  @Doc({ summary: 'Sync one company now' })
  sync(@Param('id', UuidPipe) id: string) {
    return this.sam.consoleSync(id);
  }

  @PlatformRealm('integrations:manage')
  @Put('companies/:id')
  @Doc({
    summary: 'Switch Sam Connect off for one company (accounts deactivated, never deleted) or on again',
    body: samConnectCompanyInput,
  })
  set(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(samConnectCompanyInput))
    body: z.infer<typeof samConnectCompanyInput>,
  ) {
    return this.sam.consoleSetDisabled(id, body.disabled);
  }

  @PlatformRealm('integrations:manage')
  @Post('sync')
  @HttpCode(200)
  @Doc({ summary: 'Compare every company with Sam Connect now' })
  syncAll() {
    return this.sam.consoleSyncAll();
  }
}
