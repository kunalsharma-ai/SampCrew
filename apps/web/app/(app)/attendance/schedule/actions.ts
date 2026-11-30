'use server';
import type { WorkScheduleInput, WorkScheduleView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Adds a schedule entry, or replaces every field of one (issue #93). Attendance days it touches are recomputed. */
export async function saveScheduleAction(id: string | null, body: WorkScheduleInput) {
  const r = await act(
    () => api<WorkScheduleView>(id ? `/attendance/schedules/${id}` : '/attendance/schedules', { method: id ? 'PUT' : 'POST', body }),
    id ? 'Saved. Calendars and attendance follow the change.' : 'Added. The people it covers see it on their calendars.',
  );
  if (r.ok) revalidatePath('/attendance/schedule');
  return r;
}

export async function removeScheduleAction(id: string) {
  const r = await act(() => api(`/attendance/schedules/${id}`, { method: 'DELETE' }), 'Removed. Those days follow the holiday calendar and weekly offs again.');
  if (r.ok) revalidatePath('/attendance/schedule');
  return r;
}

/** The people the signed-in HR person may give an entry to. */
export async function schedulePeopleAction(q: string) {
  return act(() => api<{ id: string; name: string; code: string }[]>(`/attendance/schedules/people?q=${encodeURIComponent(q)}`));
}
