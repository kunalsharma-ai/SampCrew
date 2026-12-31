import * as Location from 'expo-location';
import { useCallback, useState } from 'react';
import { fmt } from '../ui';
import type { PunchResult } from '../ui/punch-card';
import { useSession } from './session';
import { playSound, punchSound } from './sounds';

type Fix = { latitude: number; longitude: number; accuracyM?: number; mockLocation: boolean } | null;
export type LocationStatus = 'ok' | 'denied' | 'unavailable' | 'timeout';
const asFix = (pos: Location.LocationObject): Fix => ({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? undefined, mockLocation: pos.mocked === true });

/**
 * The location for one punch, fast: a reading the phone already has from the last minute that is precise enough is
 * used at once; otherwise the GPS gets up to 6 seconds, then a fresh Wi-Fi / mobile network reading up to 4 seconds.
 * Issue #216: an old reading is used only when it is under a minute old (it used to be up to 5 minutes, so a reading
 * taken on the way in could decide a check-in made at the office). A punch without a location is still recorded (the
 * server decides whether that is allowed, and HR verifies it). Never read in the background.
 */
export async function currentLocation(): Promise<{ fix: Fix; status: LocationStatus; note?: string }> {
  try {
    const perm = await Location.getForegroundPermissionsAsync().then((p) => (p.status === 'granted' ? p : Location.requestForegroundPermissionsAsync()));
    if (perm.status !== 'granted') return { fix: null, status: 'denied', note: 'Location is off for SampCrew, so this punch has no location and waits for HR to verify where you worked.' };
    const recent = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 }).catch(() => null);
    if (recent) return { fix: asFix(recent), status: 'ok' };
    const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
    const pos = await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 6_000)
      ?? await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 4_000);
    if (pos) return { fix: asFix(pos), status: 'ok' };
    const older = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null);
    if (older) return { fix: asFix(older), status: 'ok' };
    return { fix: null, status: 'timeout', note: 'Could not get your location in time, so this punch waits for HR to verify where you worked.' };
  } catch {
    return { fix: null, status: 'unavailable', note: 'Could not read your location, so this punch waits for HR to verify where you worked.' };
  }
}

/**
 * Check in, check out and breaks for any screen (Attendance and Home use the same): the pressed punch shows at once,
 * the location is read, the punch is sent (or kept on the phone when offline) and the result is said in words.
 */
/** `timeZone` is accepted for older callers; times shown follow the phone's own zone. */
export function usePunch({ reload }: { timeZone?: string; reload: () => unknown }) {
  const { punch } = useSession();
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState<{ kind: 'work' | 'break'; direction: 'in' | 'out' } | null>(null);
  const [result, setResult] = useState<PunchResult>(null);
  /** Goes up with each recorded punch (and says which), so the card can celebrate it. */
  const [done, setDone] = useState<{ n: number; kind: 'work' | 'break'; direction: 'in' | 'out' } | null>(null);

  const run = useCallback(async (kind: 'work' | 'break', direction: 'in' | 'out') => {
    if (busy) return;
    const pressedAt = Date.now();
    setBusy(true);
    setResult(null);
    setPressed({ kind, direction });
    try {
      const { fix, status, note } = await currentLocation();
      // Saying what the punch is for lets SampCrew refuse a wrong order (a second check-in, ending a break never started).
      // Dated at the press, not after the location reading.
      const out = await punch({ direction, purpose: kind, locationStatus: status, ...(fix ?? {}) }, Date.now() - pressedAt);
      const at = fmt.time(new Date().toISOString());
      if (out.refused.length) {
        const r = out.refused[out.refused.length - 1]!;
        setResult({ tone: 'danger', text: `Not recorded: ${r.message}` });
        playSound('error');
      } else if (out.accepted || out.duplicates) {
        const what = kind === 'break' ? (direction === 'out' ? 'Break started' : 'Break ended') : direction === 'in' ? 'Checked in' : 'Checked out';
        setResult({ tone: 'ok', text: `${what} at ${at}.${note ? ` ${note}` : ''}` });
        // Each punch has its own sound (4 December 2026): a rising chime in, a falling one out, soft ones for breaks.
        playSound(punchSound(kind, direction));
        setDone((d) => ({ n: (d?.n ?? 0) + 1, kind, direction }));
      } else {
        setResult({ tone: 'warn', text: `Saved on this phone at ${at}. It will be sent when you are back online.` });
        playSound(punchSound(kind, direction));
        setDone((d) => ({ n: (d?.n ?? 0) + 1, kind, direction }));
      }
      setPressed(null);
      setBusy(false);
      await reload();
    } catch (e) {
      setResult({ tone: 'danger', text: e instanceof Error ? e.message : 'Could not record the punch. Please try again.' });
      playSound('error');
    } finally {
      setPressed(null);
      setBusy(false);
    }
  }, [busy, punch, reload]);

  return { busy, pressed, result, run, setResult, done };
}
