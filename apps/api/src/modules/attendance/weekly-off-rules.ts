import { describeOffDays, describeWeeklyOff, weeklyOffResolver, weeklyOffRuleFor, type WeeklyOffRule } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';

/**
 * Weekly off settings (1 December 2026) as the attendance engine, the leave day count, payroll and the calendars read
 * them. Kept apart from the service (like work-schedule-rules.ts) so modules that only read them do not depend on it.
 */
export async function loadWeeklyOffRules(tx: TenantTx): Promise<WeeklyOffRule[]> {
  const rows = await tx.collection('weekly_off_rules').find({ removed_at: null }, { sort: { effective_from: 1, created_at: 1 } });
  return rows.map((r) => ({
    id: r.id as string,
    scope: r.scope,
    hr_workspace_id: (r.hr_workspace_id as string | null) ?? null,
    days: (r.days as WeeklyOffRule['days']) ?? null,
    effective_from: r.effective_from as string,
    created_at: r.created_at as Date,
  }));
}

/** For one person: is a date a weekly off (settings first, then the holiday calendar's weekdays). */
export async function weeklyOffFor(tx: TenantTx, hrWorkspaceId: string | null, calendarWeekdays: readonly number[], rules?: WeeklyOffRule[]) {
  return weeklyOffResolver(rules ?? (await loadWeeklyOffRules(tx)), hrWorkspaceId, calendarWeekdays);
}

/**
 * The leave and payroll calendars still take a weekday list; with weekly off settings their answer comes through
 * dayOverride instead (false on a weekly off, undefined otherwise so holidays still count).
 */
export async function weeklyOffOverride(tx: TenantTx, hrWorkspaceId: string | null, calendarWeekdays: readonly number[]) {
  const rules = await loadWeeklyOffRules(tx);
  if (!rules.length) return null;
  const at = weeklyOffResolver(rules, hrWorkspaceId, calendarWeekdays);
  return (date: string): boolean | undefined => (at(date).off ? false : undefined);
}

/**
 * The weekdays a person gets off every week on a date (3 December 2026, for the hire form's Saturday / Sunday weekly
 * off switches): their HR Workspace's or the company's weekly off setting, else their holiday calendar's weekdays. A day
 * off only in some weeks of the month (the 2nd and 4th Saturday) is not "every week".
 */
export async function everyWeekOffFor(tx: TenantTx, person: { hrWorkspaceId: string | null; locationId: string | null; legalEntityId: string | null }, date: string): Promise<number[]> {
  const rule = weeklyOffRuleFor(await loadWeeklyOffRules(tx), person.hrWorkspaceId, date);
  if (rule?.days) return [...new Set(rule.days.filter((d) => !d.weeks.length || d.weeks.length >= 5).map((d) => d.weekday))].sort();
  const calendars = await tx.collection('holiday_calendars').find({
    $or: [...(person.locationId ? [{ location_id: person.locationId }] : []), ...(person.legalEntityId ? [{ location_id: null, legal_entity_id: person.legalEntityId }] : []), { is_default: true }],
  });
  const cal = calendars.find((c) => person.locationId && c.location_id === person.locationId)
    ?? calendars.find((c) => !c.location_id && person.legalEntityId && c.legal_entity_id === person.legalEntityId)
    ?? calendars.find((c) => c.is_default);
  return cal ? ((cal.weekly_offs as number[]) ?? []).map(Number).sort() : [0, 6];
}

/**
 * The weekly off a viewer sees on the holiday calendar on a date (issue #156): the weekdays off every week and how it
 * reads ("Sunday and the 2nd and 4th Saturday"). For a person: their HR Workspace's or the company's setting, then their
 * own weekly off from their profile; without a person (a Super Workspace login): the company's.
 */
export async function weeklyOffSummary(
  tx: TenantTx,
  person: { id: string | null; hrWorkspaceId: string | null; locationId: string | null; legalEntityId: string | null },
  date: string,
): Promise<{ weekdays: number[]; description: string; source: 'company' | 'hr_workspace' | 'own' | 'holiday_calendar' }> {
  const rule = weeklyOffRuleFor(await loadWeeklyOffRules(tx), person.hrWorkspaceId, date);
  const base = await everyWeekOffFor(tx, person, date);
  let weekdays = base;
  if (person.id) {
    const own = await tx.collection('work_schedule_rules').find(
      { removed_at: null, applies_to: 'selected', employee_ids: [person.id], pattern: 'weekly', day_type: { $in: ['weekly_off', 'working'] }, start_date: { $lte: date }, $or: [{ end_date: null }, { end_date: { $gte: date } }] },
      { sort: { created_at: 1 } },
    );
    if (own.length) {
      const off = new Set(base);
      for (const r of own) for (const d of ((r.weekdays as number[] | null) ?? []).map(Number)) (r.day_type === 'weekly_off' ? off.add(d) : off.delete(d));
      const next = [...off].sort((a, b) => a - b);
      if (next.length !== base.length || next.some((d, i) => d !== base[i])) return { weekdays: next, description: describeOffDays(next), source: 'own' };
      weekdays = next;
    }
  }
  if (rule?.days) return { weekdays, description: describeWeeklyOff(rule.days), source: rule.scope === 'hr_workspace' ? 'hr_workspace' : 'company' };
  return { weekdays, description: describeOffDays(weekdays), source: 'holiday_calendar' };
}
