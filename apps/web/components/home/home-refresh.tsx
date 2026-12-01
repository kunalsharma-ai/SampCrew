'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useOptionalLive, useRefreshOn } from '@/components/live';

/**
 * Keeps Home current: it re-reads its figures when a notification, an approval, leave or an announcement changes (the
 * live stream says so), and every minute on the HR and Super Workspace views, where other people's check-ins move the
 * numbers. A tab in the background does not poll. While the live stream is connected, check-ins arrive as live
 * signals, so the full re-read of Home drops to every 5 minutes (for punches from attendance devices); it was every
 * minute for every open HR and Super Workspace Home (1 December 2026).
 */
export function HomeRefresh({ poll }: { poll: boolean }) {
  const router = useRouter();
  useRefreshOn(['notification', 'approvals.changed', 'leave.changed', 'announcements.changed', ...(poll ? ['attendance.changed'] : [])]);
  const connected = useOptionalLive()?.connected ?? false;
  useEffect(() => {
    if (!poll) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, connected ? 300_000 : 60_000);
    return () => window.clearInterval(id);
  }, [poll, connected, router]);
  return null;
}
