'use server';
import type { AudienceInput } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';
import type { Person } from './types';

export async function peopleAction(q: string) {
  return act(() => api<{ items: Person[] }>(`/communication/people?q=${encodeURIComponent(q)}`));
}

export async function previewAudienceAction(body: AudienceInput) {
  return act(() => api<{ count: number; label: string; sample: string[] }>('/communication/audience/preview', { method: 'POST', body }));
}

export async function saveGroupAction(id: string | null, body: { name: string; description: string; membershipIds: string[] }) {
  const r = await act(() => api<{ id: string }>(id ? `/communication/groups/${id}` : '/communication/groups', { method: id ? 'PUT' : 'POST', body }), 'Group saved.');
  revalidatePath('/announcements/manage/groups');
  return r;
}

export async function archiveGroupAction(id: string) {
  const r = await act(() => api(`/communication/groups/${id}`, { method: 'DELETE' }), 'Group removed.');
  revalidatePath('/announcements/manage/groups');
  return r;
}
