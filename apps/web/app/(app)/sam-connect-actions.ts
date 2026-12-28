'use server';
import type { SamConnectAccessView, SamConnectLaunch, SamConnectStatusView } from '@crew/contracts';
import { act, api } from '@/lib/api';

/** Whether SampConnect opens for the signed-in person (asked again when the frame says it is ready). */
export async function samConnectStatusAction() {
  return act(() => api<SamConnectStatusView>('/sam-connect/status'));
}

/**
 * A one-minute, one-use address that opens SampConnect signed in as this person, and the origin it comes from. The code
 * is in the address fragment, so it never reaches a server log; the frame or the new tab uses it at once.
 * embed: the panel (communication only); tab: "Open full SampConnect", on the given chat. withUserId: a colleague's chat.
 */
export async function samConnectLaunchAction(body: { view: 'embed' | 'tab'; conversationId?: string; withUserId?: string; withMembershipId?: string }) {
  return act(() => api<SamConnectLaunch>('/sam-connect/launch', { method: 'POST', body }));
}

/** Super Workspace: SampConnect off or on for people or teams. */
export async function samConnectAccessAction(body: { membershipIds?: string[]; departmentIds?: string[]; off: boolean }) {
  return act(() => api<SamConnectAccessView>('/sam-connect/access', { method: 'PUT', body }));
}
