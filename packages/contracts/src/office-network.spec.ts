import { describe, expect, it } from 'vitest';
import { officeIpsInput } from './company-profile';
import { canonicalIp, ipInOffice, networkEntryError, networkSignal, parseIp, type OfficeNetwork } from './office-network';
import { combineWithNetwork, punchSignal, resolveZone, type WorkPlace, type ZoneResult } from './work-mode';

const office: WorkPlace = { id: 'o1', name: 'Pune office', kind: 'office', lat: 18.5204, lon: 73.8567, radiusM: 200, countsAs: 'office' };
const unverified = (verification: ZoneResult['verification']): ZoneResult => ({ zone: 'unverified', verification, place: null, distanceM: null });
const officeNet = { match: 'office' as const, placeId: 'o1', placeName: 'Pune office' };
const companyNet = { match: 'office' as const, placeId: null, placeName: null };
const otherNet = { match: 'other' as const, placeId: null, placeName: null };

describe('office network addresses', () => {
  it('parses IPv4, IPv6, IPv4-mapped IPv6 and bracketed forms', () => {
    expect(parseIp('203.0.113.7')).toEqual({ v: 4, n: 0xcb007107n });
    expect(parseIp('::ffff:203.0.113.7')).toEqual({ v: 4, n: 0xcb007107n });
    expect(parseIp('[2001:db8::1]')?.v).toBe(6);
    expect(parseIp('2001:db8::1')?.n).toBe((0x20010db8n << 96n) | 1n);
    expect(parseIp('fe80::1%eth0')?.v).toBe(6);
    for (const bad of ['', '256.1.1.1', '1.2.3', '01.2.3.4', '2001:db8::1::2', '1:2:3:4:5:6:7:8:9', 'gggg::1', 'hello']) expect(parseIp(bad)).toBeNull();
  });

  it('writes addresses the standard way', () => {
    expect(canonicalIp('::ffff:198.51.100.4')).toBe('198.51.100.4');
    expect(canonicalIp('2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8::1');
    expect(canonicalIp('2001:db8:0:1:0:0:0:1')).toBe('2001:db8:0:1::1');
  });

  it('matches exact addresses and IPv4 and IPv6 ranges', () => {
    const list = ['203.0.113.0/24', '198.51.100.9', '2001:db8:42::/48', '2001:db8:99::5'];
    expect(ipInOffice('203.0.113.200', list)).toBe(true);
    expect(ipInOffice('::ffff:203.0.113.200', list)).toBe(true);
    expect(ipInOffice('203.0.114.1', list)).toBe(false);
    expect(ipInOffice('198.51.100.9', list)).toBe(true);
    expect(ipInOffice('198.51.100.10', list)).toBe(false);
    expect(ipInOffice('2001:db8:42:7::abcd', list)).toBe(true);
    expect(ipInOffice('2001:db8:43::1', list)).toBe(false);
    expect(ipInOffice('2001:0db8:0099:0000::0005', list)).toBe(true);
    expect(ipInOffice(null, list)).toBe(false);
    expect(ipInOffice('203.0.113.5', [])).toBe(false);
  });

  it('refuses entries that are not addresses or are wide enough to take in a whole provider', () => {
    expect(networkEntryError('203.0.113.0/24')).toBeNull();
    expect(networkEntryError('2001:db8:42::/48')).toBeNull();
    expect(networkEntryError('10.0.0.0/8')).toMatch(/\/16 or narrower/);
    expect(networkEntryError('0.0.0.0/0')).toMatch(/whole internet provider/);
    expect(networkEntryError('2001::/16')).toMatch(/\/32 or narrower/);
    expect(networkEntryError('office wifi')).toMatch(/Use an address/);
    expect(networkEntryError('203.0.113.0/33')).not.toBeNull();
  });

  it('validates the settings list: canonical form, no doubles, at most 50', () => {
    expect(officeIpsInput.parse([' 203.0.113.10 ', '2001:DB8::1'])).toEqual(['203.0.113.10', '2001:db8::1']);
    expect(officeIpsInput.safeParse(['203.0.113.10', '::ffff:203.0.113.10']).success).toBe(false);
    expect(officeIpsInput.safeParse(['10.0.0.0/8']).success).toBe(false);
    expect(officeIpsInput.safeParse(Array.from({ length: 51 }, (_, i) => `203.0.113.${i}`)).success).toBe(false);
  });
});

describe('networkSignal', () => {
  const networks: OfficeNetwork[] = [
    { placeId: 'o1', placeName: 'Pune office', entries: ['203.0.113.0/24'] },
    { placeId: null, placeName: null, entries: ['203.0.113.0/24', '198.51.100.9'] },
  ];
  it('prefers the office that owns the network, then the company list', () => {
    expect(networkSignal('203.0.113.8', networks, { live: true })).toEqual(officeNet);
    expect(networkSignal('198.51.100.9', networks, { live: true })).toEqual(companyNet);
    expect(networkSignal('100.64.3.2', networks, { live: true })).toEqual(otherNet);
  });
  it('compares nothing without networks, without an address, or for a punch not sent live', () => {
    expect(networkSignal('203.0.113.8', [{ placeId: null, placeName: null, entries: [] }], { live: true })).toBeNull();
    expect(networkSignal(null, networks, { live: true })).toBeNull();
    expect(networkSignal('203.0.113.8', networks, { live: false })).toBeNull();
  });
});

describe('combineWithNetwork', () => {
  it('settles a missing, refused or vague location as office on an office network', () => {
    for (const v of ['no_location', 'denied', 'unavailable', 'poor_accuracy'] as const) {
      const z = combineWithNetwork(unverified(v), officeNet, { networkOnly: false });
      expect(z).toMatchObject({ zone: 'office', verification: 'network', place: { id: 'o1', name: 'Pune office' } });
    }
    expect(combineWithNetwork(unverified('denied'), companyNet, { networkOnly: false })).toMatchObject({ zone: 'office', verification: 'network', place: null });
  });

  it('keeps a verified location: a reading outside the office stays away even on the office network', () => {
    const away = resolveZone({ lat: 18.6, lon: 73.9, accuracyM: 20 }, [office], { maxAccuracyM: 150 });
    expect(away.zone).toBe('remote');
    expect(combineWithNetwork(away, officeNet, { networkOnly: false })).toBe(away);
    const inside = resolveZone({ lat: 18.5204, lon: 73.8567, accuracyM: 20 }, [office], { maxAccuracyM: 150 });
    expect(combineWithNetwork(inside, otherNet, { networkOnly: true })).toBe(inside);
  });

  it('never calls a punch home from another network, unless the company reads no locations at all', () => {
    expect(combineWithNetwork(unverified('denied'), otherNet, { networkOnly: false }).zone).toBe('unverified');
    expect(combineWithNetwork(unverified('no_location'), otherNet, { networkOnly: true })).toMatchObject({ zone: 'remote', verification: 'network' });
    // A vague reading was still sent, so even then it is not decided by the network alone.
    expect(combineWithNetwork(unverified('poor_accuracy'), otherNet, { networkOnly: true }).zone).toBe('unverified');
    expect(combineWithNetwork(unverified('no_location'), null, { networkOnly: true }).zone).toBe('unverified');
  });

  it('leaves a mock location for HR to review', () => {
    expect(combineWithNetwork(unverified('mock_location'), officeNet, { networkOnly: false }).zone).toBe('unverified');
  });

  it('follows the other-offices rule for an office the person is not assigned to', () => {
    const z = combineWithNetwork(unverified('denied'), officeNet, { networkOnly: false, countsAs: () => 'remote' });
    expect(z).toMatchObject({ zone: 'remote', verification: 'network', place: { name: 'Pune office' } });
  });
});

describe('punchSignal', () => {
  it('names the sign used', () => {
    expect(punchSignal('verified')).toBe('location');
    expect(punchSignal('verified', 'office')).toBe('location_network');
    expect(punchSignal('verified', 'other')).toBe('location');
    expect(punchSignal('network', 'office')).toBe('network');
    expect(punchSignal('device')).toBe('device');
    expect(punchSignal('denied', 'other')).toBe('none');
    expect(punchSignal(null)).toBeNull();
    expect(punchSignal('not_needed')).toBeNull();
  });
});
