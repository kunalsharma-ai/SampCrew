import { loadWorld } from '@crew/geo';
import { Errors } from '../../platform/http/errors';
import {
  checkPostalCode, CITY_ALIASES, COUNTRY_ALIASES, geoKey, GST_TO_ISO, INDIA_STATE_ALIASES, stateFromIndiaPin,
  type GeoCountry, type GeoPlace, type GeoState,
} from '@crew/contracts';

/**
 * The predefined list of countries, states and cities that every address form picks from (10 December 2026, Kunal),
 * read from packages/geo once and indexed for lookups. Pure functions: the controller serves the lists, the services
 * that save addresses call checkAddress, and imports call matchAddress to tidy what a spreadsheet says.
 */

interface CountryIndex {
  country: GeoCountry;
  states: GeoState[];
  stateByCode: Map<string, GeoState>;
  stateByKey: Map<string, GeoState>;
  /** State code -> sorted city names. */
  cities: Record<string, string[]>;
  /** geoKey(city) -> the state codes that have a city of that name (some names are in two states). */
  cityStates: Map<string, { name: string; states: string[] }>;
}

let index: { countries: GeoCountry[]; byCode: Map<string, CountryIndex>; byKey: Map<string, string> } | null = null;

function build() {
  if (index) return index;
  const world = loadWorld();
  const byCode = new Map<string, CountryIndex>();
  const byKey = new Map<string, string>();
  const countries: GeoCountry[] = world.countries.map(([code, name, phoneCode]) => ({ code, name, phoneCode }));
  for (const c of countries) {
    const states = (world.states[c.code] ?? []).map(([code, name]) => ({ code, name }));
    const cities = world.cities[c.code] ?? {};
    const cityStates = new Map<string, { name: string; states: string[] }>();
    for (const [sc, names] of Object.entries(cities)) {
      for (const n of names) {
        const k = geoKey(n);
        const e = cityStates.get(k);
        if (e) e.states.push(sc);
        else cityStates.set(k, { name: n, states: [sc] });
      }
    }
    const stateByKey = new Map<string, GeoState>();
    for (const s of states) {
      stateByKey.set(geoKey(s.name), s);
      // "Maharashtra State", "Nairobi County": also known without the word for what it is.
      const bare = geoKey(s.name).replace(/\b(state|province|region|county|governorate|prefecture|district|emirate|territory|union territory)\b/g, '').trim();
      if (bare && !stateByKey.has(bare)) stateByKey.set(bare, s);
    }
    byCode.set(c.code, { country: c, states, stateByCode: new Map(states.map((s) => [s.code, s])), stateByKey, cities, cityStates });
    byKey.set(geoKey(c.name), c.code);
    byKey.set(geoKey(c.code), c.code);
  }
  for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) if (byCode.has(code) && !byKey.has(alias)) byKey.set(alias, code);
  index = { countries, byCode, byKey };
  return index;
}

export function geoCountries(): GeoCountry[] {
  return build().countries;
}

export function geoCountry(code: string | null | undefined): GeoCountry | null {
  return build().byCode.get(String(code ?? '').toUpperCase())?.country ?? null;
}

export function geoStates(countryCode: string): GeoState[] | null {
  return build().byCode.get(countryCode.toUpperCase())?.states ?? null;
}

export function geoCities(countryCode: string, stateCode: string): string[] | null {
  const c = build().byCode.get(countryCode.toUpperCase());
  if (!c || !c.stateByCode.has(stateCode.toUpperCase())) return null;
  return c.cities[stateCode.toUpperCase()] ?? [];
}

/** The country code for a code, name or common other name ("India", "IN", "Bharat", "USA", "UAE"), or null. */
export function findCountry(value: string | null | undefined): string | null {
  const v = String(value ?? '').trim();
  if (!v) return null;
  return build().byKey.get(geoKey(v)) ?? null;
}

/** A state of the country from its code, name or another name ("MH", "Maharashtra", "Orissa", GST code "27"). */
export function findState(countryCode: string, value: string | null | undefined): GeoState | null {
  const c = build().byCode.get(countryCode.toUpperCase());
  const v = String(value ?? '').trim();
  if (!c || !v) return null;
  const byCode = c.stateByCode.get(v.toUpperCase().replace(new RegExp(`^${c.country.code}-`), ''));
  if (byCode) return byCode;
  const k = geoKey(v);
  const byName = c.stateByKey.get(k);
  if (byName) return byName;
  if (c.country.code === 'IN') {
    const code = INDIA_STATE_ALIASES[k] ?? (/^\d{1,2}$/.test(v) ? GST_TO_ISO[v.padStart(2, '0')] : undefined);
    if (code) return c.stateByCode.get(code) ?? null;
  }
  return null;
}

/** A city of the country as the list spells it, with the states that have a city of that name. */
export function findCity(countryCode: string, value: string | null | undefined): { name: string; states: string[] } | null {
  const c = build().byCode.get(countryCode.toUpperCase());
  const v = String(value ?? '').trim();
  if (!c || !v) return null;
  const k = geoKey(v);
  const hit = c.cityStates.get(k);
  if (hit) return hit;
  const alias = CITY_ALIASES[k];
  return alias ? c.cityStates.get(geoKey(alias)) ?? null : null;
}

