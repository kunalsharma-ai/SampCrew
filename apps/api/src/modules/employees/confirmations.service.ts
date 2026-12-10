import { Injectable } from '@nestjs/common';
import { CENTRAL_GROUP } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import { NotificationService } from '../../platform/notify/notification.service';

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthOf = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** How far ahead HR is told that a confirmation is coming: a month, then a week. */
export const CONFIRMATION_REMINDERS = [{ stage: 'month', days: 30 }, { stage: 'week', days: 7 }] as const;

/**
 * Confirmation after probation (Kunal, 10 December 2026). Everyone joins on probation with a Confirmed on date (the
 * joining date plus 6 months unless set). A month and then a week before it, their HR manager is emailed and sees a
 * notice: they either let it go ahead (SampCrew makes the person permanent on the date) or extend the probation with a
 * new Confirmed on date. When the person becomes permanent, the HR manager is told to start their paid leave quota
 * from that month. Without an HR manager on SampCrew, the HR Workspace looking after them and the Super Workspace are.
 */
@Injectable()
export class ConfirmationsService {
  constructor(private readonly notifications: NotificationService) {}

  /** Who hears about one person's confirmation: their HR manager, else their HR Workspace admins and the Super Workspace. */
  async hrFor(tx: TenantTx, e: { hr_manager_employee_id?: unknown; hr_workspace_id?: unknown; membership_id?: unknown }): Promise<string[]> {
    if (e.hr_manager_employee_id) {
      const m = await tx.collection('employees').findOne({ id: e.hr_manager_employee_id, status: { $ne: 'exited' } }, { projection: { membership_id: 1 } });
      if (m?.membership_id && (await tx.collection('memberships').exists({ id: m.membership_id, status: 'active' }))) return [m.membership_id as string];
    }
    const roles = new Map((await tx.collection('roles').find({ is_system: true, key: { $in: ['super_workspace', 'hr_workspace'] } }, { projection: { key: 1 } })).map((r) => [r.id as string, r.key as string]));
    const assignments = await tx.collection('role_assignments').find({ role_id: { $in: [...roles.keys()] } }, { projection: { membership_id: 1, role_id: 1, constraints: 1 } });
    const active = new Set(await tx.collection('memberships').distinct<string>('id', { id: { $in: assignments.map((a) => a.membership_id) }, status: 'active' }));
    const group = (e.hr_workspace_id as string | null | undefined) ?? CENTRAL_GROUP;
    const to = new Set<string>();
    for (const a of assignments) {
      if (!active.has(a.membership_id)) continue;
      if (roles.get(a.role_id) === 'super_workspace') { to.add(a.membership_id); continue; }
      const groups = ((a.constraints?.hrWorkspaceIds ?? []) as string[]).length ? (a.constraints.hrWorkspaceIds as string[]) : [CENTRAL_GROUP];
      if (groups.includes(group)) to.add(a.membership_id);
    }
    if (e.membership_id) to.delete(e.membership_id as string);
    return [...to];
  }

