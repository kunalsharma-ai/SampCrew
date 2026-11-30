import { describe, expect, it } from 'vitest';
import { myDayGreeting, salutationFor, type GreetingInput } from './my-day-greeting';

const shift = { startMinutes: 9 * 60 + 30, endMinutes: 18 * 60 + 30, graceLateMinutes: 10 };
const g = (over: Partial<GreetingInput>) => myDayGreeting({ firstName: 'Kunal', nowMinutes: 9 * 60, daySeed: 3, phase: 'not_in', firstInMinutes: null, shift, dayType: 'working', workedMinutes: 0, ...over });

describe('My Day greeting', () => {
  it('follows the time of day', () => {
    expect(salutationFor(8 * 60)).toBe('Good morning');
    expect(salutationFor(14 * 60)).toBe('Good afternoon');
    expect(salutationFor(19 * 60)).toBe('Good evening');
    expect(g({}).salutation).toBe('Good morning, Kunal!');
  });

  it('praises an early bird and an on-time check-in', () => {
    expect(g({ phase: 'working', firstInMinutes: 9 * 60 + 10, nowMinutes: 9 * 60 + 20 }).mood).toBe('early');
    expect(g({ phase: 'working', firstInMinutes: 9 * 60 + 38, nowMinutes: 9 * 60 + 40 }).mood).toBe('on_time');
  });

  it('calls a check-in late only after the grace period', () => {
    const r = g({ phase: 'working', firstInMinutes: 9 * 60 + 47, nowMinutes: 10 * 60 });
    expect(r.mood).toBe('late');
    expect(r.badge).toBe('Late by 7 min');
  });

  it('reminds the person to punch in once the grace period has passed', () => {
    expect(g({ nowMinutes: 9 * 60 + 35 }).mood).toBe('waiting');
    const r = g({ nowMinutes: 9 * 60 + 45 });
    expect(r.mood).toBe('reminder');
    expect(r.headline).toBe('Kunal, you are late. Please punch in!');
  });

  it('knows breaks, finished days, leave and days off', () => {
    expect(g({ phase: 'on_break' }).mood).toBe('break');
    expect(g({ phase: 'done', workedMinutes: 545 }).message).toMatch(/9h 05m/);
    expect(g({ onLeave: { name: 'Casual Leave', half: false } }).mood).toBe('leave');
    expect(g({ dayType: 'holiday', holidayName: 'Diwali' }).headline).toBe('Happy Diwali!');
    expect(g({ dayType: 'weekly_off' }).mood).toBe('off');
  });
});
