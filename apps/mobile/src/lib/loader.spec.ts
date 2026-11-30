import { describe, expect, it } from 'vitest';
import { LOADER_DELAY_MS, markLayout } from './loader';

describe('markLayout', () => {
  it('places the three people and the core inside the square, like the logo artwork', () => {
    const { people, core } = markLayout(78);
    // At 78 points one artwork unit is one point, shifted by the view box's -7 start.
    expect(people.map((p) => [p.left, p.top, p.size])).toEqual([
      [24, 13, 30],
      [13, 33, 30],
      [35, 33, 30],
    ]);
    expect(core).toEqual({ left: 34.5, top: 36.5, size: 9 });
    for (const p of people) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left + p.size).toBeLessThanOrEqual(78);
    }
  });

  it('scales with the size and keeps the brand colours', () => {
    const big = markLayout(156);
    expect(big.people[0]).toMatchObject({ left: 48, top: 26, size: 60, from: '#FB7185', to: '#F472B6', gatherY: -12 });
    expect(big.people[1].gatherX).toBeLessThan(0);
    expect(big.people[2].gatherX).toBeGreaterThan(0);
  });
});

describe('LOADER_DELAY_MS', () => {
  it('waits a moment so quick screens never flash the loader', () => {
    expect(LOADER_DELAY_MS).toBeGreaterThanOrEqual(200);
    expect(LOADER_DELAY_MS).toBeLessThanOrEqual(600);
  });
});
