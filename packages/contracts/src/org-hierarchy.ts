import { z } from 'zod';

/**
 * Organization Hierarchy and role tags (1 December 2026, Kunal).
 *
 * Role tags: short, coloured labels shown next to a person's name everywhere SampCrew shows it ("Sales Manager",
 * "Director of IT", "HR Manager", "CEO & Founder"), so someone new to the company sees at once who leads what. A tag
 * has the words people read and a kind, which picks the tag's icon and colour. A person has up to three tags.
 *
 * Organization Hierarchy: one tree per company that the Super Workspace builds (founders and CEO, directors,
 * departments, managers, employees and their designations). Every workspace (Super, HR and Employee) sees it. An HR
 * Workspace changes it, and people's role tags, only when the Super Workspace hands it the "Organization Hierarchy and
 * role tags" switch (Workspace Permissions, off by default).
 */

/** The Workspace Permissions switch (HR Workspace level) that hands the hierarchy and role tags to an HR Workspace. */
export const HIERARCHY_SWITCH = 'admin.hierarchy';

export const ROLE_TAG_KINDS = ['founder', 'ceo', 'director', 'head', 'hr_manager', 'manager', 'lead', 'specialist', 'member'] as const;
export type RoleTagKind = (typeof ROLE_TAG_KINDS)[number];

/** How each kind looks: its name in pickers, its icon (lucide name) and its colour family. */
export const ROLE_TAG_STYLE: Record<RoleTagKind, { label: string; icon: string; tone: string; rank: number }> = {
  founder: { label: 'Founder', icon: 'crown', tone: 'gold', rank: 0 },
  ceo: { label: 'CEO / chief', icon: 'gem', tone: 'royal', rank: 1 },
  director: { label: 'Director', icon: 'star', tone: 'violet', rank: 2 },
  head: { label: 'Head of department', icon: 'flag', tone: 'indigo', rank: 3 },
  hr_manager: { label: 'HR manager', icon: 'heart-handshake', tone: 'rose', rank: 4 },
  manager: { label: 'Manager', icon: 'briefcase', tone: 'sky', rank: 5 },
  lead: { label: 'Team lead', icon: 'users', tone: 'teal', rank: 6 },
  specialist: { label: 'Specialist', icon: 'sparkles', tone: 'amber', rank: 7 },
  member: { label: 'Team member', icon: 'user', tone: 'slate', rank: 8 },
};

export const MAX_ROLE_TAGS = 3;

export const roleTag = z.object({
  label: z.string().trim().min(1, 'Write the tag').max(40, 'Keep a tag to 40 characters'),
  kind: z.enum(ROLE_TAG_KINDS),
}).strict();
export type RoleTag = z.infer<typeof roleTag>;

export const roleTagsInput = z.object({
  tags: z.array(roleTag).max(MAX_ROLE_TAGS, `A person has at most ${MAX_ROLE_TAGS} tags`)
    .refine((t) => new Set(t.map((x) => x.label.toLowerCase())).size === t.length, 'Each tag only once'),
}).strict();
export type RoleTagsInput = z.infer<typeof roleTagsInput>;

/** Tags sorted the way they show: the most senior first. Bad stored values are dropped. */
export function normaliseRoleTags(raw: unknown): RoleTag[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => roleTag.safeParse(t))
    .filter((r) => r.success)
    .map((r) => r.data as RoleTag)
    .slice(0, MAX_ROLE_TAGS)
    .sort((a, b) => ROLE_TAG_STYLE[a.kind].rank - ROLE_TAG_STYLE[b.kind].rank);
}

