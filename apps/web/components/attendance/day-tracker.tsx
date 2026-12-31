'use client';
import { useDeviceTimeZone } from '@/lib/device-time';
import { cn } from '@crew/ui';
import { Coffee, PartyPopper, Timer, Trophy } from 'lucide-react';
import { breakMinutes, breakSessions, breaksLabel, breaksSentence, mins, shiftLabel, shiftMinutes, tally } from '@/lib/attendance-day';
import type { AttendanceToday } from '@/lib/types';

const clockOf = (iso: string, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso)).toUpperCase();

/**
 * The day at a glance, in bold (1 December 2026, Kunal): how much of the shift is done ("9-hour shift completed"),
 * how many breaks were taken and how long each one was ("3 breaks, 15m each"), and the total break time. Shown on
 * every dashboard (Employee, HR and Super Workspace) and on My Day; it follows punches the moment they are pressed.
 */
export function DayTracker({ today, now, className }: { today: AttendanceToday; now: number; className?: string }) {
  const tz = useDeviceTimeZone(today.timeZone);
  const t = tally(today.punches, now);
  const breaks = breakSessions(today.punches, now);
  const expected = shiftMinutes(today.shift);
  const done = t.worked >= expected;
  const pct = Math.min(100, Math.round((t.worked / expected) * 100));
  const extra = Math.max(0, t.worked - expected);
  const running = breaks.find((b) => !b.end);
  const started = today.punches.length > 0;
  return (
    <section className={cn('grid gap-3 md:grid-cols-2', className)} data-testid="day-tracker" aria-label="Your shift and breaks today">
      {/* Shift progress */}
      <div
        className={cn('relative overflow-hidden rounded-2xl border p-4 shadow-card', done ? 'border-transparent bg-gradient-to-br from-emerald-700 to-teal-700 text-white' : 'border-border bg-surface')}
        data-testid="shift-progress" data-complete={done ? 'true' : 'false'}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={cn('text-[0.6875rem] font-semibold uppercase tracking-wider', done ? 'text-white' : 'text-fg-subtle')}>{shiftLabel(expected)}</p>
            {done ? (
              <p className="mt-1 flex items-center gap-2 text-xl font-extrabold leading-tight" data-testid="shift-complete">
                <PartyPopper className="size-6 shrink-0" aria-hidden />{shiftLabel(expected).replace(' shift', '')} shift completed
              </p>
            ) : (
              <p className="mt-1 text-xl font-extrabold leading-tight text-fg" data-testid="shift-worked">
                {mins(t.worked)} <span className="text-sm font-semibold text-fg-muted">worked of {mins(expected)}</span>
              </p>
            )}
            <p className={cn('mt-1 text-xs', done ? 'text-white' : 'text-fg-muted')}>
              {done ? (extra ? `${mins(t.worked)} worked, ${mins(extra)} more than the shift. Well done!` : `${mins(t.worked)} worked. Well done!`)
                : !started ? 'Check in to start your day.'
                : t.open ? `${mins(expected - t.worked)} to go.` : `${mins(expected - t.worked)} left of your shift.`}
            </p>
          </div>
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', done ? 'bg-white/20' : 'bg-accent/12 text-accent')}>
            {done ? <Trophy className="size-6" aria-hidden /> : <Timer className="size-6" aria-hidden />}
          </span>
        </div>
        <div className={cn('mt-3 h-2.5 overflow-hidden rounded-full', done ? 'bg-white/25' : 'bg-bg-subtle')} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Shift done">
          <div className={cn('h-full rounded-full transition-[width] duration-500', done ? 'bg-white' : 'bg-gradient-to-r from-accent to-emerald-500')} style={{ width: `${pct}%` }} />
        </div>
        <p className={cn('mt-1 text-right text-[0.6875rem] font-semibold tabular', done ? 'text-white' : 'text-fg-subtle')}>{pct}%</p>
      </div>

      {/* Breaks */}
      <div className={cn('relative overflow-hidden rounded-2xl border p-4 shadow-card', running ? 'border-ember/50 bg-ember/10' : 'border-border bg-surface')} data-testid="break-summary" data-on-break={running ? 'true' : 'false'}>
        <div className="flex items-start gap-3">
          <span className={cn('relative grid size-12 shrink-0 place-items-center rounded-xl text-white shadow-card bg-gradient-to-br from-orange-500 to-amber-500')}>
            {running && <span aria-hidden className="absolute inset-0 animate-ping rounded-xl bg-orange-500/40" />}
            <Coffee className="relative size-6" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-fg-subtle">Breaks today</p>
            <p className="mt-0.5 text-xl font-extrabold leading-tight text-fg">
              <span data-testid="breaks-count">{breaksLabel(breaks.length)}</span>
              <span className="text-sm font-semibold text-fg-muted"> · <span data-testid="breaks-total">{mins(breakMinutes(breaks))}</span> in total</span>
            </p>
            <p className="mt-0.5 text-xs text-fg-muted" data-testid="breaks-sentence">{running ? `On a break now, ${mins(running.minutes)} so far.` : breaksSentence(breaks)}</p>
          </div>
        </div>
        {breaks.length > 0 && (
          <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Each break">
            {breaks.map((b) => (
              <li key={b.start} data-testid={`break-chip-${b.n}`} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.75rem] font-semibold', b.end ? 'bg-bg-subtle text-fg' : 'bg-ember text-white')}>
                <span>Break {b.n}</span>
                <span className="tabular">{mins(b.minutes)}</span>
                <span className={cn('font-normal', b.end ? 'text-fg-muted' : 'text-white/85')}>{clockOf(b.start, tz)}{b.end ? `–${clockOf(b.end, tz)}` : ', now'}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
