import { EMPLOYEE_SECTION_KEYS, EMPTY_WORKSPACE_MENU, FEATURE_PARTS, effectiveSections, partsOffFor, removedSectionsFor, type EmployeeHome } from '@crew/contracts';
import { describe, expect, it } from 'vitest';
import { closedTab, flatNav, openCalendar, openHome, pageOpen, quickActions, visibleNav, workflowActions } from './nav';
import type { Me, MyCalendar } from './types';

/**
 * 31 December 2026, Kunal: "if any page is disabled for permission then the employee should not see that option
 * completely". Page access (on the employee's record) leaves sections out for the person; the API then takes those
 * sections' pages out of their features. Nothing the web app shows may lead to such a page: not the menu, not Home's
 * cards and reminders, not the quick actions or search, and typing the address shows the "switched off" page.
 */
const MODULES = ['core_hr', 'attendance_basic', 'leave', 'announcements', 'email_signatures', 'helpdesk', 'payroll', 'expenses', 'performance', 'learning', 'asset_management', 'engagement'];

/** The person Kunal's screenshot describes: Attendance, Leave, Announcements, Email signature, Communication only. */
function employee(pages: string[]): Me {
  const sections = effectiveSections(EMPLOYEE_SECTION_KEYS, [], removedSectionsFor(pages));
  const off = new Set(partsOffFor(sections));
  const features = [...MODULES, ...FEATURE_PARTS.filter((p) => MODULES.includes(p.feature) && !off.has(p.key)).map((p) => p.key)];
  return {
    user: { id: 'u', email: 'neha@example.com', fullName: 'Neha D', mfaEnabled: false },
    tenant: { id: 't', name: 'Acme', slug: 'acme', isDemo: false, status: 'active', timezone: 'Asia/Kolkata', currency: 'INR', locale: 'en-IN', setupCompletedAt: null, locationTracking: 'punch' },
    membership: { id: 'm', status: 'active', roles: [{ key: 'employee_workspace', name: 'Employee Workspace' }] },
    permissions: {
      'announcements:read': 'own', 'attendance:read': 'own', 'attendance:punch': 'own', 'leave:read': 'own', 'leave:request': 'own', 'employees:read': 'own', 'helpdesk:use': 'own',
      'payslips:read': 'own', 'expenses:submit': 'own', 'performance:read': 'own', 'learning:read': 'own', 'assets:read': 'own', 'recognition:give': 'own', 'surveys:respond': 'own',
    },
    features, featureBlocks: Object.fromEntries([...off].map((k) => [k, 'hr_member_off'])), disabledPermissions: [], limits: {}, subscription: null,
    session: { mfa: false, locationPending: false, idleMinutes: null }, client: 'web', tenants: [],
    employee: { id: 'e', photoUpdatedAt: null, firstName: 'Neha', lastName: 'D' },
    levels: { super: false, hrWorkspaces: [], companyHr: false, employee: true, ownHrWorkspace: null, leadsTeam: false },
    candidateCrm: false, careerEnquiry: false, sections, menu: EMPTY_WORKSPACE_MENU, labels: {}, deleteAreas: [],
  } as unknown as Me;
}

const limited = employee(['attendance', 'leave', 'announcements', 'signature', 'communication']);
const everything = employee(['attendance', 'leave', 'announcements', 'signature', 'communication', 'payslips', 'expenses', 'appraisal', 'learning', 'assets', 'recognition']);
const OFF_PAGES = ['/payslips', '/salary/payslips', '/expenses', '/appraisal', '/goals', '/reviews', '/learning', '/assets/mine', '/recognition', '/surveys'];
const hrefs = (me: Me) => flatNav(visibleNav(me)).map((i) => i.href);

describe('Page access hides switched-off pages everywhere (31 December 2026)', () => {
  it('the menu shows none of the unticked pages, and keeps the ticked ones', () => {
    const menu = hrefs(limited);
    for (const h of OFF_PAGES) expect(menu, h).not.toContain(h);
    expect(menu).toEqual(expect.arrayContaining(['/attendance', '/leave', '/announcements', '/settings/signature', '/helpdesk', '/salary']));
  });

  it('My Payslips follows Payslips: off with it, back with it', () => {
    expect(hrefs(limited)).not.toContain('/salary/payslips');
    expect(hrefs(everything)).toContain('/salary/payslips');
    expect(hrefs(everything)).toContain('/salary');
  });

  it('typing the address of an unticked page shows the switched-off page, a ticked one opens', () => {
    for (const h of OFF_PAGES) expect(pageOpen(limited, h), h).toBe(false);
    // The page's own "Payslips is switched off" notice shows (FeatureGate), not the menu notice.
    expect(closedTab(limited, '/salary/payslips')).toBeNull();
    expect(limited.features).not.toContain('payroll.payslips');
    expect(pageOpen(everything, '/salary/payslips')).toBe(true);
    for (const h of ['/attendance', '/leave/apply', '/announcements', '/helpdesk', '/salary', '/requests/new', '/profile']) expect(pageOpen(limited, h), h).toBe(true);
  });

  it('quick actions and search shortcuts leave out unticked pages', () => {
    const keys = [...quickActions(limited), ...workflowActions(limited)].map((a) => a.key);
    expect(keys).not.toContain('expense');
    expect(keys).not.toContain('goal');
    expect(keys).toEqual(expect.arrayContaining(['leave', 'request', 'ask']));
    const all = quickActions(everything).map((a) => a.key);
    expect(all).toEqual(expect.arrayContaining(['expense', 'goal']));
  });

  it('Home drops the cards, reminders and links of unticked pages', () => {
    const home = {
      generatedAt: '', today: '2026-12-31', month: '2026-12', timeZone: 'Asia/Kolkata', exportEmployeeId: null,
      attendance: null, leave: { pending: [], upcoming: [] },
      learning: { assigned: 1, inProgress: 0, completed: 0, overdue: 0, completion: 0, items: [] },
      announcements: { unread: 0, items: [] },
      actions: [
        { key: 'learning-new', level: 'attention', count: 1, title: 'New learning: Fire drill', detail: null, href: '/learning', cta: 'Start learning' },
        { key: 'announcement-ack', level: 'attention', count: 1, title: 'Read and acknowledge', detail: null, href: '/announcements', cta: 'Read now' },
      ],
      activity: [{ at: '', kind: 'expense.submitted', title: 'Claimed an expense', href: '/expenses' }],
    } as unknown as EmployeeHome;
    const shown = openHome(limited, home)!;
    expect(shown.learning).toBeNull();
    expect(shown.leave).not.toBeNull();
    expect(shown.announcements).not.toBeNull();
    expect(shown.actions.map((a) => a.key)).toEqual(['announcement-ack']);
    expect(shown.activity[0]!.href).toBeNull();
    expect(openHome(everything, home)!.learning).not.toBeNull();
  });

  it('the Home calendar drops deadlines of unticked pages', () => {
    const cal: MyCalendar = { month: '2026-12', today: '2026-12-31', days: [{ date: '2026-12-31', dayType: 'working', holidayName: null, events: [{ kind: 'appraisal', title: 'Self-appraisal', href: '/appraisal/1' }, { kind: 'task', title: 'Upload ID', href: '/tasks' }] }] };
    expect(openCalendar(limited, cal)!.days[0]!.events.map((e) => e.kind)).toEqual(['task']);
  });

  it('an HR Workspace person keeps the pages their own work needs (Page access only shapes My Day, via features)', () => {
    const hr = { ...limited, levels: { ...limited.levels, companyHr: true }, features: everything.features } as Me;
    expect(pageOpen(hr, '/learning')).toBe(true);
  });
});
