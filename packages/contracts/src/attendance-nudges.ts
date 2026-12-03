/**
 * Reminders shown when someone opens their dashboard (3 December 2026, Kunal's list items 12 and 16):
 * - "You have not checked in yet": the person is signed in on a working day, their shift has started and SampCrew has
 *   no check-in from them.
 * - "Apply for comp-off": they worked (checked in) on a weekly off or a holiday and have not asked for comp-off yet
 *   (see CompOffEligibleDay in feedback-89.ts).
 * Pure, so the API, the web, the phone and the tests agree on when the check-in reminder shows.
 */
import { fmtHhmm, fromLocal } from './zoned-time';
import { shiftLength } from './attendance-engine';

export interface CheckInReminderInput {
  /** The work date the current instant belongs to, in the person's time zone. */
  date: string;
  timeZone: string;
  now: number;
  dayType: 'working' | 'weekly_off' | 'holiday';
  /** The planned shift (minutes after local midnight); none: no reminder, as there is no start time to go by. */
  shift: { name: string; startMinutes: number; endMinutes: number; graceLateMinutes: number; flexMinutes?: number | null } | null;
  employed: boolean;
  /** Any punch in today's window. */
  hasPunch: boolean;
  /** Approved leave today: the whole day, or the first or second half. */
  leave: 'full' | 'first_half' | 'second_half' | null;
  /** Approved work from home that counts as present without a check-in. */
  autoPresent: boolean;
}

export interface CheckInReminder {
  date: string;
  shiftName: string;
  /** Local "HH:MM" the shift starts (the end of the flexible start window for a flexible timing). */
  startsAt: string;
  /** Minutes since the start. */
  minutesPast: number;
  /** Past the start plus its grace time: checking in now counts as late. */
  late: boolean;
  /** The instant the reminder started to apply, so the screens can tell whether it was already dismissed. */
  dueSince: string;
}

/** The reminder to check in, or null when there is nothing to remind about. */
export function checkInReminder(i: CheckInReminderInput): CheckInReminder | null {
  if (!i.employed || i.hasPunch || i.autoPresent || i.dayType !== 'working' || !i.shift) return null;
  if (i.leave === 'full' || i.leave === 'first_half') return null;
  const s = i.shift;
  // Flexible timing: due once the latest allowed start has passed.
  const startMinutes = s.startMinutes + Math.max(0, s.flexMinutes ?? 0);
  const start = fromLocal(i.date, startMinutes, i.timeZone);
  const end = fromLocal(i.date, s.startMinutes, i.timeZone) + shiftLength(s) * 60_000;
  if (i.now < start || i.now >= end) return null;
  const minutesPast = Math.floor((i.now - start) / 60_000);
  return { date: i.date, shiftName: s.name, startsAt: fmtHhmm(startMinutes % 1440), minutesPast, late: minutesPast > s.graceLateMinutes, dueSince: new Date(start).toISOString() };
}

/** "5 minutes", "1 hour 20 minutes". */
export function minutesLabel(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (!h) return part(r, 'minute');
  return r ? `${part(h, 'hour')} ${part(r, 'minute')}` : part(h, 'hour');
}
