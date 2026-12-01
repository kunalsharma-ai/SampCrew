'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useOptionalLive, useRefreshOn } from '@/components/live';

/**
 * Team Status updates live: on attendance, leave and approval signals, and as a fallback every 30 seconds while the
 * live stream is not connected, every 2 minutes while it is (it re-read the whole page every 30 seconds regardless).
 */
export function TeamLive({ serverTime }: { serverTime: string }) {
  const router = useRouter();
  useRefreshOn(['attendance.changed', 'leave.changed', 'approvals.changed']);
  const connected = useOptionalLive()?.connected ?? false;
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, connected ? 120_000 : 30_000);
    return () => clearInterval(t);
  }, [router, connected]);
  const [ago, setAgo] = useState(0);
  useEffect(() => {
    setAgo(0);
    const t = setInterval(() => setAgo(Math.max(0, Math.round((Date.now() - Date.parse(serverTime)) / 1000))), 1000);
    return () => clearInterval(t);
  }, [serverTime]);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-black/25 px-2.5 py-1 text-[0.6875rem] font-semibold text-white shadow-sm backdrop-blur" data-testid="team-live">
      <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300 opacity-70" /><span className="relative inline-flex size-2 rounded-full bg-emerald-300" /></span>
      Live{ago > 5 ? ` · updated ${ago < 60 ? `${ago}s` : `${Math.floor(ago / 60)}m`} ago` : ''}
    </span>
  );
}