  /**
   * The daily reminders: a month and a week before each Confirmed on date, once each (a new date starts again). A week
   * reminder is not sent when HR already said to go ahead.
   */
  async remind(tx: TenantTx, asOf: string): Promise<number> {
    const until = new Date(Date.parse(`${asOf}T00:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
    const due = await tx.collection('employees').find(
      { status: 'probation', confirmation_date: { $gt: asOf, $lte: until } },
      { projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, confirmation_date: 1, confirmation_reminders: 1, confirmation_decision: 1, hr_manager_employee_id: 1, hr_workspace_id: 1, membership_id: 1 } },
    );
    let sent = 0;
    for (const e of due) {
      const date = e.confirmation_date as string;
      const left = daysBetween(asOf, date);
      const stage = left <= 7 ? 'week' : 'month';
      const done = (e.confirmation_reminders?.for === date ? (e.confirmation_reminders.sent as string[]) : []) ?? [];
      if (done.includes(stage) || (stage === 'month' && done.includes('week'))) continue;
      const decided = e.confirmation_decision?.for === date;
      const mark = await tx.collection('employees').updateOne({ id: e.id }, { $set: { confirmation_reminders: { for: date, sent: [...done, stage] } } });
      if (!mark || (stage === 'week' && decided)) continue;
      const name = `${e.preferred_name || e.first_name} ${e.last_name ?? ''}`.trim();
      const to = await this.hrFor(tx, e);
      if (!to.length) continue;
      await this.notifications.notify(tx, {
        membershipIds: to,
        kind: 'employee.confirmation_due',
        title: `${name}'s probation ends: confirmation on ${fmt(date)}`,
        body: `${name} (${e.employee_code}) completes probation in ${left} day${left === 1 ? '' : 's'}. Open their profile to let it go ahead (they become permanent on ${fmt(date)} automatically) or extend the probation with a new Confirmed on date.`,
        link: `/employees/${e.id}?confirm=1`,
        email: true,
        dedupeKey: `confirmation:${e.id}:${date}:${stage}`,
      });
      sent++;
    }
    return sent;
  }

  /** Someone became permanent: their HR manager starts the paid leave quota from that month. */
  async notifyPermanent(tx: TenantTx, employeeId: string, confirmedOn: string) {
    const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, hr_manager_employee_id: 1, hr_workspace_id: 1, membership_id: 1 } });
    if (!e) return;
    await tx.collection('employees').updateOne({ id: employeeId }, { $set: { permanent_notice: { for: confirmedOn, done: false } } });
    const to = await this.hrFor(tx, e);
    if (!to.length) return;
    const name = `${e.preferred_name || e.first_name} ${e.last_name ?? ''}`.trim();
    await this.notifications.notify(tx, {
      membershipIds: to,
      kind: 'employee.permanent',
      title: `${name} is now permanent: start their paid leave`,
      body: `${name} (${e.employee_code}) was confirmed on ${fmt(confirmedOn)}. Start their paid leave quota from ${monthOf(confirmedOn)}.`,
      link: `/leave/manage?tab=quantities&q=${encodeURIComponent(e.employee_code as string)}`,
      email: true,
      dedupeKey: `permanent:${employeeId}:${confirmedOn}`,
    });
  }

  /** The confirmations and new permanents a person looks after, for the pop-up on their home page. */
  async pendingFor(tx: TenantTx, membershipId: string, employeeId: string | null, asOf: string, broad: (e: Record<string, unknown>) => boolean) {
    const until = new Date(Date.parse(`${asOf}T00:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
    const projection = { status: 1, first_name: 1, last_name: 1, preferred_name: 1, employee_code: 1, confirmation_date: 1, confirmation_decision: 1, hr_manager_employee_id: 1, hr_workspace_id: 1, membership_id: 1, permanent_notice: 1, current_legal_entity_id: 1, current_department_id: 1, current_location_id: 1 };
    const rows = await tx.collection('employees').find({
      $or: [
        { status: 'probation', confirmation_date: { $gt: asOf, $lte: until } },
        { status: 'active', 'permanent_notice.done': false },
      ],
    }, { projection, sort: { confirmation_date: 1 }, limit: 200 });
    const mine = rows.filter((e) => e.membership_id !== membershipId && (employeeId && e.hr_manager_employee_id ? e.hr_manager_employee_id === employeeId : broad(e)));
    const name = (e: Record<string, unknown>) => `${(e.preferred_name as string) || (e.first_name as string)} ${(e.last_name as string) ?? ''}`.trim();
    return {
      due: mine.filter((e) => e.status === 'probation' && e.confirmation_decision?.for !== e.confirmation_date)
        .map((e) => ({ employeeId: e.id as string, name: name(e), employeeCode: e.employee_code as string, confirmationDate: e.confirmation_date as string, daysLeft: daysBetween(asOf, e.confirmation_date as string) })),
      permanent: mine.filter((e) => e.status === 'active' && e.permanent_notice?.done === false)
        .map((e) => ({ employeeId: e.id as string, name: name(e), employeeCode: e.employee_code as string, confirmationDate: e.permanent_notice.for as string, leaveFrom: monthOf(e.permanent_notice.for as string) })),
    };
  }
}
