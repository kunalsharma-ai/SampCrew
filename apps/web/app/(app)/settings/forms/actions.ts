'use server';
import type { FormManagersView, FormView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Saves a form's fields (and, for Add Employee, the work email domains). */
export async function saveFormAction(key: string, body: Record<string, unknown>) {
  const r = await act(() => api<FormView>(`/forms/${encodeURIComponent(key)}`, { method: 'PUT', body }), 'Saved. The form shows it straight away for every HR Workspace and Employee Workspace.');
  revalidatePath('/settings/forms');
  return r;
}

/** Hands Form management to an HR Workspace, or takes it back (Super Workspace only). */
export async function setFormManagerAction(groupId: string, on: boolean) {
  const r = await act(() => api<FormManagersView>('/forms/managers', { method: 'PUT', body: { groupId, on } }), on ? 'Form management handed over.' : 'Form management taken back.');
  revalidatePath('/settings/forms');
  revalidatePath('/settings/workspace-permissions');
  return r;
}

/** The text of the "i" button of one custom field. */
export async function saveCustomInfoAction(key: string, field: string, info: string | null) {
  const r = await act(() => api<FormView>(`/forms/${encodeURIComponent(key)}/custom-info/${encodeURIComponent(field)}`, { method: 'PUT', body: { info } }), 'Saved.');
  revalidatePath('/settings/forms');
  return r;
}
