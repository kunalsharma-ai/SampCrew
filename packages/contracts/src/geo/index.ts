import { indiaPinStates } from './india-pin';
import { NO_POSTAL_CODE, POSTAL_CODE_EXAMPLES, POSTAL_CODE_PATTERNS } from './postal-codes';

export { indiaPinStates } from './india-pin';
export { NO_POSTAL_CODE, POSTAL_CODE_EXAMPLES, POSTAL_CODE_PATTERNS } from './postal-codes';

/**
 * Countries, states and cities (10 December 2026, Kunal): every address form picks Country, State and City from one
 * predefined list instead of free text, each list narrowed by the one above it, and picking a city or state fills in
 * the ones above it. The list itself (about 250 countries, 5,300 states and 150,000 cities) stays on the server
 * (packages/geo) and is read through GET /geo/...; this file holds what every client needs without it: the postal
 * code rules per country and, for India, which PIN codes belong to which state.
 */

export interface GeoCountry { code: string; name: string; phoneCode: string }
export interface GeoState { code: string; name: string }
/** One city as returned by a search, with the state and country it is in. */
export interface GeoPlace { city: string; stateCode: string; state: string; countryCode: string; country: string }

/** The address parts that the shared Country > State > City fields edit. */
export interface GeoAddress { country: string; state: string; city: string; postalCode: string }

/** For a city that is not in the list (a village or a new town): the form lets the person type it. */
export const OTHER_CITY = '__other__';

