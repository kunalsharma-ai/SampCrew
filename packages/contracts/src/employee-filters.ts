import { z } from 'zod';
import { CENTRAL_GROUP } from './attendance-overview';
import { EMPLOYMENT_TYPE_LABEL } from './master-data';
import { EMPLOYEE_STATUSES, EMPLOYMENT_TYPES, EXIT_TYPES } from './schemas/people';

/**
 * Employees list filters (1 December 2026, Kunal).
 *
 * The Employees list has three dropdowns: staff status, department and workspace. Each option shows how many people it
 * matches, and those counts follow the other two dropdowns (choose "Sales" and the staff status counts are for Sales).
 *
 * Every option is a rule: a set of conditions on the employee record (status, employment type, how and when they left,
 * department, workspace access level, HR Workspace). A person matches an option when every condition the option sets is
 * true for them; an option that sets no condition matches everyone. Because every option is a rule, the Super Workspace
 * can rename, hide, reorder, delete and add options in all three dropdowns, and change what each option means, from
 * Settings > Employee list filters. It hands that page to HR Workspaces with the Workspace Permissions switch
 * EMPLOYEE_FILTERS_SWITCH (off until it does).
 *
 * The department dropdown lists every department of the company by itself (ids "dept:<department id>"), and the
 * workspace dropdown every HR Workspace ("hrw:<id>", "hrw:central" for the central group) when its "list every HR
 * Workspace" switch is on. Those options follow the company's departments and HR Workspaces: they can be renamed,
 * hidden and reordered, not deleted (they would come back).
 */

export const EMPLOYEE_FILTERS_SWITCH = 'admin.employee_filters';

export const EMPLOYEE_FILTER_DROPDOWNS = ['staff', 'department', 'workspace'] as const;
export type EmployeeFilterDropdown = (typeof EMPLOYEE_FILTER_DROPDOWNS)[number];
/** The address bar key of each dropdown on /employees (and the /employees API query). */
export const EMPLOYEE_FILTER_PARAM: Record<EmployeeFilterDropdown, 'staff' | 'dept' | 'level'> = { staff: 'staff', department: 'dept', workspace: 'level' };

/** Workspace access levels a person can have; "none" is a person without a SampCrew login. */
export const FILTER_LEVELS = ['super', 'hr', 'employee', 'none'] as const;
export type FilterLevel = (typeof FILTER_LEVELS)[number];
export const FILTER_LEVEL_LABEL: Record<FilterLevel, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace', none: 'No SampCrew login' };

/** Status words as the Employees list shows them. */
export const FILTER_STATUS_LABEL: Record<(typeof EMPLOYEE_STATUSES)[number], string> = {
  pre_boarding: 'Joining soon', probation: 'On probation', active: 'Confirmed', notice: 'Serving notice', exited: 'Left',
};
export const EXIT_TYPE_LABEL: Record<(typeof EXIT_TYPES)[number], string> = {
  resignation: 'Resigned', termination: 'Terminated', retirement: 'Retired', contract_end: 'Contract ended', other: 'Other',
};

const uuidOrCentral = z.union([z.uuid(), z.literal(CENTRAL_GROUP)]);
const uniqueList = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max).refine((a) => new Set(a).size === a.length, 'Listed twice').optional();

/** What an option means. Every condition set must hold; empty lists and missing conditions do not filter. */
export const employeeFilterRule = z.object({
  statuses: uniqueList(z.enum(EMPLOYEE_STATUSES), EMPLOYEE_STATUSES.length),
  employmentTypes: uniqueList(z.enum(EMPLOYMENT_TYPES), EMPLOYMENT_TYPES.length),
  /** How they left (resigned, terminated...). People who have not left never match. */
  exitTypes: uniqueList(z.enum(EXIT_TYPES), EXIT_TYPES.length),
  /** Left before they were confirmed: their last day fell on or before the end of their probation. */
  leftBeforeConfirmation: z.boolean().optional(),
  /** Left within this many days of joining. */
  leftWithinDays: z.number().int().min(1).max(3650).optional(),
  /** Left suddenly: no resignation on record, or fewer than this many days between resigning and the last day. */
  shortNoticeDays: z.number().int().min(1).max(365).optional(),
  departmentIds: uniqueList(z.uuid(), 200),
  /** People without a department. With departmentIds: those departments or no department. */
  noDepartment: z.boolean().optional(),
  levels: uniqueList(z.enum(FILTER_LEVELS), FILTER_LEVELS.length),
  /** The HR Workspaces people belong to ("central": the company's central group). */
  hrWorkspaceIds: uniqueList(uuidOrCentral, 200),
}).strict();
export type EmployeeFilterRule = z.infer<typeof employeeFilterRule>;

