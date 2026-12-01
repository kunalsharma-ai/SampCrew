import type { AttendanceToday } from '@/lib/types';

/** The punch note that marks a check-out as the start of a break (the next check-in ends it). */
export const BREAK_NOTE = 'Break';

type Punches = AttendanceToday['punches'];

/** A check-out that starts a break: from the web (note "Break") or the phone (purpose break). */
export const startsBreak = (p: Punches[number]) => p.direction === 'out' && (p.note === BREAK_NOTE || p.purpose === 'break');

/** Worked and break minutes from today's punches, counting an open check-in (or break) up to now. */
export function tally(punches: Punches, now: number) {
  let worked = 0;
  let breaks = 0;
  let inAt: number | null = null;
  let outAt: number | null = null;
  for (const p of punches) {
    const at = Date.parse(p.at);
    if (p.direction === 'in') {
      if (outAt !== null) breaks += at - outAt;
      inAt = at;
      outAt = null;
    } else if (inAt !== null) {
      worked += at - inAt;
      inAt = null;
      outAt = at;
    }
  }
  const open = inAt !== null;
  if (inAt !== null) worked += now - inAt;
  const last = punches.at(-1);
  const onBreak = !open && Boolean(last && startsBreak(last));
  if (onBreak && outAt !== null) breaks += now - outAt;
  const lastOut = [...punches].reverse().find((p) => p.direction === 'out' && !startsBreak(p))?.at ?? null;
  return { worked: Math.max(0, Math.round(worked / 60000)), breaks: Math.round(breaks / 60000), open, onBreak, firstIn: punches.find((p) => p.direction === 'in')?.at ?? null, lastOut: open || onBreak ? null : lastOut };
}

export interface BreakSession {
  /** 1, 2, 3 ... in the order they were taken. */
  n: number;
  start: string;
  /** Null while the break is still running. */
  end: string | null;
  minutes: number;
}

/** Each break taken today, with how long it lasted (a running break counts up to now). */
export function breakSessions(punches: Punches, now: number): BreakSession[] {
  const out: BreakSession[] = [];
  punches.forEach((p, i) => {
    if (!startsBreak(p)) return;
    const end = punches.slice(i + 1).find((q) => q.direction === 'in')?.at ?? null;
    const minutes = Math.max(0, Math.round(((end ? Date.parse(end) : now) - Date.parse(p.at)) / 60000));
    out.push({ n: out.length + 1, start: p.at, end, minutes });
  });
  return out;
}

/** Total break time: the sum of the breaks listed, so the total always matches the breaks shown. */
export const breakMinutes = (breaks: BreakSession[]) => breaks.reduce((n, b) => n + b.minutes, 0);

/** Minutes the shift asks for: its start to its end (overnight shifts wrap), else a standard 8-hour day. */
export function shiftMinutes(shift: AttendanceToday['shift']): number {
  if (!shift) return 480;
  const m = (t: string) => {
    const [h, mm] = t.split(':').map(Number);
    return (h ?? 0) * 60 + (mm ?? 0);
  };
  return (m(shift.end) - m(shift.start) + 1440) % 1440 || 1440;
}

/** "9-hour shift", "8h 30m shift". */
export function shiftLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60}-hour shift` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m shift`;
}

/** "1 break", "3 breaks". */
export const breaksLabel = (n: number) => `${n} break${n === 1 ? '' : 's'}`;

/** "45m", "1h 05m" (and "0m"). */
export function mins(m: number): string {
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "3 breaks, 15 min each" when they were all the same length, else "3 breaks: 10m, 15m, 20m". */
export function breaksSentence(list: BreakSession[]): string {
  if (!list.length) return 'No breaks yet';
  if (list.length === 1) return `1 break of ${mins(list[0]!.minutes)}`;
  const same = list.every((b) => b.minutes === list[0]!.minutes);
  return same ? `${breaksLabel(list.length)}, ${mins(list[0]!.minutes)} each` : `${breaksLabel(list.length)}: ${list.map((b) => mins(b.minutes)).join(', ')}`;
}
