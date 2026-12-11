'use client';
import {
  checkPostalCode, COUNTRY_ALIASES, geoKey, GST_TO_ISO, INDIA_STATE_ALIASES, indiaStateName, normalisePostalCode, OTHER_CITY, postalLabel, postalPlaceholder,
  stateFromIndiaPin, stateLabelFor, type GeoCountry, type GeoPlace, type GeoState,
} from '@crew/contracts';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Field, Input } from './form';
import type { HelpProp } from './help';
import { SearchSelect, type SearchOption } from './search-select';

/**
 * Country > State > City > PIN / postal code, picked from the predefined list (10 December 2026, Kunal), for every
 * address form on the web and in the Console. Each list is narrowed by the one above it, and it works the other way
 * too: picking a city fills its state and country, and an Indian PIN code fills the state. The postal code is checked
 * against the country (and in India against the state) as it is typed; the API checks the same on save.
 *
 * The lists come from the API (GET /api/v1/geo/...) through the app's own /geo route and are kept for the session.
 */

let base = '/geo';
/** Where the lists are fetched from: '/geo' (the web and Console proxy route) unless an app says otherwise. */
export function setGeoBaseUrl(url: string) { base = url.replace(/\/$/, ''); }

const cache = new Map<string, Promise<unknown>>();
function load<T>(path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined;
  if (!p) {
    p = fetch(`${base}${path}`, { headers: { accept: 'application/json' } }).then(async (r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
      return r.json() as Promise<T>;
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}
export const geoApi = {
  countries: () => load<{ countries: GeoCountry[] }>('/countries').then((r) => r.countries),
  states: (cc: string) => load<{ states: GeoState[] }>(`/countries/${encodeURIComponent(cc)}/states`).then((r) => r.states),
  cities: (cc: string, sc: string) => load<{ cities: string[] }>(`/countries/${encodeURIComponent(cc)}/states/${encodeURIComponent(sc)}/cities`).then((r) => r.cities),
  search: (q: string, cc?: string) => load<{ places: GeoPlace[] }>(`/search?q=${encodeURIComponent(q)}${cc ? `&country=${encodeURIComponent(cc)}` : ''}`).then((r) => r.places),
};

/** The country in a list from its code, name or other name ("India", "IN", "USA"). */
export function matchCountry(list: GeoCountry[], value: string | null | undefined): GeoCountry | null {
  const v = String(value ?? '').trim();
  if (!v) return null;
  const k = geoKey(v);
  return list.find((c) => c.code === v.toUpperCase() || geoKey(c.name) === k) ?? list.find((c) => c.code === COUNTRY_ALIASES[k]) ?? null;
}
/** A state in a country's list from its code or name (or, in India, an old name such as Orissa). */
export function matchState(list: GeoState[], value: string | null | undefined, countryCode?: string | null): GeoState | null {
  const v = String(value ?? '').trim();
  if (!v) return null;
  const k = geoKey(v);
  return list.find((s) => geoKey(s.name) === k) ?? list.find((s) => s.code === v.toUpperCase()) ?? (countryCode === 'IN' ? list.find((s) => s.code === INDIA_STATE_ALIASES[k]) : undefined) ?? null;
}

export type GeoPart = 'country' | 'state' | 'city' | 'postalCode';
export interface GeoFieldConfig {
  label?: string;
  required?: boolean;
  hint?: ReactNode;
  help?: HelpProp;
  style?: CSSProperties;
  className?: string;
  placeholder?: string;
  /** Form management key, so the field's rule (name, shown, required, order) applies. */
  fieldKey?: string;
}
export interface GeoValue { country: string; state: string; city: string; postalCode: string }

export interface GeoAddressFieldsProps {
  value: GeoValue;
  onChange: (next: GeoValue) => void;
  /** How the country is stored: its ISO code ("IN") or its name ("India"). States and cities are stored by name. */
  countryAs: 'code' | 'name';
  /** Which parts to show and how (false hides one). All four are shown by default. */
  fields?: Partial<Record<GeoPart, GeoFieldConfig | false>>;
  /** Errors from the server, under each part. */
  errors?: Partial<Record<GeoPart, string | undefined>>;
  /** Tells the form whether the postal code is valid, so it can stop a save before the server does. */
  onProblems?: (problems: Partial<Record<GeoPart, string>>) => void;
  /** Prefix for data-testid on each control (such as "profile-current"). */
  testId?: string;
  disabled?: boolean;
}

/** The four fields, as siblings, so the form's grid lays them out. */
export function GeoAddressFields({ value, onChange, countryAs, fields = {}, errors = {}, onProblems, testId = 'geo', disabled }: GeoAddressFieldsProps) {
  const [countries, setCountries] = useState<GeoCountry[]>([]);
  const [states, setStates] = useState<GeoState[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [places, setPlaces] = useState<GeoPlace[]>([]);
  const [loading, setLoading] = useState<GeoPart | null>(null);
  const [otherCity, setOtherCity] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => { geoApi.countries().then(setCountries).catch(() => setLoadError('The list of countries could not be loaded. Check your connection and open the form again.')); }, []);
  const country = useMemo(() => matchCountry(countries, value.country), [countries, value.country]);
  const cc = country?.code ?? null;
  useEffect(() => {
    if (!cc) { setStates([]); return; }
    let live = true;
    setLoading('state');
    geoApi.states(cc).then((s) => { if (live) setStates(s); }).catch(() => live && setStates([])).finally(() => live && setLoading(null));
    return () => { live = false; };
  }, [cc]);
  const state = useMemo(() => matchState(states, value.state, cc), [states, value.state, cc]);
  const sc = state?.code ?? null;
  useEffect(() => {
    if (!cc || !sc) { setCities([]); return; }
    let live = true;
    setLoading('city');
    geoApi.cities(cc, sc).then((c) => { if (live) setCities(c); }).catch(() => live && setCities([])).finally(() => live && setLoading(null));
    return () => { live = false; };
  }, [cc, sc]);
  // A saved city that is not in the state's list (a village, or typed before the list): show it as typed.
  useEffect(() => {
    if (sc && value.city && cities.length && !cities.some((c) => geoKey(c) === geoKey(value.city)) && value.city !== OTHER_CITY) setOtherCity(true);
  }, [sc, cities, value.city]);

  // Tidy stored spellings once the lists are in ("india" -> "India", "orissa" -> "Odisha").
  useEffect(() => {
    const v = latest.current;
    const patch: Partial<GeoValue> = {};
    if (country) { const want = countryAs === 'code' ? country.code : country.name; if (v.country !== want) patch.country = want; }
    if (state && v.state !== state.name) patch.state = state.name;
    if (sc && v.city && cities.length) { const hit = cities.find((c) => geoKey(c) === geoKey(v.city)); if (hit && hit !== v.city) patch.city = hit; }
    if (Object.keys(patch).length) onChange({ ...v, ...patch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, state, cities]);

  const postal = checkPostalCode(cc, value.postalCode, sc, state?.name);
  const problems: Partial<Record<GeoPart, string>> = {};
  if (!postal.ok) problems.postalCode = postal.message;
  if (value.country && countries.length && !country) problems.country = 'Choose a country from the list';
  if (value.state && states.length && !state) problems.state = 'Choose a state from the list';
  const problemKey = JSON.stringify(problems);
  useEffect(() => { onProblems?.(problems); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [problemKey]);

  const set = (patch: Partial<GeoValue>) => onChange({ ...latest.current, ...patch });
  const cfg = (p: GeoPart) => fields[p];
  const show = (p: GeoPart) => fields[p] !== false;

  const countryOptions: SearchOption[] = countries.map((c) => ({ value: countryAs === 'code' ? c.code : c.name, label: c.name, detail: c.code }));
  const stateOptions: SearchOption[] = states.map((s) => ({ value: s.name, label: s.name }));
  const searchMode = !sc;
  const cityOptions: SearchOption[] = searchMode
    ? places.map((p) => ({ value: `${p.city}|${p.stateCode}|${p.countryCode}`, label: p.city, detail: `${p.state}, ${p.country}` }))
    : cities.map((c) => ({ value: c, label: c }));

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchCities = (q: string) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (q.trim().length < 2) { setPlaces([]); return; }
    searchTimer.current = setTimeout(() => {
      setLoading('city');
      geoApi.search(q.trim(), cc ?? undefined).then(setPlaces).catch(() => setPlaces([])).finally(() => setLoading(null));
    }, 200);
  };

  const pickCountry = (v: string) => {
    const next = matchCountry(countries, v);
    if (next?.code === cc) return;
    setOtherCity(false);
    set({ country: v, state: '', city: '', postalCode: next && latest.current.postalCode && checkPostalCode(next.code, latest.current.postalCode).ok ? latest.current.postalCode : '' });
  };
  const pickState = (v: string) => {
    if (v === latest.current.state) return;
    setOtherCity(false);
    const keepPin = cc === 'IN' && latest.current.postalCode ? checkPostalCode('IN', latest.current.postalCode, matchState(states, v, cc)?.code).ok : true;
    set({ state: v, city: '', ...(keepPin ? {} : { postalCode: '' }) });
  };
  const pickCity = (v: string) => {
    if (!searchMode) { set({ city: v }); return; }
    // From a search: the city fills in its state and country.
    const [city, stateCode, countryCode] = v.split('|');
    const place = places.find((p) => p.city === city && p.stateCode === stateCode && p.countryCode === countryCode);
    if (!place) return;
    set({ city: place.city, state: place.state, country: countryAs === 'code' ? place.countryCode : place.country });
  };
  const onPostal = (raw: string) => {
    const next: Partial<GeoValue> = { postalCode: raw };
    // An Indian PIN code fills the state when the state is still empty.
    if (cc === 'IN' && !latest.current.state) {
      const fromPin = stateFromIndiaPin(raw);
      const s = fromPin ? states.find((x) => x.code === fromPin) : null;
      if (s) next.state = s.name;
    }
    set(next);
  };

  const label = (p: GeoPart, fallback: string) => (cfg(p) || undefined)?.label ?? fallback;
  const common = (p: GeoPart) => {
    const c = cfg(p) || undefined;
    return { required: c?.required, hint: c?.hint, help: c?.help, style: c?.style, className: c?.className, fieldKey: c?.fieldKey, error: errors[p] ?? (p === 'postalCode' || p === 'state' || p === 'country' ? problems[p] : undefined) };
  };
  const ph = (p: GeoPart, fallback: string) => (cfg(p) || undefined)?.placeholder ?? fallback;

  return (
    <>
      {loadError && <p className="text-xs text-danger" role="alert" style={{ gridColumn: '1 / -1' }}>{loadError}</p>}
      {show('country') && (
        <Field label={label('country', 'Country')} {...common('country')}>
          {(fp) => (
            <SearchSelect {...fp} testId={`${testId}-country`} value={value.country} valueLabel={value.country} options={countryOptions} disabled={disabled}
              loading={!countries.length && !loadError} placeholder={fp.placeholder ?? ph('country', 'Choose a country')} onChange={(v) => pickCountry(v)} clearable={!common('country').required} />
          )}
        </Field>
      )}
      {show('state') && (
        <Field label={label('state', stateLabelFor(cc))} {...common('state')}>
          {(fp) => (
            <SearchSelect {...fp} testId={`${testId}-state`} value={state?.name ?? value.state} valueLabel={value.state} options={stateOptions}
              disabled={disabled || !cc} loading={loading === 'state'} placeholder={fp.placeholder ?? (cc ? ph('state', `Choose a ${stateLabelFor(cc).split(' ')[0]!.toLowerCase()}`) : 'Choose the country first')}
              emptyText={cc && !states.length ? 'This country has no states in the list' : 'Nothing matches'} onChange={(v) => pickState(v)} clearable />
          )}
        </Field>
      )}
      {show('city') && (
        <Field label={label('city', 'City')} {...common('city')}
          hint={otherCity ? <span>Typed in, not from the list. <button type="button" className="text-accent hover:underline" onClick={() => { setOtherCity(false); set({ city: '' }); }}>Choose from the list</button></span> : common('city').hint}>
          {(fp) => otherCity ? (
            <Input {...fp} data-testid={`${testId}-city-other`} value={value.city === OTHER_CITY ? '' : value.city} maxLength={80} disabled={disabled} placeholder="Town or village" onChange={(e) => set({ city: e.target.value })} autoFocus={value.city === ''} />
          ) : (
            <SearchSelect {...fp} testId={`${testId}-city`} value={searchMode ? '' : value.city} valueLabel={value.city} options={cityOptions} disabled={disabled || (!cc && !searchMode)}
              loading={loading === 'city'} onQuery={searchMode ? searchCities : undefined}
              placeholder={fp.placeholder ?? (searchMode ? (value.city || 'Type a city to search') : ph('city', 'Choose a city'))}
              emptyText={searchMode ? 'No city by that name' : 'No city in the list matches'}
              footer={sc ? { label: 'My city or village is not in the list', onSelect: () => { setOtherCity(true); set({ city: '' }); } } : undefined}
              onChange={(v) => pickCity(v)} clearable={!searchMode} />
          )}
        </Field>
      )}
      {show('postalCode') && (
        <Field label={label('postalCode', postalLabel(cc))} {...common('postalCode')}>
          {(fp) => (
            <Input {...fp} data-testid={`${testId}-postal`} inputMode={cc === 'IN' ? 'numeric' : undefined} maxLength={12} disabled={disabled}
              placeholder={fp.placeholder ?? ph('postalCode', postalPlaceholder(cc))} value={value.postalCode}
              onChange={(e) => onPostal(e.target.value)} onBlur={() => { if (postal.ok && postal.value !== value.postalCode) set({ postalCode: normalisePostalCode(cc, value.postalCode) }); }} />
          )}
        </Field>
      )}
    </>
  );
}

/** Billing addresses keep the Indian state as its GST code ("27"); other countries have no state on invoices. */
export interface GstAddressValue { countryCode: string; stateCode: string; city: string; postalCode: string }

/**
 * GeoAddressFields for billing details (Plan & billing, Console > Billing): the state list only in India, stored as
 * the GST state code that decides CGST + SGST or IGST.
 */
export function GstAddressFields({ value, onChange, errors = {}, disabled, testId = 'billing-geo', required = true, onProblems }: {
  value: GstAddressValue; onChange: (next: GstAddressValue) => void; errors?: Partial<Record<keyof GstAddressValue, string | undefined>>;
  disabled?: boolean; testId?: string; required?: boolean; onProblems?: GeoAddressFieldsProps['onProblems'];
}) {
  const india = value.countryCode.toUpperCase() === 'IN';
  const iso = india && value.stateCode ? GST_TO_ISO[value.stateCode] : undefined;
  const geo: GeoValue = { country: value.countryCode, state: iso ? indiaStateName(iso) : '', city: value.city, postalCode: value.postalCode };
  return (
    <GeoAddressFields countryAs="code" testId={testId} disabled={disabled} value={geo} onProblems={onProblems}
      errors={{ country: errors.countryCode, state: errors.stateCode, city: errors.city, postalCode: errors.postalCode }}
      fields={{ country: { required }, state: india ? { required } : false, city: { required }, postalCode: { required } }}
      onChange={(g) => {
        const cc = g.country.toUpperCase();
        const code = cc === 'IN' && g.state ? gstCodeOf(g.state) : '';
        onChange({ countryCode: cc, stateCode: code, city: g.city, postalCode: g.postalCode });
      }} />
  );
}

/** The GST state code for an Indian state's name. */
function gstCodeOf(stateName: string): string {
  const k = geoKey(stateName);
  const iso = Object.values(GST_TO_ISO).find((c) => geoKey(indiaStateName(c)) === k);
  if (!iso) return '';
  // Dadra and Nagar Haveli and Daman and Diu: 26 since the 2020 merger (25 was Daman and Diu).
  return Object.entries(GST_TO_ISO).filter(([, c]) => c === iso).map(([g]) => g).sort().pop() ?? '';
}

/**
 * One country from the full list, for forms that need only the country (Console workspaces). With `name` it also
 * writes a hidden input so plain forms (FormData) send the ISO code.
 */
export function CountryPicker({ name, defaultValue = '', value, onChange, testId = 'country-picker', disabled, ...fp }: {
  name?: string; defaultValue?: string; value?: string; onChange?: (code: string) => void; testId?: string; disabled?: boolean;
  id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; required?: boolean; placeholder?: string;
}) {
  const [own, setOwn] = useState(defaultValue.toUpperCase());
  const [countries, setCountries] = useState<GeoCountry[]>([]);
  useEffect(() => { geoApi.countries().then(setCountries).catch(() => setCountries([])); }, []);
  const v = (value ?? own).toUpperCase();
  return (
    <>
      {name && <input type="hidden" name={name} value={v} />}
      <SearchSelect {...fp} testId={testId} value={v} valueLabel={v} disabled={disabled} loading={!countries.length}
        options={countries.map((c) => ({ value: c.code, label: c.name, detail: c.code }))} placeholder={fp.placeholder ?? 'Choose a country'}
        onChange={(code) => { setOwn(code); onChange?.(code); }} />
    </>
  );
}