export const FILTER_OPTION_ID = /^(?:[a-z][a-z0-9_]{0,39}|dept:[0-9a-f-]{36}|hrw:(?:[0-9a-f-]{36}|central))$/;

export const employeeFilterOption = z.object({
  id: z.string().regex(FILTER_OPTION_ID, 'Use lower-case letters, digits and _'),
  label: z.string().trim().min(1).max(60),
  description: z.string().trim().max(160).optional(),
  hidden: z.boolean().default(false),
  rule: employeeFilterRule.default({}),
}).strict();
export type EmployeeFilterOption = z.infer<typeof employeeFilterOption>;

export const employeeFilterDropdown = z.object({
  /** The dropdown's name, shown above its options and on the button when "All" is chosen. */
  label: z.string().trim().min(1).max(40),
  /** The words of the first option, which matches everyone. */
  allLabel: z.string().trim().min(1).max(60),
  /** Off: the dropdown is not shown on the Employees list. */
  enabled: z.boolean().default(true),
  /** The option chosen when the list opens ("all": everyone). */
  defaultOptionId: z.string().regex(FILTER_OPTION_ID).or(z.literal('all')).default('all'),
  /** Department dropdown: list every department by itself. Workspace dropdown: list every HR Workspace. */
  autoOptions: z.boolean().default(true),
  options: z.array(employeeFilterOption).max(80),
}).strict().superRefine((d, ctx) => {
  const ids = d.options.map((o) => o.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Two options have the same id' });
  if (ids.includes('all')) ctx.addIssue({ code: 'custom', path: ['options'], message: '"all" is the first option of every dropdown' });
  if (d.defaultOptionId !== 'all' && !ids.includes(d.defaultOptionId)) ctx.addIssue({ code: 'custom', path: ['defaultOptionId'], message: 'Choose an option of this dropdown' });
  const def = d.options.find((o) => o.id === d.defaultOptionId);
  if (def?.hidden) ctx.addIssue({ code: 'custom', path: ['defaultOptionId'], message: 'The option the list opens with cannot be hidden' });
});
export type EmployeeFilterDropdownSettings = z.infer<typeof employeeFilterDropdown>;

export const employeeFiltersInput = z.object({
  staff: employeeFilterDropdown,
  department: employeeFilterDropdown,
  workspace: employeeFilterDropdown,
  /** The revision the editor started from; a newer save in between is refused (409). */
  rev: z.number().int().min(0).optional(),
}).strict();
export type EmployeeFiltersSettings = Omit<z.infer<typeof employeeFiltersInput>, 'rev'>;

export const employeeFiltersResetInput = z.object({ dropdown: z.enum(EMPLOYEE_FILTER_DROPDOWNS).optional() }).strict();

/** The options SampCrew starts with. Everything here can be changed by the Super Workspace. */
export const DEFAULT_EMPLOYEE_FILTERS: EmployeeFiltersSettings = {
  staff: {
    label: 'Staff status', allLabel: 'Everyone, including people who left', enabled: true, defaultOptionId: 'current', autoOptions: false,
    options: [
      { id: 'current', label: 'Current staff', description: 'Everyone who has not left', hidden: false, rule: { statuses: ['pre_boarding', 'probation', 'active', 'notice'] } },
      { id: 'probation', label: 'On probation', description: 'Not confirmed yet', hidden: false, rule: { statuses: ['probation'] } },
      { id: 'permanent', label: 'Permanent', description: 'Confirmed full-time and part-time staff', hidden: false, rule: { statuses: ['active'], employmentTypes: ['full_time', 'part_time'] } },
      { id: 'intern', label: 'Interns', description: 'Interns who have not left', hidden: false, rule: { statuses: ['pre_boarding', 'probation', 'active', 'notice'], employmentTypes: ['intern'] } },
      { id: 'contract', label: 'Contract and temporary', description: 'Contract and temporary staff who have not left', hidden: false, rule: { statuses: ['pre_boarding', 'probation', 'active', 'notice'], employmentTypes: ['contract', 'temporary'] } },
      { id: 'joining', label: 'Joining soon', description: 'Hired, first day still ahead', hidden: false, rule: { statuses: ['pre_boarding'] } },
      { id: 'notice', label: 'Serving notice', description: 'Leaving: last working day ahead', hidden: false, rule: { statuses: ['notice'] } },
      { id: 'left', label: 'Left the company', description: 'Everyone who has left', hidden: false, rule: { statuses: ['exited'] } },
      { id: 'left_probation', label: 'Left during probation', description: 'Left before they were confirmed', hidden: false, rule: { statuses: ['exited'], leftBeforeConfirmation: true } },
      { id: 'left_early', label: 'Left within 90 days', description: 'Left within 90 days of joining', hidden: false, rule: { statuses: ['exited'], leftWithinDays: 90 } },
      { id: 'left_sudden', label: 'Left without notice', description: 'No resignation on record, or less than 7 days of notice', hidden: false, rule: { statuses: ['exited'], shortNoticeDays: 7 } },
    ],
  },
  department: {
    label: 'Department', allLabel: 'All departments', enabled: true, defaultOptionId: 'all', autoOptions: true,
    options: [
      { id: 'no_department', label: 'No department', description: 'People not placed in a department yet', hidden: false, rule: { noDepartment: true } },
    ],
  },
  workspace: {
    label: 'Workspace', allLabel: 'All workspaces', enabled: true, defaultOptionId: 'all', autoOptions: true,
    options: [
      { id: 'super', label: 'Super Workspace', description: 'People with Super Workspace access', hidden: false, rule: { levels: ['super'] } },
      { id: 'hr', label: 'HR Workspace', description: 'People with HR Workspace access', hidden: false, rule: { levels: ['hr'] } },
      { id: 'employee', label: 'Employee Workspace', description: 'People with Employee Workspace access only', hidden: false, rule: { levels: ['employee'] } },
      { id: 'no_login', label: 'No SampCrew login', description: 'Records without a login', hidden: false, rule: { levels: ['none'] } },
    ],
  },
};

/** The fields of an employee record the rules read (the /employees list rows have them all). */
export interface FilterableEmployee {
  status: string;
  employmentType: string;
  exitType?: string | null;
  dateOfJoining?: string | null;
  probationEndDate?: string | null;
  confirmationDate?: string | null;
  resignationDate?: string | null;
  lastWorkingDay?: string | null;
  departmentId?: string | null;
  /** Highest workspace access level, null without a login. */
  accessLevel?: 'super' | 'hr' | 'employee' | null;
  hrWorkspaceId?: string | null;
}

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);

