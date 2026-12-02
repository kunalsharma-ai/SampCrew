'use server';
import type { EmployeeFilterDropdown, EmployeeFiltersSettings, EmployeeFiltersView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

export async function saveEmployeeFiltersAction(body: EmployeeFiltersSettings & { rev: number }) {
  const r = await act(() => api<EmployeeFiltersView>('/employee-filters', { method: 'PUT', body }), 'Saved. The Employees list shows the new filters.');
  revalidatePath('/settings/employee-filters');
  revalidatePath('/employees');
  return r;
}

export async function resetEmployeeFiltersAction(dropdown?: EmployeeFilterDropdown) {
  const r = await act(() => api<EmployeeFiltersView>('/employee-filters/reset', { method: 'POST', body: dropdown ? { dropdown } : {} }), 'Back to the SampCrew defaults.');
  revalidatePath('/settings/employee-filters');
  revalidatePath('/employees');
  return r;
}
