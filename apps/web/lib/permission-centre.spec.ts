import { EMPLOYEE_SECTION_KEYS, EMPTY_WORKSPACE_MENU, type WorkspaceAccessMap } from '@crew/contracts';
import { describe, expect, it } from 'vitest';
import { explainTab, explorerOf, featureName, menuOf, notGivenOf, pagesOf, tabsOfModule, tabsOfSwitches } from './permission-centre';

const base = (over: Partial<WorkspaceAccessMap>): WorkspaceAccessMap => ({
  level: 'hr', hrWorkspaceId: '00000000-0000-4000-8000-000000000001', name: 'North Desk',
  features: ['core_hr', 'leave', 'leave.requests', 'leave.balances', 'attendance_basic', 'attendance_basic.mine'],
  permissions: { 'employees:read': 'tenant', 'leave:read': 'tenant', 'leave:approve': 'tenant', 'attendance:read': 'tenant', 'org:read': 'tenant' },
  sections: [], menu: EMPTY_WORKSPACE_MENU, candidateCrm: false, careerEnquiry: true,
  modules: [
    { key: 'leave', name: 'Leave', group: 'Leave', state: 'given' },
    { key: 'expenses', name: 'Expenses', group: 'Expenses', state: 'not_given' },
    { key: 'payroll', name: 'Payroll', group: 'Payroll', state: 'not_in_plan' },
  ],
  switches: { on: 10, total: 20, updatedAt: null, updatedBy: null },
  sync: { version: 1, lastChangeAt: null, lastDeliveredAt: null, waiting: 0, failed: 0 },
  ...over,
});

describe('permission centre', () => {
  it('builds the HR Workspace menu with the real menu functions: no personal pages, only what its access gives', () => {
    const hrefs = pagesOf(menuOf(base({}))).map((p) => p.item.href);
    expect(hrefs).toContain('/employees');
    // Personal pages live in My Day, never in the HR Workspace view.
    expect(hrefs).not.toContain('/leave/apply');
    expect(hrefs).not.toContain('/payslips');
    // Nothing the Super Workspace has to itself.
    expect(hrefs).not.toContain('/workspaces');
  });

  it('a module taken away leaves the menu', () => {
    const withLeave = pagesOf(menuOf(base({}))).map((p) => p.item.href);
    const without = pagesOf(menuOf(base({ features: ['core_hr', 'attendance_basic', 'attendance_basic.mine'] }))).map((p) => p.item.href);
    expect(withLeave.some((h) => h.startsWith('/leave'))).toBe(true);
    expect(without.some((h) => h.startsWith('/leave'))).toBe(false);
  });

  it('builds the Employee Workspace menu from its sections', () => {
    const emp = base({ level: 'employee', hrWorkspaceId: 'central', sections: [...EMPLOYEE_SECTION_KEYS], permissions: { 'leave:read': 'own', 'leave:request': 'own', 'employees:read': 'own', 'attendance:read': 'own', 'attendance:punch': 'own' } });
    const all = pagesOf(menuOf(emp)).map((p) => p.item.href);
    expect(all).not.toContain('/employees');
    const noLeave = pagesOf(menuOf({ ...emp, sections: EMPLOYEE_SECTION_KEYS.filter((k) => k !== 'leave'), features: emp.features.filter((f) => f !== 'leave.requests') })).map((p) => p.item.href);
    expect(all.filter((h) => !noLeave.includes(h)).length).toBeGreaterThan(0);
  });

  it('explains each tab: the screen it opens, what it is for and why it is there', () => {
    const groups = explorerOf(base({}));
    const tabs = groups.flatMap((g) => g.tabs);
    expect(tabs.length).toBeGreaterThan(0);
    for (const t of tabs) {
      expect(t.href.startsWith('/')).toBe(true);
      expect(t.what.length).toBeGreaterThan(5);
    }
    const balances = tabs.find((t) => t.href === '/leave/balances');
    expect(balances?.needs.some((n) => n.kind === 'switch' && n.label === 'Approve leave')).toBe(true);
    const page = pagesOf(menuOf(base({}))).find((p) => p.item.href.startsWith('/leave'));
    expect(page && explainTab('hr', page).needs.some((n) => n.kind === 'module' && n.label === featureName('leave'))).toBe(true);
  });

  it('says what giving a module that is not given would add, and never lists modules outside the plan', () => {
    const pending = notGivenOf(base({}));
    expect(pending.map((m) => m.key)).toEqual(['expenses']);
    expect(tabsOfModule('leave').length).toBeGreaterThan(0);
  });

  it('maps permission switches to the tabs they control', () => {
    const map = tabsOfSwitches('hr');
    expect(map['leave.approve']).toContain('Leave Management › Leave balances');
  });
});
