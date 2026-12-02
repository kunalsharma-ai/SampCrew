'use server';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const BASE = '/career-enquiry';
const refresh = (id?: string) => {
  revalidatePath(BASE, 'layout');
  if (id) revalidatePath(`${BASE}/applications/${id}`);
};
const post = async (path: string, body: unknown, done: string, id?: string) => {
  const r = await act(() => api(`${BASE}${path}`, { method: 'POST', body }), done);
  refresh(id);
  return r;
};

export const statusAction = async (id: string, stage: string, comment?: string) => post(`/applications/${id}/status`, { stage, comment: comment || undefined }, 'Status changed. The website is updated too.', id);
export const assignAction = async (id: string, body: { hrMembershipId?: string | null; recruiterMembershipId?: string | null; hrWorkspaceId?: string | null }) => post(`/applications/${id}/assign`, body, 'Assignment saved.', id);
export const noteAction = async (id: string, kind: 'internal' | 'comment', body: string) => post(`/applications/${id}/notes`, { kind, body }, kind === 'comment' ? 'Comment added.' : 'Internal note added.', id);
export const callAction = async (id: string, body: Record<string, unknown>) => post(`/applications/${id}/calls`, body, 'Call logged.', id);
export const emailAction = async (id: string, subject: string, body: string) => post(`/applications/${id}/email`, { subject, body }, 'Email sent to the candidate.', id);
export const followUpAction = async (id: string, body: Record<string, unknown>) => post(`/applications/${id}/follow-ups`, body, 'Follow-up scheduled.', id);
export const completeFollowUpAction = async (id: string, followUpId: string) => post(`/applications/${id}/follow-ups/${followUpId}/complete`, {}, 'Follow-up done.', id);
export const interviewAction = async (id: string, body: Record<string, unknown>) => post(`/applications/${id}/interviews`, body, 'Interview scheduled.', id);
export const updateInterviewAction = async (id: string, interviewId: string, body: Record<string, unknown>) =>
  post(`/applications/${id}/interviews/${interviewId}`, body, body.action === 'cancel' ? 'Interview cancelled.' : body.action === 'complete' ? 'Interview marked as completed.' : 'Interview rescheduled.', id);
export const moveToCrmAction = async (id: string) => post(`/applications/${id}/move-to-crm`, {}, 'Moved to Candidate CRM with the CV, notes and history.', id);

// Settings > Career Integration ------------------------------------------------------------------------------------

const put = async (path: string, body: unknown, done: string) => {
  const r = await act(() => api(`${BASE}${path}`, { method: 'PUT', body }), done);
  revalidatePath('/settings/career-integration');
  refresh();
  return r;
};

export const saveIntegrationAction = async (body: Record<string, unknown>) => put('/settings/integration', body, 'Website details saved.');
export const saveMappingAction = async (mapping: Record<string, string>) => put('/settings/mapping', { mapping }, 'Field mapping saved.');
export const saveStagesAction = async (stages: unknown[]) => put('/settings/stages', { stages }, 'Pipeline stages saved.');
export const saveAccessAction = async (changes: unknown[]) => put('/access', { changes }, 'Access saved.');

export async function generateKeysAction() {
  const r = await act(() => api<{ apiUrl: string; apiKey: string; webhookSecret: string; websiteKeys: { name: string; value: string }[] }>(`${BASE}/settings/keys`, { method: 'POST', body: {} }), 'New keys made. Copy them into the website now: they are shown only once.');
  revalidatePath('/settings/career-integration');
  return r;
}

export async function testConnectionAction() {
  const r = await act(() => api<{ ok: boolean; message: string; inbound: string; statusCode: number | null }>(`${BASE}/settings/test`, { method: 'POST', body: {} }));
  revalidatePath('/settings/career-integration');
  if (!r.ok) return r;
  return r.data!.ok ? { ...r, message: r.data!.message } : { ok: false as const, message: r.data!.message };
}

export async function retryAction(jobIds?: string[]) {
  const r = await act(() => api<{ retried: number; succeeded: number; stillFailing: number }>(`${BASE}/settings/retry`, { method: 'POST', body: jobIds ? { jobIds } : {} }));
  revalidatePath('/settings/career-integration');
  refresh();
  if (!r.ok) return r;
  const d = r.data!;
  return { ...r, message: !d.retried ? 'Nothing is waiting to retry.' : d.stillFailing ? `${d.succeeded} of ${d.retried} went through. ${d.stillFailing} still failing: see the error on each.` : `All ${d.retried} went through.` };
}

// Website Enquiries: fetching from the website ------------------------------------------------------------------------

export const saveFetchAction = async (body: { apiKey?: string | null; enabled: boolean; baseUrl?: string | null }) =>
  put('/settings/fetch', body, body.apiKey === null ? 'Website read key removed.' : 'Website read key saved. SampCrew fetches every few minutes now.');

export async function fetchNowAction() {
  const r = await act(() => api<{ ok: boolean; message: string; read: number; imported: number; alreadyHere: number; failed: number }>(`${BASE}/fetch`, { method: 'POST', body: {} }));
  revalidatePath('/website-enquiries');
  revalidatePath('/settings/career-integration');
  refresh();
  if (!r.ok) return r;
  return r.data!.ok ? { ...r, message: r.data!.message } : { ok: false as const, message: r.data!.message };
}
