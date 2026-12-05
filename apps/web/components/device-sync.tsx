'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { refreshToday, todayEmployeeId } from '@/lib/attendance-live';
import { linkIsHere } from '@/lib/device-sync';
import { useOptionalLive } from './live';

/** Fewest milliseconds between two page re-reads caused by changes from the person's other devices. */
const GAP_MS = 1500;

/**
 * Two-way sync with the phone app (issue #157). Mounted once in the signed-in shell:
 *  - A change the person made on another device (their phone, another browser) arrives as sync.changed: today's
 *    attendance (top bar, check-in cards, breaks) is read again at once and the open page re-renders, so a break
 *    started on the phone shows here within a second, with no reload.
 *  - Their attendance changed for another reason (a biometric punch, HR correcting a day, a new holiday or weekly
 *    off): today's attendance is read again.
 *  - A notice about the page open now (a leave decided while My Leave is open): the page re-renders.
 * The tab that made a change ignores its own event (self), and a tab in the background catches up once when it is
 * looked at again.
 */
export function DeviceSync() {
  const live = useOptionalLive();
  // Only the stable subscribe function: the live context changes with every unread count, and re-subscribing then
  // dropped a re-read that was waiting (a weekly off change arrives together with its notice).
  const on = live?.on;
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    let missed = false;
    const run = () => {
      timer = null;
      if (document.visibilityState !== 'visible') {
        missed = true;
        return;
      }
      missed = false;
      last = Date.now();
      document.documentElement.dataset.syncRefreshedAt = String(Date.now());
      routerRef.current.refresh();
    };
    const page = () => {
      if (timer) return;
      timer = setTimeout(run, Math.max(250, last + GAP_MS - Date.now()));
    };
    const onVisible = () => {
      if (missed && document.visibilityState === 'visible' && !timer) {
        void refreshToday();
        run();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const offs = [
      on('sync.changed', (d: { self?: boolean; area?: string }) => {
        if (d?.self) return;
        document.documentElement.dataset.lastSync = `${d?.area ?? ''}:${Date.now()}`;
        // Today's attendance is one small read: always taken again (a punch or break from the phone goes through
        // /mobile/punches, a correction through /attendance ...).
        void refreshToday();
        page();
      }),
      on('attendance.changed', (d: { employeeId?: string }) => {
        // Super and HR Workspaces hear every check-in: only their own (or a change for everyone) is read again.
        if (!d?.employeeId) {
          // A holiday or weekly off changed (issue #156): the calendars and the dashboard greeting follow at once.
          void refreshToday();
          page();
          return;
        }
        const mine = todayEmployeeId();
        if (!mine || d.employeeId !== mine) return;
        void refreshToday();
      }),
      on('notification', (d: { self?: boolean; notification?: { link?: string | null } }) => {
        if (!d?.self && linkIsHere(d?.notification?.link, window.location.pathname)) page();
      }),
    ];
    return () => {
      offs.forEach((o) => o());
      document.removeEventListener('visibilitychange', onVisible);
      if (timer) clearTimeout(timer);
    };
  }, [on]);
  return null;
}
