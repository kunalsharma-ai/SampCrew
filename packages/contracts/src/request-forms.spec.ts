import { describe, expect, it } from 'vitest';
import { confirmationDraft, confirmationEmailInput, confirmationLabel, leaveFormKey, requestDetailsProblems, requestFormKey, type ConfirmationData } from './request-forms';
import { requestInput } from './requests';
import { formDefinition, resolveForm } from './forms';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

const base = (over: Partial<ConfirmationData['request']> = {}, formKey: ConfirmationData['formKey'] = 'leave_cl'): ConfirmationData => ({
  formKey,
  company: 'Demo',
  employee: { name: 'Kunal Sharma', code: 'EMP-7', designation: 'Engineer', department: 'Product', reportingManager: 'Asha Rao', hrManager: 'Priya Nair' },
  request: {
    ref: 'LV-3F9A21', typeLabel: 'Leave', leaveTypeName: 'Casual Leave', appliedOn: '2026-11-20', startDate: '2026-12-03', endDate: '2026-12-04',
    startTime: null, endTime: null, workedOn: null, days: '2', half: null, durationLabel: null, reason: 'Family function', remarks: 'Enjoy',
    workLocation: null, correction: null, extraHours: null, handover: null, approvedBy: ['Asha Rao'], approvalDate: '2026-11-21', ...over,
  },
  toName: 'Priya Nair',
});

describe('request forms', () => {
  it('picks a form per leave type and duration', () => {
    expect(leaveFormKey({ name: 'Privilege Leave', code: 'PL' })).toBe('leave_pl');
    expect(leaveFormKey({ name: 'Casual Leave', code: 'CL' })).toBe('leave_cl');
    expect(leaveFormKey({ name: 'Sick Leave', code: 'SL' })).toBe('leave_sl');
    expect(leaveFormKey({ name: 'Casual Leave', code: 'CL' }, 'half')).toBe('leave_half_day');
    expect(leaveFormKey(null)).toBe('leave_other');
    expect(requestFormKey('wfh')).toBe('wfh');
    expect(requestFormKey('attendance_regularization')).toBe('attendance_regularization');
    expect(requestFormKey('something_new')).toBe('other');
  });

  it('asks for each type’s own fields', () => {
    expect(requestDetailsProblems('wfh', {}).map((p) => p.path)).toEqual(['details.workLocation']);
    expect(requestDetailsProblems('wfh', { workLocation: 'Home, Pune' })).toEqual([]);
    expect(requestDetailsProblems('attendance_regularization', {}).map((p) => p.path)).toEqual(['details.correction']);
    expect(requestDetailsProblems('comp_off', {}).map((p) => p.path)).toEqual(['details.extraHours']);
    expect(requestDetailsProblems('leave_pl', { handover: '  ' }).map((p) => p.path)).toEqual(['handoverTo']);
    expect(requestDetailsProblems('leave_cl', {})).toEqual([]);
  });

  it('leaves the WFH work location to Form management: required by default, and the Super Workspace may untick or delete it', () => {
    const wfh = { kind: 'wfh', startDate: '2026-12-03', endDate: '2026-12-03', reason: 'Plumber visiting the house', primaryApproverId: U1 };
    // The schema no longer insists; the server checks the form's rules instead (1 December 2026).
    expect(requestInput.safeParse({ ...wfh, typedForm: true }).success).toBe(true);
    expect(requestInput.safeParse({ kind: 'wfh', startDate: '2026-12-03', endDate: '2026-12-03', primaryApproverId: U1 }).success).toBe(true);
    const def = formDefinition('request_wfh')!;
    expect(resolveForm(def, {}).find((f) => f.key === 'workLocation')?.required).toBe(true);
    expect(resolveForm(def, { workLocation: { visible: true, required: false } }).find((f) => f.key === 'workLocation')?.required).toBe(false);
    expect(resolveForm(def, { workLocation: { deleted: true, visible: false, required: false } }).find((f) => f.key === 'workLocation')?.deleted).toBe(true);
  });

  it('drafts a formal email per request type that never asks for approval again', () => {
    const d = confirmationDraft(base());
    expect(d.subject).toBe('Confirmation of Approved Casual Leave – Kunal Sharma – LV-3F9A21');
    expect(d.body.startsWith('Dear Priya,')).toBe(true);
    expect(d.body).toMatch(/no further approval is needed/);
    expect(d.body).toMatch(/Kindly acknowledge receipt/);
    expect(d.sections.map((s) => s.title)).toEqual(['Employee information', 'Request information']);
    const rows = Object.fromEntries(d.sections[1]!.rows.map((r) => [r.label, r.value]));
    expect(rows['Approved by']).toBe('Asha Rao');
    expect(rows['Request ID']).toBe('LV-3F9A21');
    const wfh = confirmationDraft(base({ typeLabel: 'Work from home', leaveTypeName: null, workLocation: 'Home, Pune' }, 'wfh'));
    expect(wfh.subject).toContain('Work from home');
    expect(wfh.accent).not.toBe(d.accent);
    expect(wfh.sections[1]!.rows.some((r) => r.value === 'Home, Pune')).toBe(true);
  });

  it('checks the recipients', () => {
    const ok = { toIds: [U1], ccIds: [U2], subject: 'Confirmation of leave', body: 'Dear Priya, please file this.' };
    expect(confirmationEmailInput.safeParse(ok).success).toBe(true);
    expect(confirmationEmailInput.safeParse({ ...ok, toIds: [] }).success).toBe(false);
    expect(confirmationEmailInput.safeParse({ ...ok, ccIds: [U1] }).success).toBe(false);
    expect(confirmationEmailInput.safeParse({ ...ok, toIds: [U1, U1] }).success).toBe(false);
  });

  it('labels the email state for lists', () => {
    expect(confirmationLabel(null)).toBe('Not emailed yet');
    expect(confirmationLabel({ status: 'failed', sentAt: null })).toBe('Email failed');
    expect(confirmationLabel({ status: 'sent', sentAt: '2026-11-30T10:00:00Z' })).toMatch(/^Email sent /);
  });
});
