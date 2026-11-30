/**
 * The My Day greeting (30 November 2026, Kunal's spec): a message that changes with the time of day and with the
 * person's attendance today: early bird, right on time, late (only once the grace period has passed), please punch in,
 * on a break, day complete, holiday, weekly off or leave. Respects the person's own shift and grace period.
 *
 * Pure: the page calls it every few seconds with the live clock, so the message moves on by itself (a late check-in
 * reminder appears the moment the grace period ends).
 */

export type GreetingMood = 'early' | 'on_time' | 'late' | 'waiting' | 'reminder' | 'working' | 'break' | 'done' | 'off' | 'leave' | 'welcome';

export interface GreetingInput {
  firstName: string;
  /** Local minutes after midnight (organization time zone). */
  nowMinutes: number;
  /** A number that changes once a day (for example the day of the year), so the wording varies from day to day. */
  daySeed: number;
  phase: 'not_in' | 'working' | 'on_break' | 'done';
  /** Local minutes of the first check-in today. */
  firstInMinutes: number | null;
  shift: { startMinutes: number; endMinutes: number; graceLateMinutes: number } | null;
  dayType: 'working' | 'weekly_off' | 'holiday';
  holidayName?: string | null;
  onLeave?: { name: string; half: boolean } | null;
  /** Minutes worked so far today. */
  workedMinutes: number;
}

export interface Greeting {
  mood: GreetingMood;
  /** "Good morning, Kunal!" */
  salutation: string;
  /** The big line: "You're an early bird today!" */
  headline: string;
  /** The line under it. */
  message: string;
  /** A short badge: "Early bird", "On time", "Late by 7 min". */
  badge: string | null;
}

const clock = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  const h = Math.floor(x / 60);
  return `${((h + 11) % 12) + 1}:${String(x % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`);
const pick = <T,>(list: readonly T[], seed: number): T => list[((seed % list.length) + list.length) % list.length]!;

/** "Good morning" before noon, "Good afternoon" until 5 PM, then "Good evening" (and "Working late" after 10 PM). */
export function salutationFor(nowMinutes: number): string {
  if (nowMinutes < 5 * 60) return 'Working late';
  if (nowMinutes < 12 * 60) return 'Good morning';
  if (nowMinutes < 17 * 60) return 'Good afternoon';
  if (nowMinutes < 22 * 60) return 'Good evening';
  return 'Working late';
}

export function myDayGreeting(i: GreetingInput): Greeting {
  const n = i.firstName.trim() || 'there';
  const salutation = `${salutationFor(i.nowMinutes)}, ${n}!`;
  const s = i.shift;
  const graceEnds = s ? s.startMinutes + s.graceLateMinutes : null;

  if (i.phase === 'on_break') {
    return { mood: 'break', salutation, headline: pick(["You're on a break", 'Recharge time', 'Taking five'], i.daySeed), message: `Enjoy it, ${n}. Press End break when you are back, and your working time picks up from there.`, badge: 'On a break' };
  }
  if (i.phase === 'done') {
    return { mood: 'done', salutation, headline: pick(['Your working day is complete', "That's a wrap for today", 'Day done, well done'], i.daySeed), message: `You worked ${dur(i.workedMinutes)} today. Have a good evening, ${n}!`, badge: 'Day complete' };
  }
  if (i.phase === 'working') {
    const firstIn = i.firstInMinutes;
    if (s && firstIn !== null && graceEnds !== null) {
      if (firstIn < s.startMinutes) {
        return { mood: 'early', salutation, headline: pick(["You're an early bird today!", `Early bird, ${n}!`, 'Up and running before the bell!'], i.daySeed), message: `You checked in at ${clock(firstIn)}, ${dur(s.startMinutes - firstIn)} before your ${clock(s.startMinutes)} start. Great start to the day.`, badge: 'Early bird' };
      }
      if (firstIn <= graceEnds) {
        return { mood: 'on_time', salutation, headline: pick([`${n}, you're right on time.`, 'Right on the dot!', 'Perfectly on time'], i.daySeed), message: `Checked in at ${clock(firstIn)}. Your shift runs ${clock(s.startMinutes)} to ${clock(s.endMinutes)}.`, badge: 'On time' };
      }
      const late = firstIn - graceEnds;
      return { mood: 'late', salutation, headline: `${n}, you checked in ${dur(late)} late`, message: `Your check-in time was ${clock(s.startMinutes)} (grace until ${clock(graceEnds)}). You are in now, so let's make it a good one.`, badge: `Late by ${dur(late)}` };
    }
    return { mood: 'working', salutation, headline: pick([`Welcome back, ${n}!`, "You're checked in", 'Have a productive day'], i.daySeed), message: firstIn !== null ? `Checked in at ${clock(firstIn)}. ${dur(i.workedMinutes)} worked so far.` : 'You are checked in.', badge: 'Working' };
  }

  // Not checked in yet.
  if (i.onLeave && !i.onLeave.half) {
    return { mood: 'leave', salutation, headline: 'You are on leave today', message: `${i.onLeave.name}. Enjoy your time off, ${n}. Nothing to punch in for.`, badge: 'On leave' };
  }
  if (i.dayType === 'holiday') {
    return { mood: 'off', salutation, headline: i.holidayName ? `Happy ${i.holidayName}!` : "It's a holiday", message: 'No check-in needed today. Enjoy the day.', badge: 'Holiday' };
  }
  if (i.dayType === 'weekly_off') {
    return { mood: 'off', salutation, headline: 'Enjoy your weekly off', message: 'No check-in needed today. If you are working, you can still check in.', badge: 'Weekly off' };
  }
  if (!s || graceEnds === null) {
    return { mood: 'welcome', salutation, headline: pick([`Welcome, ${n}!`, 'Ready when you are', 'A fresh day ahead'], i.daySeed), message: 'Check in when you start work.', badge: null };
  }
  if (i.nowMinutes < s.startMinutes) {
    return { mood: 'waiting', salutation, headline: pick(['Be an early bird today', 'A fresh day ahead', 'Ready when you are'], i.daySeed), message: `Your shift starts at ${clock(s.startMinutes)}. Check in early and start strong.`, badge: `Starts ${clock(s.startMinutes)}` };
  }
  if (i.nowMinutes <= graceEnds) {
    return { mood: 'waiting', salutation, headline: `${n}, it's time to check in`, message: `Your shift started at ${clock(s.startMinutes)}. You are still within the grace period, until ${clock(graceEnds)}.`, badge: 'Grace period' };
  }
  const late = Math.round(i.nowMinutes - graceEnds);
  return { mood: 'reminder', salutation, headline: `${n}, you are late. Please punch in!`, message: `Your scheduled check-in time was ${clock(s.startMinutes)} and the grace period ended at ${clock(graceEnds)}.`, badge: `Late by ${dur(late)}` };
}
