'use server';
import type { AccessSyncEventView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Sends a failed or waiting change again now (Super Workspace). */
export async function retrySyncAction(id: string) {
  const r = await act(() => api<AccessSyncEventView>(`/access/sync/${id}/retry`, { method: 'POST' }), 'Sent again.');
  revalidatePath('/settings/sync-status');
  return r;
}
