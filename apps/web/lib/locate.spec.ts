import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locateOnce } from './locate';

/**
 * Issue #216: the browser's location for a punch. A fake geolocation feeds readings at set times so the waiting rules
 * can be checked: fresh readings only, and an internet-area guess (15 km) does not end the wait early.
 */
type Watcher = { ok: (p: GeolocationPosition) => void; opts?: PositionOptions };
let watchers: Watcher[];
let current: PositionOptions[];

const pos = (accuracy: number, lat = 28.65, lon = 77.19) => ({ coords: { latitude: lat, longitude: lon, accuracy }, timestamp: Date.now() }) as unknown as GeolocationPosition;

beforeEach(() => {
  vi.useFakeTimers();
  watchers = [];
  current = [];
  const geolocation = {
    watchPosition: (ok: Watcher['ok'], _err: unknown, opts?: PositionOptions) => { watchers.push({ ok, opts }); return watchers.length; },
    clearWatch: () => undefined,
    getCurrentPosition: (_ok: unknown, _err: unknown, opts?: PositionOptions) => { current.push(opts ?? {}); },
  };
  vi.stubGlobal('navigator', { geolocation });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('locateOnce (issue #216)', () => {
  it('asks for a fresh, high-accuracy reading (no cached position)', async () => {
    const p = locateOnce();
    expect(watchers[0]!.opts).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
    watchers[0]!.ok(pos(20));
    await expect(p).resolves.toMatchObject({ locationStatus: 'ok', accuracyM: 20 });
  });

  it('keeps waiting past the settle time when the only reading is an internet-area guess, and takes a better one', async () => {
    const p = locateOnce(8_000, 100, 2_500);
    watchers[0]!.ok(pos(15314));
    await vi.advanceTimersByTimeAsync(3_000);
    let done = false;
    void p.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    watchers[0]!.ok(pos(60));
    await expect(p).resolves.toMatchObject({ accuracyM: 60 });
  });

  it('sends the guess only when nothing better came in the full time (the server then keeps it "too vague")', async () => {
    const p = locateOnce(8_000, 100, 2_500);
    watchers[0]!.ok(pos(15314));
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(p).resolves.toMatchObject({ accuracyM: 15314 });
  });

  it('still settles quickly on an ordinary rough Wi-Fi reading', async () => {
    const p = locateOnce(8_000, 100, 2_500);
    watchers[0]!.ok(pos(300));
    await vi.advanceTimersByTimeAsync(2_500);
    await expect(p).resolves.toMatchObject({ accuracyM: 300 });
  });

  it('asks the quick fallback for a fresh reading too', async () => {
    void locateOnce(8_000);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(current[0]).toMatchObject({ maximumAge: 0 });
  });
});
