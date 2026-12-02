'use server';
import type { EmailConnectionResult, EmailConnectionRow, EmailConnectionsView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const PAGE = '/email-connections';

export async function connectMailboxAction(employeeId: string, body: { password?: string; server?: { host: string; port: number; security: string } }) {
  const r = await act(() => api<EmailConnectionResult>(`/email-connections/${employeeId}`, { method: 'PUT', body }));
  revalidatePath(PAGE);
  return r;
}

export async function testMailboxAction(employeeId: string, sendTo: string) {
  const r = await act(() => api<EmailConnectionResult>(`/email-connections/${employeeId}/test`, { method: 'POST', body: { sendTo } }));
  revalidatePath(PAGE);
  return r;
}

export async function disconnectMailboxAction(employeeId: string) {
  const r = await act(() => api<EmailConnectionRow>(`/email-connections/${employeeId}`, { method: 'DELETE' }), 'Disconnected. The password was deleted.');
  revalidatePath(PAGE);
  return r;
}

export async function checkAllMailboxesAction() {
  const r = await act(() => api<EmailConnectionsView & { checked: number }>('/email-connections/check-all', { method: 'POST' }));
  revalidatePath(PAGE);
  return r;
}

export async function setHrEmailAccessAction(groupId: string, allowed: boolean) {
  const r = await act(() => api<EmailConnectionsView>('/email-connections/hr-access', { method: 'PUT', body: { groupId, allowed } }), allowed ? 'Allowed. That HR Workspace can now connect its employees’ email.' : 'Stopped. Only the Super Workspace connects their email now.');
  revalidatePath(PAGE);
  return r;
}