/** The kind a designation reads as ("Director of IT" -> director, "HR Manager" -> hr_manager), or null. */
export function roleKindOf(title: string | null | undefined): RoleTagKind | null {
  const t = ` ${(title ?? '').toLowerCase().replace(/[^a-z& ]+/g, ' ')} `;
  if (!t.trim()) return null;
  if (/\b(founder|co founder|cofounder)\b/.test(t)) return 'founder';
  if (/\b(ceo|cto|cfo|coo|cio|cmo|chro|chief|president|managing director|md)\b/.test(t)) return 'ceo';
  if (/\b(director|vp|vice president)\b/.test(t)) return 'director';
  if (/\b(head)\b/.test(t)) return 'head';
  if (/\b(hr|human resources|people)\b/.test(t) && /\b(manager|partner|lead|business partner|hrbp)\b/.test(t)) return 'hr_manager';
  if (/\b(manager|mgr)\b/.test(t)) return 'manager';
  if (/\b(lead|supervisor|team leader)\b/.test(t)) return 'lead';
  if (/\b(senior|specialist|architect|principal|consultant|engineer|analyst|designer|developer)\b/.test(t)) return 'specialist';
  return null;
}

/**
 * A tag SampCrew suggests from a person's designation and department: "Manager" in Sales becomes "Sales Manager", a
 * designation that already names the area is kept as it is. Null when the designation says nothing about a role.
 */
export function suggestRoleTag(designation: string | null | undefined, department?: string | null): RoleTag | null {
  const kind = roleKindOf(designation);
  if (!kind || !designation) return null;
  const d = designation.trim();
  const dep = (department ?? '').trim();
  const bare = /^(manager|director|head|lead|team lead)$/i.test(d);
  let label = d;
  if (bare && dep) label = kind === 'director' || kind === 'head' ? `${d} of ${dep}` : `${dep} ${d}`;
  return { label: label.slice(0, 40), kind };
}

// ------------------------------------------------------------------------------------------------------------------
// Leadership tags: one central source for every screen (1 December 2026, Kunal's second message)
//
// A person's tags are worked out in one place (the API's role tags service) from:
//  - the tags given to them (employees.role_tags), from the Super Workspace's list of leadership designations, and
//  - tags SampCrew gives by itself from the hierarchy: Reporting Manager (someone reports to them), Head of <department>
//    (the department names them its head) and HR Manager (someone has them as HR manager). These follow promotions and
//    manager changes at once, because they are read from the records, never copied.
// Every screen that shows a name asks that one source. Tags only say who someone is: they never give access.

/** A tag as screens show it. `auto` says SampCrew gave it from the hierarchy (it goes away by itself). */
export type ShownRoleTag = RoleTag & { auto?: 'reporting_manager' | 'department_head' | 'hr_manager' };

export const roleTagCatalogueItem = z.object({
  label: z.string().trim().min(1, 'Write the designation').max(40, 'Keep a designation to 40 characters'),
  kind: z.enum(ROLE_TAG_KINDS),
  description: z.string().trim().max(160).nullable().optional().transform((v) => (v ? v : null)),
}).strict();
export type RoleTagCatalogueItem = z.infer<typeof roleTagCatalogueItem>;

export const MAX_CATALOGUE = 80;

export const roleTagCatalogueInput = z.object({
  items: z.array(roleTagCatalogueItem).max(MAX_CATALOGUE, `At most ${MAX_CATALOGUE} designations`)
    .refine((t) => new Set(t.map((x) => x.label.toLowerCase())).size === t.length, 'Each designation only once'),
}).strict();

/** The leadership designations a company starts with; the Super Workspace changes the list. */
export const DEFAULT_ROLE_TAG_CATALOGUE: readonly RoleTagCatalogueItem[] = [
  { label: 'Founder', kind: 'founder', description: null },
  { label: 'Co-Founder', kind: 'founder', description: null },
  { label: 'CEO', kind: 'ceo', description: null },
  { label: 'Managing Director', kind: 'ceo', description: null },
  { label: 'Director', kind: 'director', description: null },
  { label: 'Department Head', kind: 'head', description: null },
  { label: 'IT Head', kind: 'head', description: null },
  { label: 'Operations Head', kind: 'head', description: null },
  { label: 'Finance Head', kind: 'head', description: null },
  { label: 'Project Management Head', kind: 'head', description: null },
  { label: 'HR Head', kind: 'hr_manager', description: null },
  { label: 'HR Manager', kind: 'hr_manager', description: null },
  { label: 'Reporting Manager', kind: 'manager', description: null },
  { label: 'Team Leader', kind: 'lead', description: null },
];

