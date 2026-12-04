'use client';
import { Button, cn } from '@crew/ui';
import { Coffee, LogIn, LogOut, TimerReset } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { BREAK_NOTE, breakMinutes, breakSessions, breaksSentence, tally } from '@/lib/attendance-day';
import { PUNCHED_EVENT, punch as punchNow, refreshToday, useAttendanceToday } from '@/lib/attendance-live';
import { hm } from '@/lib/time';
import { serverNow } from '@/lib/server-clock';

export { PUNCHED_EVENT };

/** Pages whose server-rendered content shows the person's attendance beyond what the shared reading updates. */
const SHOWS_ATTENDANCE = /^\/(attendance|team-status)(\/|$)/;

/**
 * Check in, check out and breaks from the top bar, on every page. A break is a check-out marked "Break" and ends at
 * the next check-in, so break time is never counted as worked time (the same punches the Home card makes).
 *
 * Speed (1 December 2026): the button answers at once (lib/attendance-live.ts) and the page is not reloaded after a
 * punch, except the attendance pages, which reload their tables in the background. Today's attendance is read once
 * when the page opens and again when the tab comes back into view, not on every click in the menu.
 */
export function HeaderPunch() {
  const router = useRouter();
  const pathname = usePathname();
  const { today, saving } = useAttendanceToday();
  const [now, setNow] = useState(() => serverNow());
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [, startRefresh] = useTransition();
  useEffect(() => {
    if (!today) void refreshToday();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshToday();
    };
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(() => setNow(serverNow()), 30_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The punch changes what "now" means for the counters.
  useEffect(() => setNow(serverNow()), [today]);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(id);
  }, [message]);
  if (!today || !today.allowed.web || today.locked) return null;

  const t = tally(today.punches, now);
  const breaks = breakSessions(today.punches, now);
  const phase = t.open ? 'working' : t.onBreak ? 'on_break' : today.punches.length ? 'done' : 'not_in';
  const punch = async (direction: 'in' | 'out', note: string | undefined, done: string) => {
    setMessage(null);
    const r = await punchNow(direction, note);
    if (!r.ok) {
      setMessage({ tone: 'error', text: r.message ?? 'The punch was not saved.' });
      return;
    }
    setMessage({ tone: 'ok', text: done });
    if (SHOWS_ATTENDANCE.test(pathname)) startRefresh(() => router.refresh());
  };
  const label = phase === 'working' ? `Working ${hm(t.worked) === '—' ? '0m' : hm(t.worked)}` : phase === 'on_break' ? `On a break, ${hm(breakMinutes(breaks)) === '—' ? '0m' : hm(breakMinutes(breaks))} today` : null;
  const busy = Boolean(saving);
  return (
    <div className="relative mr-1 flex items-center gap-1.5" data-testid="header-punch" data-phase={phase} data-saving={busy ? 'true' : 'false'}>
      {label && <span className={cn('hidden whitespace-nowrap text-[0.75rem] font-medium @7xl:inline', phase === 'working' ? 'text-success' : 'text-ember')}>{label}</span>}
      {breaks.length > 0 && (
        <span className="hidden items-center gap-1 rounded-full bg-ember/12 px-2 py-0.5 text-[0.75rem] font-bold text-ember @5xl:inline-flex" title={`${breaksSentence(breaks)}, ${hm(breakMinutes(breaks))} in total`} data-testid="header-breaks">
          <Coffee className="size-3.5" aria-hidden />{breaks.length}<span className="sr-only"> breaks today</span>
        </span>
      )}
      {phase === 'working' && (
        <>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => punch('out', BREAK_NOTE, 'Break started')} data-testid="header-start-break" title="Start a break"><Coffee className="size-4" /><span className="hidden @4xl:inline">Break</span></Button>
          <Button size="sm" disabled={busy} onClick={() => punch('out', undefined, 'Checked out')} data-testid="header-check-out"><LogOut className="size-4" /><span className="hidden @4xl:inline">Check out</span></Button>
        </>
      )}
      {phase === 'on_break' && <Button size="sm" disabled={busy} onClick={() => punch('in', 'Back from break', 'Break ended')} data-testid="header-end-break"><TimerReset className="size-4" /><span className="hidden @4xl:inline">End break</span></Button>}
      {(phase === 'not_in' || phase === 'done') && <Button size="sm" disabled={busy} onClick={() => punch('in', undefined, 'Checked in')} data-testid="header-check-in"><LogIn className="size-4" /><span className="hidden @4xl:inline">{phase === 'done' ? 'Check in again' : 'Check in'}</span></Button>}
      {message && (
        <span role="status" className={cn('absolute right-0 top-full z-40 mt-2 w-max max-w-xs rounded-lg border px-3 py-2 text-[0.75rem] shadow-card', message.tone === 'ok' ? 'border-success/40 bg-surface text-success' : 'border-danger/40 bg-surface text-danger')} data-testid="header-punch-message">
          {message.text}
        </span>
      )}
    </div>
  );
}
