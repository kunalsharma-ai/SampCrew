'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { punchLocation, type PunchLocation } from '@/lib/locate';
import { serverNow, syncServerClock } from '@/lib/server-clock';
import type { AttendanceToday, Punch } from '@/lib/types';

/**
 * Today's attendance for the signed-in person, shared by everything on the page that shows it or punches: the top bar,
 * the dashboard's check-in cards, My Day and the Attendance page (1 December 2026, Kunal: "check-in must be instant").
 *
 * A punch shows at once (optimistic): the new state is on screen the moment the button is pressed, while the location
 * is read and the punch is saved in the background. If SampCrew refuses it, the screen goes back and says why. The
 * punch is recorded at the press (the browser sends how long it waited), so a slow location reading never makes
 * anyone late. Nothing here reloads the page: only the person's own attendance is fetched again.
 */

/** Fired after a punch is saved (also by older code), so anything else on the page can follow. */
export const PUNCHED_EVENT = 'crew:punched';

export interface PunchResult {
  direction: string;
  geofence: string | null;
  distanceM: number | null;
  workZone?: string | null;
  place?: string | null;
  /** How the place was decided: location, office network, both, kiosk or device (29 December 2026). */
  verification?: string | null;
  signal?: string | null;
}

export interface PunchOutcome {
  ok: boolean;
  message?: string;
  punch?: PunchResult;
  where?: Partial<PunchLocation>;
}

interface State {
  today: AttendanceToday | null;
  /** When `today` was read from the server (server clock, ms), to keep the newest of two readings. */
  readAt: number;
  /** A punch on its way: the screen already shows it. */
  saving: { direction: 'in' | 'out'; note: string | null } | null;
}

// What the server rendered with: nothing shared, so every reader shows the page's own reading. React uses this while it
// hydrates, so a punch made before a later part of the page hydrates (the check-in pop-up's "Check in now", for example)
// does not make that part differ from the server's HTML (React error #418, e2e:attendance-reminders, 24 December 2026).
// The state starts as this same object: until something is read, React sees no difference and has nothing to redo.
const EMPTY: State = { today: null, readAt: 0, saving: null };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => state;
const serverSnapshot = () => EMPTY;

const readTime = (t: AttendanceToday) => (t.serverTime ? Date.parse(t.serverTime) : 0);

/** Takes a server reading unless a newer one is already shown, or a punch is on its way (it would undo the punch). */
export function adoptToday(t: AttendanceToday | null | undefined, force = false) {
  if (!t) return;
  if (t.serverTime) syncServerClock(t.serverTime);
  if (!force && (state.saving || (state.today && state.today.employeeId === t.employeeId && readTime(t) < state.readAt))) return;
  set({ today: t, readAt: readTime(t) });
}

/**
 * Today's attendance and whether a punch is being saved. `initial` is what the server rendered the page with: it is
 * shown on the first paint and taken into the shared state when it is newer.
 */
export function useAttendanceToday(initial?: AttendanceToday | null) {
  const s = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => adoptToday(initial), [initial]);
  // The shared reading, unless the page brought a newer one (taken into the shared state by the effect above).
  const shared = s.today && (!initial || s.today.employeeId === initial.employeeId) ? s.today : null;
  const pageIsNewer = initial && (!shared || (!s.saving && readTime(initial) > s.readAt));
  const today = pageIsNewer ? initial : shared;
  return { today, saving: s.saving };
}

/** Whose attendance the shared state holds (null until it is loaded), so others' check-ins are not read again. */
export function todayEmployeeId(): string | null {
  return state.today?.employeeId ?? null;
}

let loading: Promise<void> | null = null;

/** Reads today's attendance again (a plain GET, so it never waits behind a page load). */
export function refreshToday(): Promise<void> {
  loading ??= fetch('/attendance-punch', { cache: 'no-store', headers: { accept: 'application/json' } })
    .then(async (res) => {
      if (!res.ok) return;
      const body = (await res.json()) as { ok: boolean; data?: AttendanceToday };
      if (body.ok && body.data) adoptToday(body.data, !state.saving);
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The punch shown while it is saved. */
function optimistic(today: AttendanceToday, direction: 'in' | 'out', note: string | null): AttendanceToday {
  const p: Punch = { id: `saving-${Date.now()}`, at: new Date(serverNow()).toISOString(), direction, source: 'web', geofence: null, device: null, viaCorrection: false, note };
  return { ...today, punches: [...today.punches, p], nextDirection: direction === 'in' ? 'out' : 'in' };
}

/**
 * Checks in or out (a break is a check-out with the note "Break", ended by the next check-in). Shows the new state at
 * once and resolves when SampCrew has saved it, or put the screen back with the reason it was refused.
 */
export async function punch(direction: 'in' | 'out', note?: string): Promise<PunchOutcome> {
  const before = state.today;
  if (!before) return { ok: false, message: 'Your attendance is still loading. Try again in a moment.' };
  if (state.saving) return { ok: false, message: 'Your last punch is still being saved.' };
  const pressed = performance.now();
  set({ today: optimistic(before, direction, note ?? null), saving: { direction, note: note ?? null } });
  const undo = (message: string): PunchOutcome => {
    set({ today: before, saving: null });
    return { ok: false, message };
  };
  try {
    const { where, refused } = await punchLocation(before);
    if (refused) return undo(refused);
    const res = await fetch('/attendance-punch', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ ...where, direction, ...(note ? { note } : {}), waitedMs: Math.round(performance.now() - pressed) }),
    });
    const body = (await res.json().catch(() => null)) as { ok: boolean; message?: string; code?: string; data?: { punch: PunchResult; today?: AttendanceToday } } | null;
    if (res.status === 401 || body?.code === 'session_expired') {
      window.location.assign('/login?expired=1');
      return undo('Your session ended. Sign in again.');
    }
    if (!body?.ok || !body.data) return undo(body?.message ?? 'The punch was not saved. Check your connection and try again.');
    set({ saving: null });
    if (body.data.today) adoptToday(body.data.today, true);
    else void refreshToday();
    window.dispatchEvent(new Event(PUNCHED_EVENT));
    return { ok: true, punch: body.data.punch, where };
  } catch {
    return undo('The punch was not saved. Check your connection and try again.');
  }
}
