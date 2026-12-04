import { describe, expect, it } from 'vitest';
import { attendanceEngine, bucketOf, checkInReminder, compOffSuggestion, dayCode, hireScheduleInput, minutesLabel, scheduleEntriesFor, toggleWeeklyOff, type CheckInReminderInput, type ReportDay } from './index';

const TZ = 'Asia/Kolkata';
const at = (time: string, date = '2026-12-03') => Date.parse(`${date}T${time}:00+05:30`);
const base: CheckInReminderInput = {
  date: '2026-12-03', timeZone: TZ, now: at('10:00'), dayType: 'working',
  shift: { name: 'General', startMinutes: 9 * 60 + 30, endMinutes: 18 * 60 + 30, graceLateMinutes: 10, flexMinutes: 0 },
  employed: true, hasPunch: false, leave: null, autoPresent: false,
};

describe('3 December 2026, item 16: the check-in reminder', () => {
  it('shows in the first 30 minutes of the shift when there is no check-in, saying whether checking in now is late (issue #139)', () => {
    expect(checkInReminder({ ...base, now: at('09:29') })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:35') })).toMatchObject({ startsAt: '09:30', minutesPast: 5, late: false, shiftName: 'General', until: new Date(at('10:00')).toISOString() });
    expect(checkInReminder({ ...base, now: at('09:59') })).toMatchObject({ minutesPast: 29, late: true, dueSince: new Date(at('09:30')).toISOString() });
    // Not once the 30 minutes are over (10:00 for a 09:30 shift), nor later in the day.
    expect(checkInReminder(base)).toBeNull();
    expect(checkInReminder({ ...base, now: at('12:00') })).toBeNull();
    // Never with a check-in, on a day off, before joining or without a shift.
    expect(checkInReminder({ ...base, now: at('09:40'), hasPunch: true })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), dayType: 'weekly_off' })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), dayType: 'holiday' })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), employed: false })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), shift: null })).toBeNull();
  });

  it('a 10:00 to 19:00 shift reminds from 10:00 to 10:30 only (the issue\'s example)', () => {
    const ten = { ...base, shift: { ...base.shift!, startMinutes: 600, endMinutes: 1140 } };
    expect(checkInReminder({ ...ten, now: at('09:59') })).toBeNull();
    expect(checkInReminder({ ...ten, now: at('10:00') })).not.toBeNull();
    expect(checkInReminder({ ...ten, now: at('10:29') })).not.toBeNull();
    expect(checkInReminder({ ...ten, now: at('10:30') })).toBeNull();
  });

  it('leave and work from home counted as present need no check-in; second-half leave still does', () => {
    expect(checkInReminder({ ...base, now: at('09:40'), leave: 'full' })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), leave: 'first_half' })).toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), leave: 'second_half' })).not.toBeNull();
    expect(checkInReminder({ ...base, now: at('09:40'), autoPresent: true })).toBeNull();
  });

  it('a flexible timing is due when its start window closes; a night shift in its first 30 minutes', () => {
    const flex = { ...base, shift: { ...base.shift!, flexMinutes: 60 } };
    expect(checkInReminder({ ...flex, now: at('10:15') })).toBeNull();
    expect(checkInReminder({ ...flex, now: at('10:45') })).toMatchObject({ startsAt: '10:30', minutesPast: 15 });
    expect(checkInReminder({ ...flex, now: at('11:00') })).toBeNull();
    const night = { ...base, shift: { name: 'Night', startMinutes: 22 * 60, endMinutes: 6 * 60, graceLateMinutes: 10 } };
    expect(checkInReminder({ ...night, now: at('22:20') })).toMatchObject({ startsAt: '22:00', minutesPast: 20 });
    expect(checkInReminder({ ...night, now: at('23:00') })).toBeNull();
    expect(checkInReminder({ ...night, now: at('05:00', '2026-12-04') })).toBeNull();
    expect(minutesLabel(5)).toBe('5 minutes');
    expect(minutesLabel(60)).toBe('1 hour');
    expect(minutesLabel(81)).toBe('1 hour 21 minutes');
  });
});

