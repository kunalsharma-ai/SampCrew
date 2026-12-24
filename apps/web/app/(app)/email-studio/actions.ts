'use server';
import type { StudioBrandingInput, StudioRuleInput, StudioTemplateBody, StudioTemplateDetail } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';
import { inlineEmailImages } from '@/lib/inline-email-images';

const PAGE = '/email-studio';
const done = <T>(r: T) => {
  revalidatePath(PAGE, 'layout');
  return r;
};
const post = (body: unknown) => ({ method: 'POST', body });
const put = (body: unknown) => ({ method: 'PUT', body });

export type MessageStatus = { id: string; to: string; status: string; error: string | null; sentAt: string | null; via: string | null; from: string | null; attempts: number };

// Templates -------------------------------------------------------------------------------------------------------------
export async function createTemplateAction(input: StudioTemplateBody & { eventKey: string | null; category: string; sourceId: string | null }) {
  return done(await act(() => api<StudioTemplateDetail>('/email-studio/templates', post(input)), 'Template created.'));
}
export async function duplicateTemplateAction(id: string) {
  return done(await act(() => api<StudioTemplateDetail>(`/email-studio/templates/${encodeURIComponent(id)}/duplicate`, post({})), 'Copied.'));
}
export async function saveTemplateAction(id: string, input: StudioTemplateBody & { mode: 'draft' | 'activate'; version?: number }) {
  return done(await act(() => api<StudioTemplateDetail>(`/email-studio/templates/${encodeURIComponent(id)}`, put(input))));
}
export async function templateStatusAction(id: string, status: 'active' | 'inactive') {
  return done(
    await act(
      () => api<StudioTemplateDetail>(`/email-studio/templates/${encodeURIComponent(id)}/status`, post({ status })),
      status === 'active' ? 'Template switched on.' : 'Template switched off: SampCrew’s standard design is used.',
    ),
  );
}
export async function restoreVersionAction(id: string, version: number) {
  return done(
    await act(
      () => api<StudioTemplateDetail>(`/email-studio/templates/${encodeURIComponent(id)}/restore/${version}`, post({})),
      `Version ${version} is back in the editor. Activate it to make it live.`,
    ),
  );
}
export async function deleteTemplateAction(id: string) {
  return done(await act(() => api(`/email-studio/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Deleted.'));
}
export async function defaultTemplateAction(eventKey: string) {
  return act(() => api<StudioTemplateBody & { id: string; scope: string }>(`/email-studio/defaults/${encodeURIComponent(eventKey)}`));
}
export async function previewAction(input: StudioTemplateBody & { eventKey: string | null; membershipId: string | null }) {
  return act(async () => {
    const r = await api<{ subject: string; html: string; text: string; unknown: string[] }>('/email-studio/preview', post(input));
    return { ...r, html: await inlineEmailImages(r.html) };
  });
}
export async function testSendAction(id: string, to: string[]) {
  return act(() => api<{ ids: string[] }>(`/email-studio/templates/${encodeURIComponent(id)}/test`, post({ to })));
}
export async function messageStatusAction(ids: string[]) {
  return act(() => api<MessageStatus[]>(`/email-studio/messages?ids=${ids.map(encodeURIComponent).join(',')}`));
}
export async function peopleAction(q: string) {
  return act(() => api<{ membershipId: string; name: string; email: string | null }[]>(`/email-studio/people?q=${encodeURIComponent(q)}`));
}

// Approvals and switches ------------------------------------------------------------------------------------------------
export async function decideAction(id: string, approve: boolean, note?: string) {
  return done(
    await act(() => api<StudioTemplateDetail>(`/email-studio/approvals/${id}`, post({ approve, note })), approve ? 'Approved: the template is live.' : 'Sent back to the workspace with your note.'),
  );
}
export async function togglesAction(changes: { eventKey: string; state: 'default' | 'on' | 'off' }[]) {
  return done(await act(() => api<{ ok: true; refused: string | null }>('/email-studio/toggles', put({ changes })), 'Saved.'));
}
export async function saveDistributionAction(input: Record<string, unknown>) {
  return done(await act(() => api<{ dropped: string[] }>('/email-studio/distribution', put(input)), 'Saved. The HR and Employee Workspaces see the change at once.'));
}

// Branding and sender ---------------------------------------------------------------------------------------------------
export async function saveBrandingAction(input: StudioBrandingInput) {
  return done(await act(() => api('/email-studio/branding', put(input)), 'Branding saved. Every email uses it from now on.'));
}
export async function uploadAssetAction(kind: string, form: FormData) {
  return done(await act(() => apiForm<{ id: string; url: string; name: string; width: number; height: number }>(`/email-studio/assets/${kind}`, form)));
}
export async function deleteAssetAction(id: string) {
  return done(await act(() => api(`/email-studio/assets/${id}`, { method: 'DELETE' }), 'Picture deleted.'));
}
export async function saveSenderAction(input: { level: string; fromName: string; replyTo: string; signature: string }) {
  return done(await act(() => api('/email-studio/senders', put(input)), 'Sender saved.'));
}
export async function checkDomainAction() {
  return done(await act(() => api<{ name: string; spf: string; dkim: string; dmarc: string; notes: string[] }>('/email-studio/senders/check-domain', post({}))));
}

// Automation rules ------------------------------------------------------------------------------------------------------
export async function saveRuleAction(id: string | null, input: StudioRuleInput) {
  return done(await act(() => api(id ? `/email-studio/rules/${id}` : '/email-studio/rules', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Rule saved.' : 'Rule created.'));
}
export async function deleteRuleAction(id: string) {
  return done(await act(() => api(`/email-studio/rules/${id}`, { method: 'DELETE' }), 'Rule deleted.'));
}
export async function testRuleAction(id: string, to: string) {
  return act(() => api<{ queued: number; ids: string[]; note: string | null }>(`/email-studio/rules/${id}/test`, post({ to })));
}

// My emails -------------------------------------------------------------------------------------------------------------
export async function savePreferencesAction(changes: { category: string; subscribed: boolean }[]) {
  return done(await act(() => api('/email-studio/mine/preferences', put({ changes })), 'Saved.'));
}
