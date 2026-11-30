import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  catalogueStateInput, customProviderInput, type CustomProviderInput, hubCallInput, hubCompanyAccessInput, hubConnectInput, type HubConnectInput, hubMessageInput, hubPlanRuleInput,
  hubShareInput, hubTestInput, hubUpdateInput,
} from '@crew/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { PlatformRealm, Public, RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { HubConsoleService } from './hub-console.service';
import { HubService } from './hub.service';
import { SampConnectService } from './sampconnect.service';

const providerKey = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/);
const planKey = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,60}$/);
const activityQuery = z.object({ connectionId: z.uuid().optional(), failedOnly: z.enum(['true', 'false']).optional() });

/**
 * API & Integrations for the signed-in company (Super Workspace). Every route needs integrations:manage, which only
 * the Super Workspace level holds, with two-step verification. No Console admin can call these.
 */
@Controller('integration-hub')
@RequirePermission('integrations:manage')
export class IntegrationHubController {
  constructor(private readonly hub: HubService) {}

  @Get('catalogue')
  @Doc({ summary: 'Every integration on offer to this company: category, how far it is built, setup steps, whether the plan includes it, and how many are connected' })
  catalogue() {
    return this.hub.catalogue();
  }

  @Get('connections')
  @Doc({ summary: 'Connected and disconnected integrations (secrets show their last characters only)' })
  list() {
    return this.hub.list();
  }

  @Get('connections/:id')
  @Doc({ summary: 'One connection with its sharing, last test and this month\'s usage' })
  get(@Param('id', UuidPipe) id: string) {
    return this.hub.get(id);
  }

  @Post('test')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Doc({ summary: 'Test the details on screen with one small read-only request, without saving them', body: hubTestInput })
  test(@Body(new ZodPipe(hubTestInput)) body: z.infer<typeof hubTestInput>) {
    return this.hub.test(body);
  }

  @Post('connections')
  @Doc({ summary: 'Connect an integration. The details are tested first; nothing is saved if the test fails. An incoming webhook\'s key is in this response only.', body: hubConnectInput })
  connect(@Body(new ZodPipe(hubConnectInput)) body: HubConnectInput) {
    return this.hub.connect(body);
  }

  @Put('connections/:id')
  @Doc({ summary: 'Rename, change details or reconnect. New details are tested before they are saved; secrets left empty keep the saved ones.', body: hubUpdateInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hubUpdateInput)) body: z.infer<typeof hubUpdateInput>) {
    return this.hub.update(id, body);
  }

  @Post('connections/:id/test')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Doc({ summary: 'Test a saved connection again' })
  testSaved(@Param('id', UuidPipe) id: string) {
    return this.hub.testSaved(id);
  }

  @Put('connections/:id/share')
  @Doc({ summary: 'Choose which HR Workspaces and whether Employee Workspace may use this connection (never its details)', body: hubShareInput })
  share(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hubShareInput)) body: z.infer<typeof hubShareInput>) {
    return this.hub.setShare(id, body);
  }

  @Post('connections/:id/rotate-key')
  @HttpCode(200)
  @Doc({ summary: 'Make a new key for the other system to call SampCrew with (incoming webhook, SampConnect). Shown once; the old key stops at once.' })
  rotate(@Param('id', UuidPipe) id: string) {
    return this.hub.rotateInboundKey(id);
  }

  @Post('connections/:id/disconnect')
  @HttpCode(200)
  @Doc({ summary: 'Disconnect and delete the stored details. The connection and its history stay, ready to reconnect.' })
  disconnect(@Param('id', UuidPipe) id: string) {
    return this.hub.disconnect(id);
  }

  @Get('activity')
  @Doc({ summary: 'Integration activity: tests, connects, calls, messages, events and incoming calls, newest first', query: activityQuery })
  activity(@Query(new ZodPipe(activityQuery)) q: z.infer<typeof activityQuery>) {
    return this.hub.activity({ connectionId: q.connectionId, failedOnly: q.failedOnly === 'true' });
  }

  @Get('usage')
  @Doc({ summary: 'API usage this month against the plan limit, per day and per connection' })
  usage() {
    return this.hub.usage();
  }
}

/**
 * Using integrations the Super Workspace shared: HR Workspace and Employee Workspace people (and Super) send messages
 * and make calls through SampCrew. The credentials never leave the server.
 */
@Controller('integration-hub/use')
export class IntegrationUseController {
  constructor(private readonly hub: HubService) {}

  @Get()
  @Doc({ summary: 'Integrations the signed-in person may use, and how (no details or keys)' })
  shared() {
    return this.hub.shared();
  }

