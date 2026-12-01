import { z } from 'zod';
import { leaveTypeLook } from './request-center';
import { REQUEST_CORRECTION_LABELS, REQUEST_KIND_DEFS, requestDateLabel, requestTimeLabel, type RequestCorrection, type RequestDetails, type RequestKind } from './requests';

/**
 * Request forms and approved-request emails (30 November 2026, Kunal's spec "Request, My Approvals, Leave Management").
 *
 * Every request type has its own form: Work From Home asks for the work location, Privilege Leave for handover
 * details, Sick Leave for a supporting document when the policy asks, Half-Day Leave for the half, Attendance
 * Regularization for the actual times and the correction, Comp-Off for the extra hours worked. The requester's details
 * (name, code, department, designation, reporting manager, HR manager) are filled in from their employee record.
 *
 * Once a request is fully approved, the requester can email the approval to their HR manager (To) and reporting
 * manager (CC) as a formal record. Each type has its own email: a different subject, opening, request details and
 * colour. The email never starts another approval: it is documentation only.
 */

/** Which form (and which confirmation email) a request uses. */
export const REQUEST_FORM_KEYS = [
  'wfh', 'leave_pl', 'leave_cl', 'leave_sl', 'leave_half_day', 'leave_other', 'early_leave', 'late_coming', 'attendance_regularization', 'comp_off',
  'on_duty', 'shift_change', 'other', 'leave_cancellation',
] as const;
export type RequestFormKey = (typeof REQUEST_FORM_KEYS)[number];

export interface RequestFormField {
  key: 'workLocation' | 'correction' | 'extraHours' | 'remarks' | 'handover' | 'contact' | 'document' | 'half';
  label: string;
  required: boolean;
  placeholder?: string;
}

export interface RequestFormProfile {
  key: RequestFormKey;
  /** "Work From Home Form" */
  title: string;
  /** One line under the title. */
  intro: string;
  /** Label of the date field(s). */
  dateLabels: { start: string; end?: string };
  /** Extra fields, in order (remarks is always last). */
  fields: RequestFormField[];
  /** The confirmation email for this type. */
  email: { title: string; accent: string };
}

const remarks: RequestFormField = { key: 'remarks', label: 'Additional remarks', required: false, placeholder: 'Anything else your approvers should know (optional).' };