describe('3 December 2026, item 7: no check-in yet is never present', () => {
  const shift = { startMinutes: 570, endMinutes: 1110, breakMinutes: 0, graceLateMinutes: 10, graceEarlyMinutes: 10, halfDayMinutes: 240, fullDayMinutes: 480, overtimeEnabled: false, overtimeMinMinutes: 30 };
  const compute = (now: number, punches: { at: number; direction: 'in' | 'out' }[] = []) =>
    attendanceEngine.computeDay({ workDate: '2026-12-03', timeZone: TZ, shift, dayType: 'working', leave: null, punches, now, employed: true });

  it('a new hire (or anyone) with no check-in is "not in yet" during the day and absent once it closes', () => {
    expect(compute(at('11:00')).status).toBe('not_in_yet');
    expect(compute(at('11:00'), [{ at: at('10:00'), direction: 'in' }]).status).toBe('in_progress');
    expect(compute(Date.parse('2026-12-04T12:00:00+05:30')).status).toBe('absent');
  });

  it('reports and dashboards do not count it as present', () => {
    expect(bucketOf('not_in_yet')).toBe('unmarked');
    const day = (over: Partial<ReportDay>): ReportDay => ({
      employeeId: 'e1', date: '2026-12-03', status: 'not_in_yet', dayType: 'working', firstIn: null, lastOut: null,
      workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, shiftCode: 'GEN', shiftMinutes: 540, timeZone: TZ, ...over,
    });
    expect(dayCode(day({}))).toBe('');
    // A day stored before this change as "in progress" without a check-in prints nothing either.
    expect(dayCode(day({ status: 'in_progress' }))).toBe('');
    expect(dayCode(day({ status: 'in_progress', firstIn: '2026-12-03T04:00:00.000Z', workedMinutes: 60 }))).toBe('P');
  });
});

describe('3 December 2026, item 15: Saturday / Sunday weekly off (WO) switches', () => {
  it('switching a day\'s weekly off changes the working days, back to "follow the company" when they match it', () => {
    const company = [0, 6];
    expect(toggleWeeklyOff([], 6, false, company)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toggleWeeklyOff([1, 2, 3, 4, 5, 6], 6, true, company)).toEqual([]);
    expect(toggleWeeklyOff([], 3, true, company)).toEqual([1, 2, 4, 5]);
    // A company with Sunday only off: switching Saturday off makes a five-day week.
    expect(toggleWeeklyOff([], 6, true, [0])).toEqual([1, 2, 3, 4, 5]);
    expect(toggleWeeklyOff([1, 2, 3, 4, 5], 6, false, [0])).toEqual([]);
  });

  it('a day worked that the company gives off becomes a special working day; days not worked become weekly offs', () => {
    const sixDays = hireScheduleInput.parse({ workingDays: [1, 2, 3, 4, 5, 6] });
    expect(scheduleEntriesFor(sixDays, [0, 6])).toEqual([{ dayType: 'weekly_off', weekdays: [0] }, { dayType: 'working', weekdays: [6] }]);
    // Without the company setting (older callers) nothing changes.
    expect(scheduleEntriesFor(sixDays)).toEqual([{ dayType: 'weekly_off', weekdays: [0] }]);
    // Remote with the company week: home every working day of the company's week.
    expect(scheduleEntriesFor(hireScheduleInput.parse({ arrangement: 'remote' }), [0])).toEqual([{ dayType: 'wfh', weekdays: [1, 2, 3, 4, 5, 6] }]);
  });
});

describe('3 December 2026, item 12: comp-off from the dashboard', () => {
  it('suggests a full day for a full day\'s work, else half a day', () => {
    expect(compOffSuggestion(480)).toBe('1');
    expect(compOffSuggestion(479)).toBe('0.5');
    expect(compOffSuggestion(300, 300)).toBe('1');
  });
});
