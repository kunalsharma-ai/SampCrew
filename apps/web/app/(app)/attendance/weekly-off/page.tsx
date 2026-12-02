import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { WeeklyOffView, type WeeklyOffData } from './weekly-off-view';

export const metadata: Metadata = { title: 'Weekly off' };

/**
 * Weekly off (1 December 2026): the Super Workspace sets the company's off days, any weekdays and only some weeks of
 * the month if wanted; HR Workspaces set their own people's (while the Super Workspace allows it). Every attendance
 * view, the leave count and payroll follow it from its start date.
 */
export default async function WeeklyOffPage() {
  const [me, data] = await Promise.all([load<Me>('/me'), load<WeeklyOffData>('/attendance/weekly-off')]);
  const level = data.canEditCompany ? 'Super Workspace' : data.hrWorkspaces.some((g) => g.canEdit) ? 'HR Workspace' : 'Employee Workspace';
  return (
    <>
      <PageHeader
        eyebrow={`${level} · Attendance`}
        title="Weekly off"
        description="Choose which days are off. Nothing is fixed to Saturday and Sunday: pick any days, and for a day only some weeks of the month if you like (for example the 2nd and 4th Saturday). Every attendance calendar, dashboard, the leave count and payroll follow it."
        actions={<Link className="text-sm font-medium text-accent hover:underline" href="/attendance">Back to attendance</Link>}
      />
      <WeeklyOffView data={data} timeZone={me.tenant.timezone} />
    </>
  );
}