/**
 * Cities whose name starts with (or, after those, contains) the search, in one country or all of them, for the
 * city field's search when no state is chosen yet: picking one fills in its state and country.
 */
export function searchPlaces(q: string, countryCode?: string | null, limit = 30): GeoPlace[] {
  const k = geoKey(q);
  if (k.length < 2) return [];
  const { byCode, countries } = build();
  const pool = countryCode ? [byCode.get(countryCode.toUpperCase())].filter((x): x is CountryIndex => Boolean(x)) : countries.map((c) => byCode.get(c.code)!);
  // India first when searching every country: most SampCrew addresses are there.
  if (!countryCode) pool.sort((a, b) => Number(b.country.code === 'IN') - Number(a.country.code === 'IN'));
  const starts: GeoPlace[] = [];
  const contains: GeoPlace[] = [];
  const alias = CITY_ALIASES[k] ? geoKey(CITY_ALIASES[k]) : null;
  for (const c of pool) {
    for (const [ck, e] of c.cityStates) {
      const kind = ck === alias || ck.startsWith(k) ? starts : ck.includes(k) ? contains : null;
      if (!kind) continue;
      for (const sc of e.states) {
        kind.push({ city: e.name, stateCode: sc, state: c.stateByCode.get(sc)?.name ?? sc, countryCode: c.country.code, country: c.country.name });
      }
    }
    if (starts.length >= limit * 4) break;
  }
  const byLen = (a: GeoPlace, b: GeoPlace) => a.city.length - b.city.length || a.city.localeCompare(b.city);
  return [...starts.sort(byLen), ...contains.sort(byLen)].slice(0, limit);
}

/**
 * The country of a city (or state) given without one: India when India has it (most SampCrew addresses), otherwise
 * the only country that has it. Null when no country or several do.
 */
function countryOfPlace(city: string, state: string): string | null {
  const { countries } = build();
  const hits = new Set<string>();
  for (const c of countries) {
    if (city ? findCity(c.code, city) : findState(c.code, state)) hits.add(c.code);
    if (hits.has('IN')) return 'IN';
  }
  return hits.size === 1 ? [...hits][0]! : null;
}

export type CountryAs = 'code' | 'name';
export interface AddressInput { country?: string | null; state?: string | null; city?: string | null; postalCode?: string | null }
export interface AddressIssue { field: 'country' | 'state' | 'city' | 'postalCode'; message: string }
export interface AddressResult {
  /** The address as it is stored: names as the list spells them, country as a code or name (countryAs). */
  value: { country: string; state: string; city: string; postalCode: string };
  countryCode: string | null;
  stateCode: string | null;
  issues: AddressIssue[];
  /** Changes made to what was given ("Bombay" -> "Mumbai", state filled from the city), for import warnings. */
  changes: string[];
}

/**
 * Checks an address against the list and tidies it: the country must be in the list, the state must be one of the
 * country's, the city must be in that state (a city that is not in the list is kept, see cityRequiredInList), and the
 * postal code must fit the country (in India, the state too). Fills what can be worked out: a city's state when only
 * one state has a city of that name, an Indian state from its PIN code, the country of a known state.
 */
