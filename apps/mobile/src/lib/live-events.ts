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

