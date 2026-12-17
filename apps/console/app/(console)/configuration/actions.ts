'use server';
import type { FeatureFlowTrace, FeatureLabelInput, FlowLevel, FlowSwitchResult } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const refresh = () => revalidatePath('/configuration');

/** A module or page's name, description or archive, for every company. */
export async function setLabelAction(input: FeatureLabelInput) {
  const r = await act(() => api('/platform/configuration/labels', { method: 'PUT', body: input }),
    input.archived === true ? 'Archived: off for every company and out of their lists. Records are kept.' : input.archived === false ? 'Restored for every company whose plan includes it.' : 'Saved for every company. Their own menu names still win in their menus.');
  refresh();
  return r;
}

export async function setLockAction(tenantId: string, key: string, locked: boolean) {
  const r = await act(() => api(`/platform/configuration/${tenantId}/lock`, { method: 'PUT', body: { key, locked } }),
    locked ? 'Locked. The company cannot change it at any level now.' : 'Unlocked. The company manages it again.');
  refresh();
  return r;
}

export async function setCompanyAction(tenantId: string, key: string, on: boolean | null) {
  const r = await act(() => api(`/platform/configuration/${tenantId}/company`, { method: 'PUT', body: { key, on } }),
    on === null ? 'Back to what the plan says.' : on ? 'On for this company.' : 'Off for this company at every level. Records are kept.');
  refresh();
  return r;
}

export async function consoleSwitchAction(tenantId: string, key: string, level: FlowLevel, on: boolean, hrWorkspaceId: string | null) {
  const r = await act(() => api<FlowSwitchResult>(`/platform/configuration/${tenantId}/switch`, { method: 'POST', body: { key, level, on, ...(hrWorkspaceId ? { hrWorkspaceId } : {}) } }),
    on ? 'Turned on for that level of the company, through every setting below the Console.' : 'Switched off for that level of the company.');
  refresh();
  return r;
}

export async function traceAction(tenantId: string, key: string, level: FlowLevel, hrWorkspaceId: string | null) {
  const q = new URLSearchParams({ key, level, ...(hrWorkspaceId ? { hrWorkspaceId } : {}) });
  return act(() => api<FeatureFlowTrace>(`/platform/configuration/${tenantId}/trace?${q}`));
}
