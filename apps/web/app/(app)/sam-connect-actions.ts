'use server';
import type { SamConnectLaunch, SamConnectStatusView } from '@crew/contracts';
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
