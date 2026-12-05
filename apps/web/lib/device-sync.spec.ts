import { describe, expect, it } from 'vitest';
import { linkIsHere } from './device-sync';

/** Issue #157: a notice about the page open now re-renders it (a leave decided while My Leave is open). */
describe('linkIsHere', () => {
  it('matches the page, pages under it and the page above a detail page', () => {
    expect(linkIsHere('/leave', '/leave')).toBe(true);
    expect(linkIsHere('/leave/requests/12?x=1', '/leave')).toBe(true);
    expect(linkIsHere('/requests', '/requests/abc')).toBe(true);
    expect(linkIsHere('/holidays?year=2026', '/holidays')).toBe(true);
  });
  it('does not match other pages or Home against everything', () => {
    expect(linkIsHere('/attendance', '/leave')).toBe(false);
    expect(linkIsHere('/attendance', '/')).toBe(false);
    expect(linkIsHere('/', '/')).toBe(true);
    expect(linkIsHere(null, '/leave')).toBe(false);
  });
});
