import type { Punch, Today } from './types';

/**
 * The working day as the check-in card shows it, worked out on the phone from today's punches (and the punches still
 * waiting on the phone), so the timer, the shift bar and the buttons move every second without asking the server.
 * Pure functions: tested in punch.spec.ts.
 */

export type PunchState = 'not_started' | 'working' | 'on_break' | 'checked_out';
/** A punch as the card reads it: sent ones from the server, waiting ones from the phone's queue. */
export interface DayPunch {
  at: string;
  direction: 'in' | 'out';
  purpose?: 'work' | 'break' | null;
  /** Still on the phone, not yet sent. */
  waiting?: boolean;
}

export interface BreakSession {
  n: number;
  start: string;
  end: string | null;
  minutes: number;
}

export interface DayView {
  state: PunchState;
  /** The direction of the main button's punch. */
  next: 'in' | 'out';
  firstIn: string | null;
  lastOut: string | null;
  /** Minutes at work (breaks left out), the running stretch counted up to now. */
  workedMinutes: number;
  breaks: BreakSession[];
  breakMinutes: number;
  /** The running break's start, when on one. */
  breakSince: string | null;
  /** When the current working stretch began. */
  workingSince: string | null;
  shiftMinutes: number;
  /** 0 to 1: worked minutes against the shift. */
  progress: number;
  shiftDone: boolean;
  /** "9-hour shift", "8h 30m shift". */
  shiftLabel: string;
}

/** Minutes as "45m" or "1h 05m". */
export const mins = (m: number) => {
  const v = Math.max(0, Math.round(m));
  return v < 60 ? `${v}m` : `${Math.floor(v / 60)}h ${String(v % 60).padStart(2, '0')}m`;
};

/** A running time as "1:02:07" or "12:07" (hours only when there are some). */
export function stopwatch(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** The length of a shift from "09:00" to "18:00" in minutes (night shifts wrap past midnight); 8 hours without one. */
export function shiftLength(shift: Today['shift']): number {
  if (!shift) return 480;
  const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const d = (toMin(shift.end) - toMin(shift.start) + 1440) % 1440;
  return d || 1440;
}

/** The punches of the day in time order: sent ones and the ones still waiting on the phone. */
export function dayPunches(punches: readonly Punch[], waiting: readonly { capturedAt: string; direction?: 'in' | 'out'; purpose?: 'work' | 'break' }[] = []): DayPunch[] {
  const all: DayPunch[] = [
    ...punches.map((p) => ({ at: p.at, direction: p.direction, purpose: p.purpose ?? 'work' })),
    ...waiting.filter((q) => q.direction).map((q) => ({ at: q.capturedAt, direction: q.direction!, purpose: q.purpose ?? 'work', waiting: true })),
  ];
  return all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/**
 * The day from its punches. A check-out marked "break" starts a break and the next check-in ends it; every other
 * check-out ends the working stretch. `serverState` (from the server's last answer) settles the state when there are
 * no punches yet on this phone's clock, for example after a day without punches but with a leave or holiday.
 */
export function dayView(punches: readonly DayPunch[], shift: Today['shift'], now: number, serverState?: Today['state']): DayView {
  let state: PunchState = 'not_started';
  let since: string | null = null;
  let worked = 0;
  let firstIn: string | null = null;
  let lastOut: string | null = null;
  const breaks: BreakSession[] = [];
  for (const p of punches) {
    const t = Date.parse(p.at);
    if (p.direction === 'in') {
      if (state === 'working') continue; // a second check-in in a row changes nothing
      if (state === 'on_break') {
        const b = breaks[breaks.length - 1];
        if (b) {
          b.end = p.at;
          b.minutes = Math.max(0, Math.round((t - Date.parse(b.start)) / 60000));
        }
      }
      firstIn ??= p.at;
      since = p.at;
      state = 'working';
    } else {
      if (state === 'working' && since) worked += Math.max(0, t - Date.parse(since));
      since = null;
      if (p.purpose === 'break' && state === 'working') {
        breaks.push({ n: breaks.length + 1, start: p.at, end: null, minutes: 0 });
        state = 'on_break';
      } else {
        lastOut = p.at;
        state = 'checked_out';
      }
    }
  }
  if (state === 'working' && since) worked += Math.max(0, now - Date.parse(since));
  const open = breaks.find((b) => b.end === null);
  if (open) open.minutes = Math.max(0, Math.round((now - Date.parse(open.start)) / 60000));
  if (!punches.length && serverState) state = serverState;
  const shiftMinutes = shiftLength(shift);
  const workedMinutes = Math.floor(worked / 60000);
  return {
    state,
    next: state === 'working' || state === 'on_break' ? 'out' : 'in',
    firstIn,
    lastOut,
    workedMinutes,
    breaks,
    breakMinutes: breaks.reduce((a, b) => a + b.minutes, 0),
    breakSince: open?.start ?? null,
    workingSince: state === 'working' ? since : null,
    shiftMinutes,
    progress: Math.max(0, Math.min(1, workedMinutes / shiftMinutes)),
    shiftDone: workedMinutes >= shiftMinutes,
    shiftLabel: shiftMinutes % 60 === 0 ? `${shiftMinutes / 60}-hour shift` : `${mins(shiftMinutes)} shift`,
  };
}

/** The breaks in one bold line: "No breaks yet", "1 break of 15m", "3 breaks, 15m each", "2 breaks: 10m, 25m". */
export function breaksSentence(breaks: readonly BreakSession[]): string {
  if (!breaks.length) return 'No breaks yet';
  if (breaks.length === 1) return `1 break of ${mins(breaks[0]!.minutes)}`;
  const same = breaks.every((b) => b.minutes === breaks[0]!.minutes);
  return same ? `${breaks.length} breaks, ${mins(breaks[0]!.minutes)} each` : `${breaks.length} breaks: ${breaks.map((b) => mins(b.minutes)).join(', ')}`;
}

/** What the big button does now, and the smaller one beside it (null: none). */
export function punchActions(state: PunchState, breaksOn: boolean): { main: { kind: 'work' | 'break'; direction: 'in' | 'out'; label: string }; side: { kind: 'work' | 'break'; direction: 'in' | 'out'; label: string } | null } {
  switch (state) {
    case 'working':
      return { main: { kind: 'work', direction: 'out', label: 'Check out' }, side: breaksOn ? { kind: 'break', direction: 'out', label: 'Start break' } : null };
    case 'on_break':
      return { main: { kind: 'break', direction: 'in', label: 'End break' }, side: { kind: 'work', direction: 'out', label: 'Check out' } };
    case 'checked_out':
      return { main: { kind: 'work', direction: 'in', label: 'Check in again' }, side: null };
    default:
      return { main: { kind: 'work', direction: 'in', label: 'Check in' }, side: null };
  }
}

/** The headline over the button. */
export function stateHeadline(state: PunchState, firstName?: string): string {
  const who = firstName ? `, ${firstName}` : '';
  switch (state) {
    case 'working': return `You're checked in${who}`;
    case 'on_break': return 'Enjoy your break';
    case 'checked_out': return `Day done${who}. Well done!`;
    default: return `Ready to start${who}?`;
  }
}
