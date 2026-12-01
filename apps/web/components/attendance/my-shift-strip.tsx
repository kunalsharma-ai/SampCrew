'use client';
import { ArrowRight } from 'lucide-react';
import Link from '@/components/app-link';
import { useAttendanceToday } from '@/lib/attendance-live';
import { useServerNow } from '@/lib/server-clock';
import type { AttendanceToday } from '@/lib/types';
import { DayTracker } from './day-tracker';

/**
 * The Super and HR Workspace dashboards: the person's own shift and breaks today, above the workforce figures
 * (1 December 2026, Kunal: the same bold break and shift view on every dashboard). It follows punches from the top bar
 * the moment they are pressed.
 */
export function MyShiftStrip({ today: rendered }: { today: AttendanceToday }) {
  const today = useAttendanceToday(rendered).today ?? rendered;
  const now = useServerNow(rendered.serverTime, 30_000);
  if (today.dayType !== 'working' && !today.punches.length) return null;
  return (
    <section className="grid gap-2" data-testid="my-shift-strip" aria-label="Your day">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-fg">Your day</h2>
        <Link href="/attendance" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Attendance details <ArrowRight className="size-3.5" aria-hidden /></Link>
      </div>
      <DayTracker today={today} now={now} />
    </section>
  );
}
