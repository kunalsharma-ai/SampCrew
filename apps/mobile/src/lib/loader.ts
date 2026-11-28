/**
 * The SampCrew loader's timing and the logo mark's geometry, kept apart from React Native so they can be tested.
 * The web loader (@crew/ui PageLoader) uses the same timing and the same mark.
 */

/** Loads that finish sooner than this never show the loader, so quick screens do not flash. */
export const LOADER_DELAY_MS = 350;

/** The three people of the mark (centre x, centre y, colours) and the white core, in the artwork's 64-unit grid. */
export const MARK = {
  /** The artwork's view box starts at -7 and is 78 units wide. */
  origin: -7,
  span: 78,
  radius: 15,
  people: [
    { cx: 32, cy: 21, from: '#FB7185', to: '#F472B6', gather: { x: 0, y: -6 } },
    { cx: 21, cy: 41, from: '#F472B6', to: '#8B5CF6', gather: { x: -5.5, y: 3.5 } },
    { cx: 43, cy: 41, from: '#8B5CF6', to: '#FB7185', gather: { x: 5.5, y: 3.5 } },
  ],
  core: { cx: 32, cy: 34, r: 4.5 },
} as const;

export type MarkCircle = { left: number; top: number; size: number; from: string; to: string; gatherX: number; gatherY: number };

/** Places the mark's circles in a square of `size` points: each circle's box, colours and how far it drifts apart. */
export function markLayout(size: number): { people: MarkCircle[]; core: { left: number; top: number; size: number } } {
  const k = size / MARK.span;
  const at = (v: number) => (v - MARK.origin) * k;
  return {
    people: MARK.people.map((p) => ({
      left: at(p.cx - MARK.radius),
      top: at(p.cy - MARK.radius),
      size: MARK.radius * 2 * k,
      from: p.from,
      to: p.to,
      gatherX: p.gather.x * k,
      gatherY: p.gather.y * k,
    })),
    core: { left: at(MARK.core.cx - MARK.core.r), top: at(MARK.core.cy - MARK.core.r), size: MARK.core.r * 2 * k },
  };
}