export function matchAddress(input: AddressInput, opts: { countryAs: CountryAs; defaultCountry?: string | null; cityRequiredInList?: boolean; stateOptional?: boolean }): AddressResult {
  const issues: AddressIssue[] = [];
  const changes: string[] = [];
  const raw = { country: String(input.country ?? '').trim(), state: String(input.state ?? '').trim(), city: String(input.city ?? '').trim(), postalCode: String(input.postalCode ?? '').trim() };
  const anything = raw.state || raw.city || raw.postalCode;
  let cc = raw.country ? findCountry(raw.country) : null;
  if (raw.country && !cc) issues.push({ field: 'country', message: `"${raw.country}" is not a country in the list` });
  if (!raw.country && anything && opts.defaultCountry) {
    cc = findCountry(opts.defaultCountry);
    if (cc) changes.push(`Country set to ${geoCountry(cc)!.name}`);
  }
  if (!raw.country && !cc && (raw.city || raw.state)) {
    cc = countryOfPlace(raw.city, raw.state);
    if (cc) changes.push(`Country set to ${geoCountry(cc)!.name} from the ${raw.city ? 'city' : 'state'}`);
  }
  const out = { country: raw.country, state: raw.state, city: raw.city, postalCode: raw.postalCode };
  let stateCode: string | null = null;
  if (cc) {
    const country = geoCountry(cc)!;
    out.country = opts.countryAs === 'code' ? cc : country.name;
    if (raw.country && out.country !== raw.country && opts.countryAs === 'name') changes.push(`Country "${raw.country}" read as ${country.name}`);
    const hasStates = (geoStates(cc) ?? []).length > 0;
    if (raw.state) {
      const s = findState(cc, raw.state);
      if (!s) issues.push({ field: 'state', message: `"${raw.state}" is not a state of ${country.name}` });
      else {
        stateCode = s.code;
        if (s.name !== raw.state) changes.push(`State "${raw.state}" read as ${s.name}`);
        out.state = s.name;
      }
    }
    if (raw.city) {
      const city = findCity(cc, raw.city);
      if (city) {
        if (!stateCode && !raw.state && city.states.length === 1) {
          stateCode = city.states[0]!;
          out.state = geoStates(cc)!.find((x) => x.code === stateCode)!.name;
          changes.push(`State set to ${out.state} from the city`);
        }
        if (stateCode && !city.states.includes(stateCode)) {
          issues.push({ field: 'city', message: `${city.name} is not in ${out.state}` });
        } else {
          if (city.name !== raw.city) changes.push(`City "${raw.city}" read as ${city.name}`);
          out.city = city.name;
        }
      } else if (opts.cityRequiredInList) {
        issues.push({ field: 'city', message: `"${raw.city}" is not a city in the list for ${country.name}` });
      }
    }
    if (!stateCode && !raw.state && cc === 'IN' && raw.postalCode) {
      const fromPin = stateFromIndiaPin(raw.postalCode);
      if (fromPin) {
        stateCode = fromPin;
        out.state = geoStates('IN')!.find((x) => x.code === fromPin)!.name;
        changes.push(`State set to ${out.state} from the PIN code`);
      }
    }
    if (raw.postalCode) {
      const pc = checkPostalCode(cc, raw.postalCode, stateCode, out.state);
      if (!pc.ok) issues.push({ field: 'postalCode', message: pc.message });
      else out.postalCode = pc.value;
    }
    if (hasStates && !opts.stateOptional && raw.city && !stateCode && !issues.some((i) => i.field === 'state')) {
      issues.push({ field: 'state', message: `Choose the ${country.code === 'IN' ? 'state' : 'state or region'} of ${raw.city}` });
    }
  } else if (!raw.country && (raw.state || raw.postalCode)) {
    // A state or postal code means nothing without its country. A lone city that is in no country's list is kept.
    issues.push({ field: 'country', message: 'Choose the country first' });
  }
  return { value: out, countryCode: cc, stateCode, issues, changes };
}

/**
 * For services that save an address: checks it (matchAddress) and returns the tidied values, or throws a 422 whose
 * details name each field under `path` (such as "current" for the profile's current address), the shape forms show
 * under their fields.
 */
export function checkAddressOrThrow<T extends AddressInput>(input: T, path: string | null, opts: { countryAs: CountryAs; defaultCountry?: string | null }): T & AddressResult['value'] {
  const r = matchAddress(input, opts);
  if (r.issues.length) {
    throw Errors.validation(r.issues.map((i) => ({ path: path ? `${path}.${i.field}` : i.field, message: i.message })));
  }
  // Keep what was given when it was empty, so optional fields stay null where the schema has null.
  const keep = (k: keyof AddressResult['value']) => (input[k] == null && r.value[k] === '' ? input[k] : r.value[k]);
  return { ...input, country: keep('country'), state: keep('state'), city: keep('city'), postalCode: keep('postalCode') } as T & AddressResult['value'];
}

/**
 * The profile's Address section: the current and (when different) permanent address, each checked against the list
 * with the country stored by name ("India"), as profiles always have. An address with nothing but empty fields is
 * left alone.
 */
export function checkProfileAddress<T extends { current?: AddressInput | null; permanent?: AddressInput | null }>(data: T): T {
  const details: { path: string; message: string }[] = [];
  const fix = (a: AddressInput | null | undefined, path: string) => {
    if (!a || ![a.country, a.state, a.city, a.postalCode].some((x) => String(x ?? '').trim())) return a;
    const r = matchAddress(a, { countryAs: 'name' });
    details.push(...r.issues.map((i) => ({ path: `${path}.${i.field}`, message: i.message })));
    return { ...a, ...r.value };
  };
  const out = { ...data, current: fix(data.current, 'current'), permanent: fix(data.permanent, 'permanent') };
  if (details.length) throw Errors.validation(details);
  return out;
}

/**
 * Billing details (Plan & billing, Console > Billing): the state is an Indian GST state code ("27"), asked only in
 * India; elsewhere only the country, city and postal code are checked.
 */
export function checkBillingAddress<T extends { countryCode: string; stateCode?: string; city: string; postalCode: string }>(v: T, path?: string): T {
  const iso = v.countryCode === 'IN' && v.stateCode ? GST_TO_ISO[v.stateCode] ?? null : null;
  const r = matchAddress({ country: v.countryCode, state: iso, city: v.city, postalCode: v.postalCode }, { countryAs: 'code', stateOptional: true });
  const field = { country: 'countryCode', state: 'stateCode', city: 'city', postalCode: 'postalCode' } as const;
  if (r.issues.length) throw Errors.validation(r.issues.map((i) => ({ path: path ? `${path}.${field[i.field]}` : field[i.field], message: i.message })));
  return { ...v, city: r.value.city || v.city, postalCode: r.value.postalCode || v.postalCode };
}
