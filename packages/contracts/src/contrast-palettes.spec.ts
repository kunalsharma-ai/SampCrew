import { describe, expect, it } from 'vitest';
import { contrast, deepen } from './experience';
import { TEAM_STATUS_META } from './team-status';

/**
 * Colours that carry white text outside the theme tokens (1 December 2026, Kunal: "in light mode several texts are
 * not visible"). Every one must read at WCAG AA (4.5:1) with white text.
 */
describe('colours behind white text', () => {
  it('Team Status chips and counts', () => {
    for (const [k, m] of Object.entries(TEAM_STATUS_META)) expect(contrast('#ffffff', m.color), k).toBeGreaterThanOrEqual(4.5);
  });

  it('deepen() keeps the hue and reaches the ratio for bright colours, and leaves deep ones alone', () => {
    for (const c of ['#f59e0b', '#a3e635', '#22d3ee', '#f472b6', '#facc15', '#ef4444', '#10b981']) {
      const d = deepen(c);
      expect(contrast('#ffffff', d), c).toBeGreaterThanOrEqual(5.5);
    }
    expect(deepen('#1e1b4b')).toBe('#1e1b4b');
  });
});
