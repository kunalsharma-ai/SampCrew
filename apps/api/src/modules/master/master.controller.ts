import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { plansSaveSchema } from '@crew/contracts';
import { z } from 'zod';
import { Public } from '../../platform/authz/decorators';
import { loadConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { identityFindInput, identityStateInput, oidcSaveInput, SampledgeService } from '../identity/sampledge.service';
import { PlanCatalogueService } from '../platform-admin/plan-catalogue.service';
import { MasterLaunchService } from './launch.service';
import { LISTS } from './lists';
import { manifest } from './manifest';
import { emailSaveInput, emailTestInput, MasterEmailService } from './master-email.service';
import { MasterConsoleService } from './master-console.service';
import { MasterGuard } from './master.guard';
import { MasterService } from './master.service';
import { MasterTrialService, trialSaveInput, trialStartInput } from './master-trial.service';

const launchInput = z.object({ admin: z.string().min(1).max(200) }).strict();
const commandInput = z.object({
  id: z.string().min(8).max(100), mode: z.enum(['preview', 'execute']), type: z.string().max(64), targetId: z.string().min(1).max(200).nullable(),
  params: z.record(z.string().max(64), z.union([z.string().max(4000), z.number(), z.boolean(), z.null()])), baseVersion: z.string().max(200).nullable(),
}).strict();
const listQuery = z.object({ parent: z.string().min(1).max(200).optional(), q: z.string().trim().max(200).optional(), after: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

/**
 * The connection to the Master Samp Console (docs/ops/master-console.md). Off unless MASTER_CONSOLE_KEYS is set.
 * Public only to the sign-in guard: MasterGuard checks every request and the one scope it needs.
 */
@Controller('master/v1')
@Public()
@UseGuards(MasterGuard)
export class MasterController {
  constructor(
    private readonly master: MasterService,
    private readonly console: MasterConsoleService,
    private readonly mail: MasterEmailService,
    private readonly launches: MasterLaunchService,
    private readonly trials: MasterTrialService,
    private readonly people: SampledgeService,
    private readonly catalogue: PlanCatalogueService,
  ) {}

  @Get('manifest')
  @Doc({ summary: 'Master Console: what this application offers. Needs a request signed by the Master Console' })
  manifest() {
    return manifest(loadConfig());
  }

  @Get('health')
  @Doc({ summary: 'Master Console: database, database updates and background work. Needs a signed request' })
  health() {
    return this.master.health();
  }

  @Get('stats')
  @Doc({ summary: 'Master Console: counts of clients, users, subscriptions, help queries and enquiries. Needs a signed request' })
  stats() {
    return this.master.stats();
  }

  @Get('email')
  @Doc({ summary: 'Master Console: the email settings of SampCrew itself, without the password. Needs a signed request' })
  email() {
    return this.mail.status();
  }

  @Post('email')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: save the email settings of SampCrew itself. Needs a signed request', body: emailSaveInput })
  saveEmail(@Body(new ZodPipe(emailSaveInput)) body: z.infer<typeof emailSaveInput>) {
    return this.mail.save(body);
  }

  @Post('email/test')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: send one test email with the saved settings. Needs a signed request', body: emailTestInput })
  testEmail(@Body(new ZodPipe(emailTestInput)) body: z.infer<typeof emailTestInput>) {
    return this.mail.test(body.to);
  }

  @Get('trial')
  @Doc({ summary: 'Master Console: what a free trial from the website includes. Needs a signed request' })
  trial() {
    return this.trials.status();
  }

  @Post('trial')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: change what later free trials from the website include. Needs a signed request', body: trialSaveInput })
  saveTrial(@Body(new ZodPipe(trialSaveInput)) body: z.infer<typeof trialSaveInput>) {
    return this.trials.save(body);
  }

  @Post('trial/start')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: start a free trial for a visitor of the website, once per id. Needs a signed request', body: trialStartInput })
  startTrial(@Body(new ZodPipe(trialStartInput)) body: z.infer<typeof trialStartInput>) {
    return this.trials.start(body);
  }

  @Get('plan-catalogue')
  @Doc({ summary: 'Master Console: every plan with prices, modules, limits and texts. Needs a signed request' })
  planCatalogue() {
    return this.catalogue.status();
  }

  @Post('plan-catalogue')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: add or change a plan, or the order of the plans. Needs a signed request', body: plansSaveSchema })
  savePlans(@Body(new ZodPipe(plansSaveSchema)) body: z.infer<typeof plansSaveSchema>) {
    return this.catalogue.save(body);
  }

  @Get('oidc')
  @Doc({ summary: 'Master Console: the settings for signing in with a Sampledge account, without the secret. Needs a signed request' })
  oidc() {
    return this.people.status();
  }

  @Post('oidc')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: save the settings for signing in with a Sampledge account. Needs a signed request', body: oidcSaveInput })
  saveOidc(@Body(new ZodPipe(oidcSaveInput)) body: z.infer<typeof oidcSaveInput>) {
    return this.people.save(body);
  }

  @Post('oidc/test')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: check the saved settings against the identity server. Needs a signed request' })
  testOidc() {
    return this.people.test();
  }

  @Post('identity/find')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: the workspaces of one person, by Sampledge account. Changes nothing. Needs a signed request', body: identityFindInput })
  find(@Body(new ZodPipe(identityFindInput)) body: z.infer<typeof identityFindInput>) {
    return this.people.find(body);
  }

  @Post('identity/state')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: suspend or reactivate one person everywhere. Needs a signed request', body: identityStateInput })
  state(@Body(new ZodPipe(identityStateInput)) body: z.infer<typeof identityStateInput>) {
    return this.people.state(body);
  }

  @Post('launch')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: an address that opens the Console signed in as a linked admin, once, within a minute. Needs a signed request', body: launchInput })
  open(@Body(new ZodPipe(launchInput)) body: z.infer<typeof launchInput>) {
    return this.launches.open(body.admin, requestContext.platformActor().label.replace(/^Master Console: /, ''));
  }

  @Post('commands')
  @HttpCode(200)
  @Doc({ summary: 'Master Console: preview a change, or make it once. The same id always returns the first result. Needs a signed request', body: commandInput })
  command(@Body(new ZodPipe(commandInput)) body: z.infer<typeof commandInput>) {
    return this.console.command(body);
  }

  @Get(':list')
  @Doc({ summary: 'Master Console: one page of a list from the manifest. Needs a signed request', query: listQuery })
  list(@Param('list') name: string, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.console.list(listOf(name), q);
  }

  @Get(':list/:id')
  @Doc({ summary: 'Master Console: one record of a list, with everything its changes need. Needs a signed request' })
  details(@Param('list') name: string, @Param('id') id: string) {
    return this.console.details(listOf(name), id);
  }
}

function listOf(name: string) {
  const list = LISTS.find((l) => l.resource === name);
  if (!list) throw Errors.notFound('List');
  return list;
}
