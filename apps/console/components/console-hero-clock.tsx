'use client';
import { useEffect, useState } from 'react';

/** The Console hero's live clock, in the viewer's own time zone (rendered after hydration so server and browser agree). */
export function ConsoleHeroClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const hour = now?.getHours() ?? 12;
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="rounded-2xl bg-white/12 px-5 py-3 text-center ring-1 ring-white/25 backdrop-blur" data-testid="console-clock">
      <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-white/90">{now ? greeting : 'Console'}</div>
      <div className="font-bold tabular tracking-tight text-3xl" suppressHydrationWarning>{now ? now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).toUpperCase() : '—'}</div>
      <div className="text-[0.75rem] text-white/80" suppressHydrationWarning>{now ? now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''}</div>
    </div>
  );
}
