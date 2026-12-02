'use server';
import type { AccessSyncEventView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

export async function retrySyncAction(id: string) {
  const r = await act(() => api<AccessSyncEventView>(`/platform/access-sync/${id}/retry`, { method: 'POST' }), 'Sent again.');
  revalidatePath('/sync');
  return r;
}
