'use server';
import type { OrgNodeInput, OrgPersonView, RoleTag } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const refresh = () => {
  revalidatePath('/organization-hierarchy');
};

type NodeBody = Omit<OrgNodeInput, 'employeeId' | 'name' | 'title' | 'departmentId' | 'description' | 'tone'> & Partial<Pick<OrgNodeInput, 'employeeId' | 'name' | 'title' | 'departmentId' | 'description' | 'tone'>>;

export async function addNodeAction(body: NodeBody) {
  const r = await act(() => api<{ id: string }>('/org-hierarchy/nodes', { method: 'POST', body }), 'Added to the hierarchy.');
  refresh();
  return r;
}

export async function saveNodeAction(id: string, body: NodeBody) {
  const r = await act(() => api<{ id: string }>(`/org-hierarchy/nodes/${id}`, { method: 'PUT', body }), 'Saved.');
  refresh();
  return r;
}

export async function moveNodeAction(id: string, parentId: string | null, position: number) {
  const r = await act(() => api<{ id: string }>(`/org-hierarchy/nodes/${id}/move`, { method: 'PUT', body: { parentId, position } }), 'Moved.');
  refresh();
  return r;
}

export async function removeNodeAction(id: string, branch: boolean) {
  const r = await act(() => api<{ removed: number }>(`/org-hierarchy/nodes/${id}?branch=${branch ? 1 : 0}`, { method: 'DELETE' }), branch ? 'Branch removed.' : 'Removed. Anyone under it moved up a level.');
  refresh();
  return r;
}

export async function saveChartSettingsAction(title: string, tagline: string | null) {
  const r = await act(() => api('/org-hierarchy/settings', { method: 'PUT', body: { title, tagline } }), 'Saved.');
  refresh();
  return r;
}

export async function generateChartAction(groupByDepartment: boolean) {
  const r = await act(() => api<{ boxes: number }>('/org-hierarchy/generate', { method: 'POST', body: { groupByDepartment, replace: true } }), 'Hierarchy started from your departments and reporting lines.');
  refresh();
  return r;
}

export async function searchPeopleAction(q: string) {
  return act(() => api<(OrgPersonView & { onChart: boolean })[]>(`/org-hierarchy/candidates${q ? `?q=${encodeURIComponent(q)}` : ''}`));
}

/** A person's role tags, from the hierarchy, the profile or the employee record. */
export async function saveRoleTagsAction(employeeId: string, tags: RoleTag[]) {
  const r = await act(() => api<{ roleTags: RoleTag[] }>(`/org-hierarchy/role-tags/${employeeId}`, { method: 'PUT', body: { tags } }), 'Role tags saved. They show next to the name everywhere.');
  refresh();
  revalidatePath('/profile', 'layout');
  revalidatePath(`/employees/${employeeId}`);
  revalidatePath('/employees');
  return r;
}