export const REQUEST_FORM_PROFILES: Record<RequestFormKey, RequestFormProfile> = {
  wfh: {
    key: 'wfh', title: 'Work From Home Form', intro: 'Tell your approvers the days, where you will work from and why.', dateLabels: { start: 'WFH from', end: 'WFH until' },
    fields: [{ key: 'workLocation', label: 'Work location', required: true, placeholder: 'For example: Home, Sector 62 Noida' }, remarks],
    email: { title: 'Work From Home Confirmation', accent: '#7c3aed' },
  },
  leave_pl: {
    key: 'leave_pl', title: 'Privilege Leave Form', intro: 'Planned leave: the dates, who covers your work, and how to reach you.', dateLabels: { start: 'Leave start date', end: 'Leave end date' },
    fields: [{ key: 'handover', label: 'Handover details', required: true, placeholder: 'Who covers your work, and what is handed over' }, { key: 'contact', label: 'Contact while on leave', required: false, placeholder: 'Phone number (optional)' }, remarks],
    email: { title: 'Privilege Leave Approval Confirmation', accent: '#1d4ed8' },
  },
  leave_cl: {
    key: 'leave_cl', title: 'Casual Leave Form', intro: 'Short leave for personal matters.', dateLabels: { start: 'Leave start date', end: 'Leave end date' },
    fields: [remarks],
    email: { title: 'Casual Leave Approval Confirmation', accent: '#16a34a' },
  },
  leave_sl: {
    key: 'leave_sl', title: 'Sick Leave Form', intro: 'When you are unwell. Attach a medical note if your company policy asks for one.', dateLabels: { start: 'Leave date', end: 'Until' },
    fields: [{ key: 'document', label: 'Supporting document', required: false }, remarks],
    email: { title: 'Sick Leave Approval Confirmation', accent: '#dc2626' },
  },
  leave_half_day: {
    key: 'leave_half_day', title: 'Half-Day Leave Form', intro: 'Morning or afternoon off. The half day is worked out for you.', dateLabels: { start: 'Leave date' },
    fields: [{ key: 'half', label: 'First half or second half', required: true }, remarks],
    email: { title: 'Half-Day Leave Confirmation', accent: '#9333ea' },
  },
  leave_other: {
    key: 'leave_other', title: 'Leave Application Form', intro: 'Any leave type your company offers.', dateLabels: { start: 'Leave start date', end: 'Leave end date' },
    fields: [{ key: 'handover', label: 'Handover details', required: false, placeholder: 'Who covers your work (optional)' }, remarks],
    email: { title: 'Leave Approval Confirmation', accent: '#ca8a04' },
  },
  early_leave: {
    key: 'early_leave', title: 'Early Leaving Request', intro: 'The day and the time you need to leave.', dateLabels: { start: 'Date' },
    fields: [remarks],
    email: { title: 'Early Leaving Confirmation', accent: '#ea580c' },
  },
  late_coming: {
    key: 'late_coming', title: 'Late Arrival Request', intro: 'The day and the time you expect to arrive.', dateLabels: { start: 'Date' },
    fields: [remarks],
    email: { title: 'Late Arrival Confirmation', accent: '#d97706' },
  },
  attendance_regularization: {
    key: 'attendance_regularization', title: 'Attendance Regularization Form', intro: 'Fix a missed or wrong check-in or check-out on a past day.', dateLabels: { start: 'Attendance date' },
    fields: [{ key: 'correction', label: 'Requested correction', required: true }, { ...remarks, label: 'Supporting remarks' }],
    email: { title: 'Attendance Regularization Confirmation', accent: '#0891b2' },
  },
  comp_off: {
    key: 'comp_off', title: 'Comp-Off Request', intro: 'A day off for extra work on a weekly off or holiday.', dateLabels: { start: 'Requested comp-off date', end: 'Until' },
    fields: [{ key: 'extraHours', label: 'Extra working hours', required: true, placeholder: 'For example: 8' }, { ...remarks, label: 'Supporting remarks' }],
    email: { title: 'Comp-Off Confirmation', accent: '#0d9488' },
  },
  on_duty: {
    key: 'on_duty', title: 'On Duty Request', intro: 'Working away from the office for work.', dateLabels: { start: 'From', end: 'Until' },
    fields: [{ key: 'workLocation', label: 'Where you will be', required: false, placeholder: 'Client office, city' }, remarks],
    email: { title: 'On Duty Confirmation', accent: '#4f46e5' },
  },
  shift_change: {
    key: 'shift_change', title: 'Shift Change Request', intro: 'Different working hours for some days.', dateLabels: { start: 'From', end: 'Until' },
    fields: [remarks],
    email: { title: 'Shift Change Confirmation', accent: '#be185d' },
  },
  other: {
    key: 'other', title: 'Request Form', intro: 'Anything else, in your own words.', dateLabels: { start: 'From', end: 'Until' },
    fields: [remarks],
    email: { title: 'Request Approval Confirmation', accent: '#475569' },
  },
  leave_cancellation: {
    key: 'leave_cancellation', title: 'Leave Cancellation', intro: 'Cancel leave that was approved.', dateLabels: { start: 'From', end: 'Until' },
    fields: [],
    email: { title: 'Leave Cancellation Confirmation', accent: '#dc2626' },
  },
};

/** The leave form for a leave type: Privilege, Casual or Sick leave have their own, others share one. */
export function leaveFormKey(t: { name: string; code: string; color?: string; paid?: boolean } | null | undefined, duration?: string | null): RequestFormKey {
  if (duration === 'half') return 'leave_half_day';
  if (!t) return 'leave_other';
  const icon = leaveTypeLook({ name: t.name, code: t.code, color: t.color ?? '', paid: t.paid }).icon;
  return icon === 'planned' ? 'leave_pl' : icon === 'casual' ? 'leave_cl' : icon === 'sick' ? 'leave_sl' : 'leave_other';
}

/** The form for a request: its kind, and for leave its type and duration. */
export function requestFormKey(kind: RequestKind | string, leave?: { name: string; code: string; paid?: boolean } | null, duration?: string | null): RequestFormKey {
  if (kind === 'leave' || kind === 'half_day') return leaveFormKey(leave ?? null, kind === 'half_day' ? 'half' : duration);
  return (REQUEST_FORM_KEYS as readonly string[]).includes(kind) ? (kind as RequestFormKey) : 'other';
}

