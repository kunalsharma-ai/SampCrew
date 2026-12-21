'use server';
import { revalidatePath } from 'next/cache';
import type { PersonWfhView, WfhBulkInput, WfhBulkResult } from '@crew/contracts';
import { act, api } from '@/lib/api';

/** Form selects send "true"/"false" and numbers as strings; turn them into JSON types. */
function typed(values: Record<string, unknown>, opts: { bools?: string[]; numbers?: string[]; nulls?: string[] } = {}) {
  const out: Record<string, unknown> = { ...values };
  for (const k of opts.bools ?? []) if (k in out) out[k] = out[k] === true || out[k] === 'true';
  for (const k of opts.numbers ?? []) if (k in out && out[k] !== null && out[k] !== '') out[k] = Number(out[k]);
  for (const k of opts.nulls ?? []) if (!(k in out) || out[k] === '') out[k] = null;
  return out;
}

const refresh = (...paths: string[]) => {
  for (const p of ['/attendance', '/approvals', ...paths]) revalidatePath(p);
};

// Check-in, check-out and breaks go through app/attendance-punch (lib/attendance-live.ts), not a server action.

export async function qrPunchAction(code: string) {
  const r = await act(() => api<{ punch: { direction: string; capturedAt: string }; duplicate: boolean }>('/attendance/qr-punch', { method: 'POST', body: { code } }));
  refresh();
  return r;
}

export async function correctionAction(body: { employeeId?: string; workDate: string; punches: { time: string; direction: 'in' | 'out'; nextDay: boolean }[]; reason: string; category?: string; workMode?: 'office' | 'remote' | 'hybrid' }) {
  const r = await act(() => api('/attendance/corrections', { method: 'POST', body, idempotencyKey: crypto.randomUUID() }), 'Correction sent for approval.');
  refresh('/attendance/team');
  return r;
}

export async function cancelCorrectionAction(id: string) {
  const r = await act(() => api(`/attendance/corrections/${id}/cancel`, { method: 'POST' }), 'Correction withdrawn.');
  refresh();
  return r;
}

export async function overtimeAction(body: { employeeId?: string; workDate: string; minutes: number; reason?: string }) {
  const r = await act(() => api('/attendance/overtime', { method: 'POST', body, idempotencyKey: crypto.randomUUID() }), 'Overtime claim sent for approval.');
  refresh();
  return r;
}

// Settings ----------------------------------------------------------------------------------------------

