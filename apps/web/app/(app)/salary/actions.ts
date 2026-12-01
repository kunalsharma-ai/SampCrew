'use server';
import type { PayslipEmailTemplate, SalaryAdjustmentInput, SalaryPaymentInput, SalaryPolicyInput, SalaryProfileInput } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const touch = (month?: string) => {
  revalidatePath('/salary', 'layout');
  if (month) revalidatePath(`/salary/manage/cycle`);
};

export async function generateMonthAction(month: string) {
  const r = await act(() => api(`/salary/cycles/${month}/generate`, { method: 'POST' }), 'Salaries calculated');
  touch(month);
  return r;
}
export async function advanceMonthAction(month: string, note: string | null) {
  const r = await act(() => api<{ status: string; payslips?: number; emailed?: number }>(`/salary/cycles/${month}/advance`, { method: 'POST', body: { note } }), 'Moved to the next stage');
  touch(month);
  return r;
}
export async function sendBackAction(month: string, reason: string) {
  const r = await act(() => api(`/salary/cycles/${month}/send-back`, { method: 'POST', body: { reason } }), 'Sent back for corrections');
  touch(month);
  return r;
}
export async function sendPayslipsAction(month: string, statementIds: string[] | null) {
  const r = await act(() => api<{ queued: number; skipped: number; problems: string[] }>(`/salary/cycles/${month}/payslips/send`, { method: 'POST', body: { statementIds } }), 'Payslips are being emailed');
  touch(month);
  return r;
}
export async function holdAction(statementId: string, hold: boolean, reason: string | null) {
  const r = await act(() => api(`/salary/statements/${statementId}/hold`, { method: 'POST', body: { hold, reason } }), hold ? 'Salary held' : 'Salary released');
  touch();
  return r;
}
export async function resendAction(statementId: string, reason: string) {
  const r = await act(() => api(`/salary/statements/${statementId}/resend`, { method: 'POST', body: { reason } }), 'Payslip email resent');
  touch();
  return r;
}
export async function addAdjustmentAction(body: SalaryAdjustmentInput) {
  const r = await act(() => api('/salary/adjustments', { method: 'POST', body }), 'Adjustment added');
  touch(body.month);
  return r;
}
export async function removeAdjustmentAction(id: string) {
  const r = await act(() => api(`/salary/adjustments/${id}`, { method: 'DELETE' }), 'Adjustment removed');
  touch();
  return r;
}
export async function recordPaymentsAction(body: SalaryPaymentInput) {
  const r = await act(() => api('/salary/payments', { method: 'POST', body }), 'Payment recorded');
  touch();
  return r;
}
export async function savePolicyAction(body: SalaryPolicyInput) {
  const r = await act(() => api<{ effectiveFrom: string; changed: string[] }>('/salary/policy', { method: 'PUT', body }), 'Salary policy saved');
  touch();
  return r;
}
export async function saveProfileAction(employeeId: string, body: SalaryProfileInput) {
  const r = await act(() => api(`/salary/employees/${employeeId}/profile`, { method: 'PUT', body }), 'Payroll settings saved');
  touch();
  return r;
}
export async function saveTemplateAction(template: PayslipEmailTemplate | null) {
  const r = await act(() => api('/salary/email-template', { method: 'PUT', body: { template } }), template ? 'Payslip email saved' : 'Default payslip email restored');
  revalidatePath('/salary/manage/email');
  return r;
}
export async function previewTemplateAction(template: PayslipEmailTemplate, statementId: string | null) {
  return act(() => api<{ subject: string; html: string; text: string; employee: string; month: string }>('/salary/email-template/preview', { method: 'POST', body: { template, statementId } }));
}
export async function testTemplateAction(to: string, template: PayslipEmailTemplate) {
  return act(() => api<{ sentTo: string }>('/salary/email-template/test', { method: 'POST', body: { to, template } }), 'Test email sent');
}