/** Server-side check of a request's own fields (the form marks the same ones required). */
export function requestDetailsProblems(key: RequestFormKey, d: RequestDetails & { handover?: string | null }): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (key === 'wfh' && !d.workLocation?.trim()) out.push({ path: 'details.workLocation', message: 'Say where you will work from' });
  if (key === 'attendance_regularization' && !d.correction) out.push({ path: 'details.correction', message: 'Choose what needs correcting' });
  if (key === 'comp_off' && d.extraHours === undefined) out.push({ path: 'details.extraHours', message: 'Give the extra hours you worked' });
  if (key === 'leave_pl' && !d.handover?.trim()) out.push({ path: 'handoverTo', message: 'Give the handover details for planned leave' });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Approved-request emails
// ---------------------------------------------------------------------------------------------------------------

/** Everything an approved-request email is made from (read from the request, never typed by the sender). */
export interface ConfirmationData {
  formKey: RequestFormKey;
  company: string | null;
  employee: { name: string; code: string | null; designation: string | null; department: string | null; reportingManager: string | null; hrManager: string | null };
  request: {
    ref: string; typeLabel: string; leaveTypeName: string | null; appliedOn: string;
    startDate: string; endDate: string; startTime: string | null; endTime: string | null; workedOn: string | null;
    /** Days as the leave module counted them, or calendar days. */
    days: string; half: 'first_half' | 'second_half' | null; durationLabel: string | null;
    reason: string; remarks: string | null; workLocation: string | null; correction: RequestCorrection | null; extraHours: number | null; handover: string | null;
    approvedBy: string[]; approvalDate: string | null;
  };
  /** The To recipient's name (the email opens "Dear …"). */
  toName: string | null;
}

export interface ConfirmationRow { label: string; value: string }
export interface ConfirmationDraft {
  formKey: RequestFormKey;
  title: string;
  accent: string;
  subject: string;
  /** The message, which the sender may edit. */
  body: string;
  /** The fixed form the email carries (the sender cannot change these). */
  sections: { title: string; rows: ConfirmationRow[] }[];
}

const dash = (v: string | null | undefined) => (v && v.trim() ? v.trim() : '—');
const plural = (n: string, unit: string) => `${n} ${unit}${Number(n) === 1 ? '' : 's'}`;
const dayCount = (d: string) => { const n = Number(d); return Number.isFinite(n) ? (n % 1 ? n.toFixed(1) : String(n)) : d; };

/** The request rows of the email, different for every type. */
function requestRows(k: RequestFormKey, r: ConfirmationData['request']): ConfirmationRow[] {
  const range = r.startDate === r.endDate ? requestDateLabel(r.startDate) : `${requestDateLabel(r.startDate)} to ${requestDateLabel(r.endDate)}`;
  const days = plural(dayCount(r.days), 'day');
  const t = (v: string | null) => (v ? requestTimeLabel(v) : '—');
  switch (k) {
    case 'wfh':
      return [{ label: 'WFH date', value: range }, { label: 'Duration', value: r.startTime && r.endTime ? `${days}, ${t(r.startTime)} to ${t(r.endTime)}` : days }, { label: 'Work location', value: dash(r.workLocation) }, { label: 'Reason for WFH', value: r.reason }];
    case 'leave_pl':
      return [{ label: 'Leave type', value: dash(r.leaveTypeName) }, { label: 'Leave start date', value: requestDateLabel(r.startDate) }, { label: 'Leave end date', value: requestDateLabel(r.endDate) }, { label: 'Total leave days', value: days }, { label: 'Reason for leave', value: r.reason }, { label: 'Handover details', value: dash(r.handover) }];
    case 'leave_cl':
      return [{ label: 'Leave type', value: dash(r.leaveTypeName) }, { label: 'Leave start date', value: requestDateLabel(r.startDate) }, { label: 'Leave end date', value: requestDateLabel(r.endDate) }, { label: 'Total leave days', value: days }, { label: 'Reason', value: r.reason }];
    case 'leave_sl':
      return [{ label: 'Leave type', value: dash(r.leaveTypeName) }, { label: 'Leave date', value: range }, { label: 'Duration', value: r.durationLabel ? `${days} (${r.durationLabel.toLowerCase()})` : days }, { label: 'Reason', value: r.reason }];
    case 'leave_half_day':
      return [{ label: 'Leave type', value: dash(r.leaveTypeName) }, { label: 'Leave date', value: requestDateLabel(r.startDate) }, { label: 'Half', value: r.half === 'second_half' ? 'Second half (afternoon)' : 'First half (morning)' }, { label: 'Reason', value: r.reason }];
    case 'leave_other':
      return [{ label: 'Leave type', value: dash(r.leaveTypeName) }, { label: 'Leave dates', value: range }, { label: 'Total leave days', value: days }, { label: 'Reason', value: r.reason }, ...(r.handover ? [{ label: 'Handover details', value: r.handover }] : [])];
    case 'early_leave':
      return [{ label: 'Date', value: requestDateLabel(r.startDate) }, { label: 'Requested leaving time', value: t(r.startTime) }, { label: 'Reason', value: r.reason }];
    case 'late_coming':
      return [{ label: 'Date', value: requestDateLabel(r.startDate) }, { label: 'Expected arrival time', value: t(r.startTime) }, { label: 'Reason', value: r.reason }];
    case 'attendance_regularization':
      return [{ label: 'Attendance date', value: requestDateLabel(r.startDate) }, { label: 'Actual check-in time', value: t(r.startTime) }, { label: 'Actual check-out time', value: t(r.endTime) }, { label: 'Requested correction', value: r.correction ? REQUEST_CORRECTION_LABELS[r.correction] : '—' }, { label: 'Reason', value: r.reason }];
    case 'comp_off':
      return [{ label: 'Date extra work was performed', value: r.workedOn ? requestDateLabel(r.workedOn) : '—' }, { label: 'Extra working hours', value: r.extraHours !== null ? plural(String(r.extraHours), 'hour') : '—' }, { label: 'Requested comp-off date', value: range }, { label: 'Reason', value: r.reason }];
    default:
      return [{ label: 'Request', value: r.typeLabel }, { label: 'Requested dates', value: range }, ...(r.startTime ? [{ label: 'Time', value: r.endTime ? `${t(r.startTime)} to ${t(r.endTime)}` : t(r.startTime) }] : []), ...(r.workLocation ? [{ label: 'Location', value: r.workLocation }] : []), { label: 'Reason', value: r.reason }];
  }
}

