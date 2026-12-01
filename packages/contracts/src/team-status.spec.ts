import { describe, expect, it } from 'vitest';
import { TEAM_MOOD, teamCounts, teamHighlights, teamMemberStatus, teamMood, type TeamStatusInput } from './team-status';

const DAY = Date.UTC(2026, 10, 30, 0, 0);
/** Now at a local clock time (the time zone is UTC here, so minutes and instants agree). */
const at = (h: number, m = 0) => ({ now: DAY + (h * 60 + m) * 60_000, nowMinutes: h * 60 + m });
const shift = { startMinutes: 9 * 60 + 30, endMinutes: 18 * 60 + 30, graceLateMinutes: 15, halfDayMinutes: 240 };
const input = (over: Partial<TeamStatusInput>): TeamStatusInput => ({ ...at(10), dayType: 'working', leave: null, wfh: false, shift, punches: [], ...over });
const punch = (h: number, m: number, direction: 'in' | 'out', note?: string) => ({ at: DAY + (h * 60 + m) * 60_000, direction, note });

describe('Team Status', () => {
  it('is not checked in (never absent) before the shift and within the grace period', () => {
    expect(teamMemberStatus(input(at(9, 0))).status).toBe('not_checked_in');
    expect(teamMemberStatus(input(at(9, 40))).detail).toMatch(/grace period/);
  });

  it('stays not checked in while late, and is absent only when too late for a half day', () => {
    const late = teamMemberStatus(input(at(11, 0)));
    expect(late.status).toBe('not_checked_in');
    expect(late.late).toBe(true);
    expect(teamMemberStatus(input(at(15, 0))).status).toBe('absent');
  });

  it('follows check-in, break and check-out', () => {
    expect(teamMemberStatus(input({ punches: [punch(9, 20, 'in')] })).status).toBe('checked_in');
    const onBreak = teamMemberStatus(input({ ...at(13, 10), punches: [punch(9, 20, 'in'), punch(13, 0, 'out', 'Break')] }));
    expect(onBreak.status).toBe('on_break');
    expect(teamMemberStatus(input({ ...at(19, 0), punches: [punch(9, 20, 'in'), punch(18, 40, 'out')] })).status).toBe('checked_out');
  });

  it('marks a late check-in after the grace period', () => {
    const r = teamMemberStatus(input({ ...at(10, 30), punches: [punch(10, 0, 'in')] }));
    expect(r.late).toBe(true);
    expect(r.lateMinutes).toBe(15);
  });

  it('shows leave, holidays, weekly offs and work from home', () => {
    expect(teamMemberStatus(input({ leave: 'full', leaveTypeName: 'Casual Leave' })).status).toBe('on_leave');
    expect(teamMemberStatus(input({ ...at(16), dayType: 'holiday', holidayName: 'Diwali' })).status).toBe('day_off');
    expect(teamMemberStatus(input({ ...at(16), dayType: 'weekly_off' })).status).toBe('day_off');
    expect(teamMemberStatus(input({ ...at(16), wfh: true })).status).toBe('wfh');
    expect(teamMemberStatus(input({ wfh: true, punches: [punch(9, 25, 'in')] })).status).toBe('wfh');
  });

  it('counts half-day leave by the half of the shift', () => {
    expect(teamMemberStatus(input({ ...at(10), leave: 'first_half' })).status).toBe('on_leave');
    expect(teamMemberStatus(input({ ...at(14, 20), leave: 'first_half' })).status).toBe('not_checked_in');
    expect(teamMemberStatus(input({ ...at(10), leave: 'second_half' })).status).toBe('not_checked_in');
    expect(teamMemberStatus(input({ ...at(15), leave: 'second_half' })).status).toBe('on_leave');
  });

  it('counts who is available', () => {
    const c = teamCounts(['checked_in', 'on_break', 'wfh', 'absent', 'on_leave']);
    expect(c.total).toBe(5);
    expect(c.available).toBe(3);
    expect(c.absent).toBe(1);
  });
});