/** Whether a person matches an option's rule. */
export function matchesFilterRule(e: FilterableEmployee, r: EmployeeFilterRule): boolean {
  if (r.statuses?.length && !r.statuses.includes(e.status as never)) return false;
  if (r.employmentTypes?.length && !r.employmentTypes.includes(e.employmentType as never)) return false;
  const left = e.status === 'exited';
  if (r.exitTypes?.length && !(left && r.exitTypes.includes(e.exitType as never))) return false;
  if (r.leftBeforeConfirmation) {
    if (!left) return false;
    const last = e.lastWorkingDay ?? null;
    const confirmedFirst = e.confirmationDate && (!last || e.confirmationDate <= last);
    const withinProbation = !!e.probationEndDate && !!last && last <= e.probationEndDate;
    if (confirmedFirst || !withinProbation) return false;
  }
  if (r.leftWithinDays !== undefined) {
    if (!left || !e.lastWorkingDay || !e.dateOfJoining || days(e.dateOfJoining, e.lastWorkingDay) > r.leftWithinDays) return false;
  }
  if (r.shortNoticeDays !== undefined) {
    if (!left) return false;
    if (e.resignationDate && e.lastWorkingDay && days(e.resignationDate, e.lastWorkingDay) >= r.shortNoticeDays) return false;
  }
  if (r.departmentIds?.length || r.noDepartment) {
    const inList = !!e.departmentId && !!r.departmentIds?.includes(e.departmentId);
    const none = !!r.noDepartment && !e.departmentId;
    if (!inList && !none) return false;
  }
  if (r.levels?.length && !r.levels.includes((e.accessLevel ?? 'none') as FilterLevel)) return false;
  if (r.hrWorkspaceIds?.length && !r.hrWorkspaceIds.includes(e.hrWorkspaceId ?? CENTRAL_GROUP)) return false;
  return true;
}