/** The opening line of each type's email: what was approved, in that type's own words. */
function opening(k: RequestFormKey, r: ConfirmationData['request']): string {
  const range = r.startDate === r.endDate ? `on ${requestDateLabel(r.startDate)}` : `from ${requestDateLabel(r.startDate)} to ${requestDateLabel(r.endDate)}`;
  const t = (v: string | null) => (v ? requestTimeLabel(v) : '');
  const days = plural(dayCount(r.days), 'day');
  switch (k) {
    case 'wfh': return `This email is regarding my Work From Home request ${range}, which has already been reviewed and approved. I will be working from ${dash(r.workLocation)} and will remain available on all official channels during working hours.`;
    case 'leave_pl': return `This email is regarding my Privilege Leave ${range} (${days}), which has already been reviewed and approved. My work has been handed over as detailed below.`;
    case 'leave_cl': return `This email is regarding my Casual Leave ${range} (${days}), which has already been reviewed and approved.`;
    case 'leave_sl': return `This email is regarding my Sick Leave ${range} (${days}), which has already been reviewed and approved.`;
    case 'leave_half_day': return `This email is regarding my Half-Day Leave on ${requestDateLabel(r.startDate)} (${r.half === 'second_half' ? 'second half' : 'first half'}), which has already been reviewed and approved.`;
    case 'early_leave': return `This email is regarding my Early Leaving request on ${requestDateLabel(r.startDate)}, leaving at ${t(r.startTime)}, which has already been reviewed and approved.`;
    case 'late_coming': return `This email is regarding my Late Arrival request on ${requestDateLabel(r.startDate)}, arriving at ${t(r.startTime)}, which has already been reviewed and approved.`;
    case 'attendance_regularization': return `This email is regarding the regularization of my attendance on ${requestDateLabel(r.startDate)} (${r.correction ? REQUEST_CORRECTION_LABELS[r.correction].toLowerCase() : 'correction'}), which has already been reviewed and approved.`;
    case 'comp_off': return `This email is regarding my Comp-Off ${range}, for ${r.extraHours !== null ? plural(String(r.extraHours), 'extra hour') : 'extra work'} worked${r.workedOn ? ` on ${requestDateLabel(r.workedOn)}` : ''}, which has already been reviewed and approved.`;
    default: return `This email is regarding my ${r.typeLabel} request (${r.leaveTypeName ?? r.typeLabel}) ${range}, which has already been reviewed and approved by the concerned authority.`;
  }
}

