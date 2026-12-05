/** The app's live events (no React Native here, so unit tests can load it). See live.tsx. */
export type Listener = (data: Record<string, unknown>) => void;
const listeners = new Map<string, Set<Listener>>();

/** Listens for one kind of live event; returns the function that stops listening. */
export function onLive(type: string, fn: Listener): () => void {
  const set = listeners.get(type) ?? new Set<Listener>();
  set.add(fn);
  listeners.set(type, set);
  return () => void set.delete(fn);
}

/** Delivers an event to its listeners (the stream; tests). */
export function emitLive(type: string, data: Record<string, unknown> = {}) {
  for (const fn of listeners.get(type) ?? []) {
    try {
      fn(data);
    } catch {
      /* one listener failing never stops the others */
    }
  }
}

/** The time to wait before reconnecting after `failures` failed tries in a row: 1 s, 2 s, 4 s ... up to 30 s. */
export function reconnectDelay(failures: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, failures));
}


/**
 * The live events after which a screen's data is loaded again (issue #157, two-way sync with the Web Portal):
 * the person's own change on another device (sync.changed), a check-in or schedule change, a decision, a new
 * announcement or document, a notice, and "resync" when the stream opens again after the app was in the background.
 */
export const SYNC_EVENTS = ['sync.changed', 'attendance.changed', 'approvals.changed', 'announcements.changed', 'documents.changed', 'leave.changed', 'notification', 'notifications.read', 'resync'] as const;

/** Wait after an event before reloading, so the change that caused it has finished on the server. */
export const SYNC_DELAY_MS = 600;
/** Fewest milliseconds between two live reloads of one screen (fifty colleagues checking in at nine). */
export const SYNC_GAP_MS = 2500;

/** Whether an event is one this device should reload for (not the device's own change, not its own notice). */
export function wantsReload(type: string, data: Record<string, unknown>): boolean {
  if (!(SYNC_EVENTS as readonly string[]).includes(type)) return false;
  if ((type === 'sync.changed' || type === 'notification') && data.self === true) return false;
  return true;
}

/**
 * Calls `reload` after the live events that may change what a screen shows (at most every SYNC_GAP_MS, the last one
 * always followed). Returns the function that stops listening.
 */
export function followLive(reload: () => void, now: () => number = Date.now): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = Number.NEGATIVE_INFINITY;
  const fire = () => {
    timer = null;
    last = now();
    reload();
  };
  const stops = SYNC_EVENTS.map((type) => onLive(type, (data) => {
    if (!wantsReload(type, data) || timer) return;
    timer = setTimeout(fire, Math.max(SYNC_DELAY_MS, last + SYNC_GAP_MS - now()));
  }));
  return () => {
    stops.forEach((f) => f());
    if (timer) clearTimeout(timer);
  };
}