/** An option as the Employees list and the editor show it. */
export interface EmployeeFilterOptionView extends EmployeeFilterOption {
  /** Follows a department or HR Workspace: can be renamed, hidden and moved, not deleted. */
  auto: boolean;
  /** The department or HR Workspace was archived (only listed in the editor). */
  archived?: boolean;
}
export interface EmployeeFilterDropdownView extends Omit<EmployeeFilterDropdownSettings, 'options'> {
  key: EmployeeFilterDropdown;
  param: 'staff' | 'dept' | 'level';
  options: EmployeeFilterOptionView[];
}
export interface EmployeeFiltersView {
  dropdowns: EmployeeFilterDropdownView[];
  canEdit: boolean;
  rev: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

/**
 * The options of a dropdown with the company's departments or HR Workspaces merged in: saved options keep their place
 * and words; departments or HR Workspaces not saved yet come after them, by name. Options that follow a department or
 * HR Workspace that no longer exists are dropped; archived ones are kept only when `withArchived` (the editor).
 */
export function effectiveOptions(
  key: EmployeeFilterDropdown,
  d: EmployeeFilterDropdownSettings,
  sources: { departments: { id: string; name: string; archived?: boolean }[]; hrWorkspaces: { id: string; name: string; archived?: boolean }[] },
  withArchived = false,
): EmployeeFilterOptionView[] {
  const prefix = key === 'department' ? 'dept:' : key === 'workspace' ? 'hrw:' : null;
  const auto = new Map<string, { label: string; rule: EmployeeFilterRule; archived: boolean }>();
  if (prefix && d.autoOptions) {
    if (key === 'department') for (const x of [...sources.departments].sort((a, b) => a.name.localeCompare(b.name))) auto.set(`dept:${x.id}`, { label: x.name, rule: { departmentIds: [x.id] }, archived: !!x.archived });
    if (key === 'workspace') {
      auto.set(`hrw:${CENTRAL_GROUP}`, { label: 'Central group', rule: { hrWorkspaceIds: [CENTRAL_GROUP] }, archived: false });
      for (const x of [...sources.hrWorkspaces].sort((a, b) => a.name.localeCompare(b.name))) auto.set(`hrw:${x.id}`, { label: x.name, rule: { hrWorkspaceIds: [x.id] }, archived: !!x.archived });
    }
  }
  const out: EmployeeFilterOptionView[] = [];
  const seen = new Set<string>();
  for (const o of d.options) {
    if (prefix && o.id.startsWith(prefix)) {
      const a = auto.get(o.id);
      if (!a || (a.archived && !withArchived)) continue;
      // The rule always follows the department or HR Workspace; the words and place are the company's.
      out.push({ ...o, rule: a.rule, auto: true, ...(a.archived ? { archived: true } : {}) });
    } else if (!o.id.startsWith('dept:') && !o.id.startsWith('hrw:')) out.push({ ...o, auto: false });
    seen.add(o.id);
  }
  for (const [id, a] of auto) {
    if (seen.has(id) || (a.archived && !withArchived)) continue;
    out.push({ id, label: a.label, hidden: false, rule: a.rule, auto: true, ...(a.archived ? { archived: true } : {}) });
  }
  return out;
}

/** The option a dropdown's address bar value picks: the value if it names a visible option, else the default. */
export function pickedOption(d: Pick<EmployeeFilterDropdownView, 'defaultOptionId' | 'options'>, value: string | undefined | null): string {
  if (value === 'all') return 'all';
  const visible = (id: string) => d.options.some((o) => o.id === id && !o.hidden);
  if (value && visible(value)) return value;
  return visible(d.defaultOptionId) ? d.defaultOptionId : 'all';
}

/** Counts per option of each dropdown: { staff: { all: 120, current: 98, ... }, department: {...}, workspace: {...} }. */
export type EmployeeFilterCounts = Record<EmployeeFilterDropdown, Record<string, number>>;

/**
 * Counts for every option, each dropdown counted with the other two dropdowns' choices applied (faceted), and the rows
 * that match all three choices.
 */
export function countFilterOptions<T extends FilterableEmployee>(
  rows: readonly T[],
  dropdowns: readonly Pick<EmployeeFilterDropdownView, 'key' | 'options'>[],
  picked: Partial<Record<EmployeeFilterDropdown, string>>,
): { counts: EmployeeFilterCounts; matching: T[] } {
  const ruleOf = (d: Pick<EmployeeFilterDropdownView, 'key' | 'options'>) => {
    const id = picked[d.key];
    return !id || id === 'all' ? null : (d.options.find((o) => o.id === id)?.rule ?? null);
  };
  const rules = new Map(dropdowns.map((d) => [d.key, ruleOf(d)]));
  const passes = (e: T, skip: EmployeeFilterDropdown | null) => dropdowns.every((d) => d.key === skip || !rules.get(d.key) || matchesFilterRule(e, rules.get(d.key)!));
  const counts = { staff: {}, department: {}, workspace: {} } as EmployeeFilterCounts;
  for (const d of dropdowns) {
    const base = rows.filter((e) => passes(e, d.key));
    counts[d.key].all = base.length;
    for (const o of d.options) counts[d.key][o.id] = base.filter((e) => matchesFilterRule(e, o.rule)).length;
  }
  return { counts, matching: rows.filter((e) => passes(e, null)) };
}

/** A short plain-words summary of a rule, for the editor ("Status: On probation · Type: Intern"). */
export function describeFilterRule(r: EmployeeFilterRule, names: { departments?: Map<string, string>; hrWorkspaces?: Map<string, string> } = {}): string {
  const parts: string[] = [];
  if (r.statuses?.length) parts.push(`Status: ${r.statuses.map((s) => FILTER_STATUS_LABEL[s]).join(', ')}`);
  if (r.employmentTypes?.length) parts.push(`Type: ${r.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABEL[t]).join(', ')}`);
  if (r.exitTypes?.length) parts.push(`Left as: ${r.exitTypes.map((t) => EXIT_TYPE_LABEL[t]).join(', ')}`);
  if (r.leftBeforeConfirmation) parts.push('Left before confirmation');
  if (r.leftWithinDays !== undefined) parts.push(`Left within ${r.leftWithinDays} days of joining`);
  if (r.shortNoticeDays !== undefined) parts.push(`Less than ${r.shortNoticeDays} days of notice`);
  if (r.departmentIds?.length || r.noDepartment) parts.push(`Department: ${[...(r.departmentIds ?? []).map((id) => names.departments?.get(id) ?? 'a removed department'), ...(r.noDepartment ? ['none'] : [])].join(', ')}`);
  if (r.levels?.length) parts.push(`Access: ${r.levels.map((l) => FILTER_LEVEL_LABEL[l]).join(', ')}`);
  if (r.hrWorkspaceIds?.length) parts.push(`Belongs to: ${r.hrWorkspaceIds.map((id) => (id === CENTRAL_GROUP ? 'Central group' : names.hrWorkspaces?.get(id) ?? 'a removed HR Workspace')).join(', ')}`);
  return parts.join(' · ') || 'Everyone';
}
