import { z } from 'zod';
import { BOOLEAN_FEATURES } from './features';
import { FEATURE_PARTS, type FeaturePart } from './feature-parts';
import { menuHref } from './workspace-menu';

/**
 * Feature flow (17 December 2026, Kunal: "full connected integration synchronization among all workspaces and the
 * platform"). One chain decides whether a module or page reaches a level:
 *
 *   Console Admin (whole application, this company, locks, apps) -> Super Workspace (company, level, sections, menu,
 *   Workspace Permissions) -> HR Workspace (its modules, what it switched off for Employee Workspace) -> person.
 *
 * Before this, eight separate switches on five screens could each keep a page away from Employee Workspace, and
 * switching one of them on did not touch the others (Announcements "switched off" for employees while Workspace
 * Permissions showed it on). Now:
 *  - every gate is listed in order, with who owns it, whether it is on, why, and where to change it (the trace);
 *  - one switch (the flow switch) turns a module or page on for a level through every Super Workspace and HR
 *    Workspace gate below it, and off in one place; the Console can do the same for a company and ignores locks;
 *  - the Console can lock a module or page for a company, so no level below it can change it;
 *  - the Console names modules and pages for every company; a Super Workspace renames its own menu tabs only.
 */

export type FlowLevel = 'super' | 'hr' | 'employee';
export type FlowOwner = 'console' | 'super' | 'hr';
export const FLOW_LEVEL_LABEL: Record<FlowLevel, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };
export const FLOW_OWNER_LABEL: Record<FlowOwner, string> = { console: 'Console Admin', super: 'Super Workspace', hr: 'HR Workspace' };

/** The gates in the order a feature passes them on its way down. */
export const FLOW_GATES = [
  { key: 'console_platform', owner: 'console', label: 'Console: whole application', levels: ['super', 'hr', 'employee'] },
  { key: 'plan', owner: 'console', label: 'Plan and add-ons', levels: ['super', 'hr', 'employee'] },
  { key: 'console_company', owner: 'console', label: 'Console: this company', levels: ['super', 'hr', 'employee'] },
  { key: 'console_apps', owner: 'console', label: 'Console: web and phone app', levels: ['super', 'hr', 'employee'] },
  { key: 'super_company', owner: 'super', label: 'Super Workspace: whole company', levels: ['super', 'hr', 'employee'] },
  { key: 'super_level', owner: 'super', label: 'Super Workspace: this level', levels: ['hr', 'employee'] },
  { key: 'console_kept', owner: 'console', label: 'Console: kept at company level', levels: ['hr', 'employee'] },
  { key: 'hr_modules', owner: 'super', label: 'HR Workspace modules', levels: ['hr', 'employee'] },
  { key: 'super_sections', owner: 'super', label: 'Employee Workspace sections', levels: ['employee'] },
  { key: 'hr_employee', owner: 'hr', label: 'HR Workspace: switched off for employees', levels: ['employee'] },
  { key: 'super_permission', owner: 'super', label: 'Workspace Permissions', levels: ['hr', 'employee'] },
  { key: 'super_menu', owner: 'super', label: 'Menu management', levels: ['hr', 'employee'] },
  // One person (issue #190): what was set for this person alone, and what their access gives them.
  { key: 'person_sections', owner: 'super', label: 'This person: their sections', levels: ['employee'] },
  { key: 'person_modules', owner: 'hr', label: 'This person: modules withheld', levels: ['hr', 'employee'] },
  { key: 'person_permission', owner: 'super', label: 'This person: their access', levels: ['hr', 'employee'] },
] as const satisfies readonly { key: string; owner: FlowOwner; label: string; levels: readonly FlowLevel[] }[];
export type FlowGateKey = (typeof FLOW_GATES)[number]['key'];
export const flowGate = (key: FlowGateKey) => FLOW_GATES.find((g) => g.key === key)!;

/** Gates the Super Workspace's flow switch turns on (the rest belong to the Console or the plan). */
export const SUPER_FIXABLE_GATES: ReadonlySet<FlowGateKey> = new Set(['super_company', 'super_level', 'hr_modules', 'super_sections', 'hr_employee', 'super_permission', 'super_menu']);

export interface FlowGate {
  key: FlowGateKey;
  owner: FlowOwner;
  label: string;
  on: boolean;
  /** Plain words: what is switched off, or null when on. */
  why: string | null;
  /** Where it is changed. */
  href: string | null;
  /** Only the phone app (or only the web) is affected: shown, but the page still opens on the other. */
  soft?: boolean;
}

export interface FlowCell {
  on: boolean;
  /** The first gate that keeps it away (null when on). */
  blockedBy: FlowGate | null;
  /** The flow switch can turn it on here (no Console or plan gate in the way, not locked). */
  fixable: boolean;
}

export interface FeatureFlowRow {
  key: string;
  /** The name shown everywhere (the Console's name, else SampCrew's). */
  name: string;
  defaultName: string;
  description: string | null;
  module: string;
  parent: string | null;
  audience: FeaturePart['audience'] | null;
  core: boolean;
  locked: boolean;
  levels: Record<FlowLevel, FlowCell>;
}

