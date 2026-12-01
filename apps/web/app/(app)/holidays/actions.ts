'use server';
import type { CalendarMark, CalendarMarkInput, HolidayCalendarSettings } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Marks a day (or a few) on the holiday calendar, or changes a mark. Attendance and every calendar follow it. */
export async function saveMarkAction(id: string | null, body: CalendarMarkInput) {
  const r = await act(
    () => api<CalendarMark>(id ? `/holiday-calendar/marks/${id}` : '/holiday-calendar/marks', { method: id ? 'PUT' : 'POST', body }),
    id ? 'Saved. Everyone sees the change on their calendar.' : 'Marked. Everyone it covers sees it on their calendar and dashboard.',
  );
  if (r.ok) revalidatePath('/', 'layout');
  return r;
}

export async function removeMarkAction(id: string) {
  const r = await act(() => api(`/holiday-calendar/marks/${id}`, { method: 'DELETE' }), 'Removed. The day is back to normal.');
  if (r.ok) revalidatePath('/', 'layout');
  return r;
}

/** Super Workspace: who may mark days and which greetings show. */
export async function saveCalendarSettingsAction(body: HolidayCalendarSettings) {
  const r = await act(() => api<HolidayCalendarSettings>('/holiday-calendar/settings', { method: 'PUT', body }), 'Saved.');
  if (r.ok) revalidatePath('/holidays');
  return r;
}
