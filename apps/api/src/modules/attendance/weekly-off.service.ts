import { Injectable } from '@nestjs/common';
import {
  CENTRAL_GROUP,
  LEAVE_HR_SWITCHES,
  describeWeeklyOff,
  weekdaysToDays,
  weeklyOffRuleFor,
  zonedTime,
  type WeeklyOffDay,
  type WeeklyOffInput,
  type WeeklyOffRule,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { AttendanceAccessService, type AttendanceViewer } from './attendance-access.service';
import { loadWeeklyOffRules } from './weekly-off-rules';
import { WorkSchedulesService } from './work-schedules.service';
import { hrSwitchOn } from '../workspace-control/hand-over';

const { addDays } = zonedTime;
/** How far back a new weekly off may start (days already paid stay locked by payroll locks anyway). */
const MAX_DAYS_BACK = 62;

export interface WeeklyOffSettingView {
  days: WeeklyOffDay[] | null;
  description: string;
  effectiveFrom: string;
  note: string | null;
  setBy: string | null;
  setAt: string;
}

/**
 * Weekly offs (1 December 2026, contracts attendance-calendar.ts). The Super Workspace sets the company's weekly off
 * days (none are fixed: any weekdays, or only some weeks of the month); HR Workspaces set their own people's while the
 * Super Workspace allows HR Workspaces to mark days on the holiday calendar (the same switch). Each change starts on a
 * date and recomputes attendance from then, so every attendance view, the leave count and payroll follow at once.
 */
@Injectable()
export class WeeklyOffService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly access: AttendanceAccessService,
    private readonly schedules: WorkSchedulesService,
  ) {}

  private async hrMayEdit(tx: TenantTx) {
    const s = await tx.collection('holiday_calendar_settings').findOne({});
    return s?.hr_may_mark !== false;
  }

  /** The HR Workspaces this viewer may change, or 'all'. */
  private async editable(tx: TenantTx, v: AttendanceViewer): Promise<string[] | 'all'> {
    if (v.level === 'super') return 'all';
    if (v.level !== 'hr' || !(await this.hrMayEdit(tx))) return [];
    // Issue #140: and only the HR Workspaces the Super Workspace gave "Manage weekly off settings".
    const allowed: string[] = [];
    for (const g of v.homeGroups) if (await hrSwitchOn(tx, [g], LEAVE_HR_SWITCHES.weeklyOff)) allowed.push(g);
    return allowed.includes(CENTRAL_GROUP) ? 'all' : allowed;
  }

  /** Why an HR Workspace person cannot change weekly offs, or null. */
  private async hrBlockedReason(tx: TenantTx, v: AttendanceViewer): Promise<string | null> {
    if (v.level !== 'hr') return null;
    if (!(await this.hrMayEdit(tx))) return 'The Super Workspace has not allowed HR Workspaces to change days off.';
    const editable = await this.editable(tx, v);
    return editable !== 'all' && !editable.length ? 'The Super Workspace has not allowed your HR Workspace to manage weekly off settings (Workspace Permissions > Leave Management).' : null;
  }

  private async companyWeekdays(tx: TenantTx): Promise<number[]> {
    const cal = await tx.collection('holiday_calendars').findOne({ is_default: true });
    return cal ? ((cal.weekly_offs as number[]) ?? []).map(Number) : [0, 6];
  }

  private async today(tx: TenantTx) {
    const tenant = await tx.collection('tenants').findOne({});
    return zonedTime.localToday((tenant?.timezone as string) ?? 'UTC');
  }

  private async views(tx: TenantTx, rules: WeeklyOffRule[]) {
    const raw = await tx.collection('weekly_off_rules').find({ id: { $in: rules.map((r) => r.id) } });
    const byId = new Map(raw.map((r) => [r.id as string, r]));
    const names = await membershipUserNames(tx, raw.map((r) => r.created_by_membership_id));
    return (r: WeeklyOffRule): WeeklyOffSettingView => {
      const row = byId.get(r.id);
      return {
        days: r.days, description: r.days ? describeWeeklyOff(r.days) : 'Same as the company', effectiveFrom: r.effective_from,
        note: (row?.note as string | null) ?? null, setBy: names.get(row?.created_by_membership_id) ?? null, setAt: new Date(r.created_at).toISOString(),
      };
    };
  }

  /** The company's weekly off, each HR Workspace's, the upcoming changes, history, and what the viewer may change. */
  view() {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const today = await this.today(tx);
      const rules = await loadWeeklyOffRules(tx);
      const view = await this.views(tx, rules);
      const editable = await this.editable(tx, v);
      const calendarDays = weekdaysToDays(await this.companyWeekdays(tx));
      const companyRule = weeklyOffRuleFor(rules.filter((r) => r.scope === 'company'), null, today);
      const company = companyRule ? view(companyRule) : { days: calendarDays, description: describeWeeklyOff(calendarDays), effectiveFrom: '', note: 'From the holiday calendar in Settings', setBy: null, setAt: '' };
      const own = v.employeeId ? await tx.collection('employees').findOne({ id: v.employeeId }, { projection: { hr_workspace_id: 1 } }) : null;
      const ownGroup = (own?.hr_workspace_id as string | null | undefined) ?? null;
      const seeAll = v.level === 'super' || v.homeGroups.includes(CENTRAL_GROUP);
      const groupFilter = seeAll ? { archived_at: null } : { archived_at: null, id: { $in: [...v.homeGroups, ...(ownGroup ? [ownGroup] : [])] } };
      const groups = await tx.collection('hr_workspaces').find(groupFilter, { sort: { name: 1 }, projection: { name: 1 } });
      const counts = new Map<string, number>();
      for (const e of await tx.collection('employees').find({ status: { $ne: 'exited' }, hr_workspace_id: { $in: groups.map((g) => g.id) } }, { projection: { hr_workspace_id: 1 } })) {
        counts.set(e.hr_workspace_id as string, (counts.get(e.hr_workspace_id as string) ?? 0) + 1);
      }
      const hrWorkspaces = groups.map((g) => {
        const ownRules = rules.filter((r) => r.scope === 'hr_workspace' && r.hr_workspace_id === g.id);
        const inForce = weeklyOffRuleFor(ownRules, g.id as string, today);
        const effective = weeklyOffRuleFor(rules, g.id as string, today);
        return {
          id: g.id as string, name: g.name as string, people: counts.get(g.id as string) ?? 0,
          own: inForce && inForce.scope === 'hr_workspace' && inForce.days ? view(inForce) : null,
          effective: effective?.days ? describeWeeklyOff(effective.days) : company.description,
          upcoming: ownRules.filter((r) => r.effective_from > today).map(view),
          canEdit: editable === 'all' || editable.includes(g.id as string),
        };
      });
      return {
        today,
        company,
        companyUpcoming: rules.filter((r) => r.scope === 'company' && r.effective_from > today).map(view),
        history: rules.slice().reverse().slice(0, 30).map((r) => ({ ...view(r), scope: r.scope, hrWorkspace: r.hr_workspace_id ? (groups.find((g) => g.id === r.hr_workspace_id)?.name as string | undefined) ?? 'HR Workspace' : null })),
        hrWorkspaces,
        mine: ownGroup ? (hrWorkspaces.find((g) => g.id === ownGroup)?.effective ?? company.description) : company.description,
        canEditCompany: v.level === 'super',
        hrBlocked: await this.hrBlockedReason(tx, v),
        earliestStart: addDays(today, -MAX_DAYS_BACK),
      };
    });
  }

  /** Sets the company's or one HR Workspace's weekly off from a date, and recomputes attendance from then. */
  async save(input: WeeklyOffInput & { days: WeeklyOffDay[] | null }) {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const today = await this.today(tx);
      if (input.effectiveFrom < addDays(today, -MAX_DAYS_BACK)) throw Errors.badRequest('too_far_back', `A weekly off can start at most ${MAX_DAYS_BACK} days back.`);
      if (input.scope === 'company') {
        if (v.level !== 'super') throw Errors.forbiddenCode('super_workspace_only', 'Only the Super Workspace sets the company weekly off. HR Workspaces set their own people\'s.');
      } else {
        const editable = await this.editable(tx, v);
        if (editable !== 'all' && !editable.includes(input.hrWorkspaceId!)) {
          throw Errors.forbiddenCode('weekly_off_not_allowed', (await this.hrBlockedReason(tx, v)) ?? 'You can change the weekly off only of the HR Workspaces you look after.');
        }
        if (!(await tx.collection('hr_workspaces').exists({ id: input.hrWorkspaceId, archived_at: null }))) throw Errors.notFound('HR Workspace');
      }
      const days = input.days ? input.days.map((d) => ({ weekday: d.weekday, weeks: [...new Set(d.weeks ?? [])].sort() })) : null;
      // A change on the same start date replaces the earlier one (it never applied to a different day).
      await tx.collection('weekly_off_rules').update(
        { scope: input.scope, hr_workspace_id: input.scope === 'company' ? null : input.hrWorkspaceId, effective_from: input.effectiveFrom, removed_at: null },
        { $set: { removed_at: new Date() } },
      );
      const row = await tx.collection('weekly_off_rules').insert({
        scope: input.scope, hr_workspace_id: input.scope === 'company' ? null : input.hrWorkspaceId, days, effective_from: input.effectiveFrom,
        note: input.note?.trim() || null, created_by_membership_id: actor.membershipId,
      });
      const description = days ? describeWeeklyOff(days) : 'the company weekly off';
      const group = input.scope === 'hr_workspace' ? await tx.collection('hr_workspaces').findOne({ id: input.hrWorkspaceId }, { projection: { name: 1 } }) : null;
      await this.audit.record(tx, {
        action: 'weekly_off.changed', resourceType: 'weekly_off', resourceId: row.id as string,
        metadata: { scope: input.scope, hrWorkspace: group?.name ?? null, days, effectiveFrom: input.effectiveFrom },
      });
      const people = await this.schedules.affected(tx, [{
        id: row.id as string, day_type: 'weekly_off', pattern: 'dates', start_date: input.effectiveFrom, end_date: null, weekdays: [], reason: 'Weekly off',
        wfh_attendance: null, applies_to: 'all', employee_ids: [], hr_workspace_ids: input.scope === 'hr_workspace' ? [input.hrWorkspaceId!] : null, created_at: new Date(),
      }]);
      const members = [...new Set(people.map((p) => p.membershipId).filter((m): m is string => !!m && m !== actor.membershipId))];
      if (members.length) {
        const when = input.effectiveFrom <= today ? 'from today' : `from ${new Date(`${input.effectiveFrom}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
        await this.notifications.notify(tx, {
          membershipIds: members, kind: 'attendance.weekly_off', title: `Your weekly off is now ${description} ${when}`,
          body: group ? `Set for ${group.name}.` : 'Set for the company.', link: '/attendance',
        });
        await this.notifications.signal(tx, members, 'attendance.changed', { weeklyOff: row.id });
      }
      return { id: row.id as string, people, description };
    });
    // Attendance from the start date to today follows the new weekly off (later days are worked out when they come).
    const rule = { id: out.id, day_type: 'weekly_off' as const, pattern: 'dates' as const, start_date: input.effectiveFrom, end_date: null, weekdays: [], reason: 'Weekly off', wfh_attendance: null, applies_to: 'all' as const, employee_ids: [], hr_workspace_ids: null, created_at: new Date() };
    await this.schedules.refresh(out.people, [rule]);
    return { id: out.id, description: out.description, people: out.people.length };
  }
}
