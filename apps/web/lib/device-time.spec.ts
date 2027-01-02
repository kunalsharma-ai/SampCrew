import { describe, expect, it } from 'vitest';
import { formatInZone } from './device-time';

// 31 December 2026, 03:35 UTC = 09:05 in India, 22:35 the evening before in New York.
const AT = '2026-12-31T03:35:00.000Z';

describe('formatInZone', () => {
  it('writes a sign-in or punch time in the zone it is given, not UTC', () => {
    expect(formatInZone(AT, 'Asia/Kolkata', 'clock')).toBe('09:05');
    expect(formatInZone(AT, 'America/New_York', 'clock')).toBe('22:35');
    expect(formatInZone(AT, 'UTC', 'clock')).toBe('03:35');
    expect(formatInZone(AT, 'Asia/Kolkata', 'clock12').replace(/\s/g, ' ')).toBe('09:05 AM');
    expect(formatInZone(AT, 'America/New_York', 'dateTimeMedium')).toContain('30 Dec 2026');
    expect(formatInZone(AT, 'Asia/Kolkata', 'dayTime')).toContain('31 Dec');
  });

  it('falls back to UTC for an unknown zone and to empty text for a bad date', () => {
    expect(formatInZone(AT, 'Not/AZone', 'clock')).toBe('03:35');
    expect(formatInZone('not a date', 'Asia/Kolkata')).toBe('');
  });
});

describe('deviceTimeZone (Chrome reports old zone names)', () => {
  it('maps Asia/Calcutta to Asia/Kolkata and leaves current names alone', async () => {
    const { canonicalZone } = await import('./device-time');
    expect(canonicalZone('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(canonicalZone('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(canonicalZone('America/New_York')).toBe('America/New_York');
  });
});