export const roleTagSettings = z.object({
  /** Tag everyone who has someone reporting to them "Reporting Manager". */
  reportingManager: z.boolean(),
  /** Tag a department's head "Head of <department>". */
  departmentHead: z.boolean(),
  /** Tag everyone who is someone's HR manager "HR Manager". */
  hrManager: z.boolean(),
  /** An HR Workspace gives only designations from the list; the Super Workspace may also type a new one. */
  hrCatalogueOnly: z.boolean(),
}).strict();
export type RoleTagSettings = z.infer<typeof roleTagSettings>;
export const DEFAULT_ROLE_TAG_SETTINGS: RoleTagSettings = { reportingManager: true, departmentHead: true, hrManager: true, hrCatalogueOnly: true };

/** Everyone with a tag, for screens to show next to names (GET /role-tags). */
export type RoleTagPerson = {
  employeeId: string;
  membershipId: string | null;
  name: string;
  /** Other names the person is shown under (preferred or display name), each unique in the company. */
  aliases: string[];
  /** False when someone else in the company has the same name, so a screen must match by id, not by name. */
  nameUnique: boolean;
  tags: ShownRoleTag[];
};
export type RoleTagDirectory = { people: RoleTagPerson[]; settings: RoleTagSettings; version: string };

export type RoleTagSetup = { catalogue: RoleTagCatalogueItem[]; settings: RoleTagSettings; canConfigure: boolean; canAssign: boolean };

export type RoleTagHistoryEntry = { at: string; by: string | null; from: string[]; to: string[] };

/**
 * A person's tags as shown: the tags given to them first (most senior first), then the ones SampCrew gave from the
 * hierarchy, leaving out an automatic tag when a given tag of the same kind or label already says it.
 */
