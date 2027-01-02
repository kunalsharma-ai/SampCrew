import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../platform/authz/decorators';
import { loadConfig } from '../../platform/config/config';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { LISTS, manifest } from './manifest';
import { MasterGuard } from './master.guard';
import { MasterService } from './master.service';

const listQuery = z.object({ q: z.string().trim().max(200).optional(), after: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

/**
 * The connection to the Master Samp Console (docs/ops/master-console.md). Off unless MASTER_CONSOLE_KEYS is set, and
 * read-only: no route here changes anything. Public only to the sign-in guard: MasterGuard checks every request.
 */
@Controller('master/v1')
@Public()
@UseGuards(MasterGuard)
export class MasterController {
  constructor(private readonly master: MasterService) {}

  @Get('manifest')
  @Doc({ summary: 'Master Console: what this application offers. Needs a request signed by the Master Console' })
  manifest() {
    return manifest(loadConfig().CREW_ENV);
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

  @Get(':list')
  @Doc({ summary: 'Master Console: one page of organisations, users, admins, plans, features, tickets, enquiries or audit. Needs a signed request', query: listQuery })
  list(@Param('list') name: string, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const list = LISTS.find((l) => l.resource === name);
    if (!list) throw Errors.notFound('List');
    return this.master.list(list.resource, q);
  }
}
