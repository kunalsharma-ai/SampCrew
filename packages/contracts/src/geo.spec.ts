import { describe, expect, it } from 'vitest';
import { checkPostalCode, geoKey, GST_TO_ISO, indiaPinStates, indiaStateName, normalisePostalCode, POSTAL_CODE_EXAMPLES, POSTAL_CODE_PATTERNS, stateFromIndiaPin } from './geo';

describe('postal codes per country', () => {
  it('accepts every example in its own country', () => {
    for (const [cc, example] of Object.entries(POSTAL_CODE_EXAMPLES)) {
      expect(POSTAL_CODE_PATTERNS[cc], cc).toBeDefined();
      expect(checkPostalCode(cc, example), `${cc} ${example}`).toEqual({ ok: true, value: normalisePostalCode(cc, example) });
    }
  });

  it('rejects codes in the wrong format', () => {
    expect(checkPostalCode('IN', '12345').ok).toBe(false);
    expect(checkPostalCode('IN', '012345').ok).toBe(false);
    expect(checkPostalCode('US', '1234').ok).toBe(false);
    expect(checkPostalCode('GB', '12345').ok).toBe(false);
    expect(checkPostalCode('SG', '12345').ok).toBe(false);
  });

  it('tidies spaces and case', () => {
    expect(checkPostalCode('IN', ' 110 001 ')).toEqual({ ok: true, value: '110001' });
    expect(checkPostalCode('GB', 'sw1a  1aa')).toEqual({ ok: true, value: 'SW1A 1AA' });
    expect(checkPostalCode('JP', '1000001')).toEqual({ ok: true, value: '1000001' });
  });

  it('leaves an empty value to the form rules', () => {
    expect(checkPostalCode('IN', '')).toEqual({ ok: true, value: '' });
  });

  it('accepts short codes in countries without a known format', () => {
    expect(checkPostalCode('AE', '')).toEqual({ ok: true, value: '' });
    expect(checkPostalCode('AE', '00000')).toEqual({ ok: true, value: '00000' });
    expect(checkPostalCode('AE', 'x'.repeat(14)).ok).toBe(false);
  });
});

describe('India PIN codes and states', () => {
  it('matches the PIN code to the state', () => {
    expect(checkPostalCode('IN', '122003', 'HR').ok).toBe(true); // Gurugram
    expect(checkPostalCode('IN', '400001', 'MH').ok).toBe(true); // Mumbai
    expect(checkPostalCode('IN', '560001', 'KA').ok).toBe(true); // Bengaluru
    expect(checkPostalCode('IN', '500001', 'TG').ok).toBe(true); // Hyderabad, Telangana since 2014
    expect(checkPostalCode('IN', '194101', 'LA').ok).toBe(true); // Leh, Ladakh since 2019
    expect(checkPostalCode('IN', '396230', 'DH').ok).toBe(true); // Silvassa
    expect(checkPostalCode('IN', '160017', 'CH').ok).toBe(true); // Chandigarh
  });

  it('says which state a PIN code belongs to when it does not match', () => {
    const r = checkPostalCode('IN', '400001', 'DL', 'Delhi');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('Maharashtra');
    expect(checkPostalCode('IN', '500001', 'AP').ok).toBe(false);
  });

  it('fills the state from a PIN code only when one state uses it', () => {
    expect(stateFromIndiaPin('110001')).toBe('DL');
    expect(stateFromIndiaPin('122 003')).toBe('HR');
    expect(stateFromIndiaPin('160017')).toBeNull(); // Punjab and Chandigarh share 160
    expect(stateFromIndiaPin('12')).toBeNull();
  });

  it('covers every state and union territory and every GST code', () => {
    const used = new Set<string>();
    for (let p = 100; p <= 999; p++) indiaPinStates(String(p))?.forEach((s) => used.add(s));
    for (const iso of Object.values(GST_TO_ISO)) {
      expect(used.has(iso), iso).toBe(true);
      expect(indiaStateName(iso)).not.toBe(iso);
    }
  });
});

describe('geoKey', () => {
  it('ignores case, accents and punctuation', () => {
    expect(geoKey('Jammu & Kashmir')).toBe('jammu and kashmir');
    expect(geoKey('  Côte d’Ivoire ')).toBe('cote d ivoire');
  });
});

describe('India IDs (Aadhaar and PAN)', () => {
  it('Aadhaar is exactly 12 digits; spaces and dashes between groups are fine', async () => {
    const { indiaIdError } = await import('./profile');
    expect(indiaIdError('aadhaar', '1234 5678 9012')).toBeNull();
    expect(indiaIdError('aadhaar', '1234-5678-9012')).toBeNull();
    expect(indiaIdError('aadhaar', '12345678901')).toMatch(/12 digits/);
    expect(indiaIdError('aadhaar', '1234567890123')).toMatch(/12 digits/);
    expect(indiaIdError('aadhaar', '12345678901A')).toMatch(/12 digits/);
    expect(indiaIdError('aadhaar', '')).toBeNull();
  });
  it('PAN is 5 letters, 4 digits, 1 letter', async () => {
    const { indiaIdError } = await import('./profile');
    expect(indiaIdError('pan', 'ABCDE1234F')).toBeNull();
    expect(indiaIdError('pan', 'abcde1234f')).toBeNull();
    expect(indiaIdError('pan', 'ABCD12345F')).toMatch(/5 letters/);
    expect(indiaIdError('pan', 'ABCDE12345')).toMatch(/5 letters/);
    expect(indiaIdError('pan', 'ABCDE1234FG')).toMatch(/5 letters/);
  });
});
