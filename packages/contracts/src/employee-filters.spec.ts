import { describe, expect, it } from 'vitest';
import { ADMIN_AREAS, ADMIN_SWITCHES } from './admin-centre';
import {
  countFilterOptions, DEFAULT_EMPLOYEE_FILTERS, describeFilterRule, EMPLOYEE_FILTERS_SWITCH, effectiveOptions, employeeFilterDropdown,
  employeeFiltersInput, type FilterableEmployee, matchesFilterRule, pickedOption,
} from './employee-filters';
import { workspacePermissionItems } from './workspace-permissions';

const D1 = '11111111-1111-4111-8111-111111111111';
const D2 = '22222222-2222-4222-8222-222222222222';
const W1 = '33333333-3333-4333-8333-333333333333';
const person = (p: Partial<FilterableEmployee>): FilterableEmployee => ({ status: 'active', employmentType: 'full_time', dateOfJoining: '2025-01-01', accessLevel: 'employee', ...p });

describe('Employees list filters', () => {
  const opt = (id: string) => DEFAULT_EMPLOYEE_FILTERS.staff.options.find((o) => o.id === id)!.rule;

  it('staff status defaults: probation, permanent, interns, contract and the ways people leave', () => {
    expect(matchesFilterRule(person({ status: 'probation' }), opt('probation'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'active' }), opt('permanent'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'active', employmentType: 'intern' }), opt('permanent'))).toBe(false);
    expect(matchesFilterRule(person({ status: 'probation', employmentType: 'intern' }), opt('intern'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'exited', employmentType: 'intern' }), opt('intern'))).toBe(false);
    expect(matchesFilterRule(person({ employmentType: 'temporary' }), opt('contract'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'exited' }), opt('current'))).toBe(false);
    expect(matchesFilterRule(person({ status: 'notice' }), opt('current'))).toBe(true);

    // Left during probation: last day on or before the probation end, never confirmed.
    const leftOnProbation = person({ status: 'exited', probationEndDate: '2025-07-01', lastWorkingDay: '2025-03-10', resignationDate: '2025-02-10' });
    expect(matchesFilterRule(leftOnProbation, opt('left_probation'))).toBe(true);
    expect(matchesFilterRule({ ...leftOnProbation, confirmationDate: '2025-03-01' }, opt('left_probation'))).toBe(false);
    expect(matchesFilterRule(person({ status: 'exited', probationEndDate: '2025-07-01', lastWorkingDay: '2025-09-10' }), opt('left_probation'))).toBe(false);
    // Left within 90 days of joining.
    expect(matchesFilterRule(leftOnProbation, opt('left_early'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'exited', lastWorkingDay: '2025-06-01' }), opt('left_early'))).toBe(false);
    // Left without notice: no resignation on record, or under 7 days.
    expect(matchesFilterRule(person({ status: 'exited', lastWorkingDay: '2025-06-01' }), opt('left_sudden'))).toBe(true);
    expect(matchesFilterRule(person({ status: 'exited', resignationDate: '2025-05-28', lastWorkingDay: '2025-06-01' }), opt('left_sudden'))).toBe(true);
    expect(matchesFilterRule(leftOnProbation, opt('left_sudden'))).toBe(false);
    expect(matchesFilterRule(person({ status: 'notice' }), opt('left_sudden'))).toBe(false);
  });

  it('department, workspace level and HR Workspace conditions', () => {
    expect(matchesFilterRule(person({ departmentId: D1 }), { departmentIds: [D1, D2] })).toBe(true);
    expect(matchesFilterRule(person({ departmentId: null }), { departmentIds: [D1] })).toBe(false);
    expect(matchesFilterRule(person({ departmentId: null }), { departmentIds: [D1], noDepartment: true })).toBe(true);
    expect(matchesFilterRule(person({ accessLevel: null }), { levels: ['none'] })).toBe(true);
    expect(matchesFilterRule(person({ accessLevel: 'hr' }), { levels: ['super', 'hr'] })).toBe(true);
    expect(matchesFilterRule(person({ hrWorkspaceId: null }), { hrWorkspaceIds: ['central'] })).toBe(true);
    // HR Workspaces are access, not groups (2 December 2026): an old "belongs to" condition filters nobody out.
    expect(matchesFilterRule(person({ hrWorkspaceId: W1 }), { hrWorkspaceIds: ['central'] })).toBe(true);
    expect(matchesFilterRule(person({ status: 'active' }), { exitTypes: ['termination'] })).toBe(false);
    expect(matchesFilterRule(person({ status: 'exited', exitType: 'termination' }), { exitTypes: ['termination'] })).toBe(true);
  });

  it('departments become options by themselves, saved words and order win', () => {
    const sources = { departments: [{ id: D2, name: 'Sales' }, { id: D1, name: 'Marketing' }], hrWorkspaces: [{ id: W1, name: 'Noida' }] };
    const dept = effectiveOptions('department', DEFAULT_EMPLOYEE_FILTERS.department, sources);
    expect(dept.map((o) => o.label)).toEqual(['No department', 'Marketing', 'Sales']);
    const renamed = effectiveOptions('department', { ...DEFAULT_EMPLOYEE_FILTERS.department, options: [{ id: `dept:${D2}`, label: 'Sales team', hidden: false, rule: { departmentIds: [D1] } }] }, sources);
    // Saved first with its words; its rule still follows the department; the rest after it.
    expect(renamed[0]).toMatchObject({ id: `dept:${D2}`, label: 'Sales team', rule: { departmentIds: [D2] }, auto: true });
    expect(renamed.map((o) => o.id)).toEqual([`dept:${D2}`, `dept:${D1}`]);
    // A department that no longer exists drops out.
    expect(effectiveOptions('department', { ...DEFAULT_EMPLOYEE_FILTERS.department, options: [{ id: `dept:${W1}`, label: 'Gone', hidden: false, rule: {} }] }, sources).some((o) => o.id === `dept:${W1}`)).toBe(false);
    // Archived ones only in the editor.
    const arch = { ...sources, departments: [...sources.departments, { id: W1, name: 'Old', archived: true }] };
    expect(effectiveOptions('department', DEFAULT_EMPLOYEE_FILTERS.department, arch).some((o) => o.id === `dept:${W1}`)).toBe(false);
    expect(effectiveOptions('department', DEFAULT_EMPLOYEE_FILTERS.department, arch, true).find((o) => o.id === `dept:${W1}`)?.archived).toBe(true);
    const ws = effectiveOptions('workspace', DEFAULT_EMPLOYEE_FILTERS.workspace, sources);
    expect(ws.map((o) => o.id)).toEqual(['super', 'hr', 'employee', 'no_login']);
    // An HR Workspace option saved before is dropped.
    expect(effectiveOptions('workspace', { ...DEFAULT_EMPLOYEE_FILTERS.workspace, options: [...DEFAULT_EMPLOYEE_FILTERS.workspace.options, { id: `hrw:${W1}`, label: 'Noida', hidden: false, rule: {} }] }, sources).some((o) => o.id === `hrw:${W1}`)).toBe(false);
    expect(effectiveOptions('workspace', { ...DEFAULT_EMPLOYEE_FILTERS.workspace, autoOptions: false }, sources)).toHaveLength(4);
  });

  it('counts each dropdown with the other two applied', () => {
    const rows = [
      person({ status: 'probation', departmentId: D1, accessLevel: 'employee' }),
      person({ status: 'active', departmentId: D1, accessLevel: 'hr' }),
      person({ status: 'active', departmentId: D2, accessLevel: 'super' }),
      person({ status: 'exited', departmentId: D2, accessLevel: null, lastWorkingDay: '2025-02-01' }),
    ];
    const sources = { departments: [{ id: D1, name: 'Marketing' }, { id: D2, name: 'Sales' }], hrWorkspaces: [] };
    const dropdowns = (['staff', 'department', 'workspace'] as const).map((key) => ({ key, options: effectiveOptions(key, DEFAULT_EMPLOYEE_FILTERS[key], sources) }));
    const { counts, matching } = countFilterOptions(rows, dropdowns, { staff: 'current', department: `dept:${D1}` });
    expect(matching).toHaveLength(2);
    expect(counts.staff).toMatchObject({ all: 2, current: 2, probation: 1, permanent: 1, left: 0 });
    expect(counts.department).toMatchObject({ all: 3, [`dept:${D1}`]: 2, [`dept:${D2}`]: 1, no_department: 0 });
    expect(counts.workspace).toMatchObject({ all: 2, hr: 1, employee: 1, super: 0 });
    expect(countFilterOptions(rows, dropdowns, { staff: 'all' }).counts.workspace).toMatchObject({ all: 4, no_login: 1 });
  });

  it('a chosen option must exist and be visible, else the default', () => {
    const d = { defaultOptionId: 'current', options: [{ id: 'current', label: 'x', hidden: false, rule: {}, auto: false }, { id: 'secret', label: 'y', hidden: true, rule: {}, auto: false }] };
    expect(pickedOption(d, 'secret')).toBe('current');
    expect(pickedOption(d, 'nope')).toBe('current');
    expect(pickedOption(d, 'all')).toBe('all');
  });

  it('settings validation', () => {
    expect(employeeFiltersInput.safeParse(DEFAULT_EMPLOYEE_FILTERS).success).toBe(true);
    const bad = (patch: object) => employeeFilterDropdown.safeParse({ ...DEFAULT_EMPLOYEE_FILTERS.staff, ...patch }).success;
    expect(bad({ defaultOptionId: 'missing' })).toBe(false);
    expect(bad({ options: [...DEFAULT_EMPLOYEE_FILTERS.staff.options, DEFAULT_EMPLOYEE_FILTERS.staff.options[0]] })).toBe(false);
    expect(bad({ options: [{ id: 'all', label: 'x', rule: {} }] })).toBe(false);
    expect(bad({ options: DEFAULT_EMPLOYEE_FILTERS.staff.options.map((o) => (o.id === 'current' ? { ...o, hidden: true } : o)) })).toBe(false);
    expect(bad({ options: [{ id: 'Bad Id', label: 'x', rule: {} }], defaultOptionId: 'all' })).toBe(false);
    expect(bad({ options: [{ id: 'x', label: 'x', rule: { statuses: ['nope'] } }], defaultOptionId: 'all' })).toBe(false);
  });

  it('plain-words rule summary', () => {
    expect(describeFilterRule(DEFAULT_EMPLOYEE_FILTERS.staff.options.find((o) => o.id === 'permanent')!.rule)).toBe('Status: Confirmed · Type: Full time, Part time');
    expect(describeFilterRule({ departmentIds: [D1], noDepartment: true }, { departments: new Map([[D1, 'Sales']]) })).toBe('Department: Sales, none');
    expect(describeFilterRule({})).toBe('Everyone');
  });

  it('the Super Workspace hands the editor to HR Workspaces with an Admin Control Centre switch, off at first', () => {
    expect(ADMIN_SWITCHES.employeeFilters).toBe(EMPLOYEE_FILTERS_SWITCH);
    expect(workspacePermissionItems('hr').find((i) => i.key === EMPLOYEE_FILTERS_SWITCH)?.default).toBe(false);
    expect(ADMIN_AREAS.find((a) => a.key === 'employee_filters')).toMatchObject({ hrSwitch: EMPLOYEE_FILTERS_SWITCH, href: '/settings/employee-filters' });
  });
});
