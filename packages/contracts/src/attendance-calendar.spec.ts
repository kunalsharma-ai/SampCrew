import { describe, expect, it } from 'vitest';
import {
  attendanceDayTone,
  describeWeeklyOff,
  isWeeklyOffDate,
  weekOfMonth,
  weeklyOffInput,
  weeklyOffResolver,
  weeklyOffRuleFor,
  type DayToneInput,
  type WeeklyOffRule,
} from './attendance-calendar';
import { computeDay } from './attendance-engine';

const rule = (over: Partial<WeeklyOffRule>): WeeklyOffRule => ({ id: 'r', scope: 'company', hr_workspace_id: null, days: [], effective_from: '2026-01-01', created_at: '2026-01-01T00:00:00Z', ...over });

describe('weekly off', () => {
  it('is any weekday, not fixed to the weekend', () => {
    const tue = [{ weekday: 2, weeks: [] }];
    expect(isWeeklyOffDate('2026-12-01', tue)).toBe(true); // Tuesday
    expect(isWeeklyOffDate('2026-12-05', tue)).toBe(false); // Saturday
    expect(isWeeklyOffDate('2026-12-06', tue)).toBe(false); // Sunday
  });

  it('can be only some weeks of the month (2nd and 4th Saturday)', () => {
    const days = [{ weekday: 0, weeks: [] }, { weekday: 6, weeks: [2, 4] }];
    expect(weekOfMonth('2026-12-12')).toBe(2);
    expect(isWeeklyOffDate('2026-12-05', days)).toBe(false); // 1st Saturday
    expect(isWeeklyOffDate('2026-12-12', days)).toBe(true); // 2nd Saturday
    expect(isWeeklyOffDate('2026-12-19', days)).toBe(false); // 3rd
    expect(isWeeklyOffDate('2026-12-26', days)).toBe(true); // 4th
    expect(describeWeeklyOff(days)).toBe('the 2nd and 4th Saturday and Sunday');
    expect(describeWeeklyOff([])).toBe('No weekly off');
  });

  it('takes the HR Workspace setting over the company one, from its start date', () => {
    const rules = [
      rule({ id: 'c', days: [{ weekday: 0, weeks: [] }] }),
      rule({ id: 'h', scope: 'hr_workspace', hr_workspace_id: 'g1', days: [{ weekday: 1, weeks: [] }], effective_from: '2026-12-01' }),
    ];
    expect(weeklyOffRuleFor(rules, 'g1', '2026-11-30')?.id).toBe('c');
    expect(weeklyOffRuleFor(rules, 'g1', '2026-12-07')?.id).toBe('h');
    expect(weeklyOffRuleFor(rules, 'g2', '2026-12-07')?.id).toBe('c');
    const at = weeklyOffResolver(rules, 'g1', [0, 6]);
    expect(at('2026-12-07')).toMatchObject({ off: true, source: 'hr_workspace' }); // Monday
    expect(at('2026-12-06').off).toBe(false); // Sunday no longer off for g1
  });

  it('an HR Workspace can follow the company again', () => {
    const rules = [
      rule({ id: 'c', days: [{ weekday: 5, weeks: [] }] }),
      rule({ id: 'h', scope: 'hr_workspace', hr_workspace_id: 'g1', days: [{ weekday: 1, weeks: [] }] }),
      rule({ id: 'h2', scope: 'hr_workspace', hr_workspace_id: 'g1', days: null, effective_from: '2026-12-01' }),
    ];
    expect(weeklyOffRuleFor(rules, 'g1', '2026-12-04')?.id).toBe('c');
  });

  it('falls back to the holiday calendar weekdays when nothing is set', () => {
    expect(weeklyOffResolver([], null, [0, 6])('2026-12-06')).toMatchObject({ off: true, source: 'calendar' });
  });

  it('refuses a week with no working day and duplicate weekdays', () => {
    const all = Array.from({ length: 7 }, (_, weekday) => ({ weekday, weeks: [] }));
    expect(weeklyOffInput.safeParse({ scope: 'company', days: all, effectiveFrom: '2026-12-01' }).success).toBe(false);
    expect(weeklyOffInput.safeParse({ scope: 'company', days: [{ weekday: 1 }, { weekday: 1 }], effectiveFrom: '2026-12-01' }).success).toBe(false);
    expect(weeklyOffInput.safeParse({ scope: 'hr_workspace', days: [], effectiveFrom: '2026-12-01' }).success).toBe(false);
    expect(weeklyOffInput.safeParse({ scope: 'company', days: [], effectiveFrom: '2026-12-01' }).success).toBe(true);
  });
});

