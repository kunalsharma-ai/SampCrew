import type { ScheduleCalendarDay, WorkScheduleView } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { ScheduleCalendar } from '@/components/schedule-calendar';
import { ApiError, api, load } from '@/lib/api';
import { can, isAdminLevel } from '@/lib/nav';
import { todayIn } from '@/lib/time';
import type { Me } from '@/lib/types';
import { ScheduleView } from './schedule-view';

export const metadata: Metadata = { title: 'Work schedule & holidays' };

const monthOf = (m: string | undefined, today: string) => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7));
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * Work schedule & holiday management (issue #93): HR Workspace and the Super Workspace mark holidays, weekly offs,
 * work from home and special working days for everyone, selected people or one person. A person's month is shown
 * below the list exactly as their own attendance calendar shows it.
 */
export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ type?: string; employeeId?: string; month?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>('/me');
  if (!isAdminLevel(me) || !can(me, 'shifts:manage')) {
    return (
      <>
        <PageHeader title="Work schedule & holidays" />
        <Alert tone="info">Work schedules and holidays are managed by HR Workspace and the Super Workspace. Your own holidays, weekly offs and work from home days are on your Attendance page.</Alert>
      </>
    );
  }
  const today = todayIn(me.tenant.timezone);
  const month = monthOf(sp.month, today);
  const entries = await load<WorkScheduleView[]>('/attendance/schedules');
  let preview: { employeeId: string; days: ScheduleCalendarDay[] } | null = null;
  let previewError: string | null = null;
  if (sp.employeeId && /^[0-9a-f-]{36}$/.test(sp.employeeId)) {
    try {
      preview = await api(`/attendance/schedules/calendar?from=${month}-01&to=${lastDay(month)}&employeeId=${sp.employeeId}`);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      previewError = e.message;
    }
  }
  const level = me.levels?.super ? 'Super Workspace' : 'HR Workspace';
  return (
    <>
      <PageHeader
        eyebrow={level}
        title="Work schedule & holidays"
        description="Weekly offs, public and company holidays, work from home and special working days, for everyone you look after, selected people or one person. Attendance, leave and every calendar follow them at once."
      />
      <ScheduleView entries={entries} filter={sp.type ?? 'all'} month={month} previewEmployeeId={sp.employeeId ?? null} companyWide={Boolean(me.levels?.super || me.levels?.companyHr)} />
      {previewError && <Alert tone="danger" className="mt-6">{previewError}</Alert>}
      {preview && (
        <div className="mt-6">
          <ScheduleCalendar
            days={preview.days}
            today={today}
            testId="schedule-preview"
            title={`Calendar for ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))}`}
            description="This person's month as their own Attendance page shows it: the holiday calendar and weekly offs, with the entries above on top."
          />
        </div>
      )}
    </>
  );
}
