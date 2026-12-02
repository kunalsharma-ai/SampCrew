'use server';
import type { RestoreResult } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Puts a delete back: what it removed comes back, what it changed gets its old values. */
export async function restoreAction(id: string) {
  const r = await act(() => api<RestoreResult>(`/deleted/${id}/restore`, { method: 'POST' }), 'Restored.');
  revalidatePath('/settings/recently-deleted');
  revalidatePath('/settings/delete-centre');
  return r;
}

/** Deletes it for good now, files included (Super Workspace; the password was typed just before). */
export async function purgeAction(id: string) {
  const r = await act(() => api<{ purged: true }>(`/deleted/${id}`, { method: 'DELETE' }), 'Deleted for good.');
  revalidatePath('/settings/recently-deleted');
  return r;
}
