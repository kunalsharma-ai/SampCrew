'use server';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';
import type { ProfileDraft, ProfileUpdate, ProfileUpdateDetail } from '@/lib/types';

const refresh = () => {
  revalidatePath('/profile', 'layout');
  revalidatePath('/approvals');
};

/** The employee submits a section for HR to approve. */
export async function submitProfileUpdateAction(employeeId: string, section: string, data: unknown, note?: string) {
  const r = await act(() => api<ProfileUpdate>(`/profile/${employeeId}/updates`, { method: 'POST', body: { section, data, note: note || null } }), 'Sent to HR for approval. Your current details stay until HR approves.');
  refresh();
  return r;
}

/** The employee keeps a section's new values in their draft; nothing goes to HR until they press Submit. */
export async function saveDraftSectionAction(section: string, data: unknown) {
  const r = await act(() => api<{ draft: ProfileDraft | null }>(`/profile/me/draft/sections/${section}`, { method: 'PUT', body: { data } }), 'Added to your changes. Press "Submit to HR" when you have made all your changes.');
  revalidatePath('/profile', 'layout');
  return r;
}

export async function discardDraftSectionAction(section: string) {
  const r = await act(() => api<{ draft: ProfileDraft | null }>(`/profile/me/draft/sections/${section}`, { method: 'DELETE' }), 'Removed from your changes.');
  revalidatePath('/profile', 'layout');
  return r;
}

export async function discardDraftAction() {
  const r = await act(() => api<{ draft: null }>('/profile/me/draft', { method: 'DELETE' }), 'Your unsent changes were discarded.');
  revalidatePath('/profile', 'layout');
  return r;
}

/** A new photo goes into the draft and replaces the current one once HR approves. */
export async function draftPhotoAction(form: FormData) {
  const r = await act(() => apiForm<{ draft: ProfileDraft | null }>('/profile/me/draft/photo', form, { method: 'PUT' }), 'New photo added to your changes.');
  revalidatePath('/profile', 'layout');
  return r;
}

/** Everything in the draft goes to HR as one request. */
export async function submitDraftAction(note?: string) {
  const r = await act(() => api<ProfileUpdate>('/profile/me/draft/submit', { method: 'POST', body: { note: note || null } }), 'Sent to HR as one request. Your current details stay until HR approves.');
  refresh();
  return r;
}

/** HR changes someone else's section directly. */
export async function editProfileSectionAction(employeeId: string, section: string, data: unknown) {
  const r = await act(() => api<{ updated: string[] }>(`/profile/${employeeId}/sections/${section}`, { method: 'PUT', body: data }), 'Saved. The employee has been told.');
  refresh();
  revalidatePath(`/employees/${employeeId}`);
  return r;
}

export async function cancelProfileUpdateAction(id: string) {
  const r = await act(() => api<ProfileUpdate>(`/profile/updates/${id}/cancel`, { method: 'POST' }), 'Update withdrawn.');
  refresh();
  return r;
}

export async function decideProfileUpdateAction(id: string, decision: 'approve' | 'reject' | 'request_info', remarks?: string, fields?: Record<string, { decision: 'approve' | 'reject'; reason?: string | null }>) {
  const split = fields && Object.values(fields).some((f) => f.decision === 'reject') && Object.values(fields).some((f) => f.decision === 'approve');
  const msg = split ? 'Decided. The approved changes are on the record and the employee has your reasons for the rest.' : { approve: 'Approved. The employee record is updated and the employee told.', reject: 'Rejected. The employee has your reason.', request_info: 'Sent back to the employee with your question.' }[decision];
  const r = await act(() => api<ProfileUpdateDetail>(`/profile/updates/${id}/decide`, { method: 'POST', body: { decision, remarks: remarks || null, ...(fields ? { fields } : {}) } }), msg);
  refresh();
  return r;
}

/** Uploads a certificate or proof into the employee's documents and returns its id, for linking from the profile. */
export async function uploadProfileDocumentAction(employeeId: string, form: FormData) {
  return act(() => apiForm<{ id: string; title: string; fileName: string }>(`/employees/${employeeId}/documents`, form));
}

/** HR or the Super Workspace changes job and reporting details from the profile (1 December 2026). */
export async function editProfessionalAction(employeeId: string, body: Record<string, unknown>) {
  const r = await act(() => api<{ updated: string[] }>(`/profile/${employeeId}/professional`, { method: 'PUT', body }), 'Saved. The job history is updated and the employee has been told.');
  refresh();
  revalidatePath(`/employees/${employeeId}`);
  revalidatePath('/organization-hierarchy');
  return r;
}
