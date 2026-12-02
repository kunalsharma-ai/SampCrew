import { depthOf, nodeKindFor, normaliseRoleTags, ORG_MAX_DEPTH, ORG_MAX_NODES, type OrgNodeKind, type RoleTagKind, wouldCycle } from '@crew/contracts';
import { requestContext } from '../../platform/context/request-context';
import type { TenantTx } from '../../platform/database/mongo.service';
import { legalName } from '../employees/employee-view';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** The box a role tag asks for: a Founder tag makes a founder box, a CEO or Managing Director tag a chief's box. */
const KIND_OF_TAG: Partial<Record<RoleTagKind, OrgNodeKind>> = {
  founder: 'founder', ceo: 'ceo', director: 'director', head: 'head', hr_manager: 'manager', manager: 'manager', lead: 'lead',
};

/** The box kind a person's most senior special tag asks for, or undefined. */
export function kindFromTags(raw: unknown): OrgNodeKind | undefined {
  return normaliseRoleTags(raw).map((t) => KIND_OF_TAG[t.kind]).find(Boolean);
}

/**
 * Keeps one person's box in the Organization Hierarchy in step with their record (2 December 2026, Kunal: "if I do a
 * change in my add employee system, it should be visible in the hierarchy"). Called when someone is added (one by one
 * or from a file), when their tags change and when their reporting manager changes:
 *  - someone not on the chart gets a box under their reporting manager's box, or at the top for a founder or chief, or
 *    under the one founder or chief at the top;
 *  - their box's kind follows their most senior tag, else their designation;
 *  - a box under someone who is no longer their manager moves under the new manager's box;
 *  - people who report to them and sit at the top of the chart move under their box.
 * A box placed by hand under a department or someone who is still their manager stays where it is. Nothing happens
 * while the company has no hierarchy yet: it is started from reporting lines, tags and departments in one go.
 */
export async function placeOnHierarchy(tx: TenantTx, employeeId: string): Promise<void> {
  const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { id: 1, status: 1, role_tags: 1, current_manager_employee_id: 1, current_designation_id: 1, first_name: 1, last_name: 1 } });
  if (!e || e.status === 'exited') return;
  const nodes = await tx.collection('org_chart_nodes').find({}, { projection: { id: 1, parent_id: 1, employee_id: 1, kind: 1, sort_order: 1 } });
  // A company that has not started its hierarchy yet starts it in one go (from reporting lines, tags and departments);
  // people are added box by box only once there is a chart to keep in step.
  if (!nodes.length) return;
  const shape = () => nodes.map((n) => ({ id: n.id as string, parentId: (n.parent_id as string | null) ?? null }));
  const designation = e.current_designation_id ? ((await tx.collection('designations').findOne({ id: e.current_designation_id }, { projection: { name: 1 } }))?.name as string | undefined) : undefined;
  const hasReports = await tx.collection('employees').exists({ current_manager_employee_id: employeeId, status: { $ne: 'exited' } });
  const kind: OrgNodeKind = kindFromTags(e.role_tags) ?? nodeKindFor(designation, hasReports);
  const mine = nodes.find((n) => n.employee_id === employeeId);
  const managerNode = e.current_manager_employee_id ? nodes.find((n) => n.employee_id === e.current_manager_employee_id) : undefined;
  const me = requestContext.get()?.actor ? requestContext.tenantActor().membershipId : null;
  const fits = (parent: string | null) => depthOf(shape(), parent) + 1 <= ORG_MAX_DEPTH;

  let parent: string | null = null;
  if (managerNode && managerNode.id !== mine?.id) parent = managerNode.id;
  else if (kind !== 'founder' && kind !== 'ceo') {
    const heads = nodes.filter((n) => !n.parent_id && n.id !== mine?.id && (n.kind === 'founder' || n.kind === 'ceo'));
    if (heads.length === 1) parent = heads[0]!.id as string;
  }
  if (parent && !fits(parent)) parent = null;

  let myId: string;
  if (mine) {
    myId = mine.id as string;
    const set: Doc = {};
    if (mine.kind !== kind && mine.kind !== 'department') set.kind = kind;
    // Moved only when they now report to someone else whose box is on the chart.
    const under = mine.parent_id ? nodes.find((n) => n.id === mine.parent_id) : undefined;
    const stillRight = under?.employee_id === e.current_manager_employee_id || (under && under.kind === 'department');
    if (managerNode && mine.parent_id !== managerNode.id && !stillRight && !wouldCycle(shape(), myId, managerNode.id as string) && fits(managerNode.id as string)) {
      set.parent_id = managerNode.id;
      set.sort_order = nodes.filter((n) => n.parent_id === managerNode.id).length;
    }
    if (Object.keys(set).length) await tx.collection('org_chart_nodes').updateOne({ id: myId }, { $set: { ...set, ...(me ? { updated_by: me } : {}) } });
  } else {
    if (nodes.length >= ORG_MAX_NODES) return;
    const row = await tx.collection('org_chart_nodes').insert({
      parent_id: parent, sort_order: nodes.filter((n) => (n.parent_id ?? null) === parent).length, kind, employee_id: employeeId, name: legalName(e as never),
      title: null, description: null, tone: null, department_id: null, created_by: me, updated_by: me,
    });
    myId = row.id as string;
    nodes.push({ id: myId, parent_id: parent, employee_id: employeeId, kind, sort_order: 0 });
  }

  // Their own people who are at the top of the chart (added before them) move under them.
  const reports = await tx.collection('employees').distinct<string>('id', { current_manager_employee_id: employeeId, status: { $ne: 'exited' } });
  if (reports.length) {
    let order = nodes.filter((n) => n.parent_id === myId).length;
    for (const n of nodes.filter((x) => !x.parent_id && x.employee_id && reports.includes(x.employee_id as string))) {
      if (wouldCycle(shape(), n.id as string, myId)) continue;
      await tx.collection('org_chart_nodes').updateOne({ id: n.id }, { $set: { parent_id: myId, sort_order: order++ } });
      n.parent_id = myId;
    }
  }
}
