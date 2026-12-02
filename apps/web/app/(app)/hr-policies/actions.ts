'use server';
import type { PolicyAdminDetail, PolicyConcernKind, PolicyFileView, PolicyInput, PolicyObservationInput, PolicyPublishInput, PolicySettingsInput } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';

const refresh = (id?: string) => {
  revalidatePath('/hr-policies');
  if (id) {
    revalidatePath(`/hr-policies/${id}`);
    revalidatePath(`/hr-policies/manage/${id}`);
  }
};

// Everyone ------------------------------------------------------------------------------------------------------------

/** Submit Acknowledgment: the ticked policies (at the version shown) and the declaration. */
export async function acknowledgeAction(items: { policyId: string; version: number }[], declaration: boolean, selectAll: boolean) {
  const r = await act(
    () => api<{ receipt: string; acknowledged: number; at: string; policies: { code: string; version: number }[] }>('/hr-policies/acknowledge', { method: 'POST', body: { items, declaration, selectAll } }),
  );
  refresh();
  for (const i of items) revalidatePath(`/hr-policies/${i.policyId}`);
  return r;
}

/** The policy is still open on screen: the server adds the time since the last ping. */
export async function pingAction(viewId: string) {
  return act(() => api<{ seconds: number }>(`/hr-policies/views/${viewId}/ping`, { method: 'POST' }));
}

export async function raiseConcernAction(policyId: string, clauseId: string | null, kind: PolicyConcernKind, message: string) {
  const r = await act(() => api('/hr-policies/concerns', { method: 'POST', body: { policyId, clauseId, kind, message } }), 'Sent. HR will reply here; the policy is not marked acknowledged while your concern is open.');
  refresh(policyId);
  return r;
}

export async function replyConcernAction(id: string, response: string, status: 'answered' | 'closed') {
  const r = await act(() => api(`/hr-policies/concerns/${id}`, { method: 'PUT', body: { response, status } }), status === 'closed' ? 'Replied and closed.' : 'Reply sent.');
  refresh();
  return r;
}

export async function commentObservationAction(id: string, comment: string) {
  const r = await act(() => api(`/hr-policies/observations/${id}/comment`, { method: 'PUT', body: { comment } }), 'Your comment is saved with the observation.');
  refresh();
  return r;
}

// Managers ------------------------------------------------------------------------------------------------------------

export async function createPolicyAction(body: PolicyInput) {
  const r = await act(() => api<PolicyAdminDetail>('/hr-policies/admin', { method: 'POST', body }), 'Draft saved.');
  refresh();
  return r;
}

export async function savePolicyAction(id: string, body: PolicyInput) {
  const r = await act(() => api<PolicyAdminDetail>(`/hr-policies/admin/${id}`, { method: 'PUT', body }), 'Saved. People see content changes once you publish a new version.');
  refresh(id);
  return r;
}

export async function fromTemplateAction(templateKey: string, stateCodes: string[], establishment: string) {
  const r = await act(() => api<PolicyAdminDetail>('/hr-policies/admin/from-template', { method: 'POST', body: { templateKey, stateCodes, establishment } }), 'Draft created from the template. Check it against your company before publishing.');
  refresh();
  return r;
}

export async function quickPolicyAction(id: string, patch: { visible?: boolean; priority?: 'mandatory' | 'optional' }) {
  const r = await act(() => api(`/hr-policies/admin/${id}/quick`, { method: 'PUT', body: patch }), 'Saved.');
  refresh(id);
  return r;
}

export async function reviewPolicyAction(id: string, action: 'send' | 'approve' | 'request_changes', note: string) {
  const msg = action === 'send' ? 'Sent to the Super Workspace for review.' : action === 'approve' ? 'Approved.' : 'Sent back with your note.';
  const r = await act(() => api<PolicyAdminDetail>(`/hr-policies/admin/${id}/review`, { method: 'POST', body: { action, note } }), msg);
  refresh(id);
  return r;
}

export async function publishPolicyAction(id: string, body: PolicyPublishInput) {
  const r = await act(() => api<PolicyAdminDetail & { salaryReview: string | null }>(`/hr-policies/admin/${id}/publish`, { method: 'POST', body }), 'Published.');
  refresh(id);
  return r;
}

export async function policyStatusAction(id: string, action: 'unpublish' | 'archive' | 'restore') {
  const msg = action === 'unpublish' ? 'Unpublished: back to draft. Versions and acknowledgments stay.' : action === 'archive' ? 'Archived. Versions and acknowledgments stay.' : 'Restored as a draft.';
  const r = await act(() => api(`/hr-policies/admin/${id}/status`, { method: 'POST', body: { action } }), msg);
  refresh(id);
  return r;
}

export async function duplicatePolicyAction(id: string) {
  const r = await act(() => api<PolicyAdminDetail>(`/hr-policies/admin/${id}/duplicate`, { method: 'POST' }), 'Copied into a new draft.');
  refresh();
  return r;
}

export async function deletePolicyAction(id: string) {
  const r = await act(() => api<{ deleted: boolean; versionsKept: number }>(`/hr-policies/admin/${id}`, { method: 'DELETE' }), 'Deleted. Its versions and acknowledgments stay in the history.');
  refresh(id);
  return r;
}

export async function uploadPolicyFileAction(id: string, form: FormData) {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false as const, message: 'Choose a file' };
  const out = new FormData();
  out.set('file', file, file.name);
  const r = await act(() => apiForm<PolicyFileView>(`/hr-policies/admin/${id}/files`, out), 'Attached.');
  refresh(id);
  return r;
}

export async function removePolicyFileAction(id: string, fileId: string) {
  const r = await act(() => api(`/hr-policies/admin/${id}/files/${fileId}`, { method: 'DELETE' }), 'Attachment removed.');
  refresh(id);
  return r;
}

export async function versionAction(id: string, version: number) {
  return act(() => api<{ version: number; publishedAt: string; publishedBy: string | null; changeSummary: string; freshAck: boolean; diff: { added: string[]; changed: string[]; removed: string[] }; snapshot: { title: string; clauses: { id: string; code: string; title: string; body: string }[] }; previous: { clauses: { id: string; code: string; title: string; body: string }[] } | null; acknowledgments: number }>(`/hr-policies/admin/${id}/versions/${version}`));
}

export async function saveSettingsAction(body: PolicySettingsInput) {
  const r = await act(() => api('/hr-policies/settings', { method: 'PUT', body }), 'Settings saved.');
  refresh();
  return r;
}

export async function observeAction(body: PolicyObservationInput) {
  const r = await act(() => api('/hr-policies/observations', { method: 'POST', body }), 'Observation recorded. The employee can read it and add a comment.');
  refresh();
  return r;
}

export async function salaryReviewDoneAction(id: string, note: string) {
  const r = await act(() => api(`/hr-policies/salary-reviews/${id}/done`, { method: 'POST', body: { note } }), 'Marked reviewed.');
  refresh();
  return r;
}
