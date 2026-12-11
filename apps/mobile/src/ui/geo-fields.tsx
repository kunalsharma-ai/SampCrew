import Ionicons from '@expo/vector-icons/Ionicons';
import {
  checkPostalCode, COUNTRY_ALIASES, geoKey, INDIA_STATE_ALIASES, postalLabel, postalPlaceholder, stateFromIndiaPin, stateLabelFor,
  type GeoCountry, type GeoPlace, type GeoState,
} from '@crew/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, View } from 'react-native';
import type { Api } from '../lib/api';
import { Button, Field, Row, Text, useTheme } from './index';
import { ScaledTextInput as TextInput } from './scaled';

/**
 * Country > State > City > PIN / postal code on the phone, picked from the same predefined list as the web
 * (10 December 2026, Kunal): each list narrowed by the one above it, a city picked first fills its state and country,
 * an Indian PIN code fills the state, and the postal code is checked against the country (in India, the state).
 */

const cache = new Map<string, Promise<unknown>>();
function load<T>(api: Api, path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined;
  if (!p) {
    p = api.publicRequest<T>('GET', `/geo${path}`);
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}

function matchCountry(list: GeoCountry[], v: string): GeoCountry | null {
  const k = geoKey(v);
  if (!k) return null;
  return list.find((c) => c.code === v.trim().toUpperCase() || geoKey(c.name) === k) ?? list.find((c) => c.code === COUNTRY_ALIASES[k]) ?? null;
}
function matchState(list: GeoState[], v: string, cc: string | null): GeoState | null {
  const k = geoKey(v);
  if (!k) return null;
  return list.find((s) => geoKey(s.name) === k) ?? list.find((s) => s.code === v.trim().toUpperCase()) ?? (cc === 'IN' ? list.find((s) => s.code === INDIA_STATE_ALIASES[k]) : undefined) ?? null;
}

interface Option { value: string; label: string; detail?: string }

/** A field that opens a searchable list; only listed choices can be picked. */
export function PickerField({ label, value, placeholder, options, onPick, onQuery, disabled, error, hint, loading, footer, testID, required }: {
  label: string; value: string; placeholder: string; options: Option[]; onPick: (o: Option) => void; onQuery?: (q: string) => void;
  disabled?: boolean; error?: string; hint?: string; loading?: boolean; footer?: { label: string; onPress: () => void }; testID?: string; required?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    if (onQuery || !q.trim()) return options.slice(0, 300);
    const k = geoKey(q);
    return [...options.filter((o) => geoKey(o.label).startsWith(k)), ...options.filter((o) => !geoKey(o.label).startsWith(k) && geoKey(o.label).includes(k))].slice(0, 300);
  }, [options, q, onQuery]);
  return (
    <View style={{ gap: 4 }}>
      <Text size={13} weight="600">{required ? `${label} *` : label}</Text>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${value || placeholder}`} disabled={disabled} testID={testID}
        onPress={() => { setQ(''); setOpen(true); }}
        style={{ borderWidth: 1, borderColor: error ? t.danger : t.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: t.card, opacity: disabled ? 0.5 : 1, flexDirection: 'row', alignItems: 'center' }}
      >
        <Text style={{ flex: 1, color: value ? t.fg : t.muted }} numberOfLines={1}>{value || placeholder}</Text>
        <Ionicons name="chevron-down" size={18} color={t.muted} />
      </Pressable>
      {error ? <Text size={13} style={{ color: t.danger }}>{error}</Text> : hint ? <Text size={13} muted>{hint}</Text> : null}
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: 48, paddingHorizontal: 16, gap: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text size={18} weight="700">{label}</Text>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} testID={testID ? `${testID}-close` : undefined}>
              <Ionicons name="close" size={26} color={t.fg} />
            </Pressable>
          </Row>
          <TextInput
            autoFocus value={q} placeholder={onQuery ? 'Type at least 2 letters' : 'Search'} placeholderTextColor={t.muted} testID={testID ? `${testID}-search` : undefined}
            onChangeText={(x) => { setQ(x); onQuery?.(x); }}
            style={{ borderWidth: 1, borderColor: t.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: t.fg, backgroundColor: t.card }}
          />
          {loading && <Text muted>Loading…</Text>}
          <FlatList
            data={shown} keyboardShouldPersistTaps="handled" keyExtractor={(o) => `${o.value}|${o.detail ?? ''}`}
            ListEmptyComponent={!loading ? <Text muted>{onQuery && q.trim().length < 2 ? 'Type at least 2 letters' : 'Nothing matches'}</Text> : null}
            ListFooterComponent={footer ? <View style={{ paddingVertical: 12 }}><Button kind="secondary" title={footer.label} onPress={() => { setOpen(false); footer.onPress(); }} testID={testID ? `${testID}-other` : undefined} /></View> : null}
            renderItem={({ item }) => (
              <Pressable onPress={() => { setOpen(false); onPick(item); }} accessibilityRole="button" testID={testID ? `${testID}-option-${item.label}` : undefined}
                style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.border }}>
                <Text weight={item.value === value || item.label === value ? '700' : undefined}>{item.label}</Text>
                {item.detail ? <Text size={13} muted>{item.detail}</Text> : null}
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </View>
  );
}

export interface MobileGeoValue { country: string; state: string; city: string; postalCode: string }

/** The four address fields; the country is kept by name (as on the profile). Reports problems so Send can wait. */
export function GeoAddressFields({ api, value, onChange, errors = {}, onProblems, testID = 'geo' }: {
  api: Api; value: MobileGeoValue; onChange: (v: MobileGeoValue) => void; errors?: Partial<Record<keyof MobileGeoValue, string>>;
  onProblems?: (n: number) => void; testID?: string;
}) {
  const [countries, setCountries] = useState<GeoCountry[]>([]);
  const [states, setStates] = useState<GeoState[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [places, setPlaces] = useState<GeoPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [other, setOther] = useState(false);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => { load<{ countries: GeoCountry[] }>(api, '/countries').then((r) => setCountries(r.countries)).catch(() => setCountries([])); }, [api]);
  const country = useMemo(() => matchCountry(countries, value.country), [countries, value.country]);
  const cc = country?.code ?? null;
  useEffect(() => {
    if (!cc) { setStates([]); return; }
    load<{ states: GeoState[] }>(api, `/countries/${cc}/states`).then((r) => setStates(r.states)).catch(() => setStates([]));
  }, [api, cc]);
  const state = useMemo(() => matchState(states, value.state, cc), [states, value.state, cc]);
  const sc = state?.code ?? null;
  useEffect(() => {
    if (!cc || !sc) { setCities([]); return; }
    load<{ cities: string[] }>(api, `/countries/${cc}/states/${sc}/cities`).then((r) => setCities(r.cities)).catch(() => setCities([]));
  }, [api, cc, sc]);
  useEffect(() => {
    if (sc && value.city && cities.length && !cities.some((c) => geoKey(c) === geoKey(value.city))) setOther(true);
  }, [sc, cities, value.city]);

  const postal = checkPostalCode(cc, value.postalCode, sc, state?.name);
  const problems = (postal.ok ? 0 : 1) + (value.country && countries.length && !country ? 1 : 0) + (value.state && states.length && !state ? 1 : 0);
  useEffect(() => { onProblems?.(problems); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [problems]);

  const set = (patch: Partial<MobileGeoValue>) => onChange({ ...latest.current, ...patch });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const search = (q: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) { setPlaces([]); return; }
    timer.current = setTimeout(() => {
      setLoading(true);
      load<{ places: GeoPlace[] }>(api, `/search?q=${encodeURIComponent(q.trim())}${cc ? `&country=${cc}` : ''}`).then((r) => setPlaces(r.places)).catch(() => setPlaces([])).finally(() => setLoading(false));
    }, 250);
  };

  return (
    <>
      <PickerField label="Country" testID={`${testID}-country`} value={country?.name ?? value.country} placeholder="Choose a country"
        error={errors.country ?? (value.country && countries.length && !country ? 'Choose a country from the list' : undefined)}
        options={countries.map((c) => ({ value: c.name, label: c.name, detail: c.code }))} loading={!countries.length}
        onPick={(o) => { if (o.value !== country?.name) { setOther(false); set({ country: o.value, state: '', city: '', postalCode: '' }); } }} />
      <PickerField label={stateLabelFor(cc)} testID={`${testID}-state`} value={state?.name ?? value.state} placeholder={cc ? 'Choose' : 'Choose the country first'} disabled={!cc}
        error={errors.state ?? (value.state && states.length && !state ? 'Choose a state from the list' : undefined)}
        options={states.map((s) => ({ value: s.name, label: s.name }))}
        onPick={(o) => { if (o.value !== value.state) { setOther(false); set({ state: o.value, city: '' }); } }} />
      {other ? (
        <>
          <Field label="City, town or village" testID={`${testID}-city-typed`} value={value.city} onChangeText={(x) => set({ city: x })} maxLength={80} error={errors.city} />
          <Pressable onPress={() => { setOther(false); set({ city: '' }); }} accessibilityRole="button"><Text size={13} style={{ textDecorationLine: 'underline' }}>Choose the city from the list</Text></Pressable>
        </>
      ) : (
        <PickerField label="City" testID={`${testID}-city`} value={value.city} placeholder={sc ? 'Choose a city' : 'Search for your city'} error={errors.city}
          options={sc ? cities.map((c) => ({ value: c, label: c })) : places.map((p) => ({ value: `${p.city}|${p.stateCode}|${p.countryCode}`, label: p.city, detail: `${p.state}, ${p.country}` }))}
          onQuery={sc ? undefined : search} loading={loading}
          footer={sc ? { label: 'My city or village is not in the list', onPress: () => { setOther(true); set({ city: '' }); } } : undefined}
          onPick={(o) => {
            if (sc) { set({ city: o.value }); return; }
            const [city, stateCode, countryCode] = o.value.split('|');
            const p = places.find((x) => x.city === city && x.stateCode === stateCode && x.countryCode === countryCode);
            if (p) set({ city: p.city, state: p.state, country: p.country });
          }} />
      )}
      <Field label={postalLabel(cc)} testID={`${testID}-postal`} value={value.postalCode} placeholder={postalPlaceholder(cc)} maxLength={12}
        keyboardType={cc === 'IN' ? 'number-pad' : 'default'} error={errors.postalCode ?? (postal.ok ? undefined : postal.message)}
        onChangeText={(x) => {
          const fromPin = cc === 'IN' && !latest.current.state ? stateFromIndiaPin(x) : null;
          const s = fromPin ? states.find((st) => st.code === fromPin) : null;
          set({ postalCode: x, ...(s ? { state: s.name } : {}) });
        }} />
    </>
  );
}
