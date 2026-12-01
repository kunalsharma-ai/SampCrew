import { z } from 'zod';

/**
 * Menu management (issue #102 and the 30 November 2026 feedback file, part 9): the Super Workspace decides which menu
 * tabs the HR Workspaces and the Employee Workspaces see, from one page (Workspaces > Menu management).
 *
 * - Employee Workspace: the menu is built only from the person's Employee Workspace sections (the predefined set, plus
 *   what the Super Workspace added for one person, minus what it removed) and the extra tabs the Super Workspace opened
 *   to Employee Workspaces. Every other tab stays out of the menu, whatever permission a person holds (a team lead
 *   with team-wide access no longer gets Employees, Logins & access or Leave balances in their menu), and its page says
 *   it is not in the person's workspace when the address is typed in.
 * - Section tabs not in Kunal's Employee Workspace menu list (Documents, My onboarding documents, My interviews,
 *   Organization) are hidden from the menu by default. Hidden is a menu setting only: the section stays given, so a
 *   document request, a joiner's onboarding documents or an interview scorecard still opens from its notification.
 * - HR Workspace: every HR tab is on by default; the Super Workspace can switch any of them off for all HR Workspaces.
 * - The Super Workspace's own menu never changes here.
 *
 * Tabs are named by their web address, so a tab added to the menu later appears on the page without code changes here.
 * A tab only ever shows to people whose access level, permissions and plan allow it: the switches only open the menu
 * entry, they never give access the person does not already have.
 */

/** A menu tab's address: a web path such as /employees or /leave/balances. */
export const menuHref = z.string().trim().max(120).regex(/^\/[a-z0-9\-/]*$/, 'A menu tab is a web address such as /employees');

export interface WorkspaceMenu {
  /** Tabs the Super Workspace opened to every Employee Workspace beyond its sections (also shown in My Day). */
  employeeExtra: string[];
  /** Section tabs kept out of every Employee Workspace menu (the pages still open from links). */
  employeeHidden: string[];
  /** HR Workspace tabs the Super Workspace switched off for every HR Workspace. */
  hrOff: string[];
}

/**
 * Section tabs hidden from the Employee Workspace menu until the Super Workspace shows them. None by default: Kunal
 * chose (1 December 2026) to keep Documents, My onboarding documents, My interviews and Organization on; the Super
 * Workspace hides any of them in Menu management.
 */
export const DEFAULT_EMPLOYEE_HIDDEN: readonly string[] = [];

export const EMPTY_WORKSPACE_MENU: WorkspaceMenu = { employeeExtra: [], employeeHidden: [...DEFAULT_EMPLOYEE_HIDDEN], hrOff: [] };

export const workspaceMenuInput = z.object({
  employeeExtra: z.array(menuHref).max(150),
  /** null puts SampCrew's default back (DEFAULT_EMPLOYEE_HIDDEN). */
  employeeHidden: z.array(menuHref).max(60).nullable(),
  hrOff: z.array(menuHref).max(200),
}).strict();
export type WorkspaceMenuInput = z.infer<typeof workspaceMenuInput>;

export interface WorkspaceMenuView extends WorkspaceMenu {
  /** The predefined Employee Workspace sections (who gets which pages: Workspaces > Features & permissions). */
  employeeSections: string[];
  /** Whether the Employee Workspace hidden tabs differ from SampCrew's default. */
  customised: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Stored menu fields as the API returns them (unknown or repeated tabs dropped, sorted). */
export function workspaceMenuOf(row: { employee_menu_extra?: unknown; employee_menu_hidden?: unknown; hr_menu_off?: unknown } | null | undefined): WorkspaceMenu {
  const clean = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((h): h is string => typeof h === 'string' && menuHref.safeParse(h).success))].sort();
  const stored = row?.employee_menu_hidden;
  const hidden = Array.isArray(stored) ? stored : DEFAULT_EMPLOYEE_HIDDEN;
  return { employeeExtra: clean(row?.employee_menu_extra), employeeHidden: clean(hidden), hrOff: clean(row?.hr_menu_off) };
}

/**
 * The menu tab a web page belongs to: the longest tab address that is the page or a folder above it ("/" only for
 * itself). Used to keep a page that is not in a person's menu closed when its address is typed in.
 */
export function menuTabForPath(tabs: readonly string[], path: string): string | null {
  const p = (path.split('?')[0] ?? '/').replace(/\/+$/, '') || '/';
  let best: string | null = null;
  for (const t of tabs) {
    if (!t) continue;
    const hit = t === '/' ? p === '/' : p === t || p.startsWith(`${t}/`);
    if (hit && (!best || t.length > best.length)) best = t;
  }
  return best;
}
