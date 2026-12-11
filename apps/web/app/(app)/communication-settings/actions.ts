'use server';
import type {
  CommAccountView, CommDelegationView, CommImapView, CommOAuthAppView, CommOAuthGrantView, CommPersonOption, CommSendingView, CommSmtpView, CommTestResult,
} from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const PAGE = '/communication-settings';
const done = <T,>(r: T) => {
  revalidatePath(PAGE);
  return r;
};
const body = (b: unknown) => ({ method: 'POST', body: b });

// SMTP --------------------------------------------------------------------------------------------------------------
export async function saveSmtpAction(id: string | null, input: Record<string, unknown>) {
  return done(await act(() => api<CommSmtpView>(id ? `/communication-settings/smtp/${id}` : '/communication-settings/smtp', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Saved and tested again.' : 'SMTP connection added and tested.'));
}
export async function testSmtpAction(id: string, sendTo?: string) {
  return done(await act(() => api<CommTestResult & { connection: CommSmtpView }>(`/communication-settings/smtp/${id}/test`, body(sendTo ? { sendTo } : {}))));
}
export async function smtpStatusAction(id: string, status: 'active' | 'disabled' | 'suspended') {
  return done(await act(() => api<CommSmtpView>(`/communication-settings/smtp/${id}/status`, body({ status })), status === 'active' ? 'Activated.' : 'Switched off. Nothing is sent through it now.'));
}
export async function smtpDefaultAction(id: string) {
  return done(await act(() => api<CommSmtpView>(`/communication-settings/smtp/${id}/default`, body({})), 'This is now the company’s default sending account.'));
}
export async function deleteSmtpAction(id: string) {
  return done(await act(() => api(`/communication-settings/smtp/${id}`, { method: 'DELETE' }), 'Deleted. Its password was deleted too.'));
}

// IMAP --------------------------------------------------------------------------------------------------------------
export async function saveImapAction(id: string | null, input: Record<string, unknown>) {
  return done(await act(() => api<CommImapView>(id ? `/communication-settings/imap/${id}` : '/communication-settings/imap', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Saved and tested again.' : 'IMAP connection added and tested.'));
}
export async function testImapAction(id: string) {
  return done(await act(() => api<CommTestResult & { connection: CommImapView }>(`/communication-settings/imap/${id}/test`, body({}))));
}
export async function syncImapAction(id: string) {
  return done(await act(() => api<{ ok: boolean; message: string; fetched: number }>(`/communication-settings/imap/${id}/sync`, body({}))));
}
export async function imapStatusAction(id: string, status: 'active' | 'disabled' | 'suspended') {
  return done(await act(() => api<CommImapView>(`/communication-settings/imap/${id}/status`, body({ status })), status === 'active' ? 'Activated. It syncs again.' : 'Switched off. It does not sync now.'));
}
export async function deleteImapAction(id: string) {
  return done(await act(() => api(`/communication-settings/imap/${id}`, { method: 'DELETE' }), 'Deleted, with the emails SampCrew had copied from it.'));
}

// Accounts, allocation, access ------------------------------------------------------------------------------------
export async function saveAccountAction(id: string | null, input: Record<string, unknown>) {
  return done(await act(() => api<CommAccountView>(id ? `/communication-settings/accounts/${id}` : '/communication-settings/accounts', { method: id ? 'PUT' : 'POST', body: input }), 'Saved.'));
}
export async function accountStatusAction(id: string, status: 'active' | 'disabled' | 'suspended') {
  return done(await act(() => api<CommAccountView>(`/communication-settings/accounts/${id}/status`, body({ status })), status === 'active' ? 'Activated.' : status === 'suspended' ? 'Suspended. Nobody can use it until it is activated again.' : 'Switched off.'));
}
export async function deleteAccountAction(id: string, withConnections: boolean) {
  return done(await act(() => api(`/communication-settings/accounts/${id}${withConnections ? '?withConnections=true' : ''}`, { method: 'DELETE' }), 'Deleted. Everyone’s access to it ended.'));
}
export async function setAllocationsAction(id: string, groups: string[]) {
  return done(await act(() => api<CommAccountView>(`/communication-settings/accounts/${id}/allocations`, { method: 'PUT', body: { groups } }), 'Workspaces saved.'));
}
export async function grantAccessAction(accountId: string, membershipId: string, grant: { permissions: string[]; readOnly: boolean; isDefaultSender: boolean }) {
  return done(await act(() => api<CommAccountView>(`/communication-settings/accounts/${accountId}/access/${membershipId}`, { method: 'PUT', body: grant }), 'Access saved.'));
}
export async function bulkGrantAction(accountId: string, membershipIds: string[], permissions: string[], readOnly: boolean) {
  return done(await act(() => api<CommAccountView>(`/communication-settings/accounts/${accountId}/access/bulk`, body({ membershipIds, permissions, readOnly })), `Access given to ${membershipIds.length} ${membershipIds.length === 1 ? 'person' : 'people'}.`));
}
export async function revokeAccessAction(accountId: string, membershipId: string) {
  return done(await act(() => api<CommAccountView>(`/communication-settings/accounts/${accountId}/access/${membershipId}/revoke`, body({})), 'Access removed.'));
}
export async function searchPeopleAction(q: string) {
  return act(() => api<CommPersonOption[]>(`/communication-settings/people?q=${encodeURIComponent(q)}`));
}

// Delegation, OAuth -----------------------------------------------------------------------------------------------
export async function setDelegationAction(input: Record<string, unknown>) {
  return done(await act(() => api<CommDelegationView[]>('/communication-settings/delegations', { method: 'PUT', body: input }), 'Saved for that HR Workspace.'));
}
export async function saveOAuthAppAction(input: Record<string, unknown>) {
  return done(await act(() => api<CommOAuthAppView[]>('/communication-settings/oauth-apps', { method: 'PUT', body: input }), 'Sign-in keys saved (encrypted).'));
}
export async function removeOAuthAppAction(provider: string) {
  return done(await act(() => api<CommOAuthAppView[]>(`/communication-settings/oauth-apps/${provider}`, { method: 'DELETE' }), 'Sign-in keys removed.'));
}

// Wizard -----------------------------------------------------------------------------------------------------------
export async function discoverAction(email: string) {
  return act(() => api<{ provider: string; providerName: string; smtp: { host: string; port: number; security: string } | null; imap: { host: string; port: number; security: string } | null; capabilities: { oauth: boolean; note: string } }>(`/communication-settings/discover?email=${encodeURIComponent(email)}`));
}
export async function testSmtpSettingsAction(input: Record<string, unknown>) {
  return act(() => api<CommTestResult>('/communication-settings/smtp/test-settings', body(input)));
}
export async function testImapSettingsAction(input: Record<string, unknown>) {
  return act(() => api<CommTestResult>('/communication-settings/imap/test-settings', body(input)));
}
export async function wizardAction(input: Record<string, unknown>) {
  return done(await act(() => api<{ account: CommAccountView; smtp: CommTestResult | null; imap: CommTestResult | null; message: string }>('/communication-settings/wizard', body(input))));
}
export async function oauthStartAction(provider: string, loginHint?: string) {
  return act(() => api<{ url: string; state: string }>('/communication-settings/oauth/start', body({ provider, ...(loginHint ? { loginHint } : {}) })));
}
export async function oauthCompleteAction(state: string, code: string) {
  return act(() => api<CommOAuthGrantView>('/communication-settings/oauth/complete', body({ state, code })));
}

// Sending rules and the activity log email (Super Workspace) ------------------------------------------------------
export async function saveSendingAction(input: Record<string, unknown>) {
  return done(await act(() => api<CommSendingView>('/communication-settings/sending', { method: 'PUT', body: input }), 'Sending rules saved.'));
}
export async function testSendingAction() {
  return done(await act(() => api<{ queued: true; to: string; route: string }>('/communication-settings/sending/test', body({}))));
}
