import { describe, expect, it } from 'vitest';
import { ADMIN_AREAS, ADMIN_SWITCHES, isSuperPersonalPage } from './admin-centre';
import { DASHBOARD_CARDS, dashboardDesignInput, designedCard, normaliseDashboardDesign } from './dashboard-design';
import { requestSettingsInput, defaultRequestCategories, raisingLevels } from './requests';
import { workspacePermissionItems } from './workspace-permissions';

describe('Admin Control Centre contracts', () => {
  it('every area hands over through a real HR Workspace Permissions switch, the new ones off by default', () => {
    const items = workspacePermissionItems('hr');
    for (const a of ADMIN_AREAS) {
      if (a.hrSwitches) {
        // Handed over part by part (Delete permissions): every part is a real switch, off by default.
        expect(a.hrSwitches.length, a.key).toBeGreaterThan(0);
        for (const sw of a.hrSwitches) expect(items.find((i) => i.key === sw.key)?.default, `${a.key}: ${sw.key}`).toBe(false);
        continue;
      }
      if (a.hrSwitch === null) { expect(a.superOnlyReason).toBeTruthy(); continue; }
      expect(items.some((i) => i.key === a.hrSwitch), `${a.key}: ${a.hrSwitch}`).toBe(true);
    }
    for (const k of Object.values(ADMIN_SWITCHES)) expect(items.find((i) => i.key === k)?.default).toBe(false);
    expect(new Set(ADMIN_AREAS.map((a) => a.key)).size).toBe(ADMIN_AREAS.length);
  });

  it('the Super Workspace keeps personal pages closed but approvals, request pages and admin pages open', () => {
    for (const p of ['/my-day', '/requests', '/requests/new', '/requests/new/wfh', '/leave', '/leave/apply', '/profile', '/payslips']) expect(isSuperPersonalPage(p), p).toBe(true);
    for (const p of ['/', '/attendance', '/requests/approvals', '/requests/0b9b1a1e-1111-4222-8333-444455556666', '/leave/manage', '/profile/updates', '/settings/requests', '/control-centre', '/expenses'])
      expect(isSuperPersonalPage(p), p).toBe(false);
  });

  it('nobody saves the Super Workspace as a level that raises requests', () => {
    expect(defaultRequestCategories().every((c) => !(c.levels as string[]).includes('super'))).toBe(true);
    expect(raisingLevels(['super', 'hr'])).toEqual(['hr']);
    expect(raisingLevels(undefined)).toEqual(['hr', 'employee']);
    const parsed = requestSettingsInput.parse({ categories: [{ key: 'wfh', label: 'WFH', enabled: true, workflow: 'all' }] });
    expect(parsed.categories[0]).toMatchObject({ deleted: false, levels: ['hr', 'employee'] });
  });

  it('dashboard design: known cards only, one left at least, lenient reading', () => {
    expect(dashboardDesignInput.safeParse({ level: 'hr', cards: { present: { hidden: true, color: '#00ff00' } } }).success).toBe(true);
    expect(dashboardDesignInput.safeParse({ level: 'hr', cards: { nope: { hidden: true } } }).success).toBe(false);
    expect(dashboardDesignInput.safeParse({ level: 'hr', cards: { present: { color: 'red' } } }).success).toBe(false);
    const all = Object.fromEntries(DASHBOARD_CARDS.employee.map((c) => [c.key, { hidden: true }]));
    expect(dashboardDesignInput.safeParse({ level: 'employee', cards: all }).success).toBe(false);
    const d = normaliseDashboardDesign({ hr: { present: { label: 'In' }, nope: { hidden: true } }, employee: { leave: { color: 'bad' } } });
    expect(d).toEqual({ hr: { present: { label: 'In' } }, employee: {} });
    expect(designedCard(d, 'hr', 'present')).toMatchObject({ hidden: false, label: 'In' });
    expect(designedCard(null, 'employee', 'leave').label).toBe('Leave');
  });
});
