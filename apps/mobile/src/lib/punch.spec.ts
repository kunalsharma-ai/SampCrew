import { describe, expect, it } from 'vitest';
import { breaksSentence, dayPunches, dayView, mins, punchActions, shiftLength, stateHeadline, stopwatch } from './punch';

const shift = { code: 'G', name: 'General', start: '09:00', end: '18:00' };
const at = (hhmm: string) => `2026-12-01T${hhmm}:00.000Z`;
const t = (hhmm: string) => Date.parse(at(hhmm));

describe('check-in card: the day from its punches', () => {
  it('has not started before the first check-in', () => {
    const v = dayView([], shift, t('08:00'));
    expect(v.state).toBe('not_started');
    expect(v.next).toBe('in');
    expect(v.workedMinutes).toBe(0);
    expect(punchActions(v.state, true).main.label).toBe('Check in');
    expect(punchActions(v.state, true).side).toBeNull();
  });

  it('counts the running stretch up to now while working', () => {
    const v = dayView(dayPunches([{ id: '1', at: at('09:00'), direction: 'in', source: 'mobile', geofence: null }]), shift, t('11:30'));
    expect(v.state).toBe('working');
    expect(v.workedMinutes).toBe(150);
    expect(v.workingSince).toBe(at('09:00'));
    expect(v.shiftMinutes).toBe(540);
    expect(v.progress).toBeCloseTo(150 / 540);
    const a = punchActions(v.state, true);
    expect(a.main).toEqual({ kind: 'work', direction: 'out', label: 'Check out' });
    expect(a.side).toEqual({ kind: 'break', direction: 'out', label: 'Start break' });
    expect(punchActions(v.state, false).side).toBeNull();
  });

  it('leaves breaks out of the worked time and counts each break', () => {
    const punches = dayPunches([
      { id: '1', at: at('09:00'), direction: 'in', source: 'mobile', geofence: null },
      { id: '2', at: at('11:00'), direction: 'out', purpose: 'break', source: 'mobile', geofence: null },
      { id: '3', at: at('11:15'), direction: 'in', purpose: 'break', source: 'mobile', geofence: null },
      { id: '4', at: at('14:00'), direction: 'out', purpose: 'break', source: 'mobile', geofence: null },
    ]);
    const v = dayView(punches, shift, t('14:15'));
    expect(v.state).toBe('on_break');
    expect(v.workedMinutes).toBe(120 + 165);
    expect(v.breaks.map((b) => b.minutes)).toEqual([15, 15]);
    expect(v.breakSince).toBe(at('14:00'));
    expect(breaksSentence(v.breaks)).toBe('2 breaks, 15m each');
    expect(punchActions(v.state, true).main.label).toBe('End break');
    expect(punchActions(v.state, true).side?.label).toBe('Check out');
  });

  it('includes punches still waiting on the phone, in time order', () => {
    const punches = dayPunches(
      [{ id: '1', at: at('09:00'), direction: 'in', source: 'mobile', geofence: null }],
      [{ capturedAt: at('18:05'), direction: 'out', purpose: 'work' }],
    );
    expect(punches.at(-1)?.waiting).toBe(true);
    const v = dayView(punches, shift, t('19:00'));
    expect(v.state).toBe('checked_out');
    expect(v.workedMinutes).toBe(545);
    expect(v.shiftDone).toBe(true);
    expect(v.lastOut).toBe(at('18:05'));
    expect(punchActions(v.state, true).main.label).toBe('Check in again');
  });

  it('ignores a second check-in in a row', () => {
    const v = dayView(dayPunches([
      { id: '1', at: at('09:00'), direction: 'in', source: 'web', geofence: null },
      { id: '2', at: at('09:30'), direction: 'in', source: 'mobile', geofence: null },
    ]), shift, t('10:00'));
    expect(v.workedMinutes).toBe(60);
    expect(v.firstIn).toBe(at('09:00'));
  });

  it('takes the server state when there are no punches', () => {
    expect(dayView([], shift, t('10:00'), 'checked_out').state).toBe('checked_out');
  });
});

describe('check-in card: words and numbers', () => {
  it('measures shifts, overnight ones too', () => {
    expect(shiftLength(shift)).toBe(540);
    expect(shiftLength({ ...shift, start: '22:00', end: '06:00' })).toBe(480);
    expect(shiftLength(null)).toBe(480);
    expect(dayView([], { ...shift, start: '09:00', end: '17:30' }, 0).shiftLabel).toBe('8h 30m shift');
    expect(dayView([], shift, 0).shiftLabel).toBe('9-hour shift');
  });

  it('writes minutes, stopwatches and the break line', () => {
    expect(mins(45)).toBe('45m');
    expect(mins(65)).toBe('1h 05m');
    expect(stopwatch(65_000)).toBe('1:05');
    expect(stopwatch(3_725_000)).toBe('1:02:05');
    expect(breaksSentence([])).toBe('No breaks yet');
    expect(breaksSentence([{ n: 1, start: '', end: '', minutes: 20 }])).toBe('1 break of 20m');
    expect(breaksSentence([{ n: 1, start: '', end: '', minutes: 10 }, { n: 2, start: '', end: '', minutes: 25 }])).toBe('2 breaks: 10m, 25m');
  });

  it('greets by state', () => {
    expect(stateHeadline('not_started', 'Arjun')).toBe('Ready to start, Arjun?');
    expect(stateHeadline('working')).toBe("You're checked in");
    expect(stateHeadline('on_break')).toBe('Enjoy your break');
  });
});
