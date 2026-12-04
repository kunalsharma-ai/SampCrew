import type { ResolvedMobileApp, ResolvedMobileModule } from '@crew/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useSession } from './session';
import { kv } from './storage';
import { onLive, useLiveConnected } from './live';
import { primeDashboardDesign } from './company-settings';

/** How often an open app checks whether the Super Workspace published a new configuration. */
const POLL_MS = 60_000;
/**
 * How often an open phone checks the workspace's access version. Every request also pays for the sign-in checks, so a
 * short interval across hundreds of open phones is real load: the phone checks on start and each time it comes back to
 * the front, and otherwise every 20 seconds while it is open in front: often enough that a Form management or
 * dashboard change from the Super Workspace shows on an open phone within seconds (phone redesign), rare enough that
 * hundreds of open phones stay light (the request is small, and a phone in the background never asks).
 */
const ACCESS_POLL_MS = 20_000;
const CACHE = 'crew.mobileApp';

export type MobileAppState = {
  /** null until the first answer (or cached copy) arrives. */
  app: ResolvedMobileApp | null;
  /** A module, or module.feature, is on for me. */
  has(key: string): boolean;
  module(key: string): ResolvedMobileModule | undefined;
  /** Ask the server again now (after a refusal, or pull to refresh). */
  refresh(): Promise<void>;
  /** Shown while the last check could not reach the server; the cached menu stays in use. */
  stale: boolean;
  /**
   * Goes up each time the phone notices that the Super Workspace (or the Console, or an HR Workspace) changed a
   * setting: forms, dashboard cards, permissions, modules. Screens that show such settings load them again when it
   * moves, so the change shows within seconds without signing out or reopening the app.
   */
  syncVersion: number;
  /**
   * The menu, Home cards and dashboard design this person had last time have been read from the phone (or the first
   * answer came, or 3 seconds passed): the app waits for this on its starting screen, so Home is never drawn in a
   * default layout first and then rebuilt.
   */
  ready: boolean;
};

const Ctx = createContext<MobileAppState | null>(null);

export function useMobileApp(): MobileAppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMobileApp outside MobileAppProvider');
  return v;
}

/** Whether the last configuration check failed (no connection), for the offline bar; false outside the provider. */
export function useAppStale(): boolean {
  return useContext(Ctx)?.stale ?? false;
}

/** The sync version (see MobileAppState.syncVersion); 0 outside the provider. */
export function useSyncVersion(): number {
  return useContext(Ctx)?.syncVersion ?? 0;
}

/** Whether a resolved app has a module or module.feature (pure, for tests and the provider). */
export function appHas(app: ResolvedMobileApp | null, key: string): boolean {
  if (!app) return false;
  const [m, f] = key.split('.');
  const mod = app.modules.find((x) => x.key === m);
  return Boolean(mod && (!f || mod.features.includes(f)));
}

/**
 * Keeps the phone's menu in step with the configuration the Super Workspace published: loaded at start (from the
 * last copy at once, then from the server), checked every minute while the app is open and whenever it comes back,
 * and straight away when the server refuses a hidden module. Nobody has to reinstall or refresh anything.
 */
export function MobileAppProvider({ children }: { children: ReactNode }) {
  const { api, status, me, refreshMe } = useSession();
  const accessVersion = useRef<number | null>(null);
  // refreshMe is a new function on every session render; the check below uses the latest without restarting.
  const refreshMeRef = useRef(refreshMe);
  refreshMeRef.current = refreshMe;
  const [app, setApp] = useState<ResolvedMobileApp | null>(null);
  const [stale, setStale] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);
  const liveConnected = useLiveConnected();
  const liveRef = useRef(liveConnected);
  liveRef.current = liveConnected;
  const version = useRef<number | undefined>(undefined);
  const key = me ? `${CACHE}.${me.membership.id}` : null;

  // The last menu this person had on this phone, so the app opens with it even offline.
  const [cacheRead, setCacheRead] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setCacheRead(false);
    if (!key) return void setApp(null);
    let live = true;
    const membershipId = me!.membership.id;
    void Promise.all([kv.get(key).catch(() => null), primeDashboardDesign(membershipId).catch(() => undefined)]).then(([raw]) => {
      if (!live) return;
      if (raw) {
        try {
          const cached = JSON.parse(raw) as ResolvedMobileApp;
          setApp((cur) => cur ?? cached);
          version.current ??= cached.version;
        } catch {
          /* an unreadable copy is ignored; the server answer replaces it */
        }
      }
      setCacheRead(true);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Never wait more than 3 seconds for a first menu (a slow server): Home then shows its loading cards.
  useEffect(() => {
    setWaited(false);
    if (status !== 'ready') return;
    const timer = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(timer);
  }, [status, key]);
  const ready = status !== 'ready' || waited || (cacheRead && app !== null);

  const refresh = useCallback(async () => {
    if (status !== 'ready' || !key) return;
    try {
      const since = version.current;
      const next = await api.get<ResolvedMobileApp & { unchanged: boolean }>(`/mobile/app${since !== undefined ? `?since=${since}` : ''}`);
      setStale(false);
      // The level or permissions can change without a new version, so the menu is always taken from the answer.
      const { unchanged: _u, ...fresh } = next;
      version.current = fresh.version;
      setApp((cur) => (cur && JSON.stringify(cur) === JSON.stringify(fresh) ? cur : fresh));
      await kv.set(key, JSON.stringify(fresh));
    } catch {
      setStale(true);
    }
  }, [api, status, key]);

  useEffect(() => {
    if (status !== 'ready') return;
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refresh());
    api.onModuleOff = () => void refresh();
    return () => {
      clearInterval(timer);
      sub.remove();
      api.onModuleOff = null;
    };
  }, [status, refresh, api]);

  // A change to what people may use at any level (Console, Super Workspace, HR Workspace) raises the workspace's
  // access version. The phone has no live stream, so it compares the version while open and when it comes back to the
  // front, and reloads who it is and its menu as soon as the version moved.
  useEffect(() => {
    if (status !== 'ready') return;
    let live = true;
    const check = async () => {
      try {
        const { version } = await api.get<{ version: number }>('/access/version');
        if (!live) return;
        const before = accessVersion.current;
        accessVersion.current = version;
        if (before !== null && before !== version) {
          await Promise.all([refreshMeRef.current(), refresh()]);
          setSyncVersion((n) => n + 1);
        }
      } catch {
        /* offline or signed out: the next check tries again */
      }
    };
    void check();
    // The live stream says at once when access changed (lib/live): the poll is only the fallback when it is closed.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !liveRef.current) void check();
    }, ACCESS_POLL_MS);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void check());
    const stop = onLive('access.changed', () => void check());
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
      stop();
    };
  }, [status, api, refresh]);

  // Stable while the menu is the same, so screens can list them as effect dependencies without reloading.
  const has = useCallback((k: string) => appHas(app, k), [app]);
  const module = useCallback((k: string) => app?.modules.find((m) => m.key === k), [app]);
  const value = useMemo<MobileAppState>(() => ({ app, stale, refresh, has, module, syncVersion, ready }), [app, stale, refresh, has, module, syncVersion, ready]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
