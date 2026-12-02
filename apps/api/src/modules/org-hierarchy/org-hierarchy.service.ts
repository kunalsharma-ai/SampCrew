import { Injectable } from '@nestjs/common';
import {
  HIERARCHY_SWITCH, ORG_MAX_DEPTH, ORG_MAX_NODES, ORG_NODE_LABEL, ORG_NODE_STYLE, depthOf, nodeKindFor, normaliseRoleTags, treeHeight, wouldCycle,
  type OrgChartView, type OrgNodeInput, type OrgNodeKind, type OrgNodeMoveInput, type OrgNodeView, type OrgPersonView, type OrgTone, type RoleTagsInput,
  type RoleTagCatalogueItem, type RoleTagDirectory, type RoleTagHistoryEntry, type RoleTagSettings, type RoleTagSetup,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { employeeAttrs } from '../employees/employee-attrs';
import { fieldById, legalName } from '../employees/employee-view';
import { isSuperWorkspace } from '../communication/identity';
import { mayManageArea, requireArea } from '../workspace-control/hand-over';
import { kindFromTags, placeOnHierarchy } from './hierarchy-sync';
import { roleTagsFor, tagDirectory, tagSetup } from './role-tags';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const NOT_HANDED = 'Only the Super Workspace builds the Organization Hierarchy, or an HR Workspace it handed it to';
const DEFAULT_TITLE = 'Organization Hierarchy';
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/**
 * Organization Hierarchy and role tags (1 December 2026, Kunal).
 *
 * The tree is one collection of boxes (org_chart_nodes) linked through parent_id. Everyone signed in to the company
 * reads it (Super, HR and Employee Workspace); the Super Workspace changes it, and so does an HR Workspace the Super
 * Workspace handed the "Organization Hierarchy and role tags" switch (admin.hierarchy). A person box shows the
 * employee's current name, designation, department, photo and role tags, so the tree never goes stale when HR changes
 * a record. Every change is audited.
 */
@Injectable()
export class OrgHierarchyService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  // ------------------------------------------------------------------------------------------------------------------
  // Reading

  view(): Promise<OrgChartView> {
    return this.db.tenant(async (tx) => {
      const actor = requestContext.tenantActor();
      // One after the other: the first read of a transaction starts it.
      const rows = await tx.collection('org_chart_nodes').find({}, { sort: { sort_order: 1, created_at: 1 } });
      const chart = await tx.collection('org_charts').findOne({});
      const canEdit = await mayManageArea(tx, HIERARCHY_SWITCH);
      const me = await tx.collection('employees').findOne({ membership_id: actor.membershipId, status: { $ne: 'exited' } }, { projection: { id: 1 } });
      const people = await this.people(tx, rows.map((r) => r.employee_id));
      const departments = await fieldById(tx, 'departments', rows.map((r) => r.department_id));
      const children = new Map<string | null, Doc[]>();
      for (const r of rows) {
        const k = (r.parent_id as string | null) ?? null;
        children.set(k, [...(children.get(k) ?? []), r]);
      }
      const ids = new Set(rows.map((r) => r.id as string));
      const count = new Map<string, number>();
      const below = (id: string, guard = 0): number => {
        if (count.has(id)) return count.get(id)!;
        if (guard > ORG_MAX_DEPTH * 4) return 0;
        const n = (children.get(id) ?? []).reduce((a, c) => a + 1 + below(c.id as string, guard + 1), 0);
        count.set(id, n);
        return n;
      };
      const nodes: OrgNodeView[] = rows.map((r) => {
        const kind = r.kind as OrgNodeKind;
        const person = r.employee_id ? people.get(r.employee_id as string) ?? null : null;
        const name = kind === 'department'
          ? (r.name as string | null) ?? departments.get(r.department_id) ?? 'Department'
          : person?.name ?? (r.name as string | null) ?? 'Someone';
        return {
          id: r.id as string,
          // A box whose parent was removed by hand in the database shows at the top rather than vanishing.
          parentId: r.parent_id && ids.has(r.parent_id as string) ? (r.parent_id as string) : null,
          kind, name,
          title: (r.title as string | null) ?? person?.designation ?? (kind === 'department' ? null : ORG_NODE_LABEL[kind]),
          description: (r.description as string | null) ?? null,
          tone: ((r.tone as OrgTone | null) ?? ORG_NODE_STYLE[kind].tone) as OrgTone,
          order: Number(r.sort_order ?? 0),
          employeeId: (r.employee_id as string | null) ?? null,
          departmentId: (r.department_id as string | null) ?? null,
          person,
          descendants: below(r.id as string),
        };
      });
      const updated = rows.reduce<Doc | null>((a, r) => (!a || new Date(r.updated_at) > new Date(a.updated_at) ? r : a), null);
      const lastAt = [updated?.updated_at, chart?.updated_at].filter(Boolean).sort((a, b) => +new Date(b) - +new Date(a))[0];
      const lastBy = (lastAt && chart?.updated_at && +new Date(chart.updated_at) === +new Date(lastAt) ? chart.updated_by : updated?.updated_by) as string | undefined;
      const names = lastBy ? await membershipUserNames(tx, [lastBy]) : new Map<string, string>();
      return {
        title: (chart?.title as string | undefined) ?? DEFAULT_TITLE,
        tagline: (chart?.tagline as string | null | undefined) ?? null,
        nodes,
        canEdit,
        myNodeId: me ? (nodes.find((n) => n.employeeId === me.id)?.id ?? null) : null,
        stats: {
          people: nodes.filter((n) => n.kind !== 'department').length,
          departments: nodes.filter((n) => n.kind === 'department').length,
          leaders: nodes.filter((n) => n.kind === 'founder' || n.kind === 'ceo' || n.kind === 'director').length,
          managers: nodes.filter((n) => n.kind === 'head' || n.kind === 'manager' || n.kind === 'lead').length,
        },
        updatedAt: iso(lastAt),
        updatedBy: lastBy ? (names.get(lastBy) ?? null) : null,
      };
    });
  }

  /** People for the "pick an employee" box of the editor (editors only). */
  candidates(q: string | undefined) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const filter: Doc = { status: { $ne: 'exited' } };
      const words = (q ?? '').trim();
      if (words) {
        const rx = { $regex: words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.$or = [{ first_name: rx }, { last_name: rx }, { employee_code: rx }, { preferred_name: rx }];
      }
      const rows = await tx.collection('employees').find(filter, { sort: { first_name: 1, last_name: 1 }, limit: 50, projection: { id: 1 } });
      const placed = new Set((await tx.collection('org_chart_nodes').distinct<string>('employee_id', { employee_id: { $in: rows.map((r) => r.id) } })));
      const people = await this.people(tx, rows.map((r) => r.id));
      return rows.map((r) => ({ ...people.get(r.id as string)!, onChart: placed.has(r.id as string) }));
    });
  }

  /** The person shown in a box: current name, designation, department, photo and role tags. */
  private async people(tx: TenantTx, ids: unknown[]): Promise<Map<string, OrgPersonView>> {
    const list = [...new Set(ids.filter((x): x is string => typeof x === 'string'))];
    if (!list.length) return new Map();
    const rows = await tx.collection('employees').find({ id: { $in: list } });
    const desig = await fieldById(tx, 'designations', rows.map((e) => e.current_designation_id));
    const dept = await fieldById(tx, 'departments', rows.map((e) => e.current_department_id));
    const tags = await roleTagsFor(tx, list);
    return new Map(rows.map((e) => [e.id as string, {
      employeeId: e.id as string,
      name: legalName(e as never),
      code: (e.employee_code as string | null) ?? null,
      designation: desig.get(e.current_designation_id) ?? null,
      department: dept.get(e.current_department_id) ?? null,
      photo: Boolean(e.photo_key),
      photoUpdatedAt: iso(e.photo_updated_at),
      roleTags: tags.get(e.id as string) ?? [],
    }]));
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Building the tree

  create(input: OrgNodeInput) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const all = await this.shape(tx);
      if (all.length >= ORG_MAX_NODES) throw Errors.badRequest('hierarchy_too_large', `The hierarchy holds at most ${ORG_MAX_NODES} boxes`);
      await this.checkParent(tx, all, null, input.parentId);
      await this.checkRefs(tx, input);
      const order = all.filter((n) => n.parentId === input.parentId).length;
      const me = requestContext.tenantActor().membershipId;
      const row = await tx.collection('org_chart_nodes').insert({
        parent_id: input.parentId, kind: input.kind, employee_id: input.employeeId, department_id: input.departmentId,
        name: input.name, title: input.title, description: input.description, tone: input.tone, sort_order: order,
        created_by: me, updated_by: me,
      });
      // A box added at the top can head the tree: the boxes at the top move under it, keeping their order.
      const tops = input.adoptTop && !input.parentId ? all.filter((n) => n.parentId === null).sort((a, b) => a.order - b.order) : [];
      if (tops.length) {
        if (treeHeight(all) + 1 > ORG_MAX_DEPTH) throw Errors.badRequest('hierarchy_too_deep', `The hierarchy goes at most ${ORG_MAX_DEPTH} levels deep`);
        await tx.collection('org_chart_nodes').updateOne({ id: row.id as string }, { $set: { sort_order: 0 } });
        for (const [i, n] of tops.entries()) await tx.collection('org_chart_nodes').updateOne({ id: n.id }, { $set: { parent_id: row.id, sort_order: i, updated_by: me } });
      }
      await this.audit.record(tx, { action: 'org_hierarchy.node_added', resourceType: 'org_chart_node', resourceId: row.id as string, changes: { kind: input.kind, name: input.name, employeeId: input.employeeId, parentId: input.parentId, ...(tops.length ? { headsTree: tops.length } : {}) } });
      return { id: row.id as string };
    });
  }

  update(id: string, input: OrgNodeInput) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const row = await this.node(tx, id);
      const all = await this.shape(tx);
      if (input.parentId !== (row.parent_id ?? null)) await this.checkParent(tx, all, id, input.parentId);
      await this.checkRefs(tx, input);
      const set: Doc = {
        kind: input.kind, employee_id: input.employeeId, department_id: input.departmentId, name: input.name, title: input.title,
        description: input.description, tone: input.tone, updated_by: requestContext.tenantActor().membershipId,
      };
      if (input.parentId !== (row.parent_id ?? null)) {
        set.parent_id = input.parentId;
        set.sort_order = all.filter((n) => n.parentId === input.parentId).length;
      }
      await tx.collection('org_chart_nodes').updateOne({ id }, { $set: set });
      const changes: Doc = {};
      for (const [k, col] of [['kind', 'kind'], ['employeeId', 'employee_id'], ['name', 'name'], ['title', 'title'], ['parentId', 'parent_id'], ['departmentId', 'department_id']] as const) {
        if ((row[col] ?? null) !== (input[k] ?? null)) changes[k] = { from: row[col] ?? null, to: input[k] ?? null };
      }
      if (Object.keys(changes).length) await this.audit.record(tx, { action: 'org_hierarchy.node_changed', resourceType: 'org_chart_node', resourceId: id, changes });
      return { id };
    });
  }

  /** Moves a box (with everything under it) to a new parent and position. */
  move(id: string, input: OrgNodeMoveInput) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const row = await this.node(tx, id);
      const all = await this.shape(tx);
      if (input.parentId !== (row.parent_id ?? null)) await this.checkParent(tx, all, id, input.parentId);
      const siblings = all.filter((n) => n.parentId === input.parentId && n.id !== id).sort((a, b) => a.order - b.order);
      siblings.splice(Math.min(input.position, siblings.length), 0, { id, parentId: input.parentId, order: 0 });
      const me = requestContext.tenantActor().membershipId;
      await tx.collection('org_chart_nodes').updateOne({ id }, { $set: { parent_id: input.parentId, updated_by: me } });
      for (const [i, s] of siblings.entries()) await tx.collection('org_chart_nodes').updateOne({ id: s.id }, { $set: { sort_order: i } });
      await this.audit.record(tx, { action: 'org_hierarchy.node_moved', resourceType: 'org_chart_node', resourceId: id, changes: { parentId: { from: row.parent_id ?? null, to: input.parentId }, position: input.position } });
      return { id };
    });
  }

  /**
   * Removes a box. By default the boxes under it move up to its parent, so nobody falls off the tree by accident;
   * `branch` removes the whole branch.
   */
  remove(id: string, branch: boolean) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const row = await this.node(tx, id);
      const all = await this.shape(tx);
      let removed = 1;
      if (branch) {
        const gone = new Set([id]);
        for (let grew = true; grew;) {
          grew = false;
          for (const n of all) if (n.parentId && gone.has(n.parentId) && !gone.has(n.id)) { gone.add(n.id); grew = true; }
        }
        removed = gone.size;
        await tx.collection('org_chart_nodes').delete({ id: { $in: [...gone] } });
      } else {
        const kids = all.filter((n) => n.parentId === id).sort((a, b) => a.order - b.order);
        const base = all.filter((n) => n.parentId === (row.parent_id ?? null) && n.id !== id).length;
        for (const [i, k] of kids.entries()) await tx.collection('org_chart_nodes').updateOne({ id: k.id }, { $set: { parent_id: row.parent_id ?? null, sort_order: base + i } });
        await tx.collection('org_chart_nodes').deleteOne({ id });
      }
      await this.audit.record(tx, { action: 'org_hierarchy.node_removed', resourceType: 'org_chart_node', resourceId: id, changes: { kind: row.kind, name: row.name ?? null, employeeId: row.employee_id ?? null, branch, removed } });
      return { removed };
    });
  }

  settings(input: { title: string; tagline: string | null }) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const me = requestContext.tenantActor().membershipId;
      const set = { title: input.title, tagline: input.tagline, updated_by: me };
      await tx.collection('org_charts').upsert({}, set, { $set: set });
      await this.audit.record(tx, { action: 'org_hierarchy.settings_changed', resourceType: 'org_chart', resourceId: null, changes: set });
      return { ok: true };
    });
  }

  /**
   * Starts the tree from what SampCrew already knows (replacing the boxes there are): every current employee under
   * their reporting manager, the kind of box read from their designation. With groupByDepartment, people who report
   * into someone from another department sit under a department box, and people without a manager or reports are
   * gathered under their department at the top.
   */
  generate(groupByDepartment: boolean) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, NOT_HANDED);
      const staff = await tx.collection('employees').find({ status: { $ne: 'exited' } }, { projection: { id: 1, current_manager_employee_id: 1, current_department_id: 1, current_designation_id: 1, first_name: 1, last_name: 1, role_tags: 1 } });
      if (staff.length > ORG_MAX_NODES / 2) throw Errors.badRequest('hierarchy_too_large', 'Too many employees to start the hierarchy automatically. Build it by hand, department by department.');
      const [desig, dept] = await Promise.all([fieldById(tx, 'designations', staff.map((e) => e.current_designation_id)), fieldById(tx, 'departments', staff.map((e) => e.current_department_id))]);
      const byId = new Map(staff.map((e) => [e.id as string, e]));
      const reports = new Map<string, Doc[]>();
      for (const e of staff) {
        const m = e.current_manager_employee_id as string | null;
        if (m && byId.has(m) && m !== e.id) reports.set(m, [...(reports.get(m) ?? []), e]);
      }
      const rank: Record<OrgNodeKind, number> = { founder: 0, ceo: 1, director: 2, department: 3, head: 4, manager: 5, lead: 6, employee: 7 };
      // A special tag (Founder, CEO, Director...) decides the box before the designation does.
      const kindOf = (e: Doc) => kindFromTags(e.role_tags) ?? nodeKindFor(desig.get(e.current_designation_id), (reports.get(e.id) ?? []).length > 0);
      const sortPeople = (list: Doc[]) => [...list].sort((a, b) => rank[kindOf(a)] - rank[kindOf(b)] || legalName(a as never).localeCompare(legalName(b as never)));
      const me = requestContext.tenantActor().membershipId;
      const out: Doc[] = [];
      const add = (parent: string | null, doc: Doc) => {
        const order = out.filter((n) => n.parent_id === parent).length;
        const row = { id: crypto.randomUUID(), parent_id: parent, sort_order: order, created_by: me, updated_by: me, ...doc };
        out.push(row);
        return row.id;
      };
      const seen = new Set<string>();
      const place = (e: Doc, parent: string | null, depth: number) => {
        if (seen.has(e.id) || depth > ORG_MAX_DEPTH - 1) return;
        seen.add(e.id);
        const id = add(parent, { kind: kindOf(e), employee_id: e.id, name: legalName(e as never) });
        const kids = sortPeople(reports.get(e.id) ?? []);
        const deptBoxes = new Map<string, string>();
        for (const k of kids) {
          const d = k.current_department_id as string | null;
          if (groupByDepartment && d && d !== e.current_department_id && depth < ORG_MAX_DEPTH - 2) {
            let box = deptBoxes.get(d);
            if (!box) { box = add(id, { kind: 'department', department_id: d, name: dept.get(d) ?? 'Department' }); deptBoxes.set(d, box); }
            place(k, box, depth + 2);
          } else place(k, id, depth + 1);
        }
      };
      // Top: people without a manager (in SampCrew) who lead someone, most senior first.
      const roots = sortPeople(staff.filter((e) => !(e.current_manager_employee_id && byId.has(e.current_manager_employee_id))));
      const leaders = roots.filter((e) => (reports.get(e.id) ?? []).length > 0 || ['founder', 'ceo', 'director'].includes(kindOf(e)));
      const loners = roots.filter((e) => !leaders.includes(e));
      for (const e of leaders) place(e, null, 1);
      if (groupByDepartment) {
        const boxes = new Map<string, string>();
        for (const e of loners) {
          const d = (e.current_department_id as string | null) ?? 'none';
          let box = boxes.get(d);
          if (!box) { box = add(null, { kind: 'department', department_id: d === 'none' ? null : d, name: d === 'none' ? 'No department yet' : dept.get(d) ?? 'Department' }); boxes.set(d, box); }
          place(e, box, 2);
        }
      } else for (const e of loners) place(e, null, 1);
      // Anyone left (a reporting loop) still gets a box at the top.
      for (const e of staff) if (!seen.has(e.id)) place(e, null, 1);

      // One founder or CEO at the top heads everything else that sits at the top.
      const top = out.filter((n) => n.parent_id === null);
      const heads = top.filter((n) => n.kind === 'founder' || n.kind === 'ceo');
      const tall = treeHeight(out.map((n) => ({ id: n.id as string, parentId: (n.parent_id as string | null) ?? null })));
      if (heads.length === 1 && top.length > 1 && tall < ORG_MAX_DEPTH) {
        const head = heads[0]!;
        let i = out.filter((n) => n.parent_id === head.id).length;
        for (const n of top) if (n !== head) { n.parent_id = head.id; n.sort_order = i++; }
        head.sort_order = 0;
      }
      await tx.collection('org_chart_nodes').delete({});
      if (out.length) await tx.collection('org_chart_nodes').insertMany(out);
      await this.audit.record(tx, { action: 'org_hierarchy.generated', resourceType: 'org_chart', resourceId: null, changes: { boxes: out.length, groupByDepartment } });
      return { boxes: out.length };
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Role tags

  /** Sets a person's role tags. The Super Workspace, or an HR Workspace handed the hierarchy, for the people it may change. */
  setRoleTags(employeeId: string, input: RoleTagsInput) {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, 'Only the Super Workspace gives role tags, or an HR Workspace it handed the Organization Hierarchy to');
      const e = await tx.collection('employees').findOne({ id: employeeId });
      if (!e) throw Errors.notFound('Employee');
      await this.authz.require('employees:update', employeeAttrs(e as never), tx);
      const before = normaliseRoleTags(e.role_tags);
      const tags = normaliseRoleTags(input.tags);
      const actor = requestContext.tenantActor();
      const isSuper = await isSuperWorkspace(tx, actor.membershipId);
      // Nobody but the Super Workspace gives themselves a leadership tag.
      if (!isSuper && e.membership_id && e.membership_id === actor.membershipId) {
        throw Errors.forbidden('You cannot change your own leadership tags. Ask your Super Workspace.');
      }
      // An HR Workspace gives designations from the Super Workspace's list (when the list is required).
      const { catalogue, settings } = await tagSetup(tx);
      if (!isSuper && settings.hrCatalogueOnly) {
        const allowed = new Set(catalogue.map((c) => c.label.toLowerCase()));
        const known = new Set(before.map((t) => t.label.toLowerCase()));
        const off = tags.filter((t) => !allowed.has(t.label.toLowerCase()) && !known.has(t.label.toLowerCase()));
        if (off.length) throw Errors.badRequest('role_tag_not_listed', `"${off[0]!.label}" is not one of the leadership designations your Super Workspace allows`);
      }
      await tx.collection('employees').updateOne({ id: employeeId }, { $set: { role_tags: tags, role_tags_updated_at: new Date(), role_tags_updated_by: actor.membershipId } });
      // The box in the hierarchy follows the most senior tag (a Founder tag makes a founder's box).
      await placeOnHierarchy(tx, employeeId);
      const same = JSON.stringify(before) === JSON.stringify(tags);
      if (!same) {
        await this.audit.record(tx, { action: 'employee.role_tags_changed', resourceType: 'employee', resourceId: employeeId, changes: { roleTags: { from: before.map((t) => t.label), to: tags.map((t) => t.label) } } });
        if (e.membership_id && e.membership_id !== actor.membershipId && tags.length) {
          await this.notifications.notify(tx, {
            membershipIds: [e.membership_id as string],
            kind: 'employee.role_tags_changed',
            title: tags.length === 1 ? `You are tagged "${tags[0]!.label}"` : `Your role tags: ${tags.map((t) => t.label).join(', ')}`,
            body: 'Your role tags now show next to your name across SampCrew and in the Organization Hierarchy.',
            link: '/organization-hierarchy',
          });
        }
      }
      return { roleTags: tags };
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Leadership tags: the central source every screen reads

  /** Everyone with a tag (given or from the hierarchy), for every screen that shows names. Everyone signed in reads it. */
  tagDirectory(): Promise<RoleTagDirectory> {
    return this.db.tenant(async (tx) => {
      const { settings } = await tagSetup(tx);
      const people = await tagDirectory(tx, settings);
      return { people, settings, version: `${people.length}:${people.reduce((a, p) => a + p.tags.length, 0)}` };
    });
  }

  /** The list of leadership designations and the automatic-tag switches, with what the caller may do. */
  tagSetupView(): Promise<RoleTagSetup> {
    return this.db.tenant(async (tx) => {
      const setup = await tagSetup(tx);
      const me = requestContext.tenantActor().membershipId;
      const canConfigure = await isSuperWorkspace(tx, me);
      return { ...setup, canConfigure, canAssign: canConfigure || (await mayManageArea(tx, HIERARCHY_SWITCH)) };
    });
  }

  /** The Super Workspace sets the leadership designations people may be given. */
  saveCatalogue(items: RoleTagCatalogueItem[]) {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const before = await tagSetup(tx);
      await this.upsertChart(tx, { role_tag_catalogue: items });
      const was = new Set(before.catalogue.map((c) => c.label));
      const now = new Set(items.map((c) => c.label));
      await this.audit.record(tx, { action: 'role_tags.catalogue_changed', resourceType: 'org_chart', resourceId: null, changes: { added: [...now].filter((l) => !was.has(l)), removed: [...was].filter((l) => !now.has(l)) } });
      return { catalogue: items };
    });
  }

  /** The Super Workspace switches the tags SampCrew gives from the hierarchy, and whether HR must pick from the list. */
  saveTagSettings(settings: RoleTagSettings) {
    return this.db.tenant(async (tx) => {
      await this.requireSuper(tx);
      const before = (await tagSetup(tx)).settings;
      await this.upsertChart(tx, { role_tag_settings: settings });
      const changes: Doc = {};
      for (const k of Object.keys(settings) as (keyof RoleTagSettings)[]) if (before[k] !== settings[k]) changes[k] = { from: before[k], to: settings[k] };
      if (Object.keys(changes).length) await this.audit.record(tx, { action: 'role_tags.settings_changed', resourceType: 'org_chart', resourceId: null, changes });
      return { settings };
    });
  }

  /** Who gave a person which tags, and when (from the audit trail). Those who may change tags read it. */
  tagHistory(employeeId: string): Promise<RoleTagHistoryEntry[]> {
    return this.db.tenant(async (tx) => {
      await requireArea(tx, HIERARCHY_SWITCH, 'Only the Super Workspace, or an HR Workspace it handed the Organization Hierarchy to, reads tag history');
      const rows = await tx.collection('audit_events').find({ action: 'employee.role_tags_changed', resource_id: employeeId }, { sort: { created_at: -1 }, limit: 50, projection: { created_at: 1, actor_id: 1, actor_label: 1, changes: 1 } });
      const names = await membershipUserNames(tx, rows.map((r) => r.actor_id).filter(Boolean) as string[]);
      return rows.map((r) => ({
        at: new Date(r.created_at as string).toISOString(),
        // The audit label can carry the sign-in email ("Name <email>"); the history shows the name only.
        by: ((r.actor_id && names.get(r.actor_id as string)) || (r.actor_label as string | null) || '').replace(/\s*<[^>]*>\s*$/, '') || null,
        from: ((r.changes?.roleTags?.from ?? []) as string[]),
        to: ((r.changes?.roleTags?.to ?? []) as string[]),
      }));
    });
  }

  private async requireSuper(tx: TenantTx) {
    if (!(await isSuperWorkspace(tx, requestContext.tenantActor().membershipId))) throw Errors.forbidden('Only the Super Workspace sets the leadership designations');
  }

  private async upsertChart(tx: TenantTx, set: Doc) {
    const me = requestContext.tenantActor().membershipId;
    const chart = await tx.collection('org_charts').findOne({});
    if (chart) await tx.collection('org_charts').updateOne({ id: chart.id }, { $set: { ...set, updated_by: me } });
    else await tx.collection('org_charts').insert({ title: DEFAULT_TITLE, ...set, updated_by: me });
  }

  /** Whether the caller may change the hierarchy and role tags (for pages that show the edit buttons). */
  canEdit() {
    return this.db.tenant(async (tx) => ({ canEdit: await mayManageArea(tx, HIERARCHY_SWITCH) }));
  }

  // ------------------------------------------------------------------------------------------------------------------

  private async node(tx: TenantTx, id: string) {
    const row = await tx.collection('org_chart_nodes').findOne({ id });
    if (!row) throw Errors.notFound('Box');
    return row;
  }

  private async shape(tx: TenantTx) {
    return (await tx.collection('org_chart_nodes').find({}, { projection: { id: 1, parent_id: 1, sort_order: 1 } }))
      .map((r) => ({ id: r.id as string, parentId: (r.parent_id as string | null) ?? null, order: Number(r.sort_order ?? 0) }));
  }

  private async checkParent(tx: TenantTx, all: { id: string; parentId: string | null }[], id: string | null, parentId: string | null) {
    if (!parentId) return;
    if (!all.some((n) => n.id === parentId)) throw Errors.validation([{ path: 'parentId', message: 'That box is no longer on the hierarchy' }]);
    if (id && wouldCycle(all, id, parentId)) throw Errors.validation([{ path: 'parentId', message: 'A box cannot sit under itself or one of the boxes under it' }]);
    // The deepest box of the branch that moves must stay within the depth limit.
    const branchDepth = id ? this.branchDepth(all, id) : 1;
    if (depthOf(all, parentId) + branchDepth > ORG_MAX_DEPTH) throw Errors.validation([{ path: 'parentId', message: `The hierarchy goes at most ${ORG_MAX_DEPTH} levels deep` }]);
    void tx;
  }

  private branchDepth(all: { id: string; parentId: string | null }[], id: string, guard = 0): number {
    if (guard > ORG_MAX_DEPTH * 2) return guard;
    const kids = all.filter((n) => n.parentId === id);
    return 1 + (kids.length ? Math.max(...kids.map((k) => this.branchDepth(all, k.id, guard + 1))) : 0);
  }

  private async checkRefs(tx: TenantTx, input: OrgNodeInput) {
    if (input.employeeId && !(await tx.collection('employees').exists({ id: input.employeeId }))) throw Errors.validation([{ path: 'employeeId', message: 'Employee not found' }]);
    if (input.departmentId && !(await tx.collection('departments').exists({ id: input.departmentId }))) throw Errors.validation([{ path: 'departmentId', message: 'Department not found' }]);
  }
}