export async function saveShiftAction(id: string | null, values: Record<string, unknown>) {
  const body = typed(values, { bools: ['overtimeEnabled'], numbers: ['breakMinutes', 'graceLateMinutes', 'graceEarlyMinutes', 'halfDayMinutes', 'fullDayMinutes', 'overtimeMinMinutes'] });
  const r = await act(() => api(id ? `/shifts/templates/${id}` : '/shifts/templates', { method: id ? 'PUT' : 'POST', body }), id ? 'Shift updated.' : 'Shift created.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function archiveShiftAction(id: string) {
  const r = await act(() => api(`/shifts/templates/${id}`, { method: 'DELETE' }), 'Shift archived.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function savePolicyAction(values: Record<string, unknown>) {
  const body = typed(values, { bools: ['webPunch', 'mobilePunch', 'qrPunch', 'overtimeRequiresApproval'], numbers: ['earlyWindowMinutes', 'correctionWindowDays'], nulls: ['locationId', 'defaultShiftId'] });
  const r = await act(() => api('/attendance/policies', { method: 'PUT', body }), 'Policy saved.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function removePolicyAction(locationId: string) {
  const r = await act(() => api(`/attendance/policies/${locationId}`, { method: 'DELETE' }), 'Location override removed; the workspace default applies.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function lockAction(values: Record<string, unknown>) {
  const r = await act(() => api<{ pendingCorrections: number }>('/attendance/locks', { method: 'POST', body: typed(values, { nulls: ['legalEntityId'] }) }), 'Period locked.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function unlockAction(id: string, reason: string) {
  const r = await act(() => api(`/attendance/locks/${id}/unlock`, { method: 'POST', body: { reason } }), 'Period unlocked.');
  revalidatePath('/settings/attendance');
  return r;
}

export async function recomputeAction(from: string, to: string) {
  return act(() => api<{ employees: number; days: number }>('/attendance/recompute', { method: 'POST', body: { from, to } }));
}

export async function createKioskAction(values: Record<string, unknown>) {
  const r = await act(() => api<{ id: string; token: string }>('/attendance/kiosks', { method: 'POST', body: values }));
  revalidatePath('/settings/attendance');
  return r;
}

export async function revokeKioskAction(id: string) {
  const r = await act(() => api(`/attendance/kiosks/${id}/revoke`, { method: 'POST' }), 'Kiosk revoked. Its screen stops showing codes.');
  revalidatePath('/settings/attendance');
  return r;
}

// Shifts and rosters ------------------------------------------------------------------------------------

export async function createRosterAction(values: Record<string, unknown>) {
  const r = await act(() => api<{ id: string }>('/shifts/rosters', { method: 'POST', body: typed(values, { nulls: ['departmentId', 'locationId'] }) }));
  revalidatePath('/shifts');
  return r;
}

export async function saveAssignmentsAction(rosterId: string | null, assignments: { employeeId: string; workDate: string; shiftTemplateId: string | null }[]) {
  const r = await act(() => api('/shifts/assignments', { method: 'PUT', body: { rosterId, assignments } }), 'Shifts saved.');
  revalidatePath('/shifts');
  return r;
}

export async function publishRosterAction(id: string) {
  const r = await act(() => api(`/shifts/rosters/${id}/publish`, { method: 'POST' }), 'Roster published. Everyone on it has been notified.');
  revalidatePath('/shifts');
  return r;
}

export async function deleteRosterAction(id: string) {
  const r = await act(() => api(`/shifts/rosters/${id}`, { method: 'DELETE' }), 'Draft roster deleted.');
  revalidatePath('/shifts');
  return r;
}

export async function swapCandidatesAction(date: string) {
  return act(() => api<{ date: string; myShift: string; candidates: { employeeId: string; name: string; shift: string }[] }>(`/shifts/swap-candidates?date=${date}`));
}

export async function requestSwapAction(body: { workDate: string; counterpartEmployeeId: string; reason?: string }) {
  const r = await act(() => api('/shifts/swaps', { method: 'POST', body }), 'Swap request sent to your colleague.');
  revalidatePath('/shifts');
  return r;
}

export async function swapResponseAction(id: string, action: 'accept' | 'decline' | 'cancel') {
  const r = await act(() => api(`/shifts/swaps/${id}/${action}`, { method: 'POST' }), action === 'accept' ? 'Accepted. It now goes to your manager for approval.' : action === 'decline' ? 'Declined.' : 'Withdrawn.');
  revalidatePath('/shifts');
  revalidatePath('/approvals');
  return r;
}

// Devices -----------------------------------------------------------------------------------------------

export async function createDeviceAction(values: Record<string, unknown>) {
  const body = typed(values, { bools: ['simulated', 'directionFromDevice'], numbers: ['expectedIntervalSeconds'] });
  if (typeof body.allowedIps === 'string') body.allowedIps = body.allowedIps.split(/[\s,]+/).filter(Boolean);
  if (body.protocol === '') delete body.protocol;
  const r = await act(() => api<{ id: string; protocol: string; token?: string }>('/attendance/devices', { method: 'POST', body }));
  revalidatePath('/settings/devices');
  return r;
}

export async function rotateDeviceTokenAction(id: string) {
  const r = await act(() => api<{ id: string; token: string }>(`/attendance/devices/${id}/token`, { method: 'POST' }));
  revalidatePath(`/settings/devices/${id}`);
  return r;
}

export async function updateDeviceAction(id: string, values: Record<string, unknown>) {
  const body = typed(values, { bools: ['directionFromDevice'], numbers: ['expectedIntervalSeconds'] });
  if (typeof body.allowedIps === 'string') body.allowedIps = body.allowedIps.split(/[\s,]+/).filter(Boolean);
  else if (!('allowedIps' in body)) body.allowedIps = [];
  const r = await act(() => api(`/attendance/devices/${id}`, { method: 'PATCH', body }), 'Device updated.');
  revalidatePath(`/settings/devices/${id}`);
  return r;
}

export async function archiveDeviceAction(id: string) {
  const r = await act(() => api(`/attendance/devices/${id}`, { method: 'DELETE' }), 'Device archived. Its punches are kept.');
  revalidatePath('/settings/devices');
  return r;
}

export async function mapUserAction(body: { deviceUserId: string; employeeId: string; deviceId: string | null }) {
  const r = await act(() => api('/attendance/devices/mappings', { method: 'POST', body }), `Enrolment number ${body.deviceUserId} mapped. Punches already received now count.`);
  revalidatePath('/settings/devices');
  return r;
}

export async function unmapAction(id: string) {
  const r = await act(() => api(`/attendance/devices/mappings/${id}`, { method: 'DELETE' }), 'Mapping removed.');
  revalidatePath('/settings/devices');
  return r;
}

export async function simulateAction(id: string, scenario: string, date?: string) {
  const r = await act(() => api<{ accepted: number; duplicates: number; rejected: number; records: number; date: string }>(`/attendance/devices/${id}/simulate`, { method: 'POST', body: { scenario, ...(date ? { date } : {}) } }));
  revalidatePath(`/settings/devices/${id}`);
  return r;
}

/** Today's attendance for the top bar's check-in button; null when the person has no employee record. */
/** People the export can be narrowed to: everyone the viewer may see in the period, searchable. */
export async function exportPeopleAction(from: string, to: string, q: string) {
  const qs = new URLSearchParams({ from, to, pageSize: '200', ...(q ? { q } : {}) });
  return act(() => api<{ rows: { employeeId: string; name: string; code: string; department: string | null; hrWorkspaceName: string }[]; total: number }>(`/attendance/overview/people?${qs}`));
}

/** Weekly off (1 December 2026): the company's (Super Workspace) or an HR Workspace's off days from a date. */
export async function saveWeeklyOffAction(body: { scope: 'company' | 'hr_workspace'; hrWorkspaceId?: string; days: { weekday: number; weeks: number[] }[] | null; effectiveFrom: string; note?: string }) {
  const r = await act(() => api<{ id: string; description: string; people: number }>('/attendance/weekly-off', { method: 'PUT', body }), 'Weekly off saved. Attendance follows it from the start date.');
  refresh('/attendance/weekly-off', '/holidays', '/');
  return r;
}

/** Issue #145: one person's own weekly off from a date (offDays null: follow the default again). */
export async function savePersonWeeklyOffAction(employeeId: string, body: { offDays: number[] | null; effectiveFrom: string; note?: string }) {
  const r = await act(() => api<{ description: string; followsDefault: boolean }>(`/attendance/weekly-off/people/${employeeId}`, { method: 'PUT', body }), 'Weekly off saved. Their attendance follows it from the start date.');
  refresh(`/employees/${employeeId}`, '/holidays', '/');
  return r;
}

/** Issue #191: a person's recurring work from home weekdays from a date (none: ends them from that date). */
export async function setWfhWeeklyAction(employeeId: string, body: { weekdays: number[]; effectiveFrom: string; reason?: string; wfhAttendance?: 'check_in' | 'auto_present' }) {
  const r = await act(() => api<PersonWfhView>(`/attendance/wfh/employees/${employeeId}/weekly`, { method: 'PUT', body }), 'Work from home saved. Their attendance follows it from the start date.');
  refresh(`/employees/${employeeId}`, '/team-status', '/');
  return r;
}

/** Issue #191: a date range of work from home for one person, with a reason. */
export async function addWfhRangeAction(employeeId: string, body: { startDate: string; endDate: string; reason: string; wfhAttendance?: 'check_in' | 'auto_present' }) {
  const r = await act(() => api<PersonWfhView>(`/attendance/wfh/employees/${employeeId}/ranges`, { method: 'POST', body }), 'Work from home dates added.');
  refresh(`/employees/${employeeId}`, '/team-status', '/');
  return r;
}

/** Issue #191: ends one work from home entry from today (one that has not started is removed). */
export async function endWfhAction(employeeId: string, entryId: string) {
  const r = await act(() => api<PersonWfhView>(`/attendance/wfh/employees/${employeeId}/entries/${entryId}/end`, { method: 'POST' }), 'Work from home ended.');
  refresh(`/employees/${employeeId}`, '/team-status', '/');
  return r;
}

/** Issue #191: work from home for many people at once; dryRun gives the preview without changing anything. */
export async function bulkWfhAction(body: WfhBulkInput) {
  const r = await act(() => api<WfhBulkResult>('/attendance/wfh/bulk', { method: 'POST', body }), body.dryRun === false ? 'Work from home saved for the people listed.' : undefined);
  if (body.dryRun === false) refresh('/employees', '/team-status', '/');
  return r;
}
