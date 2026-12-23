import { Injectable } from '@nestjs/common';
import type { AudienceInput, CommGroupInput } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { memberNames } from '../employees/employee-view';
import { describeAudience, resolveAudience } from './audience';
import { memberIdentities } from './identity';

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/**
 * HR's groups of people and the audience preview, used by Announcements. Chat, HR emails and the Communication pages
 * were removed on 23 December 2026: people communicate in Sam Connect only. Their old records stay in the database.
 */
@Injectable()
export class CommunicationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
  ) {}

  groups() {
    return this.db.tenant(async (tx) => {
      const rows = await tx.collection('comm_groups').find({ archived_at: null }, { sort: { name: 1 } });
      const active = new Set(await tx.collection('memberships').distinct<string>('id', { status: 'active' }));
      const names = await memberNames(tx, rows.flatMap((g) => g.membership_ids as string[]));
      return {
        items: rows.map((g) => ({
          id: g.id, name: g.name, description: g.description, updatedAt: iso(g.updated_at),
          members: (g.membership_ids as string[]).filter((m) => active.has(m)).map((m) => ({ membershipId: m, name: names.get(m) ?? null })),
        })),
      };
    });
  }

  saveGroup(id: string | null, input: CommGroupInput) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const active = new Set(await tx.collection('memberships').distinct<string>('id', { id: { $in: input.membershipIds }, status: 'active' }));
      const ids = [...new Set(input.membershipIds)].filter((m) => active.has(m));
      if (!ids.length) throw Errors.badRequest('no_members', 'Add at least one person');
      const clash = await tx.collection('comm_groups').findOne({ archived_at: null, name: { $regex: `^${input.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }, ...(id ? { id: { $ne: id } } : {}) });
      if (clash) throw Errors.conflict('duplicate_name', 'There is already a group with this name');
      const fields = { name: input.name, description: input.description, membership_ids: ids };
      if (id) {
        const n = await tx.collection('comm_groups').update({ id, archived_at: null }, { $set: fields });
        if (!n) throw Errors.notFound('Group');
      } else id = (await tx.collection('comm_groups').insert({ ...fields, created_by_membership_id: s.membershipId })).id as string;
      await this.audit.record(tx, { action: 'comm_group.saved', resourceType: 'comm_group', resourceId: id!, changes: { name: input.name, members: ids.length } });
      return { id };
    });
  }

  archiveGroup(id: string) {
    return this.db.tenant(async (tx) => {
      const n = await tx.collection('comm_groups').update({ id, archived_at: null }, { $set: { archived_at: new Date() } });
      if (!n) throw Errors.notFound('Group');
      await this.audit.record(tx, { action: 'comm_group.archived', resourceType: 'comm_group', resourceId: id });
      return { ok: true };
    });
  }

  /** How many people an audience reaches right now, and its description, before sending. */
  preview(a: AudienceInput) {
    return this.db.tenant(async (tx) => {
      const people = await resolveAudience(tx, a);
      const names = await memberNames(tx, people.slice(0, 8).map((p) => p.membershipId));
      return { count: people.length, label: await describeAudience(tx, a), sample: people.slice(0, 8).map((p) => names.get(p.membershipId) ?? 'Unnamed') };
    });
  }

  /**
   * People to choose for an audience (announcements): name, level, workspace, employee ID, email, department and
   * designation, so the right person is picked. Search matches any of them.
   */
  people(q: string | undefined) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const members = await tx.collection('memberships').find({ status: 'active', id: { $ne: s.membershipId } }, { projection: { employee_id: 1, user_id: 1 }, limit: 2000 });
      const who = await memberIdentities(tx, members.map((m) => m.id));
      const emps = new Map((await tx.collection('employees').find({ id: { $in: members.map((m) => m.employee_id).filter(Boolean) } }, { projection: { current_department_id: 1, current_designation_id: 1 } })).map((e) => [e.id as string, e]));
      const dn = new Map((await tx.collection('departments').find({}, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
      const gn = new Map((await tx.collection('designations').find({}, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
      const needle = q?.toLowerCase();
      return {
        items: members
          .map((m) => {
            const e = m.employee_id ? emps.get(m.employee_id) : undefined;
            const i = who.get(m.id as string);
            return {
              membershipId: m.id as string, name: i?.name ?? 'Unnamed',
              level: i?.level ?? 'employee', levelLabel: i?.levelLabel ?? 'Employee Workspace', workspace: i?.workspace ?? null,
              employeeCode: i?.employeeCode ?? null, email: i?.email ?? null,
              department: e ? dn.get(e.current_department_id) ?? null : null, designation: e ? gn.get(e.current_designation_id) ?? null : null,
            };
          })
          .filter((p) => !needle || [p.name, p.department, p.designation, p.email, p.employeeCode, p.workspace, p.levelLabel].some((f) => (f ?? '').toLowerCase().includes(needle)))
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, 100),
      };
    });
  }
}
