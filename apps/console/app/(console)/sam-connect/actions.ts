'use server';
import type { SamConnectCompanyRow, SamConnectConnectionResult, SamConnectFeatures, SamConnectLaunch, SamConnectPersonRow } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

export async function syncCompanyAction(tenantId: string) {
  const r = await act(() => api<SamConnectCompanyRow>(`/platform/sam-connect/companies/${tenantId}/sync`, { method: 'POST' }));
  revalidatePath('/sam-connect');
  return r;
}

export async function syncAllAction() {
  const r = await act(() => api(`/platform/sam-connect/sync`, { method: 'POST' }), 'Every company is being compared with SampConnect now.');
  revalidatePath('/sam-connect');
  return r;
}

export async function setCompanyDisabledAction(tenantId: string, disabled: boolean) {
  const r = await act(() => api<SamConnectCompanyRow>(`/platform/sam-connect/companies/${tenantId}`, { method: 'PUT', body: { disabled } }), disabled ? 'SampConnect is switched off for this company. Its accounts are deactivated, not deleted.' : 'SampConnect is switched on again for this company.');
  revalidatePath('/sam-connect');
  return r;
}

/** Who has an account and where each login stands: names, levels and errors only, never a message. */
export async function companyPeopleAction(tenantId: string) {
  return act(() => api<SamConnectPersonRow[]>(`/platform/sam-connect/companies/${tenantId}/people`));
}

/** What one company's people may use in SampConnect (sent to SampConnect as the company's rules). */
export async function setCompanyAllowedAction(tenantId: string, allowed: SamConnectFeatures) {
  const r = await act(() => api<SamConnectCompanyRow>(`/platform/sam-connect/companies/${tenantId}`, { method: 'PUT', body: { allowed } }), 'Saved. The company and SampConnect follow within a minute.');
  revalidatePath('/sam-connect');
  return r;
}

/** The one Connection code box: saves the code sealed, switches SampConnect on and tests it. */
export async function saveConnectionAction(connectionCode: string) {
  const r = await act(() => api<SamConnectConnectionResult>('/platform/sam-connect/connection', { method: 'PUT', body: { connectionCode } }));
  revalidatePath('/sam-connect');
  return r;
}

export async function testConnectionAction() {
  const r = await act(() => api<SamConnectConnectionResult>('/platform/sam-connect/test', { method: 'POST' }));
  revalidatePath('/sam-connect');
  return r;
}

export async function setGlobalAction(enabled: boolean) {
  const r = await act(() => api('/platform/sam-connect/switch', { method: 'PUT', body: { enabled } }), enabled ? 'SampConnect is on for every company it is given to.' : 'SampConnect is off for the whole SampCrew. Accounts are kept.');
  revalidatePath('/sam-connect');
  return r;
}

/** Opens SampConnect as me (a guest in that company) on the chat with its Super Workspace. */
export async function companyChatAction(tenantId: string) {
  return act(() => api<SamConnectLaunch>(`/platform/sam-connect/companies/${tenantId}/chat`, { method: 'POST' }));
}
