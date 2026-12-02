import {
  DEFAULT_ROLE_TAG_CATALOGUE, DEFAULT_ROLE_TAG_SETTINGS, mergeRoleTags, normaliseRoleTags, roleTagCatalogueItem, roleTagSettings,
  type RoleTagCatalogueItem, type RoleTagPerson, type RoleTagSettings, type ShownRoleTag,
} from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import { displayName, legalName } from '../employees/employee-view';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * Leadership tags, worked out in one place (1 December 2026, Kunal).
 *
 * Every API that shows a person's tags calls roleTagsFor, so a tag given, taken away, or earned through the hierarchy
 * (a new report, a department head change, a promotion) shows the same everywhere at once. Nothing is copied into other
 * modules' records. Tags never give access: permissions stay with roles and Workspace Permissions.
 */

/** The company's list of leadership designations and its automatic-tag switches (defaults until the Super Workspace changes them). */
export async function tagSetup(tx: TenantTx): Promise<{ catalogue: RoleTagCatalogueItem[]; settings: RoleTagSettings }> {
  const chart = await tx.collection('org_charts').findOne({}, { projection: { role_tag_catalogue: 1, role_tag_settings: 1 } });
  const raw = chart?.role_tag_catalogue;
  const catalogue = Array.isArray(raw)
    ? raw.map((x) => roleTagCatalogueItem.safeParse(x)).filter((r) => r.success).map((r) => r.data!)
    : [...DEFAULT_ROLE_TAG_CATALOGUE];
  const s = roleTagSettings.partial().safeParse(chart?.role_tag_settings ?? {});
  return { catalogue, settings: { ...DEFAULT_ROLE_TAG_SETTINGS, ...(s.success ? s.data : {}) } };
}

const active = { status: { $ne: 'exited' } };

/**
 * Each person's tags as shown: given tags, then automatic ones from the hierarchy. With ids, only those people;
 * with null, everyone who has at least one tag.
 */
export async function roleTagsFor(tx: TenantTx, ids: unknown[] | null, setup?: { settings: RoleTagSettings }): Promise<Map<string, ShownRoleTag[]>> {
  const list = ids === null ? null : [...new Set(ids.filter((x): x is string => typeof x === 'string'))];
  if (list && !list.length) return new Map();
  const { settings } = setup ?? (await tagSetup(tx));
  const auto = new Map<string, ShownRoleTag[]>();
  const add = (id: string, t: ShownRoleTag) => auto.set(id, [...(auto.get(id) ?? []), t]);
  const only = list ? { $in: list } : { $ne: null };

  if (settings.reportingManager) {
    const managers = await tx.collection('employees').distinct<string>('current_manager_employee_id', { ...active, current_manager_employee_id: only });
    for (const id of managers) if (id) add(id, { label: 'Reporting Manager', kind: 'manager', auto: 'reporting_manager' });
  }
  if (settings.hrManager) {
    const hr = await tx.collection('employees').distinct<string>('hr_manager_employee_id', { ...active, hr_manager_employee_id: only });
    for (const id of hr) if (id) add(id, { label: 'HR Manager', kind: 'hr_manager', auto: 'hr_manager' });
  }
  if (settings.departmentHead) {
    const depts = await tx.collection('departments').find({ head_membership_id: { $ne: null }, archived_at: null }, { projection: { name: 1, head_membership_id: 1 } });
    if (depts.length) {
      const heads = await tx.collection('employees').find({ ...active, membership_id: { $in: depts.map((d) => d.head_membership_id) }, ...(list ? { id: { $in: list } } : {}) }, { projection: { id: 1, membership_id: 1 } });
      const byMembership = new Map(heads.map((h) => [h.membership_id as string, h.id as string]));
      for (const d of depts) {
        const id = byMembership.get(d.head_membership_id as string);
        if (id) add(id, { label: `Head of ${String(d.name)}`.slice(0, 40), kind: 'head', auto: 'department_head' });
      }
    }
  }

  const given = await tx.collection('employees').find(
    list ? { id: { $in: list } } : { $or: [{ id: { $in: [...auto.keys()] } }, { 'role_tags.0': { $exists: true } }] },
    { projection: { id: 1, role_tags: 1, status: 1 } },
  );
  const out = new Map<string, ShownRoleTag[]>();
  for (const e of given) {
    // Someone who left keeps no tags anywhere.
    if (e.status === 'exited') continue;
    const tags = mergeRoleTags(normaliseRoleTags(e.role_tags), (auto.get(e.id as string) ?? []).slice(0, 3));
    if (tags.length) out.set(e.id as string, tags);
  }
  return out;
}

/** Everyone with a tag, with the names screens show them under, for GET /role-tags. */
export async function tagDirectory(tx: TenantTx, settings: RoleTagSettings): Promise<RoleTagPerson[]> {
  const tags = await roleTagsFor(tx, null, { settings });
  if (!tags.size) return [];
  const all = await tx.collection('employees').find(active, { projection: { id: 1, first_name: 1, last_name: 1, preferred_name: 1, membership_id: 1 } });
  const count = new Map<string, number>();
  const names = (e: Doc) => [...new Set([legalName(e as never), displayName(e as never)].map((n) => n.toLowerCase()))];
  for (const e of all) for (const n of names(e)) count.set(n, (count.get(n) ?? 0) + 1);
  return all.filter((e) => tags.has(e.id as string)).map((e) => {
    const name = legalName(e as never);
    const shown = displayName(e as never);
    return {
      employeeId: e.id as string,
      membershipId: (e.membership_id as string | null) ?? null,
      name,
      aliases: shown !== name && count.get(shown.toLowerCase()) === 1 ? [shown] : [],
      nameUnique: count.get(name.toLowerCase()) === 1,
      tags: tags.get(e.id as string)!,
    };
  });
}