  @Post(':id/message')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Doc({ summary: 'Send a message through a shared integration (chat, SMS, WhatsApp, automation webhook)', body: hubMessageInput })
  message(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hubMessageInput)) body: z.infer<typeof hubMessageInput>) {
    return this.hub.message(id, body);
  }

  @Post(':id/call')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Doc({ summary: 'Call the integration\'s API through SampCrew\'s relay. Shared for "use": GET only.', body: hubCallInput })
  call(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hubCallInput)) body: z.infer<typeof hubCallInput>) {
    return this.hub.call(id, body);
  }
}

/** Calls from other systems into a company's integration. Public, but every call needs the connection's own key. */
@Controller('hub-in')
@Public()
export class IntegrationInboundController {
  constructor(private readonly sampconnect: SampConnectService) {}

  @Get('sampconnect/:id/connect/health')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Doc({ summary: 'SampConnect checks its connection to SampCrew (Authorization: Bearer <key from SampCrew>)' })
  health(@Param('id') id: string, @Headers('authorization') auth?: string) {
    return this.sampconnect.health(id, auth);
  }

  @Post('sampconnect/:id/connect/actions')
  @HttpCode(200)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Doc({ summary: 'Actions from SampConnect (approval decided, task created), signed with Sampledge-Signature' })
  action(@Param('id') id: string, @Req() req: Request & { rawBody?: Buffer }, @Headers('authorization') auth?: string, @Headers('sampledge-signature') sig?: string) {
    return this.sampconnect.action(id, auth, sig, req.rawBody, req.body as Record<string, unknown>);
  }

  @Post(':id')
  @HttpCode(200)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Doc({ summary: 'A company\'s incoming webhook (Authorization: Bearer <key>). Every call is logged.' })
  incoming(@Param('id') id: string, @Req() req: Request & { rawBody?: Buffer }, @Headers('authorization') auth?: string) {
    return this.sampconnect.incoming(id, auth, req.rawBody, req.body);
  }
}

/**
 * Console > Integration catalogue. What is offered, to which plans and companies, with limits. It has no route to
 * read, enter, test or switch on a company's connection.
 */
@Controller('platform/integration-catalogue')
export class PlatformIntegrationCatalogueController {
  constructor(private readonly console: HubConsoleService) {}

  @PlatformRealm('tenants:read')
  @Get()
  @Doc({ summary: 'The master catalogue (built-in and Console-made providers), how many companies use each, and every plan\'s rule' })
  catalogue() {
    return this.console.catalogue();
  }

  @PlatformRealm('plans:manage')
  @Put('providers/:key/state')
  @Doc({ summary: 'Offer or hide a provider for every company (hidden: existing connections stop being usable)', body: catalogueStateInput })
  state(@Param('key', new ZodPipe(providerKey)) key: string, @Body(new ZodPipe(catalogueStateInput)) body: z.infer<typeof catalogueStateInput>) {
    return this.console.setState(key, body.state);
  }

  @PlatformRealm('plans:manage')
  @Post('providers')
  @Doc({ summary: 'Define a new provider (address, authentication, test request, instructions). It starts hidden.', body: customProviderInput })
  create(@Body(new ZodPipe(customProviderInput)) body: CustomProviderInput) {
    return this.console.createProvider(body);
  }

  @PlatformRealm('plans:manage')
  @Put('providers/:key')
  @Doc({ summary: 'Change a Console-made provider', body: customProviderInput })
  updateProvider(@Param('key', new ZodPipe(providerKey)) key: string, @Body(new ZodPipe(customProviderInput)) body: CustomProviderInput) {
    return this.console.updateProvider(key, body);
  }

  @PlatformRealm('plans:manage')
  @Put('plans/:planKey')
  @Doc({ summary: 'Which categories and providers a plan includes, which are paid add-ons, and its connection and API call limits', body: hubPlanRuleInput })
  plan(@Param('planKey', new ZodPipe(planKey)) key: string, @Body(new ZodPipe(hubPlanRuleInput)) body: z.infer<typeof hubPlanRuleInput>) {
    return this.console.setPlanRule(key, body);
  }

  @PlatformRealm('tenants:read')
  @Get('companies/:id')
  @Doc({ summary: 'One company: what it may use and why, what it has connected (no details) and its usage' })
  company(@Param('id', UuidPipe) id: string) {
    return this.console.company(id);
  }

  @PlatformRealm('access:manage')
  @Put('companies/:id')
  @Doc({ summary: 'Grant add-ons, block providers or categories, switch actions off and change limits for one company', body: hubCompanyAccessInput })
  setCompany(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(hubCompanyAccessInput)) body: z.infer<typeof hubCompanyAccessInput>) {
    return this.console.setCompany(id, body);
  }
}
