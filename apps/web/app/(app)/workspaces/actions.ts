'use server';
import type { WorkspaceMenuInput, WorkspaceMenuView, EmployeeDefaultsView, EmployeeWorkspaceDetail, FieldRulesView, FieldState, HrWorkspaceControlDetail } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const refresh = () => revalidatePath('/workspaces', 'layout');

/** Gives a person sections beyond the predefined set, or takes some away (Super Workspace). */
export async function setSectionsAction(employeeId: string, change: { add: string[]; remove: string[] }, version: number) {
  const r = await act(() => api<EmployeeWorkspaceDetail>(`/workspace-control/employees/${employeeId}/sections`, { method: 'PUT', body: { ...change, version } }), change.add.length ? 'Given. They see it on their next page.' : 'Taken away. Nothing they saved there was deleted.');
  refresh();
  return r;
}

/** The modules an HR Workspace gets. */
export async function setHrFeaturesAction(id: string, features: string[], version: number) {
  const r = await act(() => api<HrWorkspaceControlDetail>(`/workspace-control/hr-workspaces/${id}/features`, { method: 'PUT', body: { features, version } }), 'Saved. Its admins and people see the change on their next page.');
  refresh();
  revalidatePath('/hr-workspaces', 'layout');
  return r;
}

/** The predefined set every Employee Workspace gets (null: SampCrew's). */
export async function setDefaultsAction(sections: string[] | null) {
  const r = await act(() => api<EmployeeDefaultsView>('/workspace-control/employee-defaults', { method: 'PUT', body: { sections } }), sections === null ? 'Back to the SampCrew basics.' : 'Saved. Every Employee Workspace and My Day follows it now.');
  refresh();
  return r;
}

/** Field rules for every HR Workspace ('all') or one. */
export async function setFieldRulesAction(scope: string, fields: Record<string, FieldState | null>) {
  const r = await act(() => api<FieldRulesView>(`/workspace-control/field-rules?scope=${encodeURIComponent(scope)}`, { method: 'PUT', body: { fields } }), 'Field rules saved. The Add Employee form follows them now.');
  refresh();
  return r;
}

/** Emails the person a link to choose a new password. */
export async function sendPasswordResetAction(membershipId: string) {
  return act(() => api<{ sent: boolean; email: string }>(`/workspace-control/logins/${membershipId}/password-reset`, { method: 'POST' }), 'Sent. They get an email with a link to choose a new password.');
}

/** The Employee Workspace and HR Workspace menus (Menu management, issue #102). */
export async function setMenuAction(input: WorkspaceMenuInput) {
  const r = await act(() => api<WorkspaceMenuView>('/workspace-control/menu', { method: 'PUT', body: input }), 'Menu saved. Everyone sees it on their next page.');
  refresh();
  revalidatePath('/', 'layout');
  return r;
}
