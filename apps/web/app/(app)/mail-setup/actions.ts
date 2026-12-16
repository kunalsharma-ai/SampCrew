'use server';
import type { CommSendingView, CommSmtpView, CommTestResult } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const PAGE = '/mail-setup';
const done = <T,>(r: T) => {
  revalidatePath(PAGE);
  return r;
};
const body = (b: unknown) => ({ method: 'POST', body: b });

// SMTP connections ----------------------------------------------------------------------------------------------------
export async function saveSmtpAction(id: string | null, input: Record<string, unknown>) {
  return done(await act(() => api<CommSmtpView>(id ? `/communication-settings/smtp/${id}` : '/communication-settings/smtp', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Saved and tested again.' : 'SMTP connection added and tested.'));
}
export async function testSmtpAction(id: string, sendTo?: string) {
  return done(await act(() => api<CommTestResult & { connection: CommSmtpView }>(`/communication-settings/smtp/${id}/test`, body(sendTo ? { sendTo } : {}))));
}
export async function smtpStatusAction(id: string, status: 'active' | 'disabled') {
  return done(await act(() => api<CommSmtpView>(`/communication-settings/smtp/${id}/status`, body({ status })), status === 'active' ? 'Switched on.' : 'Switched off. Nothing is sent through it now.'));
}
export async function smtpDefaultAction(id: string) {
  return done(await act(() => api<CommSmtpView>(`/communication-settings/smtp/${id}/default`, body({})), 'This is now the company connection.'));
}
export async function deleteSmtpAction(id: string) {
  return done(await act(() => api(`/communication-settings/smtp/${id}`, { method: 'DELETE' }), 'Deleted. Its password was deleted too.'));
}
export async function discoverAction(email: string) {
  return act(() => api<{ provider: string; providerName: string; smtp: { host: string; port: number; security: string } | null }>(`/communication-settings/discover?email=${encodeURIComponent(email)}`));
}

// Mail categories and the activity log email ------------------------------------------------------------------------
export async function saveSendingAction(input: Record<string, unknown>) {
  return done(await act(() => api<CommSendingView>('/communication-settings/sending', { method: 'PUT', body: input }), 'Mail categories saved.'));
}
export async function testSendingAction() {
  return done(await act(() => api<{ queued: true; to: string; route: string }>('/communication-settings/sending/test', body({}))));
}
