import type { HolidayCalendarView, PersonWeeklyOffView, PersonWfhView } from '@crew/contracts';
import { Alert, PageHeader, cn } from '@crew/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { PersonWeeklyOffCard } from '@/components/person-weekly-off';
import { PersonWfhCard } from '@/components/person-wfh';
import { loadOptional } from '@/lib/api';
import { can } from '@/lib/nav';
import type { HolidayCalendar as HolidayList, LegalEntity, Location, Me } from '@/lib/types';
import { LeaveSettingsView as HolidayListsView } from '../settings/leave/leave-settings-view';
import { WeeklyOffView, type WeeklyOffData } from '../attendance/weekly-off/weekly-off-view';
import { HolidayCalendar } from './holiday-calendar';
import { WeeklyOffPeople } from './weekly-off-people';

export const metadata: Metadata = { title: 'Holiday calendar' };

/**
 * Holiday calendar (1 December 2026, Kunal's spec): one full-year calendar for every level, with every festival,
 * holiday, company event and weekend. The Super Workspace and HR Workspaces (and Employee Workspaces when the Super
 * Workspace allows it) click a date to mark it, and click a marked day to change it.
 *
 * Weekly off tab (issue #145, 4 December 2026): the weekly offs are set here centrally. The Super Workspace sets the
 * company's, HR Workspaces their own people's; one person's own weekly off is changed on their profile (the people
 * with one are listed here). Everyone sees their own weekly off, and an Employee Workspace cannot change it.
 */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string; date?: string; tab?: string }> }) {
  const sp = await searchParams;
  // Holiday lists (issue #174 item 2, 16 December 2026, Kunal): the per-location and per-legal-entity holiday lists that
  // were on Holidays and leave rules, now here so holidays are set up in one place. Same lists, same API.
  const me = await loadOptional<Me>('/me');
  const managesLists = !!me && can(me, 'leave:allocate') && me.features.includes('leave');
  const tab = sp.tab === 'weekly-off' ? 'weekly-off' : sp.tab === 'lists' && managesLists ? 'lists' : 'calendar';
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : undefined;
  const [lists, entities, locations] = tab === 'lists'
    ? await Promise.all([loadOptional<HolidayList[]>('/leave/calendars'), loadOptional<LegalEntity[]>('/org/legal-entities'), loadOptional<Location[]>('/org/locations')])
    : [null, null, null];
  const [view, weekly, mineRaw, myWfhRaw] = await Promise.all([
    tab === 'calendar' ? loadOptional<HolidayCalendarView>(`/holiday-calendar${year ? `?year=${year}` : ''}`) : null,
    tab === 'weekly-off' ? loadOptional<WeeklyOffData & { exceptions: PersonWeeklyOffView[] }>('/attendance/weekly-off?people=1') : null,
    tab === 'weekly-off' ? loadOptional<PersonWeeklyOffView | null>('/attendance/weekly-off/mine') : null,
    // Issue #191: their own work from home days, read only, next to their weekly off.
    tab === 'weekly-off' ? loadOptional<PersonWfhView | null>('/attendance/wfh/mine') : null,
  ]);
  // Issue #197: "your weekly off" is empty for someone without an employee record (a Super Workspace owner); never draw a card without one.
  const mine = mineRaw?.employeeId ? mineRaw : null;
  const myWfh = myWfhRaw?.employeeId ? myWfhRaw : null;
  const y = view?.year ?? year ?? new Date().getUTCFullYear();
  // Who manages weekly offs: the Super Workspace, and HR Workspaces (even while the Super Workspace has stopped them).
  const manages = !!weekly && (weekly.canEditCompany || weekly.hrWorkspaces.some((g) => g.canEdit) || !!weekly.hrBlocked);
  const tabs = [{ key: 'calendar', label: 'Holiday calendar', href: `/holidays${year ? `?year=${year}` : ''}` }, { key: 'weekly-off', label: 'Weekly off', href: '/holidays?tab=weekly-off' }, ...(managesLists ? [{ key: 'lists', label: 'Holiday lists', href: '/holidays?tab=lists' }] : [])];
  return (
    <>
      <PageHeader title={tab === 'weekly-off' ? 'Weekly off' : tab === 'lists' ? 'Holiday lists' : 'Holiday calendar'} eyebrow={tab === 'calendar' ? String(y) : 'Holiday calendar'}
        description={tab === 'lists'
          ? 'Holiday lists by legal entity or location, with optional holidays. A person gets their location’s list, else their legal entity’s, else the default. Days marked on the calendar tab win over these lists.'
          : tab === 'weekly-off'
          ? (manages ? 'The days off every week. The company weekly off applies to everyone, an HR Workspace can have its own for its people, and one person can have their own from their profile. Every attendance calendar, the leave count and payroll follow it.' : 'Your days off every week, set by HR. Attendance marks them as weekly off (WO) by itself.')
          : 'Every festival, holiday, company event and weekend of the year. Everyone in the company sees the same calendar.'}
        actions={tab === 'calendar' ? (
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-card">
            <Link href={`/holidays?year=${y - 1}`} aria-label="Previous year" className="rounded-lg p-1.5 hover:bg-bg-subtle" data-testid="year-prev"><ChevronLeft className="size-4" /></Link>
            <span className="px-2 text-[0.8125rem] font-semibold tabular" data-testid="calendar-year">{y}</span>
            <Link href={`/holidays?year=${y + 1}`} aria-label="Next year" className="rounded-lg p-1.5 hover:bg-bg-subtle" data-testid="year-next"><ChevronRight className="size-4" /></Link>
          </div>
        ) : undefined} />
      <nav className="mb-5 inline-flex gap-1 rounded-xl border border-border bg-surface p-1 shadow-card" aria-label="Holiday calendar sections" data-testid="holiday-tabs">
        {tabs.map((t) => (
          <Link key={t.key} href={t.href} aria-current={tab === t.key ? 'page' : undefined} data-testid={`holiday-tab-${t.key}`}
            className={cn('rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', tab === t.key ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:bg-bg-subtle')}>{t.label}</Link>
        ))}
      </nav>
      {tab === 'calendar' && (view ? <HolidayCalendar key={y} view={view} focusDate={sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null} /> : <Alert tone="danger" title="The holiday calendar could not be loaded">Try again in a moment.</Alert>)}
      {tab === 'lists' && (lists ? <HolidayListsView calendars={lists} entities={entities ?? []} locations={locations ?? []} /> : <Alert tone="danger" title="The holiday lists could not be loaded">Try again in a moment.</Alert>)}
      {tab === 'weekly-off' && (
        <div className="grid gap-6">
          {(mine || myWfh) && (
            <div className="grid gap-6 lg:grid-cols-2">
              {mine && <PersonWeeklyOffCard view={mine} self />}
              {myWfh && <PersonWfhCard view={myWfh} self />}
            </div>
          )}
          {manages && weekly && <WeeklyOffView data={weekly} timeZone="UTC" />}
          {manages && weekly && <WeeklyOffPeople people={weekly.exceptions} />}
          {!weekly && !mine && <Alert tone="danger" title="The weekly off could not be loaded">Try again in a moment.</Alert>}
        </div>
      )}
    </>
  );
}
