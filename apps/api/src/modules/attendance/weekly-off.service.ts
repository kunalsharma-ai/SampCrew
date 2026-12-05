import { Injectable } from '@nestjs/common';
import {
  CENTRAL_GROUP,
  LEAVE_HR_SWITCHES,
  describeOffDays,
  describeWeeklyOff,
  weekdaysToDays,
  weeklyOffRuleFor,
  zonedTime,
  type WeeklyOffDay,
  type WeeklyOffInput,
  type PersonWeeklyOffInput,
  type PersonWeeklyOffView,
  type WeeklyOffRule,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { AttendanceAccessService, type AttendanceViewer } from './attendance-access.service';
import { everyWeekOffFor, loadWeeklyOffRules } from './weekly-off-rules';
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

  /** Issue #156: who sets the weekly off for everyone: the Super Workspace, and company-wide HR while allowed. */
  private async mayEditCompany(tx: TenantTx, v: AttendanceViewer): Promise<boolean> {
    if (v.level === 'super') return true;
    return v.level === 'hr' && (await this.editable(tx, v)) === 'all';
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
  view(opts: { people?: boolean } = {}) {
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
      const me = v.employeeId ? await this.personView(tx, v, v.employeeId).catch(() => null) : null;
      return {
        today,
        company,
        companyUpcoming: rules.filter((r) => r.scope === 'company' && r.effective_from > today).map(view),
        history: rules.slice().reverse().slice(0, 30).map((r) => ({ ...view(r), scope: r.scope, hrWorkspace: r.hr_workspace_id ? (groups.find((g) => g.id === r.hr_workspace_id)?.name as string | undefined) ?? 'HR Workspace' : null })),
        hrWorkspaces,
        mine: me?.description ?? (ownGroup ? (hrWorkspaces.find((g) => g.id === ownGroup)?.effective ?? company.description) : company.description),
        canEditCompany: await this.mayEditCompany(tx, v),
        hrBlocked: await this.hrBlockedReason(tx, v),
        earliestStart: addDays(today, -MAX_DAYS_BACK),
        // Issue #145: people with their own weekly off, and the viewer's own (with their exception, view only).
        exceptions: opts.people ? await this.exceptions(tx, v, today) : [],
        me,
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
        // Issue #156: the Super Workspace, and a company-wide HR Workspace the Super Workspace lets manage weekly offs.
        if (!(await this.mayEditCompany(tx, v))) {
          throw Errors.forbiddenCode('super_workspace_only', (await this.hrBlockedReason(tx, v)) ?? 'Only the Super Workspace and company-wide HR Workspaces set the company weekly off. HR Workspaces set their own people\'s.');
        }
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

  // -------------------------------------------------------------------------------------------------------------
  // One person's own weekly off (issue #145)
  // -------------------------------------------------------------------------------------------------------------

  /** Their own weekly entries (set at hire or on the profile): every week, for this one person, Sunday to Saturday. */
  private async personalEntries(tx: TenantTx, employeeId: string) {
    const rows = await tx.collection('work_schedule_rules').find(
      { removed_at: null, applies_to: 'selected', employee_ids: [employeeId], pattern: 'weekly', day_type: { $in: ['weekly_off', 'working'] } },
      { sort: { created_at: 1 } },
    );
    return rows.map((r) => ({
      id: r.id as string, dayType: r.day_type as 'weekly_off' | 'working', weekdays: ((r.weekdays as number[] | null) ?? []).map(Number),
      start: r.start_date as string, end: (r.end_date as string | null) ?? null, by: (r.created_by_membership_id as string | null) ?? null,
    }));
  }

  /** The weekdays off on a date: the default, then their own entries in force that day (newer wins per weekday). */
  private static offOn(defaultOff: readonly number[], entries: Awaited<ReturnType<WeeklyOffService['personalEntries']>>, date: string) {
    const off = new Set(defaultOff);
    const inForce = entries.filter((e) => e.start <= date && (!e.end || e.end >= date));
    for (const e of inForce) for (const d of e.weekdays) (e.dayType === 'weekly_off' ? off.add(d) : off.delete(d));
    return { off: [...off].sort((a, b) => a - b), inForce };
  }

  private async personView(tx: TenantTx, v: AttendanceViewer, employeeId: string): Promise<PersonWeeklyOffView> {
    const e = await tx.collection('employees').findOne({ id: employeeId, erased_at: null }, { projection: { first_name: 1, last_name: 1, hr_workspace_id: 1, current_location_id: 1, current_legal_entity_id: 1, status: 1 } });
    if (!e) throw Errors.notFound('Employee');
    const self = v.employeeId === employeeId;
    if (!self) {
      const visible = await this.access.visibleFilter(tx, v);
      if (!(await tx.collection('employees').exists({ $and: [visible, { id: employeeId }] }))) throw Errors.notFound('Employee');
    }
    const today = await this.today(tx);
    const group = (e.hr_workspace_id as string | null) ?? null;
    const rules = await loadWeeklyOffRules(tx);
    const rule = weeklyOffRuleFor(rules, group, today);
    const defaultOff = await everyWeekOffFor(tx, { hrWorkspaceId: group, locationId: (e.current_location_id as string | null) ?? null, legalEntityId: (e.current_legal_entity_id as string | null) ?? null }, today);
    const entries = await this.personalEntries(tx, employeeId);
    const { off, inForce } = WeeklyOffService.offOn(defaultOff, entries, today);
    const names = await membershipUserNames(tx, inForce.map((x) => x.by));
    const ownStart = inForce.reduce<string | null>((a, x) => (!a || x.start > a ? x.start : a), null);
    const differs = off.length !== defaultOff.length || off.some((d, i) => d !== defaultOff[i]);
    const starts = [...new Set(entries.filter((x) => x.start > today).map((x) => x.start))].sort();
    const upcoming = starts.map((start) => {
      const at = WeeklyOffService.offOn(defaultOff, entries, start).off;
      return { offDays: at, description: describeOffDays(at), effectiveFrom: start };
    });
    const blockedReason = await this.personBlockedReason(tx, v, group, self);
    return {
      employeeId, name: `${e.first_name} ${e.last_name ?? ''}`.trim(),
      offDays: off, description: describeOffDays(off),
      defaultOffDays: defaultOff, defaultDescription: describeOffDays(defaultOff),
      defaultSource: rule?.days ? (rule.scope === 'hr_workspace' ? 'hr_workspace' : 'company') : 'holiday_calendar',
      own: inForce.length && differs ? { offDays: off, description: describeOffDays(off), effectiveFrom: ownStart!, setBy: names.get(inForce.at(-1)!.by ?? '') ?? null } : null,
      upcoming,
      canEdit: !blockedReason,
      blockedReason,
      today,
      earliestStart: addDays(today, -MAX_DAYS_BACK),
    };
  }

  /** Why the viewer cannot change this person's weekly off, or null. Employees only ever see theirs. */
  private async personBlockedReason(tx: TenantTx, v: AttendanceViewer, group: string | null, self: boolean): Promise<string | null> {
    if (v.level === 'super') return null;
    if (v.level === 'employee') return self ? 'Your weekly off is set by HR. Ask your HR Workspace if it should change.' : 'Only the Super Workspace and HR Workspaces change weekly offs.';
    const blocked = await this.hrBlockedReason(tx, v);
    if (blocked) return blocked;
    const editable = await this.editable(tx, v);
    if (editable === 'all' || (group && editable.includes(group))) return null;
    return 'This person is in an HR Workspace you do not look after.';
  }

  /** One person's weekly off (their profile; anyone who may see their attendance). */
  person(employeeId: string) {
    return this.db.tenant(async (tx) => this.personView(tx, await this.access.viewer(tx), employeeId));
  }

  /** The signed-in person's own weekly off (Employee Workspace: view only). */
  mine() {
    return this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      if (!v.employeeId) return null;
      return this.personView(tx, v, v.employeeId);
    });
  }

  /**
   * Gives one person their own weekly off from a date, or (offDays null, or the same days as the default) makes them
   * follow the default again. Their earlier own entries end the day before; attendance from then is recomputed.
   */
  async savePerson(employeeId: string, input: PersonWeeklyOffInput) {
    const actor = requestContext.tenantActor();
    const out = await this.db.tenant(async (tx) => {
      const v = await this.access.viewer(tx);
      const before = await this.personView(tx, v, employeeId);
      if (!before.canEdit) throw Errors.forbiddenCode('weekly_off_not_allowed', before.blockedReason ?? 'You cannot change this person\'s weekly off.');
      const today = await this.today(tx);
      if (input.effectiveFrom < addDays(today, -MAX_DAYS_BACK)) throw Errors.badRequest('too_far_back', `A weekly off can start at most ${MAX_DAYS_BACK} days back.`);
      const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { hr_workspace_id: 1, current_location_id: 1, current_legal_entity_id: 1, membership_id: 1 } });
      const defaultOff = await everyWeekOffFor(tx, { hrWorkspaceId: (e?.hr_workspace_id as string | null) ?? null, locationId: (e?.current_location_id as string | null) ?? null, legalEntityId: (e?.current_legal_entity_id as string | null) ?? null }, input.effectiveFrom);
      const wanted = input.offDays ? [...new Set(input.offDays)].sort((a, b) => a - b) : null;
      const follow = !wanted || (wanted.length === defaultOff.length && wanted.every((d, i) => d === defaultOff[i]));
      // Their earlier own weekly entries stop the day before (or go, when they had not started yet).
      for (const x of await this.personalEntries(tx, employeeId)) {
        if (x.end && x.end < input.effectiveFrom) continue;
        if (x.start >= input.effectiveFrom) {
          await tx.collection('work_schedule_rules').updateOne({ id: x.id }, { $set: { removed_at: new Date(), removed_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId } });
        } else {
          await tx.collection('work_schedule_rules').updateOne({ id: x.id }, { $set: { end_date: addDays(input.effectiveFrom, -1), updated_by_membership_id: actor.membershipId } });
        }
      }
      const name = before.name;
      if (!follow) {
        const reason = input.note?.trim() || null;
        const offEntry = wanted!.filter((d) => !defaultOff.includes(d));
        const workEntry = defaultOff.filter((d) => !wanted!.includes(d));
        if (offEntry.length) {
          await tx.collection('work_schedule_rules').insert({
            day_type: 'weekly_off', pattern: 'weekly', start_date: input.effectiveFrom, end_date: null, weekdays: offEntry,
            reason: reason ?? `Own weekly off for ${name}: ${describeOffDays(wanted!)}`, holiday_kind: null, wfh_attendance: null,
            applies_to: 'selected', employee_ids: [employeeId], hr_workspace_ids: null, created_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId,
          });
        }
        if (workEntry.length) {
          await tx.collection('work_schedule_rules').insert({
            day_type: 'working', pattern: 'weekly', start_date: input.effectiveFrom, end_date: null, weekdays: workEntry,
            reason: reason ?? `Works on ${describeOffDays(workEntry)} (own weekly off) for ${name}`, holiday_kind: null, wfh_attendance: null,
            applies_to: 'selected', employee_ids: [employeeId], hr_workspace_ids: null, created_by_membership_id: actor.membershipId, updated_by_membership_id: actor.membershipId,
          });
        }
      }
      const description = follow ? `${describeOffDays(defaultOff)} (the default weekly off)` : describeOffDays(wanted!);
      await this.audit.record(tx, {
        action: 'weekly_off.person_changed', resourceType: 'employee', resourceId: employeeId,
        metadata: { name, offDays: follow ? null : wanted, followsDefault: follow, effectiveFrom: input.effectiveFrom },
      });
      const member = (e?.membership_id as string | null) ?? null;
      if (member && member !== actor.membershipId) {
        const when = input.effectiveFrom <= today ? 'from today' : `from ${new Date(`${input.effectiveFrom}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
        await this.notifications.notify(tx, { membershipIds: [member], kind: 'attendance.weekly_off', title: `Your weekly off is now ${description} ${when}`, body: 'Set by HR for you.', link: '/holidays?tab=weekly-off' });
        await this.notifications.signal(tx, [member], 'attendance.changed', { weeklyOff: employeeId });
      }
      const people = await this.schedules.affected(tx, [{
        id: employeeId, day_type: 'weekly_off', pattern: 'dates', start_date: input.effectiveFrom, end_date: null, weekdays: [], reason: 'Weekly off',
        wfh_attendance: null, applies_to: 'selected', employee_ids: [employeeId], hr_workspace_ids: null, created_at: new Date(),
      }]);
      return { people, description, followsDefault: follow };
    });
    const rule = { id: employeeId, day_type: 'weekly_off' as const, pattern: 'dates' as const, start_date: input.effectiveFrom, end_date: null, weekdays: [], reason: 'Weekly off', wfh_attendance: null, applies_to: 'selected' as const, employee_ids: [employeeId], hr_workspace_ids: null, created_at: new Date() };
    await this.schedules.refresh(out.people, [rule]);
    return { ...(await this.person(employeeId)), followsDefault: out.followsDefault };
  }

  /** People with their own weekly off that the viewer may see (the weekly off page lists them as exceptions). */
  async exceptions(tx: TenantTx, v: AttendanceViewer, today: string) {
    if (v.level === 'employee') return [];
    const rows = await tx.collection('work_schedule_rules').find(
      { removed_at: null, applies_to: 'selected', pattern: 'weekly', day_type: { $in: ['weekly_off', 'working'] }, start_date: { $lte: today }, $or: [{ end_date: null }, { end_date: { $gte: today } }] },
      { projection: { employee_ids: 1 } },
    );
    const ids = [...new Set(rows.flatMap((r) => ((r.employee_ids as string[] | null) ?? [])).filter(Boolean))];
    if (!ids.length) return [];
    const visible = await this.access.visibleFilter(tx, v);
    const people = await tx.collection('employees').find({ $and: [visible, { id: { $in: ids } }, { status: { $ne: 'exited' } }] }, { projection: { id: 1 }, limit: 200 });
    const out: PersonWeeklyOffView[] = [];
    for (const p of people) {
      const one = await this.personView(tx, v, p.id as string);
      if (one.own) out.push(one);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
}
