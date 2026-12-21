import { describe, expect, it } from 'vitest';
import { plannedDay, scheduleFor, scheduleMakesWorking, wfhOnly, type ScheduleRule } from './work-schedules';
import { WFH_BULK_PERMISSION, WFH_PERMISSION, wfhBulkInput, wfhRangeInput, wfhWeekdayNames, wfhWeeklyInput } from './wfh-assignments';
import { PERMISSIONS } from './permissions';
import { workspacePermissionItems } from './workspace-permissions';

const rule = (r: Partial<ScheduleRule>): ScheduleRule => ({
  id: r.id ?? 'r', day_type: 'wfh', pattern: 'dates', start_date: '2026-12-01', end_date: '2026-12-31', weekdays: [], reason: 'Test',
  wfh_attendance: null, applies_to: 'selected', employee_ids: ['asha'], hr_workspace_ids: null, created_at: '2026-12-10T00:00:00Z', ...r,
});
const asha = { id: 'asha', hrWorkspaceId: null };
const working = { dayType: 'working' as const, holidayName: null, fromCalendar: false };
const weeklyOff = { dayType: 'weekly_off' as const, holidayName: null, fromCalendar: false };
const holiday = { dayType: 'holiday' as const, holidayName: 'Christmas', fromCalendar: true };

/** Issue #191: one resolver decides every day. Holiday / weekly off / approved leave > work from home > office. */
describe('work from home priority (issue #191)', () => {
  it('a holiday or weekly off entry wins over any work from home entry, older or newer', () => {
    const wfh = rule({ id: 'wfh' });
    const hol = rule({ id: 'hol', day_type: 'holiday', applies_to: 'all', employee_ids: [], created_at: '2026-11-01T00:00:00Z' });
    const off = rule({ id: 'off', day_type: 'weekly_off', created_at: '2026-12-20T00:00:00Z' });
    expect(scheduleFor([wfh, hol], asha, '2026-12-25')?.id).toBe('hol');
    expect(scheduleFor([off, wfh], asha, '2026-12-25')?.id).toBe('off');
    expect(scheduleFor([wfh], asha, '2026-12-25')?.id).toBe('wfh');
  });

  it('work from home alone never turns a day off into a working day; on a working day it is WFH', () => {
    const wfh = rule({ id: 'wfh', wfh_attendance: 'auto_present' });
    expect(wfhOnly(wfh)).toBe(true);
    expect(scheduleMakesWorking(wfh)).toBe(false);
    expect(plannedDay(working, wfh)).toMatchObject({ kind: 'wfh', wfhAttendance: 'auto_present' });
    expect(plannedDay(weeklyOff, wfh)).toMatchObject({ kind: 'weekly_off', scheduleId: null });
    expect(plannedDay(holiday, wfh)).toMatchObject({ kind: 'holiday', label: 'Christmas' });
  });

  it('a special working day with work from home on it is worked from home', () => {
    const wfh = rule({ id: 'wfh', created_at: '2026-11-01T00:00:00Z' });
    const work = rule({ id: 'work', day_type: 'working', applies_to: 'all', employee_ids: [] });
    const picked = scheduleFor([wfh, work], asha, '2026-12-26');
    expect(picked).toMatchObject({ id: 'wfh', on_working_day: true });
    expect(scheduleMakesWorking(picked)).toBe(true);
    expect(plannedDay(weeklyOff, picked)).toMatchObject({ kind: 'wfh', special: true });
  });
});

describe('work from home inputs and permissions (issue #191)', () => {
  it('checks ranges: end after start, a reason, at most a year', () => {
    expect(wfhRangeInput.safeParse({ startDate: '2026-12-24', endDate: '2026-12-26', reason: 'Flat move' }).success).toBe(true);
    expect(wfhRangeInput.safeParse({ startDate: '2026-12-26', endDate: '2026-12-24', reason: 'Flat move' }).success).toBe(false);
    expect(wfhRangeInput.safeParse({ startDate: '2026-12-24', endDate: '2026-12-26', reason: '' }).success).toBe(false);
    expect(wfhRangeInput.safeParse({ startDate: '2026-01-01', endDate: '2027-06-01', reason: 'Too long' }).success).toBe(false);
    expect(wfhWeeklyInput.safeParse({ weekdays: [3, 3], effectiveFrom: '2026-12-01' }).success).toBe(false);
  });

  it('checks bulk: people once, weekdays or a last date, a reason unless removing; preview by default', () => {
    const id = '0b9a1f2e-7c55-4a8e-9d55-111111111111';
    const parsed = wfhBulkInput.parse({ employeeIds: [id], action: 'add', weekdays: [3], startDate: '2026-12-01', reason: 'Hybrid' });
    expect(parsed.dryRun).toBe(true);
    expect(wfhBulkInput.safeParse({ employeeIds: [id, id], action: 'add', weekdays: [3], startDate: '2026-12-01', reason: 'Hybrid' }).success).toBe(false);
    expect(wfhBulkInput.safeParse({ employeeIds: [id], action: 'add', startDate: '2026-12-01', reason: 'Hybrid' }).success).toBe(false);
    expect(wfhBulkInput.safeParse({ employeeIds: [id], action: 'add', weekdays: [3], startDate: '2026-12-01' }).success).toBe(false);
    expect(wfhBulkInput.safeParse({ employeeIds: [id], action: 'remove', startDate: '2026-12-01' }).success).toBe(true);
  });

  it('has the two permissions, and HR Workspace switches for them that start off', () => {
    expect(PERMISSIONS.map((p) => p.key)).toEqual(expect.arrayContaining([WFH_PERMISSION, WFH_BULK_PERMISSION]));
    for (const p of [WFH_PERMISSION, WFH_BULK_PERMISSION]) expect(p).toMatch(/^[a-z]+(:[a-z]+)+$/);
    const items = workspacePermissionItems('hr').filter((i) => i.permissions.includes(WFH_PERMISSION) || i.permissions.includes(WFH_BULK_PERMISSION));
    expect(items.map((i) => [i.key, i.default])).toEqual([['attendance.wfh_manage', false], ['attendance.wfh_bulk', false]]);
    expect(wfhWeekdayNames([5, 0, 3])).toBe('Wednesday, Friday, Sunday');
  });
});