describe('day colour', () => {
  const base: DayToneInput = { status: 'present', future: false, workedMinutes: 540, targetMinutes: 480, lateMinutes: 0, earlyLeaveMinutes: 0, breakMinutes: 30, maxBreakMinutes: 60 };
  it('on time is green', () => expect(attendanceDayTone(base)).toEqual({ tone: 'on_time', issues: [] }));
  it('late in, early out, both', () => {
    expect(attendanceDayTone({ ...base, lateMinutes: 20 }).tone).toBe('late');
    expect(attendanceDayTone({ ...base, earlyLeaveMinutes: 30 }).tone).toBe('early_out');
    expect(attendanceDayTone({ ...base, lateMinutes: 20, earlyLeaveMinutes: 30 }).tone).toBe('late_early');
  });
  it('short hours and too much break are flagged', () => {
    expect(attendanceDayTone({ ...base, workedMinutes: 400 })).toEqual({ tone: 'short_hours', issues: ['short_hours'] });
    expect(attendanceDayTone({ ...base, breakMinutes: 95 })).toEqual({ tone: 'excess_break', issues: ['excess_break'] });
    expect(attendanceDayTone({ ...base, lateMinutes: 5, workedMinutes: 400, breakMinutes: 95 }).issues).toEqual(['late', 'short_hours', 'excess_break']);
  });
  it('holidays, festivals and weekly offs take their own colour', () => {
    expect(attendanceDayTone({ ...base, status: 'weekly_off', workedMinutes: 0, offKind: 'weekly_off' }).tone).toBe('weekly_off');
    expect(attendanceDayTone({ ...base, status: 'holiday', workedMinutes: 0, offKind: 'festival' }).tone).toBe('festival');
    expect(attendanceDayTone({ ...base, status: 'holiday', workedMinutes: 0, offKind: 'public', future: true }).tone).toBe('public');
  });
  it('absent, leave and today in progress', () => {
    expect(attendanceDayTone({ ...base, status: 'absent', workedMinutes: 0 }).tone).toBe('absent');
    expect(attendanceDayTone({ ...base, status: 'on_leave', workedMinutes: 0 }).tone).toBe('leave');
    expect(attendanceDayTone({ ...base, status: 'in_progress', workedMinutes: 120, lateMinutes: 10 })).toEqual({ tone: 'in_progress', issues: ['late'] });
    expect(attendanceDayTone({ ...base, status: 'not_in_yet', workedMinutes: 0 })).toEqual({ tone: 'not_in_yet', issues: [] });
  });
});

describe('engine break count', () => {
  it('counts punched breaks and their minutes', () => {
    const t = (h: number, m = 0) => Date.UTC(2026, 11, 1, h, m);
    const r = computeDay({
      workDate: '2026-12-01', timeZone: 'UTC', shift: null, dayType: 'working', leave: null, now: t(23), employed: true,
      punches: [{ at: t(9), direction: 'in' }, { at: t(13), direction: 'out' }, { at: t(13, 45), direction: 'in' }, { at: t(16), direction: 'out' }, { at: t(16, 20), direction: 'in' }, { at: t(18), direction: 'out' }],
    });
    expect(r.breakCount).toBe(2);
    expect(r.punchedBreakMinutes).toBe(65);
  });
});
