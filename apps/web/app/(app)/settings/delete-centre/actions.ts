'use server';
import type { BulkDeleteInput, BulkDeleteResult, ClearEmployeeFieldsInput, ClearEmployeeFieldsResult, DeleteCentreItem, DeleteCentreKind, EmployeeFieldsView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Deletes the ticked records of a kind, or every record of it (the password was typed just before). */
export async function bulkDeleteAction(input: BulkDeleteInput) {
  const r = await act(() => api<BulkDeleteResult>('/delete-centre/delete', { method: 'POST', body: input }));
  revalidatePath('/settings/delete-centre');
  revalidatePath('/settings/recently-deleted');
  return r;
}

/** Finds employees by name or code for the Employee fields tab. */
export async function findEmployeesAction(q: string) {
  return act(() => api<{ kind: DeleteCentreKind; items: DeleteCentreItem[]; total: number }>(`/delete-centre/kinds/employee?${new URLSearchParams({ q, pageSize: '20' })}`));
}

/** One employee's clearable fields with what is saved now. */
export async function employeeFieldsAction(employeeId: string) {
  return act(() => api<EmployeeFieldsView>(`/delete-centre/employee-fields/${employeeId}`));
}

/** Clears the chosen fields on the chosen employees, or on everyone. */
export async function clearFieldsAction(input: ClearEmployeeFieldsInput) {
  const r = await act(() => api<ClearEmployeeFieldsResult>('/delete-centre/employee-fields/clear', { method: 'POST', body: input }));
  revalidatePath('/settings/delete-centre');
  revalidatePath('/settings/recently-deleted');
  return r;
}