export function mergeRoleTags(given: readonly RoleTag[], auto: readonly ShownRoleTag[]): ShownRoleTag[] {
  const out: ShownRoleTag[] = [...normaliseRoleTags(given)];
  for (const a of auto) {
    if (out.some((t) => t.kind === a.kind || t.label.toLowerCase() === a.label.toLowerCase())) continue;
    out.push(a);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------------
// The Organization Hierarchy tree

export const ORG_NODE_KINDS = ['founder', 'ceo', 'director', 'department', 'head', 'manager', 'lead', 'employee'] as const;
export type OrgNodeKind = (typeof ORG_NODE_KINDS)[number];
export const ORG_NODE_LABEL: Record<OrgNodeKind, string> = {
  founder: 'Founder', ceo: 'CEO / chief', director: 'Director', department: 'Department', head: 'Head of department',
  manager: 'Manager', lead: 'Team lead', employee: 'Employee',
};
/** Icon (lucide name) and colour family of each box in the tree. */
export const ORG_NODE_STYLE: Record<OrgNodeKind, { icon: string; tone: string }> = {
  founder: { icon: 'crown', tone: 'gold' }, ceo: { icon: 'gem', tone: 'royal' }, director: { icon: 'star', tone: 'violet' },
  department: { icon: 'building-2', tone: 'emerald' }, head: { icon: 'flag', tone: 'indigo' }, manager: { icon: 'briefcase', tone: 'sky' },
  lead: { icon: 'users', tone: 'teal' }, employee: { icon: 'user', tone: 'slate' },
};
export const ORG_TONES = ['gold', 'royal', 'violet', 'indigo', 'rose', 'sky', 'teal', 'emerald', 'amber', 'slate'] as const;
export type OrgTone = (typeof ORG_TONES)[number];

/** How deep the tree may go, and how many boxes a company may have. */
export const ORG_MAX_DEPTH = 12;
export const ORG_MAX_NODES = 2000;

const optText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

/**
 * One box of the tree. A person box names a SampCrew employee (their name, photo and role tags come from the record)
 * or someone typed by name (a founder who is not on SampCrew). A department box names a department; its people sit
 * under it.
 */
export const orgNodeInput = z.object({
  parentId: z.uuid().nullable(),
  kind: z.enum(ORG_NODE_KINDS),
  employeeId: z.uuid().nullable().optional().transform((v) => v ?? null),
  name: optText(120),
  title: optText(120),
  departmentId: z.uuid().nullable().optional().transform((v) => v ?? null),
  description: optText(400),
  tone: z.enum(ORG_TONES).nullable().optional().transform((v) => v ?? null),
  /** When adding at the top: the boxes now at the top move under the new box, so a founder or CEO heads the tree. */
  adoptTop: z.boolean().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.kind === 'department') {
    if (!v.name && !v.departmentId) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Name the department' });
  } else if (!v.employeeId && !v.name) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Pick an employee or type a name' });
});
export type OrgNodeInput = z.infer<typeof orgNodeInput>;

export const orgNodeMoveInput = z.object({
  parentId: z.uuid().nullable(),
  /** Position among the new parent's boxes (0 = first); past the end puts it last. */
  position: z.number().int().min(0).max(ORG_MAX_NODES),
}).strict();
export type OrgNodeMoveInput = z.infer<typeof orgNodeMoveInput>;

export const orgChartSettingsInput = z.object({
  title: z.string().trim().min(1).max(80),
  tagline: optText(200),
}).strict();

/** Start the tree from what SampCrew already knows: departments and reporting lines. Replaces the current tree. */
export const orgChartGenerateInput = z.object({
  groupByDepartment: z.boolean().default(true),
  replace: z.literal(true),
}).strict();

export interface OrgPersonView {
  employeeId: string;
  name: string;
  code: string | null;
  designation: string | null;
  department: string | null;
  photo: boolean;
  photoUpdatedAt: string | null;
  roleTags: ShownRoleTag[];
}

export interface OrgNodeView {
  id: string;
  parentId: string | null;
  kind: OrgNodeKind;
  /** Name shown in the box: the employee's name, the department, or the name typed. */
  name: string;
  /** Designation shown under the name: the title typed, else the employee's designation. */
  title: string | null;
  description: string | null;
  tone: OrgTone;
  order: number;
  employeeId: string | null;
  departmentId: string | null;
  person: OrgPersonView | null;
  /** Everyone below this box (all levels), for the badge on a collapsed branch. */
  descendants: number;
}

export interface OrgChartView {
  title: string;
  tagline: string | null;
  nodes: OrgNodeView[];
  /** The Super Workspace, or an HR Workspace it handed the hierarchy to. */
  canEdit: boolean;
  /** The viewer's own box, when they are on the tree (for "Find me"). */
  myNodeId: string | null;
  stats: { people: number; departments: number; leaders: number; managers: number };
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Checks a proposed parent: never the box itself or one of its own descendants. */
export function wouldCycle(nodes: readonly { id: string; parentId: string | null }[], id: string, newParentId: string | null): boolean {
  if (!newParentId) return false;
  const parent = new Map(nodes.map((n) => [n.id, n.parentId]));
  let cur: string | null | undefined = newParentId;
  for (let i = 0; cur && i <= ORG_MAX_NODES; i++) {
    if (cur === id) return true;
    cur = parent.get(cur) ?? null;
  }
  return false;
}

/** Depth of a box (root = 1). */
/** How many levels the tallest branch has (0 for an empty tree). */
export function treeHeight(nodes: readonly { id: string; parentId: string | null }[]): number {
  return nodes.reduce((m, n) => Math.max(m, depthOf(nodes, n.id)), 0);
}

export function depthOf(nodes: readonly { id: string; parentId: string | null }[], id: string | null): number {
  const parent = new Map(nodes.map((n) => [n.id, n.parentId]));
  let d = 0;
  for (let cur: string | null | undefined = id; cur && d <= ORG_MAX_NODES; cur = parent.get(cur) ?? null) d++;
  return d;
}

/** The kind of box a person gets when the tree is generated from reporting lines. */
export function nodeKindFor(designation: string | null | undefined, hasReports: boolean): OrgNodeKind {
  const k = roleKindOf(designation);
  if (k === 'founder' || k === 'ceo' || k === 'director' || k === 'head' || k === 'lead') return k;
  if (k === 'manager' || k === 'hr_manager') return 'manager';
  return hasReports ? 'manager' : 'employee';
}
