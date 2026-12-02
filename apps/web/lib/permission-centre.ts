import { BOOLEAN_FEATURES, FEATURE_PARTS, partForWebPath, sectionForPath, workspacePermissionItems, type EmployeeSection, type WorkspaceAccessMap } from '@crew/contracts';
import { resolveHelp } from '@crew/ui';
import { WEB_HELP } from './help-content';
import { flatNav, hrWorkspaceNav, NAV, visibleNav, type NavGroup, type NavItem } from './nav';
import type { Me } from './types';

/**
 * Permission centre (2 December 2026, Kunal): turns what the API says a person of a workspace gets into the menu that
 * person sees, built with the same functions that build every real menu, and into plain explanations: which menu tab
 * opens which screen, what the screen is for, and which module and switch put it there.
 */

const FEATURE_NAME = new Map<string, string>([
  ...BOOLEAN_FEATURES.map((f) => [f.key as string, f.name] as const),
  ...FEATURE_PARTS.map((p) => [p.key as string, p.name] as const),
]);
export const featureName = (key: string) => FEATURE_NAME.get(key) ?? key;

/** A person of the workspace, as the menu functions need them (no name, no session: only access). */
export function personOf(map: WorkspaceAccessMap): Me {
  const hr = map.level === 'hr';
  const central = map.hrWorkspaceId === 'central';
  return {
    user: { id: 'preview', email: '', fullName: map.name, mfaEnabled: true },
    tenant: { id: 'preview', name: '', slug: '', isDemo: false, status: 'active', timezone: 'UTC', currency: 'INR', locale: 'en-IN', setupCompletedAt: null },
    membership: { id: 'preview', status: 'active', roles: [] },
    permissions: map.permissions,
    features: map.features,
    featureBlocks: {},
    client: 'web',
    disabledPermissions: [],
    limits: {},
    subscription: null,
    session: { mfa: true },
    tenants: [],
    employee: { id: 'preview', photoUpdatedAt: null },
    levels: {
      super: false,
      hrWorkspaces: hr && !central ? [{ id: map.hrWorkspaceId, name: map.name, status: 'active' }] : [],
      companyHr: hr && central,
      employee: true,
      ownHrWorkspace: central ? null : { id: map.hrWorkspaceId, name: map.name },
      leadsTeam: false,
    },
    candidateCrm: map.candidateCrm,
    careerEnquiry: map.careerEnquiry,
    sections: hr ? undefined : map.sections,
    menu: map.menu,
    deleteAreas: [],
  } as Me;
}

/** The menu a person of the workspace sees: the HR Workspace view, or an Employee Workspace (also every My Day). */
export function menuOf(map: WorkspaceAccessMap): NavGroup[] {
  const me = personOf(map);
  const nav = visibleNav(me).map((g) => ({ ...g, items: g.items.filter((i) => !i.locked) })).filter((g) => g.items.length);
  return map.level === 'hr' ? hrWorkspaceNav(nav, me) : nav;
}

/** Every page in a menu (parents with a page of their own, and their children). */
export function pagesOf(menu: NavGroup[]): { group: string; parent: string | null; item: NavItem }[] {
  return menu.flatMap((g) => g.items.flatMap((i) => {
    if (!i.children?.length) return [{ group: g.label, parent: null, item: i }];
    return [...(i.ownPage ? [{ group: g.label, parent: null, item: i }] : []), ...i.children.map((c) => ({ group: g.label, parent: i.label, item: c }))];
  }));
}

export interface TabExplanation {
  href: string;
  /** "Leave › Leave Management": where it sits in the menu. */
  path: string;
  what: string;
  how: string | null;
  where: string | null;
  /** What puts it in the menu: the module, the permission switch and the section (Employee Workspace). */
  needs: { kind: 'module' | 'switch' | 'section'; label: string }[];
}

const CATALOGUE = flatNav(NAV);
const byHref = new Map(CATALOGUE.map((i) => [i.href, i] as const));