/** Subject, message and form of the email for an approved request. The message is a draft the sender may edit. */
export function confirmationDraft(d: ConfirmationData): ConfirmationDraft {
  const p = REQUEST_FORM_PROFILES[d.formKey];
  const e = d.employee;
  const r = d.request;
  const typeName = d.formKey.startsWith('leave_') && d.formKey !== 'leave_half_day' && r.leaveTypeName ? r.leaveTypeName : r.typeLabel;
  const subject = `Confirmation of Approved ${typeName} – ${e.name} – ${r.ref}`;
  const greeting = d.toName ? `Dear ${d.toName.split(' ')[0]},` : 'Dear Sir/Madam,';
  const body = [
    greeting,
    '',
    opening(d.formKey, r),
    '',
    'I am sharing the formal details below for your records and completion of the required HR documentation. The request has already received the necessary approval, so no further approval is needed: this email is for documentation and record-keeping only.',
    '',
    'Kindly acknowledge receipt.',
    '',
    'Regards,',
    e.name,
    ...[e.code, e.designation, e.department].filter((v): v is string => Boolean(v)),
  ].join('\n');
  return {
    formKey: d.formKey,
    title: p.email.title,
    accent: p.email.accent,
    subject,
    body,
    sections: [
      {
        title: 'Employee information',
        rows: [
          { label: 'Employee name', value: e.name }, { label: 'Employee code', value: dash(e.code) }, { label: 'Designation', value: dash(e.designation) },
          { label: 'Department', value: dash(e.department) }, { label: 'Reporting manager', value: dash(e.reportingManager) }, { label: 'HR manager', value: dash(e.hrManager) },
        ],
      },
      {
        title: 'Request information',
        rows: [
          { label: 'Request type', value: typeName }, { label: 'Request ID', value: r.ref }, { label: 'Applied on', value: requestDateLabel(r.appliedOn) },
          ...requestRows(d.formKey, r),
          { label: 'Approved by', value: r.approvedBy.length ? r.approvedBy.join(', ') : '—' },
          { label: 'Approval date', value: r.approvalDate ? requestDateLabel(r.approvalDate) : '—' },
          { label: 'Remarks', value: dash(r.remarks) },
        ],
      },
    ],
  };
}

/** Sending the approved-request email: recipients from the directory, and the (possibly edited) subject and message. */
export const confirmationEmailInput = z.object({
  toIds: z.array(z.uuid()).min(1, 'Choose who the email goes to').max(5, 'At most 5 people in To'),
  ccIds: z.array(z.uuid()).max(10, 'At most 10 people in CC').default([]),
  subject: z.string().trim().min(5, 'Write a subject').max(200),
  body: z.string().trim().min(10, 'Write the message').max(5000),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.toIds).size !== v.toIds.length) ctx.addIssue({ code: 'custom', path: ['toIds'], message: 'Each person can be added once' });
  if (v.ccIds.some((c) => v.toIds.includes(c))) ctx.addIssue({ code: 'custom', path: ['ccIds'], message: 'A person is either in To or in CC, not both' });
});
export type ConfirmationEmailInput = z.infer<typeof confirmationEmailInput>;

/** Delivery of an approved-request email: sent only when the mail server accepted it. */
export type ConfirmationEmailStatus = 'sending' | 'sent' | 'failed' | 'not_sent';
export const CONFIRMATION_STATUS_LABELS: Record<ConfirmationEmailStatus, string> = {
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
  not_sent: 'Not sent',
};

export interface ConfirmationEmailView {
  id: string;
  requestId: string;
  formKey: RequestFormKey;
  subject: string;
  to: { membershipId: string; name: string; email: string }[];
  cc: { membershipId: string; name: string; email: string }[];
  status: ConfirmationEmailStatus;
  /** Why it failed or was not sent (email not set up, server refused ...). */
  error: string | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  canRetry: boolean;
}

/** The label of an approved request's latest email for lists: "Email sent 30 Nov", "Email failed", "Not emailed". */
export function confirmationLabel(e: Pick<ConfirmationEmailView, 'status' | 'sentAt'> | null | undefined): string {
  if (!e) return 'Not emailed yet';
  if (e.status === 'sent' && e.sentAt) return `Email sent ${requestDateLabel(e.sentAt.slice(0, 10))}`;
  return `Email ${CONFIRMATION_STATUS_LABELS[e.status].toLowerCase()}`;
}

/** Re-exported for screens that only import this file. */
export const formKindLabel = (kind: RequestKind) => REQUEST_KIND_DEFS[kind]?.label ?? 'Request';
