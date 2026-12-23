import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { samConnectCompanyInput, samConnectEventsQuery, samConnectLaunchInput, samConnectMyNoticesInput, samConnectSettingsInput } from '@crew/contracts';
import { z } from 'zod';
import { PlatformRealm, Public, RequirePermission } from '../../platform/authz/decorators';
import { requestContext } from '../../platform/context/request-context';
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
    summary: 'A one-minute, one-use address that opens SampConnect signed in as me (embed: inside SampCrew; tab: its own tab)',
    body: samConnectLaunchInput,
  })
  launch(
    @Body(new ZodPipe(samConnectLaunchInput))
    body: z.infer<typeof samConnectLaunchInput>,
  ) {
    return this.sam.launch(body.view, body.mode ?? (body.view === 'embed' ? 'workplace' : 'full'));
  }

  @Get('activity')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Doc({
    summary:
      'My SampConnect workplace notices: unread messages, ringing calls and meetings from colleagues only (checked against SampCrew), after the company rules and my choices. Nothing is stored.',
  })
  activity() {
    return this.sam.activity();
  }

  @Get('my-notices')
  @Doc({ summary: 'Which SampConnect notices SampCrew shows me (company rules and my choices)' })
  myNotices() {
    return this.sam.myNotices();
  }

  @Put('my-notices')
  @Doc({
    summary: 'Change my SampConnect notices in SampCrew (only where the company leaves the choice to me)',
    body: samConnectMyNoticesInput,
  })
  saveMyNotices(
    @Body(new ZodPipe(samConnectMyNoticesInput))
    body: z.infer<typeof samConnectMyNoticesInput>,
  ) {
    return this.sam.saveMyNotices(body.prefs);
  }

  /** Super Workspace: what the company uses in SampConnect, per level, and which notices SampCrew shows. */
  @Get('company/settings')
  @RequirePermission('integrations:manage')
  @Doc({ summary: 'SampConnect workplace switches (within what Console allows) and notice rules for this company' })
  settings() {
    return this.sam.settings(requestContext.tenantActor().tenantId);
  }

  @Put('company/settings')
  @RequirePermission('integrations:manage')
  @Doc({
    summary: 'Save the SampConnect workplace switches and notice rules (anything Console does not allow stays off)',
    body: samConnectSettingsInput,
  })
  saveSettings(
    @Body(new ZodPipe(samConnectSettingsInput))
    body: z.infer<typeof samConnectSettingsInput>,
  ) {
    return this.sam.saveSettings(requestContext.tenantActor().tenantId, body);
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
  @Doc({ summary: "SampConnect's address when it is switched on, else null" })
  origin() {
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
  @Post('sync')
  @HttpCode(200)
  @Doc({ summary: 'Compare every company with SampConnect now' })
  syncAll() {
    return this.sam.consoleSyncAll();
  }
}
