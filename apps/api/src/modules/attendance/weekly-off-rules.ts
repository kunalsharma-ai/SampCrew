import { weeklyOffResolver, type WeeklyOffRule } from '@crew/contracts';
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
