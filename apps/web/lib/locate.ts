import { isNetworkGuess } from '@crew/contracts';

/**
 * The browser's location for a check-in, check-out or location update: read once when the person presses the button,
 * never tracked in the background. A refusal or a timeout comes back as a status, so the punch is still recorded and the
 * day waits for verification instead of being guessed as home.
 */
export type LocationStatus = 'ok' | 'denied' | 'unavailable' | 'timeout';
export interface PunchLocation { latitude?: number; longitude?: number; accuracyM?: number; locationStatus: LocationStatus }

/**
 * Reads the location once, as precisely as the device can within the time allowed (issue #89). Laptops often give a
 * first Wi-Fi or IP reading that is too vague and sharpen it over a few seconds, or time out when asked for GPS they do
 * not have; so the readings are watched, the best one kept, and it stops as soon as one is precise enough. Once
 * `settleMs` has passed with any reading in hand, the best so far is used (1 December 2026: check-in used to wait the
 * full 12 seconds on laptops whose Wi-Fi reading never got under 100 m). When nothing comes by `timeoutMs`, a quick
 * low-accuracy reading is tried before giving up.
 *
 * Issue #216: every reading is fresh (maximumAge 0: a cached position from before the person came in is never used),
 * and a reading that is only the internet connection's area (vaguer than 5 km, see NETWORK_GUESS_ACCURACY_M) does not
 * end the wait at `settleMs`: the browser gets the full time to find Wi-Fi or GPS before that guess is sent.
 */
export function locateOnce(timeoutMs = 8_000, goodEnoughM = 100, settleMs = 2_500): Promise<PunchLocation> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve({ locationStatus: 'unavailable' });
    const geo = navigator.geolocation;
    let best: GeolocationPosition | null = null;
    let done = false;
    let watch: number | null = null;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: PunchLocation) => {
      if (done) return;
      done = true;
      if (watch !== null) geo.clearWatch(watch);
      clearTimeout(timer);
      clearTimeout(settle);
      resolve(r);
    };
    const fromPos = (p: GeolocationPosition): PunchLocation => ({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy), locationStatus: 'ok' });
    const fallback = (status: LocationStatus) => {
      if (best) return finish(fromPos(best));
      if (status === 'denied') return finish({ locationStatus: 'denied' });
      // No precise reading: ask once more for whatever the device knows quickly (network location).
      geo.getCurrentPosition((p) => finish(fromPos(p)), (err) => finish({ locationStatus: err.code === err.PERMISSION_DENIED ? 'denied' : status }), { enableHighAccuracy: false, timeout: 5_000, maximumAge: 0 });
    };
    const timer = setTimeout(() => fallback('timeout'), timeoutMs);
    const started = Date.now();
    // After settleMs, whatever reading is in hand is good enough.
    const usable = (p: GeolocationPosition | null): p is GeolocationPosition => Boolean(p) && !isNetworkGuess(p!.coords.accuracy);
    settle = setTimeout(() => {
      if (usable(best)) finish(fromPos(best));
    }, settleMs);
    watch = geo.watchPosition(
      (p) => {
        if (!best || p.coords.accuracy < best.coords.accuracy) best = p;
        if (best.coords.accuracy <= goodEnoughM || (Date.now() - started >= settleMs && usable(best))) finish(fromPos(best));
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) return finish({ locationStatus: 'denied' });
        // Unavailable or timed out: keep waiting until our own time is up (a later reading may still come), unless it is the end.
        if (err.code === err.TIMEOUT) fallback('timeout');
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Whether a punch needs the location: office and home attendance is on, or the workplace checks a geofence. */
export function needsLocation(today: { geofence: { mode: string; configured: boolean }; workMode?: { enabled: boolean } | null }) {
  return Boolean(today.workMode?.enabled) || (today.geofence.mode !== 'off' && today.geofence.configured);
}

/** The location for a punch, or a refusal message when the workplace insists on it. */
export async function punchLocation(today: { geofence: { mode: string; configured: boolean }; workMode?: { enabled: boolean; requirement?: string } | null }) {
  if (!needsLocation(today)) return { where: {} as Partial<PunchLocation>, refused: null as string | null };
  const where = await locateOnce();
  if (where.locationStatus === 'denied' && (today.geofence.mode === 'enforce' || (today.workMode?.requirement && today.workMode.requirement !== 'none'))) {
    return { where, refused: 'Your workplace checks that you are at the office. Allow location access in your browser and try again.' };
  }
  return { where, refused: null };
}