/** The plain explanation of one menu tab: what clicking it opens, what the screen is for, and why it is there. */
export function explainTab(level: WorkspaceAccessMap['level'], page: { parent: string | null; item: NavItem }): TabExplanation {
  const i = byHref.get(page.item.href) ?? page.item;
  const help = resolveHelp(WEB_HELP, 'page', i.href);
  const needs: TabExplanation['needs'] = [];
  const part = partForWebPath(i.href);
  const feature = i.feature ?? part?.feature;
  if (feature) needs.push({ kind: 'module', label: featureName(feature) });
  if (part && part.key !== feature) needs.push({ kind: 'module', label: part.name });
  const perms = [i.permission, ...(i.anyPermission ?? [])].filter((p): p is string => Boolean(p));
  const switches = workspacePermissionItems(level).filter((s) => !s.locked && s.permissions.some((p) => perms.includes(p)));
  for (const s of switches.slice(0, 2)) needs.push({ kind: 'switch', label: s.label });
  if (level === 'employee') {
    const sec = sectionForPath(i.href) as EmployeeSection | undefined;
    if (sec) needs.push({ kind: 'section', label: sec.basic ? `${sec.label} (always on)` : sec.label });
  }
  return {
    href: i.href,
    path: page.parent ? `${page.parent} › ${page.item.label}` : page.item.label,
    what: help?.what ?? `Opens the ${page.item.label} screen.`,
    how: help?.how ?? null,
    where: help?.where ?? null,
    needs,
  };
}

/** The tabs a module puts in the menu catalogue (any level), for the module switches: "Shows: Leave › Holidays ...". */
export function tabsOfModule(feature: string): string[] {
  const out: string[] = [];
  for (const g of NAV) for (const i of g.items) {
    const kids = i.children ? [...(i.ownPage ? [i] : []), ...i.children] : [i];
    for (const k of kids) {
      const f = k.feature ?? partForWebPath(k.href)?.feature;
      if (f === feature) out.push(i.children && k !== i ? `${i.label} › ${k.label}` : k.label);
    }
  }
  return [...new Set(out)];
}

/**
 * What giving a module that is not given yet would add to this workspace's menu: the module with its pages and buttons,
 * run through the same menu functions. Empty when the module has no tab of its own (it works inside other pages).
 */
export function tabsIfGiven(map: WorkspaceAccessMap, feature: string): string[] {
  const before = new Set(pagesOf(menuOf(map)).map((p) => p.item.href));
  const parts = FEATURE_PARTS.filter((p) => p.feature === feature).map((p) => p.key as string);
  const after = menuOf({ ...map, features: [...map.features, feature, ...parts] });
  return pagesOf(after).filter((p) => !before.has(p.item.href)).map((p) => (p.parent ? `${p.parent} › ${p.item.label}` : p.item.label));
}

/** For each Workspace Permissions switch of a level, the menu tabs whose permission it controls. */
export function tabsOfSwitches(level: WorkspaceAccessMap['level']): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of workspacePermissionItems(level)) {
    if (!s.permissions.length) continue;
    const tabs: string[] = [];
    for (const g of NAV) for (const i of g.items) {
      const kids = i.children ? [...(i.ownPage ? [i] : []), ...i.children] : [i];
      for (const k of kids) {
        if (k.superOnly || k.inWorkspaces) continue;
        const perms = [k.permission, ...(k.anyPermission ?? [])];
        if (perms.some((p) => p && s.permissions.includes(p))) tabs.push(i.children && k !== i ? `${i.label} › ${k.label}` : k.label);
      }
    }
    if (tabs.length) out[s.key] = [...new Set(tabs)];
  }
  return out;
}

/** The tabs of each module, for every module of the catalogue (module switches on the Modules tab). */
export function tabsOfModules(): Record<string, string[]> {
  return Object.fromEntries(BOOLEAN_FEATURES.map((f) => [f.key as string, tabsOfModule(f.key as string)]).filter(([, t]) => (t as string[]).length));
}

/** The menu of a workspace, grouped as it shows, with every tab explained (the permission centre's menu explorer). */
export function explorerOf(map: WorkspaceAccessMap): { label: string; tabs: TabExplanation[] }[] {
  const pages = pagesOf(menuOf(map));
  const groups = new Map<string, TabExplanation[]>();
  for (const p of pages) groups.set(p.group, [...(groups.get(p.group) ?? []), explainTab(map.level, p)]);
  return [...groups.entries()].map(([label, tabs]) => ({ label, tabs }));
}

/** Modules the company has that this workspace does not get yet, with the tabs giving each would add. */
export function notGivenOf(map: WorkspaceAccessMap): { key: string; name: string; group: string; adds: string[] }[] {
  return map.modules.filter((m) => m.state === 'not_given').map((m) => ({ key: m.key, name: m.name, group: m.group, adds: tabsIfGiven(map, m.key) }));
}
