import { z } from 'zod';
import type { Scope } from './permissions';
import type { WorkspaceMenu } from './workspace-menu';

/**
 * Permission centre (2 December 2026, Kunal): the Super Workspace's one place to see, for each HR Workspace and for
 * the Employee Workspaces, exactly what they get, what they do not get yet, and what each switch does (which menu tab
 * appears and which screen it opens).
 *
 * The API answers with the access a person of that workspace would have (the same chain every request uses: plan,
 * Console, Super Workspace, HR Workspace, switches), and the Web Portal builds the menu that person sees from it with
 * the very functions that build real menus, so the preview can never drift from what people actually get.
 */

export const ACCESS_MAP_LEVELS = ['hr', 'employee'] as const;
export type AccessMapLevel = (typeof ACCESS_MAP_LEVELS)[number];

export const accessMapQuery = z.object({
  level: z.enum(ACCESS_MAP_LEVELS),
  /**
   * hr: the HR Workspace, or "central" for company-wide HR people. employee: the HR Workspace the employees belong to,
   * or "central" for the employees of no HR Workspace (default).
   */
  hrWorkspaceId: z.union([z.literal('central'), z.uuid()]).default('central'),
}).strict();
export type AccessMapQuery = z.infer<typeof accessMapQuery>;

export interface AccessMapFeature {
  key: string;
  name: string;
  /** The catalogue module group (Leave, Attendance ...). */
  group: string;
  /**
   * given: on for this workspace. not_given: the company has it, the Super Workspace did not give it here (pending).
   * not_in_plan: the plan or the Console does not give it to the company, so nobody below can have it.
   */
  state: 'given' | 'not_given' | 'not_in_plan';
}

export interface WorkspaceAccessMap {
  level: AccessMapLevel;
  hrWorkspaceId: string;
  name: string;
  /** Features (modules, pages and buttons) a person of this workspace gets, after every level above. */
  features: string[];
  /** Permissions a person of this workspace gets (their access level, less the Workspace Permissions switches). */
  permissions: Record<string, Scope>;
  /** Employee Workspace: the predefined sections (the company's basics). HR Workspace: empty. */
  sections: string[];
  menu: WorkspaceMenu;
  /** HR Workspace: Candidate CRM and Career Enquiry (website applications) are open to it (their own switches). */
  candidateCrm: boolean;
  careerEnquiry: boolean;
  /** Every module of the catalogue with its state here. */
  modules: AccessMapFeature[];
  switches: { on: number; total: number; updatedAt: string | null; updatedBy: string | null };
  /** The workspace's access version and the last change that reached it (Console, Super Workspace or HR Workspace). */
  sync: { version: number; lastChangeAt: string | null; lastDeliveredAt: string | null; waiting: number; failed: number };
}
