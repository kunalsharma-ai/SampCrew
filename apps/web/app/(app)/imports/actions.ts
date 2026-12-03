'use server';
import type { ImportJobView, ImportMappingInput, ImportRowView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';

export async function uploadImportAction(form: FormData, type: string, list: string | null) {
  const qs = new URLSearchParams({ type });
  if (list) qs.set('list', list);
  return act(() => apiForm<ImportJobView>(`/imports?${qs}`, form));
}

export async function saveMappingAction(id: string, body: ImportMappingInput) {
  const r = await act(() => api<ImportJobView>(`/imports/${id}/mapping`, { method: 'PUT', body }));
  revalidatePath(`/imports/${id}`);
  return r;
}

export async function validateImportAction(id: string) {
  return act(() => api<ImportJobView>(`/imports/${id}/validate`, { method: 'POST' }));
}

export async function importRowsAction(id: string, status: string, page: number) {
  return act(() => api<{ total: number; page: number; pageSize: number; rows: ImportRowView[] }>(`/imports/${id}/rows?status=${encodeURIComponent(status)}&page=${page}&pageSize=50`));
}

export async function decideRowsAction(id: string, decisions: { row: number; decision: 'skip' | 'update' | 'create' }[]) {
  return act(() => api<ImportJobView>(`/imports/${id}/decisions`, { method: 'PUT', body: { decisions } }));
}

export async function runImportAction(id: string) {
  const r = await act(() => api<ImportJobView>(`/imports/${id}/run`, { method: 'POST' }));
  revalidatePath('/imports');
  return r;
}

export async function cancelImportAction(id: string) {
  const r = await act(() => api<ImportJobView>(`/imports/${id}/cancel`, { method: 'POST' }), 'Cancelled. Rows already imported are kept.');
  revalidatePath('/imports');
  return r;
}

export async function importJobAction(id: string) {
  return act(() => api<ImportJobView>(`/imports/${id}`));
}

export async function guessColumnAction(id: string, column: number) {
  return act(() => api<{ column: number; header: string; type: string; options: string[] }>(`/imports/${id}/columns/${column}/guess`));
}

// Invitations after an employee import (Add Employee redesign, 1 December 2026) --------------------------------------

export type ImportedPerson = { id: string; displayName: string; employeeCode: string; workEmail: string | null; hasPersonalEmail?: boolean; membershipId: string | null; invitedAt?: string | null };

/** The people one import added, to invite. */
export async function importedPeopleAction(jobId: string) {
  return act(async () => {
    const out: ImportedPerson[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 20; i++) {
      const qs = new URLSearchParams({ importId: jobId, limit: '200' });
      if (cursor) qs.set('cursor', cursor);
      const page = await api<{ items: ImportedPerson[]; nextCursor: string | null }>(`/employees?${qs}`);
      out.push(...page.items);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    return out;
  });
}

export async function bulkInviteAction(body: { employeeIds: string[]; deliverTo: 'work' | 'personal' | 'both'; documentItemIds: string[] }) {
  const r = await act(() => api<{ sent: number; failed: number; skipped: number; mailReady: boolean; finishedAt: string; results: { employeeId: string; name: string | null; ok: boolean; skipped: boolean; message: string | null; emails: string[] }[] }>('/employees/invitations', { method: 'POST', body }));
  revalidatePath('/employees');
  return r;
}
