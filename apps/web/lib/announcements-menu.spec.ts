import { EMPLOYEE_SECTION_KEYS, EMPTY_WORKSPACE_MENU } from '@crew/contracts';
import { describe, expect, it } from 'vitest';
import { flatNav, visibleNav } from './nav';
import type { Me } from './types';

/**
 * Issue #190: the Announcements tab of an Employee Workspace follows the plan (the module and its page), the person's
 * sections and the announcements:read permission. The API decides the module and page for the person (an HR
 * Workspace's modules no longer take company news away: apps/api/test/announcements-reach.spec.ts); the menu shows
 * exactly what /me gives.
 */
const employee = (over: Partial<Me> = {}): Me => ({
  user: { id: 'u', email: 'simran@example.com', fullName: 'Simran Mandal', mfaEnabled: false },
  tenant: { id: 't', name: 'Acme', slug: 'acme', isDemo: false, status: 'active', timezone: 'Asia/Kolkata', currency: 'INR', locale: 'en-IN', setupCompletedAt: null, locationTracking: 'punch' },
  membership: { id: 'm', status: 'active', roles: [{ key: 'employee_workspace', name: 'Employee Workspace' }] },
  permissions: { 'announcements:read': 'own', 'documents:read': 'own', 'attendance:punch': 'own', 'employees:read': 'own' },
  features: ['core_hr', 'core_hr.tasks', 'announcements', 'announcements.read', 'documents', 'attendance_basic', 'attendance_basic.mine'],
  featureBlocks: {}, disabledPermissions: [], limits: {}, subscription: null,
  session: { mfa: false, locationPending: false, idleMinutes: null }, client: 'web', tenants: [],
  employee: { id: 'e', photoUpdatedAt: null, firstName: 'Simran', lastName: 'Mandal' },
  levels: { super: false, hrWorkspaces: [], companyHr: false, employee: true, ownHrWorkspace: { id: 'w', name: 'Field Ops' }, leadsTeam: false },
  candidateCrm: false, careerEnquiry: false, sections: [...EMPLOYEE_SECTION_KEYS], menu: EMPTY_WORKSPACE_MENU, labels: {}, deleteAreas: [],
  ...over,
} as unknown as Me);

const hrefs = (me: Me) => flatNav(visibleNav(me)).map((i) => i.href);
const workspaceGroup = (me: Me) => visibleNav(me).find((g) => g.label === 'Workspace')?.items.map((i) => i.href) ?? [];

describe('Announcements in the Employee Workspace menu (issue #190)', () => {
  it('shows when the plan has the module and its page and the permission is on, in the Super Workspace\'s place', () => {
    expect(hrefs(employee())).toContain('/announcements');
    // My tasks, Announcements, Documents, Notifications: the same order as the Super Workspace's menu.
    const w = workspaceGroup(employee());
    expect(w.indexOf('/announcements')).toBe(w.indexOf('/tasks') + 1);
    expect(w.indexOf('/documents')).toBe(w.indexOf('/announcements') + 1);
  });

  it('is hidden when the permission is switched off', () => {
    const { ['announcements:read']: _, ...rest } = employee().permissions;
    expect(hrefs(employee({ permissions: rest }))).not.toContain('/announcements');
  });

  it('is hidden when the plan lacks the module', () => {
    expect(hrefs(employee({ features: employee().features.filter((f) => !f.startsWith('announcements')) }))).not.toContain('/announcements');
  });

  it('is hidden when only its page is switched off (Feature management, Console or HR Workspace)', () => {
    expect(hrefs(employee({ features: employee().features.filter((f) => f !== 'announcements.read') }))).not.toContain('/announcements');
  });

  it('is hidden when the Announcements section is taken away from the person', () => {
    expect(hrefs(employee({ sections: EMPLOYEE_SECTION_KEYS.filter((k) => k !== 'announcements') }))).not.toContain('/announcements');
  });

  it('other switched modules follow the same rule (Learning, Helpdesk chat)', () => {
    const me = employee({
      features: [...employee().features, 'learning', 'learning.mine', 'helpdesk', 'helpdesk.communication'],
      permissions: { ...employee().permissions, 'learning:read': 'own', 'helpdesk:use': 'own' },
    });
    expect(hrefs(me)).toEqual(expect.arrayContaining(['/learning', '/communication']));
    const { ['learning:read']: _l, ['helpdesk:use']: _h, ...rest } = me.permissions;
    expect(hrefs(employee({ features: me.features, permissions: rest }))).not.toEqual(expect.arrayContaining(['/learning']));
    expect(hrefs(employee({ features: me.features, permissions: rest }))).not.toContain('/communication');
    expect(hrefs(employee({ permissions: me.permissions }))).not.toContain('/learning');
  });
});
