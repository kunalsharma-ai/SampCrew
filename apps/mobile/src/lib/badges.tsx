import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { useMobileApp } from './mobile-app';
import { useSession } from './session';
import { onLive } from './live';
import { notifySound } from './sounds';
import { shouldSoundInApp } from './push';

/** How often the open app refreshes its unread counts (the same answers are shared by every screen that shows them). */
const POLL_MS = 60_000;

export interface Badges {
  notifications: number;
  refresh(): void;
}

const Ctx = createContext<Badges>({ notifications: 0, refresh: () => undefined });

export const useBadges = () => useContext(Ctx);

/**
 * Unread notifications for the bottom bar, the More menu and the bell. Asked only for modules the
 * person has in the app, once a minute while the app is open and whenever it comes back to the front.
 */
export function BadgesProvider({ children }: { children: ReactNode }) {
  const { api, status } = useSession();
  const { has } = useMobileApp();
  const notesOn = has('notifications');
  const [notifications, setNotifications] = useState(0);

  const refresh = useCallback(() => {
    if (status !== 'ready') return;
    if (notesOn) void api.get<{ unread: number }>('/notifications?limit=1').then((r) => setNotifications(r.unread)).catch(() => undefined);
    else setNotifications(0);
  }, [api, status, notesOn]);

  // The app icon shows the unread count (iOS badge, Android launchers that support it), in step with the bell.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void Notifications.setBadgeCountAsync(status === 'ready' ? notifications : 0).catch(() => undefined);
  }, [notifications, status]);

  // A push arriving while the app is open updates the counts at once, not on the next minute, with SampCrew's sound.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      refresh();
      const data = n.request.content.data as Record<string, unknown> | undefined;
      if (shouldSoundInApp(data)) notifySound(String(data?.notificationId ?? n.request.identifier));
    });
    return () => sub.remove();
  }, [refresh]);

  // The live stream: a new notification plays the sound and updates the bell at once; reads update the count.
  useEffect(() => {
    const stops = [
      onLive('notification', (d) => {
        const n = d.notification as { id?: string } | undefined;
        if (typeof d.unread === 'number') setNotifications(d.unread);
        else refresh();
        if (!d.self && !d.folded) notifySound(String(n?.id ?? Date.now()));
      }),
      onLive('notifications.read', (d) => (typeof d.unread === 'number' ? setNotifications(d.unread) : refresh())),
    ];
    return () => stops.forEach((f) => f());
  }, [refresh]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => AppState.currentState === 'active' && refresh(), POLL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);

  const value = useMemo(() => ({ notifications, refresh }), [notifications, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
