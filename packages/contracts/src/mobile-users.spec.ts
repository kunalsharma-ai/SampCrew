import { describe, expect, it } from 'vitest';
import { compareAppVersions, mobileUserState, USING_NOW_MS } from './mobile-users';

describe('mobile app users', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  it('tells who is using the app now, today, this week, inactive or signed out', () => {
    expect(mobileUserState({ lastSeenAt: new Date(now - 30_000), revokedAt: null }, now)).toBe('now');
    expect(mobileUserState({ lastSeenAt: new Date(now - USING_NOW_MS - 1000), revokedAt: null }, now)).toBe('today');
    expect(mobileUserState({ lastSeenAt: new Date(now - 3 * 86_400_000), revokedAt: null }, now)).toBe('week');
    expect(mobileUserState({ lastSeenAt: new Date(now - 9 * 86_400_000), revokedAt: null }, now)).toBe('inactive');
    expect(mobileUserState({ lastSeenAt: null, revokedAt: null }, now)).toBe('inactive');
    expect(mobileUserState({ lastSeenAt: new Date(now), revokedAt: new Date(now) }, now)).toBe('signed_out');
  });
  it('compares app versions part by part', () => {
    expect(compareAppVersions('0.10.0', '0.8.0')).toBe(1);
    expect(compareAppVersions('0.8', '0.8.0')).toBe(0);
    expect(compareAppVersions('0.7.9', '0.8.0')).toBe(-1);
    expect(compareAppVersions('', '0.1.0')).toBe(-1);
  });
});