describe('team status: breaks, early out and mood (30 November 2026 follow-up)', () => {
  const shift = { startMinutes: 9 * 60, endMinutes: 18 * 60, graceLateMinutes: 10, halfDayMinutes: 240 };
  const day = Date.UTC(2026, 10, 30);
  const at = (h: number, m = 0) => day + (h * 60 + m) * 60_000;
  const base = { dayType: 'working' as const, leave: null, wfh: false, shift };

  it('adds up breaks, counts a running one and knows when it started', () => {
    const r = teamMemberStatus({ ...base, now: at(13, 40), nowMinutes: 13 * 60 + 40, punches: [
      { at: at(9, 2), direction: 'in' }, { at: at(11, 0), direction: 'out', note: 'Break' }, { at: at(11, 15), direction: 'in' }, { at: at(13, 30), direction: 'out', note: 'Break' },
    ] });
    expect(r.status).toBe('on_break');
    expect(r.breaks).toBe(2);
    expect(r.breakMinutes).toBe(25);
    expect(r.breakStartedAt).toBe(at(13, 30));
    expect(r.checkedOutAt).toBeNull();
  });

  it('a check-out before the shift ends is early, and the mood says so', () => {
    const r = teamMemberStatus({ ...base, now: at(17, 0), nowMinutes: 17 * 60, punches: [{ at: at(9, 0), direction: 'in' }, { at: at(16, 30), direction: 'out' }] });
    expect(r.status).toBe('checked_out');
    expect(r.checkedOutAt).toBe(at(16, 30));
    expect(r.earlyOutMinutes).toBe(90);
    expect(teamMood({ status: r.status, late: r.late, earlyOutMinutes: r.earlyOutMinutes })).toBe('early_out');
  });

  it('late is worried, on time is happy, half-day leave is marked', () => {
    const late = teamMemberStatus({ ...base, now: at(10, 0), nowMinutes: 600, punches: [{ at: at(9, 40), direction: 'in' }] });
    expect(teamMood({ status: late.status, late: late.late, earlyOutMinutes: 0 })).toBe('late');
    expect(TEAM_MOOD.late.emoji).toBe('😟');
    const ok = teamMemberStatus({ ...base, now: at(10, 0), nowMinutes: 600, punches: [{ at: at(9, 5), direction: 'in' }] });
    expect(teamMood({ status: ok.status, late: ok.late, earlyOutMinutes: 0 })).toBe('great');
    const half = teamMemberStatus({ ...base, leave: 'first_half', leaveTypeName: 'Casual Leave', now: at(10, 0), nowMinutes: 600, punches: [] });
    expect(half.halfDay).toBe(true);
  });

  it('highlights count late, early out, half days and leave by type', () => {
    const h = teamHighlights([
      { status: 'checked_in', late: true, earlyOutMinutes: 0, halfDay: false, leave: null, checkedInAt: 'x' },
      { status: 'checked_in', late: false, earlyOutMinutes: 0, halfDay: false, leave: null, checkedInAt: 'x' },
      { status: 'on_leave', late: false, earlyOutMinutes: 0, halfDay: false, leave: { code: 'CL', name: 'Casual Leave', color: null }, checkedInAt: null },
      { status: 'on_leave', late: false, earlyOutMinutes: 0, halfDay: true, leave: { code: 'PL', name: 'Privilege Leave', color: null }, checkedInAt: null },
      { status: 'on_leave', late: false, earlyOutMinutes: 0, halfDay: false, leave: { code: 'CL', name: 'Casual Leave', color: null }, checkedInAt: null },
      { status: 'checked_out', late: false, earlyOutMinutes: 30, halfDay: false, leave: null, checkedInAt: 'x' },
    ]);
    expect(h).toMatchObject({ late: 1, earlyOut: 1, halfDay: 1, onTime: 2 });
    expect(h.leaveTypes.map((t) => `${t.count} ${t.code}`)).toEqual(['2 CL', '1 PL']);
  });
});
