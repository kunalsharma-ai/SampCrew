import type { ScheduleCalendarDay } from '@crew/contracts';
import { Alert, EmptyState, PageHeader, cn } from '@crew/ui';
import { CalendarHeart, ChevronLeft, ChevronRight, PartyPopper, Sun } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { loadOptional, load } from '@/lib/api';
import { todayIn } from '@/lib/time';
import type { Me } from '@/lib/types';

export const metadata: Metadata = { title: 'Holidays' };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * Holidays (30 November 2026, Kunal's spec): the person's own holidays for the year, from their holiday calendar and
 * the work schedule, with the next one up front and their weekly offs.
 */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>('/me');
  const today = todayIn(me.tenant.timezone);
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : Number(today.slice(0, 4));
  const cal = me.employee ? await loadOptional<{ employeeId: string; days: ScheduleCalendarDay[] }>(`/attendance/schedules/calendar?from=${year}-01-01&to=${year}-12-31`) : null;
  const holidays = (cal?.days ?? []).filter((d) => d.kind === 'holiday');
  const offs = new Set((cal?.days ?? []).filter((d) => d.kind === 'weekly_off' && d.source === 'weekly').map((d) => new Date(`${d.date}T00:00:00Z`).getUTCDay()));
  const next = holidays.find((h) => h.date >= today) ?? null;
  const months = new Map<string, ScheduleCalendarDay[]>();
  for (const h of holidays) months.set(h.date.slice(0, 7), [...(months.get(h.date.slice(0, 7)) ?? []), h]);

  return (
    <>
      <PageHeader title="Holidays" eyebrow={String(year)} description="Your holidays for the year, from your holiday calendar and work schedule, and your weekly offs."
        actions={
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-card">
            <Link href={`/holidays?year=${year - 1}`} aria-label="Previous year" className="rounded-lg p-1.5 hover:bg-bg-subtle"><ChevronLeft className="size-4" /></Link>
            <span className="px-2 text-[0.8125rem] font-semibold tabular">{year}</span>
            <Link href={`/holidays?year=${year + 1}`} aria-label="Next year" className="rounded-lg p-1.5 hover:bg-bg-subtle"><ChevronRight className="size-4" /></Link>
          </div>
        } />
      {!me.employee || !cal ? (
        <Alert tone="info" title="No holiday calendar to show">Your login is not linked to an employee record with a holiday calendar yet. Ask your HR Workspace.</Alert>
      ) : (
        <div className="grid gap-5">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-fuchsia-700 via-violet-700 to-indigo-700 p-5 text-white shadow-pop" data-testid="next-holiday">
              <span aria-hidden className="absolute -right-10 -top-12 size-44 rounded-full bg-white/15 blur-2xl" />
              <p className="relative flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-white/80"><PartyPopper className="size-4" /> Next holiday</p>
              {next ? (
                <>
                  <p className="relative mt-2 text-2xl font-bold">{next.label ?? 'Holiday'}</p>
                  <p className="relative mt-1 text-sm text-white/85">{fmt(next.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
                  <p className="relative mt-3 inline-flex rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">{daysBetween(today, next.date) === 0 ? 'Today' : daysBetween(today, next.date) === 1 ? 'Tomorrow' : `In ${daysBetween(today, next.date)} days`}</p>
                </>
              ) : <p className="relative mt-2 text-lg font-semibold">No more holidays in {year}</p>}
            </section>
            <section className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-border bg-surface p-4 shadow-card"><CalendarHeart className="size-5 text-accent" /><div className="mt-2 text-2xl font-bold tabular" data-testid="holiday-count">{holidays.length}</div><div className="text-xs text-fg-muted">holidays in {year}</div></div>
              <div className="rounded-2xl border border-border bg-surface p-4 shadow-card"><Sun className="size-5 text-warning" /><div className="mt-2 text-[0.9375rem] font-semibold">{offs.size ? [...offs].sort().map((d) => WEEKDAYS[d]).join(', ') : 'None'}</div><div className="text-xs text-fg-muted">weekly off</div></div>
            </section>
          </div>
          {holidays.length ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="holiday-months">
              {[...months.entries()].map(([m, list]) => (
                <section key={m} className="rounded-2xl border border-border bg-surface p-4 shadow-card">
                  <h2 className="text-[0.8125rem] font-semibold text-fg">{fmt(`${m}-01`, { month: 'long', year: 'numeric' })}</h2>
                  <ul className="mt-3 grid gap-2">
                    {list.map((h) => {
                      const past = h.date < today;
                      return (
                        <li key={h.date} className="flex items-center gap-3" data-testid="holiday" data-past={past || undefined}>
                          <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl text-center leading-none', h.date === next?.date ? 'bg-gradient-to-br from-fuchsia-700 to-indigo-600 text-white' : past ? 'border border-dashed border-border-strong text-fg-muted' : 'bg-bg-subtle text-fg')}>
                            <span><span className="block text-base font-bold tabular">{fmt(h.date, { day: 'numeric' })}</span><span className="block text-[0.5625rem] font-semibold uppercase">{fmt(h.date, { weekday: 'short' })}</span></span>
                          </span>
                          <span className="min-w-0"><span className="block truncate text-[0.8125rem] font-medium text-fg">{h.label ?? 'Holiday'}</span><span className="text-[0.6875rem] text-fg-subtle">{past ? 'Passed' : h.source === 'schedule' ? 'Work schedule' : 'Holiday calendar'}</span></span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ) : <EmptyState icon={<CalendarHeart className="size-5" />} title={`No holidays in ${year}`} description="Holidays appear here once your HR Workspace adds them to your calendar." />}
        </div>
      )}
    </>
  );
}
