import type { HolidayCalendarView } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { loadOptional } from '@/lib/api';
import { HolidayCalendar } from './holiday-calendar';

export const metadata: Metadata = { title: 'Holiday calendar' };

/**
 * Holiday calendar (1 December 2026, Kunal's spec): one full-year calendar for every level, with every festival,
 * holiday, company event and weekend. The Super Workspace and HR Workspaces (and Employee Workspaces when the Super
 * Workspace allows it) click a date to mark it, and click a marked day to change it.
 */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string; date?: string }> }) {
  const sp = await searchParams;
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : undefined;
  const view = await loadOptional<HolidayCalendarView>(`/holiday-calendar${year ? `?year=${year}` : ''}`);
  const y = view?.year ?? year ?? new Date().getUTCFullYear();
  return (
    <>
      <PageHeader title="Holiday calendar" eyebrow={String(y)}
        description="Every festival, holiday, company event and weekend of the year. Everyone in the company sees the same calendar."
        actions={
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-card">
            <Link href={`/holidays?year=${y - 1}`} aria-label="Previous year" className="rounded-lg p-1.5 hover:bg-bg-subtle" data-testid="year-prev"><ChevronLeft className="size-4" /></Link>
            <span className="px-2 text-[0.8125rem] font-semibold tabular" data-testid="calendar-year">{y}</span>
            <Link href={`/holidays?year=${y + 1}`} aria-label="Next year" className="rounded-lg p-1.5 hover:bg-bg-subtle" data-testid="year-next"><ChevronRight className="size-4" /></Link>
          </div>
        } />
      {view ? <HolidayCalendar key={y} view={view} focusDate={sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null} /> : <Alert tone="danger" title="The holiday calendar could not be loaded">Try again in a moment.</Alert>}
    </>
  );
}
