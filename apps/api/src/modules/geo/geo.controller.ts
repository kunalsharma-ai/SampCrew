import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { Public } from '../../platform/authz/decorators';
import { Errors } from '../../platform/http/errors';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { geoCities, geoCountries, geoStates, searchPlaces } from './geo-data';

const CACHE = 'public, max-age=86400, stale-while-revalidate=604800';
const code = z.string().trim().regex(/^[A-Za-z0-9]{1,3}$/, 'A country or state code');
const searchQuery = z.object({ q: z.string().trim().min(2).max(80), country: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(), limit: z.coerce.number().int().min(1).max(50).default(30) });

/**
 * The predefined lists behind every Country > State > City field (web, Console, phone app, public career form).
 * Reference data only, the same for everyone, so no sign-in is needed and browsers may keep it for a day.
 */
@Controller('geo')
@Public()
@SkipThrottle()
export class GeoController {
  @Get('countries')
  @Header('cache-control', CACHE)
  @Doc({ summary: 'Every country: ISO code, name and calling code' })
  countries() {
    return { countries: geoCountries() };
  }

  @Get('countries/:country/states')
  @Header('cache-control', CACHE)
  @Doc({ summary: "A country's states, provinces, regions and union territories" })
  states(@Param('country', new ZodPipe(code)) country: string) {
    const states = geoStates(country);
    if (!states) throw Errors.notFound('Country');
    return { states };
  }

  @Get('countries/:country/states/:state/cities')
  @Header('cache-control', CACHE)
  @Doc({ summary: "A state's cities and towns" })
  cities(@Param('country', new ZodPipe(code)) country: string, @Param('state', new ZodPipe(code)) state: string) {
    const cities = geoCities(country, state);
    if (!cities) throw Errors.notFound('State');
    return { cities };
  }

  @Get('search')
  @Header('cache-control', CACHE)
  @Doc({ summary: 'Find cities by name, with their state and country (fills State and Country when a city is picked first)' })
  search(@Query(new ZodPipe(searchQuery)) q: z.infer<typeof searchQuery>) {
    return { places: searchPlaces(q.q, q.country ?? null, q.limit) };
  }
}
