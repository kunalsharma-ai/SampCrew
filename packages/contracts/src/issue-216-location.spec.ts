import { describe, expect, it } from 'vitest';
import { classifyWorkMode, combineWithNetwork, isNetworkGuess, NETWORK_GUESS_ACCURACY_M, readingSentence, resolveOwnUpdate, resolveReading, resolveZone, unverifiedReason, type WorkPlace } from './work-mode';
import { networkSignal } from './office-network';
import { fromLocal, hhmm } from './zoned-time';

/**
 * Issue #216 (31 December 2026): an employee at the office was shown "Not verified" all day. The browser reported
 * Lat 28.635955, Long 77.142426 accurate to about 15314 m: the internet provider's area, not a position.
 */
const office: WorkPlace = { id: 'o', name: 'Delhi Office', kind: 'office', lat: 28.6519, lon: 77.1909, radiusM: 200, countsAs: 'office' };
const reported = { lat: 28.635955, lon: 77.142426, accuracyM: 15314 };
const opts = { maxAccuracyM: 150 };

describe('issue #216: a rough internet-area reading never decides office or home', () => {
  it('treats readings vaguer than 5 km as internet-area guesses', () => {
    expect(NETWORK_GUESS_ACCURACY_M).toBe(5000);
    expect(isNetworkGuess(15314)).toBe(true);
    expect(isNetworkGuess(5000)).toBe(false);
    expect(isNetworkGuess(null)).toBe(false);
  });

  it('keeps the reported reading "Location too vague" for check-in, check-out and Update my location alike', () => {
    for (const f of [resolveZone, resolveReading]) expect(f(reported, [office], opts)).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy', place: null });
    expect(resolveOwnUpdate(reported, [office], opts)).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy' });
  });

  it('never calls an internet-area guess away (Work From Home), even when its whole circle misses every office', () => {
    const bangalore: WorkPlace = { ...office, lat: 12.9716, lon: 77.5946 };
    // Before: distance minus accuracy beyond the radius made this "verified away".
    expect(resolveReading(reported, [bangalore], opts)).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy' });
  });

  it('never calls an internet-area guess office either, even when its centre falls inside the office area', () => {
    expect(resolveReading({ lat: office.lat, lon: office.lon, accuracyM: 15314 }, [office], opts)).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy' });
  });

  it('uses one rule for punches and updates: a rough Wi-Fi reading centred inside the office counts as office (issue #183)', () => {
    const wifi = { lat: office.lat + 0.0005, lon: office.lon, accuracyM: 900 };
    expect(resolveReading(wifi, [office], opts)).toMatchObject({ zone: 'office', verification: 'verified', place: { name: 'Delhi Office' } });
    expect(resolveOwnUpdate(wifi, [office], opts)).toEqual(resolveReading(wifi, [office], opts));
    // The office radius is not widened: the same rough reading centred 1 km away stays unverified.
    expect(resolveReading({ ...wifi, lat: office.lat + 0.009 }, [office], opts)).toMatchObject({ zone: 'unverified', verification: 'poor_accuracy' });
  });

  it('lets the office network settle a punch whose reading was only an internet-area guess', () => {
    const located = resolveReading(reported, [office], opts);
    const net = networkSignal('203.0.113.7', [{ placeId: 'o', placeName: 'Delhi Office', entries: ['203.0.113.0/24'] }], { live: true });
    expect(combineWithNetwork(located, net, { networkOnly: false, countsAs: () => 'office' })).toMatchObject({ zone: 'office', verification: 'network' });
  });

  it('explains the guess in plain words with a way to fix it, and never as a distance from the office', () => {
    const why = unverifiedReason('poor_accuracy', { accuracyM: 15314, maxAccuracyM: 150 });
    expect(why).toContain('internet connection');
    expect(why).toContain('not counted as office or as home');
    expect(why).toContain('Update my location');
    expect(readingSentence(resolveReading(reported, [office], opts), 15314)).toBe('');
    expect(unverifiedReason('poor_accuracy', { accuracyM: 400, maxAccuracyM: 150 })).toContain('only knew your location roughly');
  });

  it('leaves the day Pending verification, not Work From Home', () => {
    const D = '2026-12-31';
    const IST = 'Asia/Kolkata';
    const r = classifyWorkMode({
      timeZone: IST, now: fromLocal(D, hhmm('13:44'), IST), dayOpen: true, rules: { minOfficeMinutes: 60, minRemoteMinutes: 60, transition: 'split' },
      punches: [{ at: fromLocal(D, hhmm('10:17'), IST), direction: 'in', zone: resolveReading(reported, [office], opts).zone, place: null }],
      checkpoints: [],
    });
    expect(r.state).toBe('pending_verification');
    expect(r.remoteMinutes).toBe(0);
  });
});