export interface FeatureFlowView {
  hrWorkspaceId: string | null;
  hrWorkspaces: { id: string; name: string }[];
  rows: FeatureFlowRow[];
  /** The latest sync record of the company (delivered, retrying or failed), for the "synced" badge. */
  sync: { status: string; at: string | null; failed: number } | null;
}

export interface FeatureFlowTrace {
  key: string;
  name: string;
  level: FlowLevel;
  hrWorkspaceId: string | null;
  on: boolean;
  locked: boolean;
  fixable: boolean;
  gates: FlowGate[];
}

/**
 * One person's path (issue #190): the level's gates as the person meets them (their own HR Workspace, their level),
 * then what was set for them alone and what their access gives, and whether the page is in their menu at the end.
 */
export interface PersonFlowTrace extends FeatureFlowTrace {
  person: { employeeId: string; name: string; level: FlowLevel; hrWorkspace: { id: string; name: string } | null };
}

export const personFlowQuery = z.object({ employeeId: z.uuid(), key: z.string().min(1).max(80) }).strict();

/** Turn a module or page on or off for a level (and, for HR Workspace, one or every HR Workspace). */
export const flowSwitchInput = z.object({
  key: z.string().min(1).max(80),
  level: z.enum(['super', 'hr', 'employee']),
  on: z.boolean(),
  /** One HR Workspace; omitted: the whole level (every HR Workspace, and the central group). */
  hrWorkspaceId: z.uuid().nullish(),
}).strict();
export type FlowSwitchInput = z.infer<typeof flowSwitchInput>;

export interface FlowSwitchResult {
  trace: FeatureFlowTrace;
  /** The gates this switch changed, in plain words ("Employee Workspace sections: Announcements added"). */
  changed: string[];
}

export const flowQuery = z.object({ hrWorkspaceId: z.uuid().optional(), key: z.string().max(80).optional(), level: z.enum(['super', 'hr', 'employee']).optional() });

// Names -------------------------------------------------------------------------------------------------------------

/** Console: rename, describe, archive or restore a module or page for every company. */
export const featureLabelInput = z.object({
  key: z.string().min(1).max(80),
  /** null: SampCrew's own name again. */
  name: z.string().trim().min(2).max(60).nullable().optional(),
  description: z.string().trim().max(300).nullable().optional(),
  archived: z.boolean().optional(),
}).strict();
export type FeatureLabelInput = z.infer<typeof featureLabelInput>;

/** Console: lock or unlock a module or page for one company. */
export const featureLockInput = z.object({ key: z.string().min(1).max(80), locked: z.boolean() }).strict();
/** Console: this company's own switch (null takes the Console's per-company switch away again). */
export const companyFeatureInput = z.object({ key: z.string().min(1).max(80), on: z.boolean().nullable() }).strict();

/** Super Workspace: its own names for menu tabs (web address -> label). An empty label puts the usual name back. */
export const menuLabelsInput = z.object({ labels: z.record(menuHref, z.string().trim().max(40)) }).strict();
export type MenuLabelsInput = z.infer<typeof menuLabelsInput>;

/** The names a person's apps show: by web address (menu tabs) and by module or page key (page titles, notices). */
export interface FeatureLabels {
  byHref: Record<string, string>;
  byKey: Record<string, string>;
}
export const NO_LABELS: FeatureLabels = { byHref: {}, byKey: {} };

/** Every module and page, in catalogue order (planned modules left out). */
export function flowCatalogue(): { key: string; name: string; module: string; parent: string | null; audience: FeaturePart['audience'] | null }[] {
  const out: { key: string; name: string; module: string; parent: string | null; audience: FeaturePart['audience'] | null }[] = [];
  for (const f of BOOLEAN_FEATURES.filter((x) => !('planned' in x && x.planned))) {
    out.push({ key: f.key, name: f.name, module: f.module, parent: null, audience: null });
    for (const p of (FEATURE_PARTS as readonly FeaturePart[]).filter((x) => x.feature === f.key)) out.push({ key: p.key, name: p.name, module: f.module, parent: f.key, audience: p.audience });
  }
  return out;
}

/**
 * The names apps show: the Console's names first (by key, and by the page's first web address), then the company's
 * own menu tab names, which win for the menu.
 */
export function resolveLabels(platform: readonly { key: string; name?: string | null }[], company: Record<string, unknown> | null | undefined): FeatureLabels {
  const byKey: Record<string, string> = {};
  const byHref: Record<string, string> = {};
  for (const r of platform) {
    if (!r.name) continue;
    byKey[r.key] = r.name;
    const part = (FEATURE_PARTS as readonly FeaturePart[]).find((p) => p.key === r.key);
    if (part?.web[0]) byHref[part.web[0]] = r.name;
  }
  for (const [href, label] of Object.entries(company ?? {})) {
    if (typeof label === 'string' && label.trim() && menuHref.safeParse(href).success) byHref[href] = label.trim();
  }
  return { byHref, byKey };
}

/** A menu tree with the names applied (children too). */
export function applyMenuLabels<T extends { href: string; label: string; children?: T[] }>(items: readonly T[], labels: FeatureLabels | null | undefined): T[] {
  if (!labels || !Object.keys(labels.byHref).length) return items as T[];
  return items.map((i) => ({ ...i, label: labels.byHref[i.href] ?? i.label, ...(i.children ? { children: applyMenuLabels(i.children, labels) } : {}) }));
}
