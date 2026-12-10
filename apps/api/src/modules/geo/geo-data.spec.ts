import { describe, expect, it } from 'vitest';
import { checkAddressOrThrow, findCity, findCountry, findState, geoCities, geoCountries, geoStates, matchAddress, searchPlaces } from './geo-data';

describe('geo lists', () => {
  it('has every country and every Indian state with its cities', () => {
    expect(geoCountries().length).toBeGreaterThanOrEqual(245);
    expect(geoStates('IN')).toHaveLength(36);
    expect(geoCities('IN', 'MH')).toContain('Mumbai');
    expect(geoCities('IN', 'XX')).toBeNull();
    expect(geoStates('ZZ')).toBeNull();
  });

  it('reads codes, names and other names', () => {
    expect(findCountry('India')).toBe('IN');
    expect(findCountry('in')).toBe('IN');
    expect(findCountry('Bharat')).toBe('IN');
    expect(findCountry('USA')).toBe('US');
    expect(findCountry('U.A.E.')).toBe('AE');
    expect(findCountry('Atlantis')).toBeNull();
    expect(findState('IN', 'orissa')?.name).toBe('Odisha');
    expect(findState('IN', 'MH')?.name).toBe('Maharashtra');
    expect(findState('IN', 'IN-KA')?.name).toBe('Karnataka');
    expect(findState('IN', '27')?.name).toBe('Maharashtra'); // GST code
    expect(findState('IN', 'Jammu & Kashmir')?.code).toBe('JK');
    expect(findCity('IN', 'bombay')?.name).toBe('Mumbai');
    expect(findCity('IN', 'Aurangabad')?.states.sort()).toEqual(['BR', 'MH']);
  });

  it('finds cities by name with their state and country, India first', () => {
    const r = searchPlaces('gurug');
    expect(r[0]).toMatchObject({ city: 'Gurugram', stateCode: 'HR', countryCode: 'IN', state: 'Haryana', country: 'India' });
    expect(searchPlaces('Bangalore')[0]?.city).toBe('Bengaluru');
    expect(searchPlaces('a')).toEqual([]);
    expect(searchPlaces('London', 'GB').every((p) => p.countryCode === 'GB')).toBe(true);
  });
});

describe('matchAddress', () => {
  it('accepts a correct address and tidies spelling', () => {
    const r = matchAddress({ country: 'india', state: 'maharashtra', city: 'bombay', postalCode: '400 001' }, { countryAs: 'name' });
    expect(r.issues).toEqual([]);
    expect(r.value).toEqual({ country: 'India', state: 'Maharashtra', city: 'Mumbai', postalCode: '400001' });
    expect(r.changes.length).toBeGreaterThan(0);
  });

  it('fills the state from the city, then from the PIN code', () => {
    expect(matchAddress({ country: 'IN', city: 'Gurugram' }, { countryAs: 'code' }).value).toMatchObject({ country: 'IN', state: 'Haryana' });
    expect(matchAddress({ country: 'IN', city: 'Tinyvillage', postalCode: '122003' }, { countryAs: 'code' })).toMatchObject({ stateCode: 'HR', issues: [] });
  });

  it('refuses a state of another country, a city of another state and a PIN code of another state', () => {
    expect(matchAddress({ country: 'IN', state: 'California' }, { countryAs: 'code' }).issues[0]?.field).toBe('state');
    expect(matchAddress({ country: 'IN', state: 'Delhi', city: 'Mumbai' }, { countryAs: 'code' }).issues[0]).toMatchObject({ field: 'city' });
    const pin = matchAddress({ country: 'IN', state: 'Delhi', city: 'New Delhi', postalCode: '400001' }, { countryAs: 'code' });
    expect(pin.issues).toEqual([{ field: 'postalCode', message: expect.stringContaining('Maharashtra') }]);
    expect(matchAddress({ country: 'US', state: 'California', postalCode: '9410' }, { countryAs: 'code' }).issues[0]?.field).toBe('postalCode');
    expect(matchAddress({ country: 'Atlantis' }, { countryAs: 'code' }).issues[0]?.field).toBe('country');
  });

  it('keeps a town that is not in the list when the state is known', () => {
    const r = matchAddress({ country: 'IN', state: 'Bihar', city: 'Chhota Gaon' }, { countryAs: 'name' });
    expect(r.issues).toEqual([]);
    expect(r.value.city).toBe('Chhota Gaon');
  });

  it('uses the default country only when parts of an address were given', () => {
    expect(matchAddress({ city: 'Pune' }, { countryAs: 'name', defaultCountry: 'IN' }).value).toMatchObject({ country: 'India', state: 'Maharashtra' });
    expect(matchAddress({}, { countryAs: 'name', defaultCountry: 'IN' }).value.country).toBe('');
  });

  it('throws field errors under the given path', () => {
    expect(() => checkAddressOrThrow({ country: 'IN', state: 'Goa', postalCode: '110001' }, 'current', { countryAs: 'code' })).toThrow();
    try {
      checkAddressOrThrow({ country: 'IN', state: 'Goa', postalCode: '110001' }, 'current', { countryAs: 'code' });
    } catch (e) {
      expect((e as { details: unknown }).details).toEqual([{ path: 'current.postalCode', message: expect.any(String) }]);
    }
    expect(checkAddressOrThrow({ country: 'IN', state: null, city: null, postalCode: null }, null, { countryAs: 'code' })).toMatchObject({ state: null, city: null, postalCode: null });
  });
});
