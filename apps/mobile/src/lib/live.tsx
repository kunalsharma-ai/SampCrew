import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useSession } from './session';

/**
 * Live updates for the open app (Kunal, 4 December 2026: "whatever changes I do in the Super Workspace should reflect
 * immediately in mobile application"). While the app is in front it keeps the same live stream the Web Portal uses
 * (GET /notifications/stream): a Super Workspace, HR Workspace or Console change to what people may use arrives as
 * "access.changed" within a second, new notifications as "notification", and screens listen for what concerns them.
 * The stream is closed in the background and opened again on return; if it cannot be opened, the app falls back to
 * checking every 20 seconds (mobile-app.tsx).
 */
export { emitLive, onLive, reconnectDelay } from './live-events';
import { emitLive, reconnectDelay } from './live-events';

const Ctx = createContext(false);
/** Whether the live stream is open now (the access-version poll is skipped while it is). */
export const useLiveConnected = () => useContext(Ctx);

function streamingFetch() {
  if (Platform.OS === 'web') return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('expo/fetch') as { fetch: (i: string, init?: RequestInit) => Promise<Response> }).fetch;
  } catch {
    return undefined;
  }
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const { api, status, me } = useSession();
  const [connected, setConnected] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const failures = useRef(0);
  const opened = useRef(false);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  const member = me?.membership.id ?? null;

  useEffect(() => {
    if (status !== 'ready' || !member || !active) return;
    let stopped = false;
    let ctrl: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const connect = async () => {
      if (stopped) return;
      ctrl = new AbortController();
      try {
        await api.stream(
          '/notifications/stream',
          (type, raw) => {
            if (type === 'ready') {
              failures.current = 0;
              setConnected(true);
              // Back after a break (the app was in the background, the stream dropped): changes made meanwhile on
              // the Web Portal were not heard, so open screens load again (issue #157).
              if (opened.current) emitLive('resync', {});
              opened.current = true;
            }
            let data: Record<string, unknown> = {};
            try {
              data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            } catch {
              /* not JSON: delivered empty */
            }
            emitLive(type, data);
          },
          ctrl.signal,
          streamingFetch(),
        );
        // The server closes the stream every 15 minutes: open it again at once.
      } catch {
        if (stopped) return;
        failures.current += 1;
      }
      setConnected(false);
      if (!stopped) timer = setTimeout(() => void connect(), failures.current ? reconnectDelay(failures.current) : 300);
    };
    void connect();
    return () => {
      stopped = true;
      ctrl?.abort();
      if (timer) clearTimeout(timer);
      setConnected(false);
    };
  }, [api, status, member, active]);

  return <Ctx.Provider value={connected}>{children}</Ctx.Provider>;
}
