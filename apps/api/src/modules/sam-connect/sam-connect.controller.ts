import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { samConnectAccessInput, samConnectCompanyInput, samConnectConnectionInput, samConnectEventsQuery, samConnectLaunchInput, samConnectSwitchInput } from '@crew/contracts';
import { z } from 'zod';
import { PlatformRealm, Public, RequirePermission } from '../../platform/authz/decorators';
import { requestContext } from '../../platform/context/request-context';
import { Errors } from '../../platform/http/errors';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { SamConnectService } from './sam-connect.service';

/**
 * SampConnect for the signed-in person, at every level (Super, HR and Employee Workspace): whether it is ready, and a
 * one-use address that opens it already signed in. Nothing here reads or sends a message.
 */
@Controller('sam-connect')
export class SamConnectController {
  constructor(private readonly sam: SamConnectService) {}

  @Get('status')
  @Doc({
    summary: 'Whether SampConnect is on for this company and ready for me, and its address',
  })
  status() {
    return this.sam.status();
  }

  @Post('launch')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Doc({
    summary: 'A one-minute, one-use address that opens SampConnect signed in as me (embed: the panel inside SampCrew; tab: the whole app). Returns { url, origin }.',
    body: samConnectLaunchInput,
  })
  launch(
    @Body(new ZodPipe(samConnectLaunchInput))
    body: z.infer<typeof samConnectLaunchInput>,
  ) {
    return this.sam.launch(body);
  }

  /** Super Workspace: SampConnect off or on for a person or a team. No connection options: those are the Console's. */
  @Get('access')
  @RequirePermission('integrations:manage')
  @Doc({ summary: 'Every login of this company, its team, and whether SampConnect is switched off for it' })
  access() {
    return this.sam.access(requestContext.tenantActor().tenantId);
  }

  @Put('access')
  @RequirePermission('integrations:manage')
  @Doc({ summary: 'Switch SampConnect off or on for people or teams (accounts are deactivated, never deleted)', body: samConnectAccessInput })
  setAccess(
    @Body(new ZodPipe(samConnectAccessInput))
    body: z.infer<typeof samConnectAccessInput>,
  ) {
    return this.sam.setAccess(requestContext.tenantActor().tenantId, body);
  }

  /** Connecting SampConnect is the Console Admin's alone (v2 rule 9): any workspace-level connect answers 403. */
  @Post('connection')
  @HttpCode(403)
  @Doc({ summary: 'Refused: only the SampCrew Console connects SampConnect' })
  connectRefused() {
    throw Errors.forbiddenCode('SAMPCONNECT_CONSOLE_ONLY', 'Only the SampCrew Console can connect SampConnect.');
  }

  @Put('connection')
  @Doc({ summary: 'Refused: only the SampCrew Console connects SampConnect' })
  connectRefusedPut() {
    throw Errors.forbiddenCode('SAMPCONNECT_CONSOLE_ONLY', 'Only the SampCrew Console can connect SampConnect.');
  }

  /** Super Workspace: where the company's accounts stand (Settings > Integrations > SampConnect). */
  @Get('company')
  @RequirePermission('integrations:manage')
  @Doc({
    summary: "This company's SampConnect organization and accounts: counts, status and the last error",
  })
  company() {
    return this.sam.company(requestContext.tenantActor().tenantId);
  }

  @Get('company/people')
  @RequirePermission('integrations:manage')
  @Doc({
    summary: 'Every login of this company and where its SampConnect account stands',
  })
  people() {
    return this.sam.people(requestContext.tenantActor().tenantId);
  }

  @Post('company/sync')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @RequirePermission('integrations:manage')
  @Doc({
    summary: 'Sync this company with SampConnect now (failed accounts are tried again)',
  })
  async sync() {
    const tenantId = requestContext.tenantActor().tenantId;
    await this.sam.syncNow(tenantId);
    return this.sam.company(tenantId);
  }
}

/** The Web Portal's middleware reads SampConnect's address for its Content Security Policy (frame-src). */
@Controller('public/sam-connect')
export class PublicSamConnectController {
  constructor(private readonly sam: SamConnectService) {}

  @Public()
  @Get('origin')
  @Doc({ summary: "SampConnect's web origin when it is switched on, else null (same as /public/sampconnect-frame)" })
  origin() {
    return this.sam.publicOrigin();
  }
}

/** SampConnect's web origin for the Web Portal's frame-src (v2 section 6.3). Fails closed: null. */
@Controller('public')
export class PublicSamConnectFrameController {
  constructor(private readonly sam: SamConnectService) {}

  @Public()
  @Get('sampconnect-frame')
  @Doc({ summary: "SampConnect's web origin (from SampConnect itself, cached up to 5 minutes), else null" })
  frame() {
    return this.sam.publicOrigin();
  }
}

/**
 * Console > SampConnect: integration health, provisioning progress per company and level, failures and history, and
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
    summary: "One company's logins and where each SampConnect account stands",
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
    summary: 'Switch SampConnect off for one company (accounts deactivated, never deleted) or on again, and choose what its people may use',
    body: samConnectCompanyInput,
  })
  async set(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(samConnectCompanyInput))
    body: z.infer<typeof samConnectCompanyInput>,
  ) {
    if (body.allowed) await this.sam.consoleSetAllowed(id, body.allowed);
    return body.disabled === undefined ? this.sam.company(id) : this.sam.consoleSetDisabled(id, body.disabled);
  }

  @PlatformRealm('integrations:manage')
  @Put('connection')
  @Doc({
    summary: 'Save the SampConnect connection code (scc1_..., sealed), switch SampConnect on and test it: SampCrew sends its own web address to SampConnect',
    body: samConnectConnectionInput,
  })
  saveConnection(@Body(new ZodPipe(samConnectConnectionInput)) body: z.infer<typeof samConnectConnectionInput>) {
    return this.sam.saveConnection(body.connectionCode);
  }

  @PlatformRealm('integrations:manage')
  @Post('test')
  @HttpCode(200)
  @Doc({ summary: 'Test the saved SampConnect connection again (also sends SampCrew\'s web address)' })
  test() {
    return this.sam.testConnection();
  }

  @PlatformRealm('integrations:manage')
  @Put('switch')
  @Doc({ summary: 'Switch SampConnect on or off for the whole SampCrew (the connection stays saved)', body: samConnectSwitchInput })
  setSwitch(@Body(new ZodPipe(samConnectSwitchInput)) body: z.infer<typeof samConnectSwitchInput>) {
    return this.sam.setGlobal(body.enabled);
  }

  @PlatformRealm('integrations:manage')
  @Post('companies/:id/chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Doc({ summary: "Open SampConnect as me (a guest) on the direct chat with this company's Super Workspace. Audited. Returns { url, origin }." })
  chat(@Param('id', UuidPipe) id: string) {
    return this.sam.consoleChat(id);
  }

  @PlatformRealm('integrations:manage')
  @Post('sync')
  @HttpCode(200)
  @Doc({ summary: 'Compare every company with SampConnect now' })
  syncAll() {
    return this.sam.consoleSyncAll();
  }
}
