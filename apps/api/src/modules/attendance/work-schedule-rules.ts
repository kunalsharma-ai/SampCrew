import { scheduleFor, scheduleMakesWorking, wfhOnly, type ScheduleRule } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';

/**
 * Work schedule entries (issue #93) as the attendance engine, the leave day count and the calendars read them. Kept
 * apart from the service so modules that only read them (leave, attendance days) do not depend on its writes.
 */

/** Active entries that may touch the dates from..to (removed ones are history only). */
export async function loadScheduleRules(tx: TenantTx, from?: string, to?: string): Promise<ScheduleRule[]> {
  // Company events (holiday calendar) are shown, never scheduled: the engine and the leave count leave them out.
  const filter: Record<string, unknown> = { removed_at: null, day_type: { $ne: 'event' } };
  const and: Record<string, unknown>[] = [];
  if (to) and.push({ start_date: { $lte: to } });
  if (from) and.push({ $or: [{ end_date: null }, { end_date: { $gte: from } }] });
  if (and.length) filter.$and = and;
  const rows = await tx.collection('work_schedule_rules').find(filter, { sort: { created_at: 1 } });
  return rows.map((r) => ({
    id: r.id as string,
    day_type: r.day_type,
    pattern: r.pattern,
    start_date: r.start_date as string,
    end_date: (r.end_date as string | null) ?? null,
    weekdays: ((r.weekdays as number[] | null) ?? []).map(Number),
    reason: r.reason as string,
    wfh_attendance: r.wfh_attendance ?? null,
    applies_to: r.applies_to,
    employee_ids: (r.employee_ids as string[] | null) ?? [],
    hr_workspace_ids: (r.hr_workspace_ids as string[] | null) ?? null,
    created_at: r.created_at as Date,
  }));
}

/** The entries for one person, ready to ask about a date. */
export function personSchedule(rules: readonly ScheduleRule[], person: { id: string; hrWorkspaceId: string | null }) {
  return (date: string) => scheduleFor(rules, person, date);
}

/** For the leave day count: a working (or WFH) day is true, a holiday or weekly off false, no entry undefined. */
export function leaveDayOverride(rules: readonly ScheduleRule[], person: { id: string; hrWorkspaceId: string | null }, holidays?: ReadonlySet<string>) {
  const at = personSchedule(rules, person);
  return (date: string): boolean | undefined => {
    const r = at(date);
    // Work from home alone does not change whether the day is worked (issue #191): the calendar decides.
    if (!r || wfhOnly(r)) return undefined;
    // A weekday worked every week (weekly off switched off for the person) stays off on a public holiday.
    if (r.day_type === 'working' && r.pattern === 'weekly' && holidays?.has(date)) return false;
    return scheduleMakesWorking(r);
  };
}