/** Lower-case, accents removed, "&" read as "and", punctuation dropped: the key two names are compared by. */
export function geoKey(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Other names people write for a country, read when matching typed or imported values (keys as geoKey gives them). */
export const COUNTRY_ALIASES: Record<string, string> = {
  bharat: 'IN', hindustan: 'IN', 'republic of india': 'IN',
  usa: 'US', us: 'US', 'u s a': 'US', 'u s': 'US', america: 'US', 'united states of america': 'US',
  uk: 'GB', 'u k': 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
  uae: 'AE', 'u a e': 'AE', emirates: 'AE', ksa: 'SA', 'kingdom of saudi arabia': 'SA', 'saudi': 'SA',
  'south korea': 'KR', korea: 'KR', 'north korea': 'KP', russia: 'RU', 'russian federation': 'RU', vietnam: 'VN', 'viet nam': 'VN',
  holland: 'NL', 'the netherlands': 'NL', 'czech republic': 'CZ', czechia: 'CZ', 'ivory coast': 'CI', burma: 'MM', myanmar: 'MM',
  'hong kong sar': 'HK', macau: 'MO', 'taiwan roc': 'TW', turkey: 'TR', turkiye: 'TR', iran: 'IR', syria: 'SY', laos: 'LA',
  'sri lanka': 'LK', ceylon: 'LK', 'east timor': 'TL', 'cape verde': 'CV', swaziland: 'SZ', eswatini: 'SZ', 'vatican city': 'VA',
};

/** Other names (and the old ones) for India's states and union territories, keyed as geoKey gives them. */
export const INDIA_STATE_ALIASES: Record<string, string> = {
  orissa: 'OR', pondicherry: 'PY', uttaranchal: 'UK', chattisgarh: 'CT', chhatisgarh: 'CT', telengana: 'TG',
  'j and k': 'JK', jk: 'JK', 'jammu kashmir': 'JK', 'jammu and kashmir': 'JK', 'nct of delhi': 'DL', 'national capital territory of delhi': 'DL',
  'new delhi': 'DL', 'delhi ncr': 'DL', 'andaman and nicobar': 'AN', 'andaman nicobar': 'AN', 'andaman and nicobar islands': 'AN',
  'dadra and nagar haveli': 'DH', 'daman and diu': 'DH', 'dnh and dd': 'DH', 'dadra nagar haveli': 'DH', tamilnadu: 'TN',
  'west bangal': 'WB', 'u p': 'UP', 'm p': 'MP', 'a p': 'AP', 'h p': 'HP', bengal: 'WB',
};

/** Indian GST state codes (two digits, used on invoices) and the ISO codes of the same states. */
export const GST_TO_ISO: Record<string, string> = {
  '01': 'JK', '02': 'HP', '03': 'PB', '04': 'CH', '05': 'UK', '06': 'HR', '07': 'DL', '08': 'RJ', '09': 'UP', '10': 'BR', '11': 'SK',
  '12': 'AR', '13': 'NL', '14': 'MN', '15': 'MZ', '16': 'TR', '17': 'ML', '18': 'AS', '19': 'WB', '20': 'JH', '21': 'OR', '22': 'CT',
  '23': 'MP', '24': 'GJ', '25': 'DH', '26': 'DH', '27': 'MH', '29': 'KA', '30': 'GA', '31': 'LD', '32': 'KL', '33': 'TN', '34': 'PY',
  '35': 'AN', '36': 'TG', '37': 'AP', '38': 'LA',
};

/** Other spellings of Indian cities, keyed as geoKey gives them, and the name the list uses. */
export const CITY_ALIASES: Record<string, string> = {
  bombay: 'Mumbai', bangalore: 'Bengaluru', gurgaon: 'Gurugram', calcutta: 'Kolkata', madras: 'Chennai', poona: 'Pune',
  trivandrum: 'Thiruvananthapuram', cochin: 'Kochi', baroda: 'Vadodara', mysore: 'Mysuru', mangalore: 'Mangaluru',
  pondicherry: 'Puducherry', benares: 'Varanasi', banaras: 'Varanasi', allahabad: 'Prayagraj', vizag: 'Visakhapatnam',
  'new bombay': 'Navi Mumbai', belgaum: 'Belagavi', hubli: 'Hubballi', gulbarga: 'Kalaburagi', simla: 'Shimla', cawnpore: 'Kanpur',
};

export type PostalCheck = { ok: true; value: string } | { ok: false; message: string };

/** Tidies a postal code the way it is stored: trimmed, upper case, single spaces (India: digits only). */
export function normalisePostalCode(countryCode: string | null | undefined, value: string | null | undefined): string {
  const v = String(value ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  return countryCode === 'IN' ? v.replace(/[\s-]/g, '') : v;
}

/**
 * Checks a postal code against the country's format and, in India, the PIN code against the state: the first three
 * digits of every PIN code belong to one state or union territory (a few to two). An empty value is accepted here;
 * whether the field is required is up to the form (Form management).
 */
export function checkPostalCode(countryCode: string | null | undefined, value: string | null | undefined, stateCode?: string | null, stateName?: string | null): PostalCheck {
  const cc = String(countryCode ?? '').toUpperCase();
  const v = normalisePostalCode(cc, value);
  if (!v) return { ok: true, value: '' };
  const example = POSTAL_CODE_EXAMPLES[cc];
  const pattern = POSTAL_CODE_PATTERNS[cc];
  if (pattern) {
    if (!pattern.test(v)) {
      if (cc === 'IN') return { ok: false, message: 'A PIN code has 6 digits and does not start with 0, such as 110001' };
      return { ok: false, message: `This is not a postal code used there${example ? `. For example ${example}` : ''}` };
    }
  } else if (!/^[A-Z0-9][A-Z0-9 -]{1,9}$/.test(v)) {
    return { ok: false, message: NO_POSTAL_CODE.has(cc) ? 'This country does not use postal codes: leave it empty or use up to 10 letters and digits' : 'Use 2 to 10 letters, digits, spaces or hyphens' };
  }
  if (cc === 'IN' && stateCode) {
    const states = indiaPinStates(v);
    if (states && !states.includes(stateCode)) {
      return { ok: false, message: `PIN code ${v} is not in ${stateName || 'the chosen state'}. PIN codes starting ${v.slice(0, 3)} are in ${states.map(indiaStateName).join(' or ')}` };
    }
  }
  return { ok: true, value: v };
}

/** The Indian state a PIN code belongs to, when only one state uses its first three digits (fills State from PIN). */
export function stateFromIndiaPin(value: string | null | undefined): string | null {
  const v = normalisePostalCode('IN', value);
  if (!/^[1-9]\d{5}$/.test(v)) return null;
  const s = indiaPinStates(v);
  return s && s.length === 1 ? s[0]! : null;
}

/** Placeholder for the postal code field. */
export function postalPlaceholder(countryCode: string | null | undefined): string {
  const cc = String(countryCode ?? '').toUpperCase();
  return POSTAL_CODE_EXAMPLES[cc] ?? (NO_POSTAL_CODE.has(cc) ? 'Not used in this country' : '');
}

/** The postal code field's label in the country's own term. */
export function postalLabel(countryCode: string | null | undefined): string {
  const cc = String(countryCode ?? '').toUpperCase();
  if (cc === 'IN') return 'PIN code';
  if (cc === 'US' || cc === 'PH') return 'ZIP code';
  if (cc === 'GB' || cc === 'AU' || cc === 'NZ' || cc === 'IE') return 'Postcode';
  return 'Postal code';
}

/** What the state field is called in the country. */
export function stateLabelFor(countryCode: string | null | undefined): string {
  const cc = String(countryCode ?? '').toUpperCase();
  if (cc === 'IN') return 'State / union territory';
  if (cc === 'CA' || cc === 'CN' || cc === 'ZA' || cc === 'PK' || cc === 'PH') return 'Province';
  if (cc === 'GB' || cc === 'IE') return 'County / area';
  if (cc === 'AE') return 'Emirate';
  return 'State / region';
}

const INDIA_NAMES: Record<string, string> = {
  AN: 'Andaman and Nicobar Islands', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CH: 'Chandigarh', CT: 'Chhattisgarh',
  DH: 'Dadra and Nagar Haveli and Daman and Diu', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat', HR: 'Haryana', HP: 'Himachal Pradesh', JK: 'Jammu and Kashmir',
  JH: 'Jharkhand', KA: 'Karnataka', KL: 'Kerala', LA: 'Ladakh', LD: 'Lakshadweep', MP: 'Madhya Pradesh', MH: 'Maharashtra', MN: 'Manipur',
  ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland', OR: 'Odisha', PY: 'Puducherry', PB: 'Punjab', RJ: 'Rajasthan', SK: 'Sikkim', TN: 'Tamil Nadu',
  TG: 'Telangana', TR: 'Tripura', UP: 'Uttar Pradesh', UK: 'Uttarakhand', WB: 'West Bengal',
};
/** The name of an Indian state or union territory from its ISO code (without "IN-"). */
export function indiaStateName(code: string): string {
  return INDIA_NAMES[code] ?? code;
}
