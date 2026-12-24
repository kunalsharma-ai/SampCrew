'use server';
import type { SamConnectActivityView, SamConnectFeatures, SamConnectLaunch, SamConnectMyNoticesView, SamConnectNotifyKey, SamConnectNotifyRules, SamConnectSettingsView, SamConnectStatusView } from '@crew/contracts';
import { act, api } from '@/lib/api';

/** Whether SampConnect opens for the signed-in person (asked again when the panel is opened before it was ready). */
export async function samConnectStatusAction() {
  return act(() => api<SamConnectStatusView>('/sam-connect/status'));
}

/**
 * A one-minute, one-use address that opens SampConnect signed in as this person. The code is in the address fragment,
 * so it never reaches a server log; it is used at once by the frame or the new tab and is worthless afterwards.
 */
export async function samConnectLaunchAction(view: 'embed' | 'tab') {
  return act(() => api<SamConnectLaunch>('/sam-connect/launch', { method: 'POST', body: { view } }));
}

/** SampConnect workplace notices for the launcher: colleagues only, after the company's rules and my choices. */
export async function samConnectActivityAction() {
  return act(() => api<SamConnectActivityView>('/sam-connect/activity'));
}

export async function samConnectMyNoticesAction(prefs: Partial<Record<SamConnectNotifyKey, boolean>>) {
  return act(() => api<SamConnectMyNoticesView>('/sam-connect/my-notices', { method: 'PUT', body: { prefs } }));
}

export async function samConnectSettingsAction(body: { company: SamConnectFeatures; levels: { hr: SamConnectFeatures; employee: SamConnectFeatures }; notify: SamConnectNotifyRules }) {
  return act(() => api<SamConnectSettingsView>('/sam-connect/company/settings', { method: 'PUT', body }));
}
