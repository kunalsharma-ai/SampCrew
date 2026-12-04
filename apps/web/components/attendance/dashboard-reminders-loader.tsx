import type { CheckInReminder, CompOffEligibleDay } from '@crew/contracts';
import { loadOptional } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { DashboardReminders } from './dashboard-reminders';

/** Loads the dashboard pop-ups (check-in reminder, comp-off to apply for) for a person with an employee record. */
export async function DashboardRemindersLoader({ me }: { me: Me }) {
  if (!me.employee || !me.features.includes('attendance_basic')) return null;
  const [checkIn, compOff] = await Promise.all([
    can(me, 'attendance:punch') ? loadOptional<{ reminder: CheckInReminder | null }>('/attendance/check-in-reminder') : null,
    me.features.includes('leave') ? loadOptional<{ available: boolean; days: CompOffEligibleDay[] }>('/leave/comp-off/eligible') : null,
  ]);
  const days = compOff?.available ? compOff.days : [];
  if (!checkIn?.reminder && !days.length) return null;
  return <DashboardReminders checkIn={checkIn?.reminder ?? null} compOff={days} timeZone={me.tenant.timezone} />;
}
