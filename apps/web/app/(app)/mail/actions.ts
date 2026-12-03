'use server';
import type { MailDraftView, MailFolderView, MailMessageSummary, MailMessageView, MailThreadView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const PAGE = '/mail';
const enc = encodeURIComponent;

export async function openMessageAction(accountId: string, id: string) {
  return act(() => api<MailMessageView>(`/mail/${accountId}/messages/${id}`));
}
export async function openThreadAction(accountId: string, threadKey: string) {
  return act(() => api<MailThreadView>(`/mail/${accountId}/threads/${enc(threadKey)}`));
}
export async function listMessagesAction(accountId: string, folder: string, q: string, unread: boolean, before?: string) {
  const qs = new URLSearchParams({ folder, ...(q ? { q } : {}), ...(unread ? { unread: 'true' } : {}), ...(before ? { before } : {}) });
  return act(() => api<{ messages: MailMessageSummary[]; next: string | null; folder: string }>(`/mail/${accountId}/messages?${qs.toString()}`));
}
export async function setFlagsAction(accountId: string, id: string, flags: { seen?: boolean; flagged?: boolean }) {
  return act(() => api<MailMessageSummary>(`/mail/${accountId}/messages/${id}/flags`, { method: 'POST', body: flags }));
}
export async function trashAction(accountId: string, id: string) {
  const r = await act(() => api<{ ok: true; where: string }>(`/mail/${accountId}/messages/${id}/trash`, { method: 'POST', body: {} }), 'Deleted.');
  revalidatePath(PAGE);
  return r;
}
export async function moveAction(accountId: string, id: string, folder: string) {
  const r = await act(() => api<MailMessageSummary>(`/mail/${accountId}/messages/${id}/move`, { method: 'POST', body: { folder } }), `Moved to ${folder}.`);
  revalidatePath(PAGE);
  return r;
}
export async function createFolderAction(accountId: string, name: string) {
  const r = await act(() => api<MailFolderView[]>(`/mail/${accountId}/folders`, { method: 'POST', body: { name } }), 'Folder created.');
  revalidatePath(PAGE);
  return r;
}
export async function syncMailboxAction(accountId: string) {
  const r = await act(() => api<{ ok: boolean; message: string; fetched: number }>(`/mail/${accountId}/sync`, { method: 'POST', body: {} }));
  revalidatePath(PAGE);
  return r;
}
export async function sendMailAction(accountId: string, input: Record<string, unknown>) {
  const r = await act(() => api<{ message: MailMessageSummary; queued: true }>(`/mail/${accountId}/send`, { method: 'POST', body: input }), 'Sent. It is on its way.');
  revalidatePath(PAGE);
  return r;
}
export async function listDraftsAction(accountId: string) {
  return act(() => api<MailDraftView[]>(`/mail/${accountId}/drafts`));
}
export async function saveDraftAction(accountId: string, draftId: string | null, input: Record<string, unknown>) {
  return act(() => api<MailDraftView>(draftId ? `/mail/${accountId}/drafts/${draftId}` : `/mail/${accountId}/drafts`, { method: draftId ? 'PUT' : 'POST', body: input }), 'Draft saved.');
}
export async function discardDraftAction(accountId: string, draftId: string) {
  return act(() => api(`/mail/${accountId}/drafts/${draftId}`, { method: 'DELETE' }), 'Draft discarded.');
}
