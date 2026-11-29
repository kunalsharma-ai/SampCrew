'use server';
import type { HubConnectionView, HubShare } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

type Values = Record<string, string | null>;
export interface HubTestResult { ok: boolean; message: string; status: number | null; durationMs: number }

const BASE = '/settings/integrations';
const done = <T,>(r: T) => {
  revalidatePath(BASE, 'layout');
  revalidatePath('/integrations');
  return r;
};

/** Tests the details on screen without saving them. The answer is a result either way, never an error page. */
export async function hubTestAction(body: { provider: string; values: Values; connectionId?: string }) {
  return act(() => api<HubTestResult>('/integration-hub/test', { method: 'POST', body }));
}

export async function hubConnectAction(body: { provider: string; name: string; values: Values; share?: HubShare }) {
  return done(await act(() => api<{ id: string; test: HubTestResult; inboundKey?: string; inboundUrl?: string | null }>('/integration-hub/connections', { method: 'POST', body }), 'Connected. The test passed and the details are encrypted.'));
}

export async function hubUpdateAction(id: string, body: { name?: string; values?: Values }) {
  return done(await act(() => api<HubConnectionView & { test: HubTestResult | null; inboundKey?: string }>(`/integration-hub/connections/${id}`, { method: 'PUT', body }), body.values ? 'Saved. The new details passed the test.' : 'Renamed'));
}

export async function hubTestSavedAction(id: string) {
  return done(await act(() => api<HubTestResult>(`/integration-hub/connections/${id}/test`, { method: 'POST' })));
}

export async function hubShareAction(id: string, share: HubShare) {
  return done(await act(() => api(`/integration-hub/connections/${id}/share`, { method: 'PUT', body: share }), 'Sharing saved'));
}

export async function hubRotateAction(id: string) {
  return done(await act(() => api<{ inboundKey: string }>(`/integration-hub/connections/${id}/rotate-key`, { method: 'POST' }), 'New key made. The old key stopped working.'));
}

export async function hubDisconnectAction(id: string) {
  return done(await act(() => api(`/integration-hub/connections/${id}/disconnect`, { method: 'POST' }), 'Disconnected. The stored details were deleted; the history stays.'));
}

export async function hubMessageAction(id: string, body: { text: string; to?: string }) {
  return done(await act(() => api<{ ok: boolean; durationMs: number }>(`/integration-hub/use/${id}/message`, { method: 'POST', body }), 'Sent'));
}

export async function hubCallAction(id: string, body: { method: string; path: string; body?: unknown }) {
  return done(await act(() => api<{ ok: boolean; status: number; durationMs: number; body: unknown }>(`/integration-hub/use/${id}/call`, { method: 'POST', body })));
}
