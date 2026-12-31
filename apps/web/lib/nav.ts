import { EMPLOYEE_SECTIONS, EMPTY_WORKSPACE_MENU, SUPER_MENU_HIDDEN, menuTabForPath, partForWebPath, sectionForPath, type EmployeeHome, type EmployeeSection, type WorkspaceMenu } from '@crew/contracts';
import type { Me, MyCalendar } from './types';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Visible when the user holds this permission (any scope). */
  permission?: string;
  /** Visible when the user holds any one of these (any scope), for pages that serve several jobs. */
  anyPermission?: string[];
  /** Hidden when the permission covers only the person's own record (an organization view of one person is empty). */
  beyondOwn?: boolean;
  /** Visible when the plan includes this feature. */
  feature?: string;
  /** Hidden when the user holds this permission (for example Ask HR is hidden from the HR team, who answer it). */
  hiddenWith?: string;
  /** Only for the Super Workspace level. */
  superOnly?: boolean;
  /** Only for Super Workspace and HR Workspace (Employee Workspace sees only its own records here). */
  adminOnly?: boolean;
  /** Not in the Super Workspace's Organization menu: it has its own place under Workspaces (30 November 2026). */
  inWorkspaces?: boolean;
  /** Only when Candidate CRM is open to the person (Super Workspace, or an HR Workspace it is switched on for). */
  candidateCrm?: boolean;
  /** Only when Career Enquiry is open to the person (Super Workspace, or an HR Workspace it is switched on for). */
  careerEnquiry?: boolean;
  /** Shown to billing admins when the plan lacks the feature: the link opens Plan & billing to upgrade. */
  locked?: boolean;
  /** Extra words the Settings search matches. */
  keywords?: string;
  /**
   * Pages merged under one menu entry (28 November 2026: a shorter menu). The entry opens its first page the person
   * may see (or its own page when `ownPage`), and lists the pages under it when opened. Shown only when one is visible.
   */
  children?: NavItem[];
  /** The entry is a page itself (Settings: the hub), as well as the parent of its children. */
  ownPage?: boolean;
  /** A merged entry with one page left for the person shows as that page, under the entry's own name. */
  collapseSingle?: boolean;
  /** A collapsed entry's waiting count also covers its hidden pages (the largest of their counts, never added twice). */
  countHrefs?: string[];
  /** The person's own pages: for an Employee Workspace, and for an HR Workspace person's My Day (never its HR view). */
  employeeOnly?: boolean;
  /** The name an Employee Workspace sees (Dashboard is "My Day" for them). */
  employeeLabel?: string;
  /** Hidden from the Employee Workspace (30 November 2026: no recruitment, ATS, admin or integrations there). */
  notForEmployees?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** One Settings for everything (28 November 2026): the hub, and every settings page under it. */
const SETTINGS: NavItem = {
    href: '/settings', label: 'Settings', icon: 'settings', ownPage: true, keywords: 'all settings configuration', children: [
      // Workspace
      { href: '/settings/workspace', label: 'Workspace settings', icon: 'settings', permission: 'tenant:read' },
      { href: '/settings/workspace-permissions', label: 'Workspace Permissions', icon: 'shield-check', permission: 'hierarchy:read', adminOnly: true },
      { href: '/settings/sync-status', label: 'Sync status', icon: 'refresh-cw', permission: 'hierarchy:read', adminOnly: true, keywords: 'sync synchronisation propagation changes delivered failed retry audit workspaces' },
      { href: '/settings/delete-centre', label: 'Delete centre', icon: 'trash-2', adminOnly: true, keywords: 'delete remove bulk select all password erase clear employee fields purge' },
      { href: '/settings/recently-deleted', label: 'Recently deleted', icon: 'rotate-ccw', adminOnly: true, keywords: 'restore undo bin trash recycle deleted' },
      { href: '/settings/hr-admin', label: 'Super Workspace Admin', icon: 'layout-grid', permission: 'tenant:read' },
      { href: '/settings/roles', label: 'Access levels', icon: 'shield', permission: 'roles:read' },
      { href: '/settings/requests', label: 'Requests & approvals', icon: 'send', adminOnly: true, keywords: 'request categories workflow approvers cc' },
      { href: '/settings/approvals', label: 'Approval settings', icon: 'inbox', permission: 'org:manage' },
      { href: '/settings/billing', label: 'Plan & billing', icon: 'credit-card', permission: 'billing:read' },
      { href: '/settings/mobile-app', label: 'Mobile app', icon: 'smartphone', permission: 'mobileapp:manage', superOnly: true },
      { href: '/settings/mobile-users', label: 'Mobile app users', icon: 'users', permission: 'mobileapp:manage', superOnly: true, keywords: 'phone app users online using now active last login last seen sign in device android iphone version notifications push' },
      { href: '/settings/notifications/organisation', label: 'Notification policy', icon: 'bell', superOnly: true },
      // Mail setup (16 December 2026, Kunal) replaces Communication Settings: SMTP only, no personal mailboxes. The Super
      // Workspace sets up the SMTP connections and picks the connection of each mail category.
      { href: '/mail-setup', label: 'Mail setup', icon: 'mail-check', permission: 'comms:admin', superOnly: true, keywords: 'mail setup email smtp server sending outgoing notifications newsletters categories company connection default sender activity log delivery communication settings gmail outlook microsoft 365 zoho sendgrid ses' },
      { href: '/settings/email-templates', label: 'Email templates', icon: 'mail', permission: 'mail:configure', keywords: 'email template html design branding import company layout' },
      // Email Studio (23 December 2026, Kunal): every SampCrew email's template, branding, automation rules and delivery
      // reports. Super Workspace; the HR Workspace sees it when the Super Workspace hands it parts of Email Studio.
      { href: '/email-studio', label: 'Email Studio', icon: 'palette', feature: 'email_studio', adminOnly: true, keywords: 'email studio templates designs branding logo header footer signature automation rules triggers reminders sender delivery analytics logs open click bounce unsubscribe spf dkim dmarc' },
      { href: '/settings/support', label: 'Support access', icon: 'life-buoy', permission: 'tenant:read' },
      // People and organization
      { href: '/settings/master-data', label: 'Master data', icon: 'list-tree', permission: 'org:read', keywords: 'dropdown lists choices departments job titles locations skills education candidate sources values' },
      { href: '/settings/forms', label: 'Form management', icon: 'text-cursor-input', permission: 'fields:manage', keywords: 'forms fields custom fields extra fields add employee form employee profile leave request work email domain required hidden labels placeholder configuration' },
      { href: '/settings/employee-filters', label: 'Employees list filters', icon: 'sliders', permission: 'employees:read', adminOnly: true, keywords: 'employees list filters dropdown staff status probation permanent intern left exited department workspace level super hr employee counts' },
      { href: '/settings/compensation', label: 'Salary components', icon: 'wallet', permission: 'employees:create', keywords: 'salary compensation ctc basic hra special allowance internet kra components breakup pay day gross take home' },
      { href: '/settings/onboarding', label: 'Onboarding checklists', icon: 'list-checks', permission: 'employees:create', feature: 'onboarding' },
      { href: '/settings/onboarding-documents', label: 'Onboarding document library', icon: 'clipboard-list', permission: 'documents:read', feature: 'documents', adminOnly: true, keywords: 'onboarding documents library templates categories mandatory optional' },
      // Leave and attendance
      { href: '/settings/leave', label: 'Leave rules', icon: 'calendar-range', permission: 'leave:allocate', feature: 'leave' },
      { href: '/settings/attendance', label: 'Attendance settings', icon: 'timer', permission: 'attendance:configure', feature: 'attendance_basic' },
      { href: '/attendance/offices', label: 'Office locations', icon: 'map-pin', permission: 'attendance:configure', feature: 'attendance_basic' },
      { href: '/attendance/work-mode/settings', label: 'Office and home rules', icon: 'sliders', permission: 'attendance:configure', feature: 'attendance_basic' },
      { href: '/settings/attendance-access', label: 'Attendance permissions', icon: 'shield-check', permission: 'hierarchy:manage', feature: 'attendance_basic', superOnly: true },
      { href: '/settings/devices', label: 'Attendance devices', icon: 'fingerprint', permission: 'devices:manage', feature: 'attendance_advanced' },
      // Modules
      { href: '/settings/payroll', label: 'Payroll settings', icon: 'landmark', permission: 'payroll:configure', feature: 'payroll' },
      { href: '/settings/appraisals', label: 'Appraisal forms & cycles', icon: 'award', permission: 'performance:configure', feature: 'performance' },
      { href: '/settings/recruitment', label: 'Recruitment settings', icon: 'sliders', permission: 'recruitment:configure', feature: 'recruitment' },
      { href: '/settings/helpdesk', label: 'Helpdesk settings', icon: 'life-buoy', permission: 'helpdesk:configure', feature: 'helpdesk' },
      { href: '/settings/document-access', label: 'Document access', icon: 'lock-keyhole', permission: 'documents:manage', feature: 'documents', superOnly: true },
      { href: '/settings/ai', label: 'AI settings', icon: 'sparkles', permission: 'ai:configure', feature: 'ai_copilot' },
      { href: '/settings/ai/activity', label: 'AI activity', icon: 'bot', permission: 'audit:read', feature: 'ai_copilot' },
      // Security
      { href: '/settings/single-sign-on', label: 'Single sign-on', icon: 'lock-keyhole', permission: 'security:manage', feature: 'sso' },
      { href: '/settings/integrations', label: 'API & Integrations', icon: 'plug', permission: 'integrations:manage', keywords: 'integrations api connect slack teams whatsapp sms crm hubspot zoho salesforce payroll tally storage drive sharepoint webhook zapier sampconnect claude custom api catalogue' },
      { href: '/settings/password-resets', label: 'Password resets', icon: 'key', permission: 'users:read', superOnly: true },
      // Your account
      { href: '/settings/home', label: 'Home dashboard', icon: 'layout-grid', adminOnly: true, keywords: 'dashboard cards counts widgets home page setup' },
      { href: '/settings/notifications', label: 'Notification settings', icon: 'bell' },
      { href: '/email-studio/mine', label: 'My emails', icon: 'mail', feature: 'email_studio', keywords: 'my emails history delivered unsubscribe email preferences' },
      { href: '/settings/appearance', label: 'Appearance', icon: 'palette' },
      { href: '/settings/signature', label: 'Email signature', icon: 'mail', feature: 'email_signatures' },
      { href: '/settings/security', label: 'Security', icon: 'key' },
      { href: '/activity', label: 'Activity log', icon: 'history', keywords: 'login sign in ip location sessions access audit what I did' },
    ],
  };

/**
 * Navigation, grouped by HR module. Every item is shown only when the member holds its permission and the plan
 * includes its feature, so each role sees a navigation that matches what it can do.
 *
 * Shorter menu (28 November 2026): pages that do one job sit under one entry (Attendance dashboards, Leave
 * administration, Recruitment, Payroll ...), and every setting is under Settings, the one place to manage them, so
 * the HR and Super Workspace menus show a handful of entries per group instead of a hundred links.
 */
export const NAV: NavGroup[] = [
  {
    // The main menu (28 November 2026, Kunal's spec): Dashboard, Attendance, Requests, Leave Management,
    // My Approvals, Employees, Reports, Help requests and Settings. My Day is not in the menu: it is a mode
    // of the Super and HR Workspaces, switched in the header. Each entry shows only to the people whose level and
    // permissions allow it.
    label: 'Main',
    items: [
      { href: '/', label: 'Dashboard', icon: 'home', keywords: 'home my day', employeeLabel: 'My Day' },
      // The Super Workspace's first page (1 December 2026): every area it controls for its HR and Employee Workspaces.
      { href: '/control-centre', label: 'Admin Control Centre', icon: 'sliders', superOnly: true, keywords: 'admin control centre center super admin manage request types forms dashboard cards email templates salary holidays weekly off certificates permissions hand over' },
      // The Employee Workspace menu (30 November 2026, Kunal's spec): My Day, My Profile, Request, My Approvals, Leave
      // Management, Attendance, Team Status and Holidays. HR and Super Workspace keep their own profile behind the avatar.
      { href: '/profile', label: 'My Profile', icon: 'user', employeeOnly: true, permission: 'employees:read', keywords: 'my profile personal details' },
      // Everyone's company tree (1 December 2026): founders, directors, departments, managers and employees.
      { href: '/organization-hierarchy', label: 'Organization Hierarchy', icon: 'network', keywords: 'organization hierarchy org chart tree company structure ceo founder director department manager reporting who reports to role tags' },
      // HR Policies & Compliance (1 December 2026): every level reads and acknowledges the policies that apply to it; the
      // Super Workspace (and an HR Workspace it handed parts to) manages them and tracks compliance on the same page.
      { href: '/hr-policies', label: 'HR Policies', icon: 'shield-check', keywords: 'hr policies policy compliance acknowledge acknowledgment code of conduct posh rules handbook clauses declaration templates monetary non monetary statutory' },
      { href: '/requests', label: 'Requests', icon: 'send', keywords: 'wfh work from home early leave late arrival comp off attendance regularization create request my requests track status pending approved rejected apply leave' },
      // My Approvals is one menu entry and one page with every approval (1 December 2026, Kunal): requests and leave,
      // expenses, documents, profile updates, payroll and the rest, with no sub-entries. Its count is the larger of the
      // two waiting counts (requests are in the general approvals inbox too).
      { href: '/requests/approvals', label: 'My Approvals', icon: 'inbox', countHrefs: ['/requests/approvals', '/approvals'], keywords: 'approve reject request changes pending my approval approved rejected email approved request leave expenses documents profile updates payroll approvals' },
      {
        // Leave Management is one page for the person's own leave; applying goes through Requests.
        href: '', label: 'Leave Management', icon: 'calendar', collapseSingle: true, children: [
          { href: '/leave', label: 'My leave', icon: 'calendar', permission: 'leave:request', feature: 'leave', keywords: 'leave balances history apply' },
          // Any of the leave jobs opens it: an HR Workspace the Super Workspace allowed to create leave types, assign
          // or assign quantities finds Leave management even without the calendars and reports switch.
          { href: '/leave/manage', label: 'Leave administration', icon: 'sliders', anyPermission: ['leave:allocate', 'leave:assign', 'leavetypes:create'], feature: 'leave' },
          { href: '/leave/balances', label: 'Leave balances', icon: 'calendar-range', permission: 'leave:approve', feature: 'leave' },
        ],
      },
      { href: '/attendance', label: 'Attendance', icon: 'clock', permission: 'attendance:punch', feature: 'attendance_basic' },
      { href: '/team-status', label: 'Team Status', icon: 'users-round', feature: 'attendance_basic', keywords: 'who is in checked in break wfh on leave absent department live' },
      // Holiday calendar (1 December 2026): every level sees the year; who may mark days is decided on the page.
      { href: '/holidays', label: 'Holiday calendar', icon: 'calendar-heart', keywords: 'holidays holiday calendar festivals events weekends weekly off' },
      { href: '/employees', label: 'Employees', icon: 'contact', permission: 'employees:read', beyondOwn: true },
      {
        href: '', label: 'Reports', icon: 'chart', children: [
          { href: '/insights', label: 'HR analytics', icon: 'chart', permission: 'employees:read', beyondOwn: true },
          { href: '/insights/universe', label: 'Workforce Universe', icon: 'orbit', permission: 'employees:read', beyondOwn: true, feature: 'workforce_universe' },
          { href: '/insights/attrition', label: 'Attrition risk', icon: 'trending-down', permission: 'insights:attrition', feature: 'workforce_analytics' },
        ],
      },
      // Help requests (Ask HR cases; HR answers them in the queue). SampCrew Chat and HR emails were removed on
      // 23 December 2026: all communication is in SampConnect, the launcher at the bottom right of every page.
      { href: '/helpdesk', label: 'Help requests', icon: 'life-buoy', permission: 'helpdesk:use', feature: 'helpdesk', keywords: 'help requests ask hr question case ticket helpdesk' },
      SETTINGS,
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/tasks', label: 'My tasks', icon: 'list-checks' },
      { href: '/announcements', label: 'Announcements', icon: 'megaphone', permission: 'announcements:read', feature: 'announcements' },
      { href: '/documents', label: 'Documents', icon: 'file-stack', permission: 'documents:read', feature: 'documents' },
      { href: '/notifications', label: 'Notifications', icon: 'bell' },
      { href: '/integrations', label: 'Shared integrations', icon: 'plug', hiddenWith: 'integrations:manage', notForEmployees: true, keywords: 'integrations shared send message chat api' },
      // Help & Support: guides, FAQs and tutorials for what this person can use, and Raise a Query (every level).
      { href: '/help', label: 'Help & Support', icon: 'life-buoy' },
    ],
  },
  {
    label: 'My work',
    items: [
      // My Salary and My Payslips (1 December 2026): everyone's own salary, at every level.
      { href: '/salary', label: 'My Salary', icon: 'wallet', feature: 'payroll', keywords: 'salary pay net gross deductions pf esi' },
      { href: '/salary/payslips', label: 'My Payslips', icon: 'file-text', feature: 'payroll', keywords: 'payslip salary slip pdf' },
      { href: '/payslips', label: 'Payslips', icon: 'file-text', permission: 'payslips:read', feature: 'payroll' },
      { href: '/expenses', label: 'Expenses', icon: 'receipt', permission: 'expenses:submit', feature: 'expenses' },
      { href: '/appraisal', label: 'Appraisal', icon: 'award', permission: 'performance:read', feature: 'performance' },
      { href: '/goals', label: 'Goals', icon: 'target', permission: 'performance:read', feature: 'performance' },
      { href: '/learning', label: 'My learning', icon: 'graduation-cap', permission: 'learning:read', feature: 'learning' },
      { href: '/assets/mine', label: 'My assets', icon: 'laptop', permission: 'assets:view', feature: 'asset_management' },
      { href: '/onboarding-documents/mine', label: 'My onboarding documents', icon: 'clipboard-list', permission: 'documents:read', feature: 'documents', keywords: 'joining documents upload aadhaar pan certificates' },
    ],
  },
  {
    label: 'Employee management',
    items: [
      { href: '/people', label: 'Logins & access', icon: 'users', permission: 'users:read', beyondOwn: true },
      {
        href: '', label: 'Organization', icon: 'network', children: [
          { href: '/organization', label: 'Structure', icon: 'building', permission: 'org:read' },
          { href: '/hr-workspaces', label: 'HR Workspaces', icon: 'network', permission: 'hierarchy:read', inWorkspaces: true },
          { href: '/employee-features', label: 'Employee features', icon: 'toggle-right', permission: 'modules:assign', inWorkspaces: true },
        ],
      },
      {
        href: '', label: 'Joining & records', icon: 'user-check', children: [
          { href: '/profile/updates', label: 'Profile updates', icon: 'user-check', permission: 'profiles:review' },
          { href: '/onboarding-documents', label: 'Onboarding documents', icon: 'clipboard-list', permission: 'documents:read', feature: 'documents', adminOnly: true, keywords: 'joining documents progress approve reject new joiner' },
          { href: '/verification', label: 'Background verification', icon: 'shield-check', permission: 'bgv:view', feature: 'background_verification' },
          { href: '/imports', label: 'Data import', icon: 'upload', permission: 'imports:run', feature: 'data_import' },
        ],
      },
      { href: '/assets', label: 'Assets', icon: 'laptop', permission: 'assets:view', beyondOwn: true, feature: 'asset_management' },
    ],
  },
  {
    label: 'Attendance & time',
    items: [
      {
        href: '', label: 'Attendance dashboards', icon: 'calendar-range', children: [
          { href: '/attendance/work-mode', label: 'Workforce attendance', icon: 'building', permission: 'attendance:read', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/work-mode/register', label: 'Office and home register', icon: 'clipboard-list', permission: 'attendance:read', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/employees', label: 'Employee Workspace attendance', icon: 'users-round', permission: 'attendance:read', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/hr-workspaces', label: 'HR Workspace attendance', icon: 'network', permission: 'attendance:read', feature: 'attendance_basic', superOnly: true },
          { href: '/attendance/register', label: 'All employees attendance', icon: 'calendar-range', permission: 'attendance:approve', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/team', label: 'Team attendance', icon: 'users-round', permission: 'attendance:approve', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/schedule', label: 'Work schedule & holidays', icon: 'calendar', permission: 'shifts:manage', feature: 'attendance_basic', adminOnly: true },
          { href: '/attendance/late', label: 'Late coming & penalties', icon: 'alarm-clock', permission: 'attendance:approve', feature: 'attendance_basic', adminOnly: true },
          // Issue #172: Weekly off next to the other attendance pages (it lives on the Holiday calendar's Weekly off tab).
          { href: '/attendance/weekly-off', label: 'Weekly off', icon: 'calendar', permission: 'attendance:read', feature: 'attendance_basic', adminOnly: true },
        ],
      },
      { href: '/shifts', label: 'Shifts', icon: 'calendar-clock', permission: 'shifts:read', feature: 'shift_scheduling' },
    ],
  },
  {
    label: 'Recruitment & ATS',
    items: [
      {
        href: '', label: 'Recruitment', icon: 'briefcase', children: [
          { href: '/recruitment', label: 'Jobs', icon: 'briefcase', permission: 'requisitions:read', feature: 'recruitment' },
          { href: '/recruitment/candidates', label: 'Candidates', icon: 'user-search', permission: 'candidates:read', feature: 'recruitment' },
          { href: '/recruitment/crm', label: 'Candidate CRM', icon: 'contact', feature: 'recruitment', candidateCrm: true },
          // Interview panels: only for people who work in recruitment, not in every employee's menu (scorecards still open from notifications).
          { href: '/recruitment/interviews', label: 'My interviews', icon: 'message-square', permission: 'requisitions:read', feature: 'recruitment' },
        ],
      },
      {
        href: '', label: 'Staffing', icon: 'handshake', children: [
          { href: '/staffing/bids', label: 'Staffing bids', icon: 'handshake', permission: 'bids:read', feature: 'staffing_bids' },
          { href: '/staffing/clients', label: 'Clients', icon: 'building-office', permission: 'bids:read', feature: 'staffing_bids' },
          { href: '/staffing/templates', label: 'Proposal templates', icon: 'file-stack', permission: 'bids:manage', feature: 'staffing_bids' },
          { href: '/staffing/rate-cards', label: 'Rate cards', icon: 'tags', permission: 'bids:read', feature: 'staffing_bids' },
        ],
      },
    ],
  },
  {
    // Applications, CVs and enquiries from the company website (Settings > Career Integration connects it).
    label: 'Career Enquiry',
    items: [
      // One inbox for every application from the website, for Super Workspace and HR Workspace (1 December 2026).
      { href: '/website-enquiries', label: 'Website Enquiries', icon: 'inbox', feature: 'recruitment', careerEnquiry: true, keywords: 'website enquiries inquiries job applications cv resume applicants careers inbox add to crm' },
      { href: '/career-enquiry', label: 'Career dashboard', icon: 'briefcase-business', feature: 'recruitment', careerEnquiry: true, keywords: 'careers website applications cv enquiry' },
      { href: '/career-enquiry/applications', label: 'Applications', icon: 'clipboard-list', feature: 'recruitment', careerEnquiry: true, keywords: 'careers website cv resume applicants pipeline board' },
      { href: '/career-enquiry/interviews', label: 'Career interviews', icon: 'calendar-clock', feature: 'recruitment', careerEnquiry: true },
      { href: '/settings/career-integration', label: 'Career Integration', icon: 'globe', feature: 'recruitment', careerEnquiry: true, superOnly: true, keywords: 'website careers api key webhook frequent research super admin connect sync field mapping stages' },
    ],
  },
  {
    label: 'Payroll',
    items: [
      {
        href: '', label: 'Payroll', icon: 'wallet', children: [
          { href: '/payroll', label: 'Payroll runs', icon: 'wallet', permission: 'payroll:read', feature: 'payroll' },
          { href: '/payroll/salaries', label: 'Salaries', icon: 'banknote', permission: 'payroll:read', feature: 'payroll' },
          // Salary Management (1 December 2026): Super Workspace, and HR Workspace within its Salary Management switches.
          { href: '/salary/manage', label: 'Salary Management', icon: 'banknote', feature: 'payroll', adminOnly: true, keywords: 'salary payroll monthly cycle payslip email pf esi pt policy reports' },
        ],
      },
    ],
  },
  {
    label: 'Performance & learning',
    items: [
      { href: '/reviews', label: 'Reviews', icon: 'messages-square', permission: 'performance:read', feature: 'performance' },
      {
        href: '', label: 'Learning administration', icon: 'book-open', children: [
          { href: '/learning/manage', label: 'Learning management', icon: 'book-open', permission: 'learning:manage', feature: 'learning' },
          { href: '/learning/catalogue', label: 'Learning paths', icon: 'list-checks', permission: 'learning:configure', feature: 'learning' },
        ],
      },
    ],
  },
  {
    label: 'Engagement & relations',
    items: [
      { href: '/recognition', label: 'Recognition', icon: 'heart', permission: 'recognition:give', feature: 'engagement' },
      {
        href: '', label: 'Engagement surveys', icon: 'clipboard-list', children: [
          { href: '/surveys', label: 'Surveys', icon: 'clipboard-list', permission: 'surveys:respond', feature: 'engagement' },
          { href: '/surveys/manage', label: 'Survey results', icon: 'chart', permission: 'engagement:manage', feature: 'engagement' },
        ],
      },
      { href: '/announcements/manage', label: 'Manage announcements', icon: 'megaphone', permission: 'announcements:manage', feature: 'announcements', keywords: 'news create new announcement publish notice broadcast' },
    ],
  },
  {
    label: 'AI & automation',
    items: [
      {
        href: '', label: 'Automation', icon: 'workflow', children: [
          { href: '/automation', label: 'Automation Studio', icon: 'workflow', permission: 'automation:manage', feature: 'automation' },
          { href: '/automation/runs', label: 'Workflow runs', icon: 'activity', permission: 'automation:manage', feature: 'automation' },
        ],
      },
    ],
  },
  {
    label: 'Compliance',
    items: [
      { href: '/privacy', label: 'Privacy requests', icon: 'user-x', permission: 'privacy:manage' },
      { href: '/settings/audit', label: 'Audit trail', icon: 'scroll', permission: 'audit:read' },
    ],
  },
];

/** Every page in a menu, the entries merged under one entry included (an entry that is only a parent is left out). */
export function flatNav(nav: NavGroup[]): NavItem[] {
  return nav.flatMap((g) => g.items.flatMap((i) => (i.children ? [...(i.ownPage ? [i] : []), ...i.children] : [i])));
}

/** `download` marks a file download: shown as a plain link so the browser never prefetches (and builds) the file. */
export interface QuickAction { key: string; label: string; href: string; icon: string; keywords?: string; download?: boolean }

/** "Create" menu and command palette actions; each opens the real form for that record. */
export function quickActions(me: Me): QuickAction[] {
  const has = (p: string, f?: string) => Boolean(me.permissions[p]) && (!f || me.features.includes(f));
  const out: QuickAction[] = [];
  if (has('employees:create')) out.push({ key: 'employee', label: 'Create employee', href: '/employees?create=employee', icon: 'user-plus', keywords: 'add hire new joiner' });
  // Issue #134: HR (and the Super Workspace) start a bulk import straight from the dashboard.
  if (has('employees:create') && has('imports:run', 'data_import')) out.push({ key: 'import-employees', label: 'Import employees in bulk', href: '/employees?import=1', icon: 'upload', keywords: 'bulk upload excel csv import many employees template' });
  if (has('users:invite')) out.push({ key: 'invite', label: 'Invite a colleague', href: '/people?create=invite', icon: 'users', keywords: 'login access' });
  // Issues #177 / #184: jobs are not created from the app, so there is no "Create job requisition" action.
  if (has('bids:manage', 'staffing_bids')) out.push({ key: 'bid', label: 'Create staffing bid', href: '/staffing/bids/new?mode=quick', icon: 'handshake', keywords: 'proposal quote client staffing rate margin' });
  // The Super Workspace manages requests and leave; it does not raise them (1 December 2026).
  const raises = !me.levels?.super || Boolean(me.levels?.companyHr || me.levels?.hrWorkspaces?.length);
  if (raises && has('leave:request', 'leave')) out.push({ key: 'leave', label: 'Apply for leave', href: '/leave/apply', icon: 'calendar', keywords: 'leave holiday vacation apply time off' });
  if (raises) out.push({ key: 'request', label: 'Create a request', href: '/requests/new', icon: 'send', keywords: 'wfh work from home late early comp off regularization request' });
  if (has('performance:read', 'performance')) out.push({ key: 'goal', label: 'Set a goal', href: '/goals?create=goal', icon: 'target', keywords: 'okr objective' });
  if (has('expenses:submit', 'expenses')) out.push({ key: 'expense', label: 'Claim an expense', href: '/expenses', icon: 'receipt', keywords: 'reimbursement receipt' });
  if (has('helpdesk:use', 'helpdesk') && !me.permissions['helpdesk:manage']) out.push({ key: 'ask', label: 'Ask HR a question', href: '/helpdesk', icon: 'life-buoy', keywords: 'helpdesk case ticket' });
  return out.filter((a) => pageOpen(me, a.href));
}

/** Palette-only shortcuts to common workflows. */
export function workflowActions(me: Me): QuickAction[] {
  const has = (p: string, f?: string) => Boolean(me.permissions[p]) && (!f || me.features.includes(f));
  const out: QuickAction[] = [{ key: 'approve', label: 'Approve requests', href: '/requests/approvals', icon: 'inbox', keywords: 'approve leave approvals inbox' }];
  if (has('candidates:read', 'recruitment')) out.push({ key: 'find-candidate', label: 'Find candidate', href: '/recruitment/candidates', icon: 'user-search', keywords: 'search applicant' });
  if (has('payroll:read', 'payroll')) out.push({ key: 'payroll', label: 'Open payroll', href: '/payroll', icon: 'wallet', keywords: 'pay run salary' });
  if (has('attendance:approve', 'attendance_basic') && isAdminLevel(me)) out.push({ key: 'exceptions', label: 'Review attendance exceptions', href: '/attendance/team?status=missing_punch', icon: 'users-round', keywords: 'missing punch late absent' });
  if (has('insights:attrition', 'workforce_analytics')) out.push({ key: 'report', label: 'Open attrition report', href: '/insights/attrition', icon: 'trending-down', keywords: 'hr report analytics' });
  out.push({ key: 'theme', label: 'Open Theme Studio', href: '/settings/appearance', icon: 'palette', keywords: 'appearance theme dark light colour density' });
  return out.filter((a) => pageOpen(me, a.href));
}

/**
 * The member's own pages, shown in the avatar menu for everyone. Regular employees reach their own record and sign-in
 * settings here, since Employees and Logins & access are hidden from them when they can only see themselves.
 */
export function accountLinks(me: Pick<Me, 'employee'> & { permissions?: Record<string, string> }): { key: string; label: string; href: string }[] {
  return [
    // "View own profile" switched off in Workspace Permissions takes the link away too (issue #173).
    ...(me.employee && (!me.permissions || me.permissions['employees:read']) ? [{ key: 'profile', label: 'My profile', href: '/profile' }] : []),
    { key: 'settings', label: 'Settings', href: '/settings' },
    { key: 'activity', label: 'Activity log', href: '/activity' },
    { key: 'security', label: 'Password & sign-in', href: '/settings/security' },
    { key: 'appearance', label: 'Appearance', href: '/settings/appearance' },
  ];
}


/**
 * My Day belongs to the HR Workspace only (30 November 2026, Kunal's spec): an HR Workspace person who also has an
 * employee record switches between My Day (their own Employee Workspace) and the HR Workspace in the header. The Super
 * Workspace switches between its Organization and its Workspaces instead; an Employee Workspace's whole app is theirs.
 */
export const canSwitchWorkView = (me: Me) => hasHrLevel(me) && Boolean(me.employee);

/** Which workspace a person with both levels is in (Super or HR); remembered in this cookie. */
export const WORKSPACE_CONTEXT_COOKIE = 'crew_workspace';
export type WorkspaceContext = 'super' | 'hr';
const hasHrLevel = (me: Me) => Boolean(me.levels?.companyHr || me.levels?.hrWorkspaces?.length);

/** The workspace the person is working in: the one the cookie names when they hold it, else their highest. */
export function workspaceContextOf(me: Me, cookie: string | undefined): WorkspaceContext | null {
  const sup = Boolean(me.levels?.super);
  const hr = hasHrLevel(me);
  if (!sup && !hr) return null;
  if (cookie === 'hr' && hr) return 'hr';
  if (cookie === 'super' && sup) return 'super';
  return sup ? 'super' : 'hr';
}

/** One option of the header switcher. */
export interface WorkspaceMode { key: 'super' | 'super-workspaces' | 'hr' | 'hr-myday'; context: WorkspaceContext; myDay: boolean; label: string; short: string; href: string }

/** Where the Super Workspace's Workspaces live: the switcher shows Workspaces while one of these pages is open. */
export const WORKSPACES_HREF = '/workspaces';
export const inWorkspaces = (pathname: string) => pathname === WORKSPACES_HREF || pathname.startsWith(`${WORKSPACES_HREF}/`);

/**
 * The header switcher's options (30 November 2026): Organization | Workspaces for the Super Workspace, My Day | HR
 * Workspace for an HR Workspace person with an employee record. Switching never changes the person's access level or
 * permissions: it changes the view and the menu.
 */
export function workspaceModes(me: Me): WorkspaceMode[] {
  const out: WorkspaceMode[] = [];
  if (me.levels?.super) {
    out.push({ key: 'super', context: 'super', myDay: false, label: 'Organization', short: 'Organization', href: '/?view=organization' });
    if (me.permissions['hierarchy:read']) out.push({ key: 'super-workspaces', context: 'super', myDay: false, label: 'Workspaces', short: 'Workspaces', href: WORKSPACES_HREF });
  }
  if (hasHrLevel(me)) {
    if (canSwitchWorkView(me)) out.push({ key: 'hr-myday', context: 'hr', myDay: true, label: 'My Day', short: 'My Day', href: '/my-day' });
    out.push({ key: 'hr', context: 'hr', myDay: false, label: 'HR Workspace', short: 'HR', href: '/?view=workforce' });
  }
  return out;
}

/** The person's Employee Workspace sections (from /me), or every section when the API did not say. */
const sectionsOf = (me: Pick<Me, 'sections'>) => new Set(me.sections ?? EMPLOYEE_SECTIONS.map((s) => s.key));

/** Whether a page belongs to one of the person's own sections (My Day keeps only these). */
export function inOwnSections(me: Pick<Me, 'sections'>, href: string): boolean {
  const sec: EmployeeSection | undefined = sectionForPath(href);
  return Boolean(sec && (sec.basic || sectionsOf(me).has(sec.key)));
}

/** The pages of My Day when every section is given. */
export const MY_DAY_HREFS: ReadonlySet<string> = new Set((EMPLOYEE_SECTIONS as readonly EmployeeSection[]).flatMap((s) => [...s.hrefs]));

/**
 * The menu for My Day (30 November 2026): exactly the person's Employee Workspace sections, the same ones an Employee
 * Workspace gets (the predefined set, plus what the Super Workspace added, minus what it removed), in the same groups.
 */
export function myDayNav(nav: NavGroup[], me: Pick<Me, 'sections' | 'menu'>): NavGroup[] {
  const mine = employeeTab(me);
  return nav.map((g) => ({
    ...g,
    items: g.items.flatMap((i): NavItem[] => {
      // Dashboard opens the person's own day (/my-day) while they are in My Day.
      if (i.href === '/') return [{ ...i, href: '/my-day' }];
      if (!i.children) return mine(i.href) ? [i] : [];
      const kids = i.children.filter((c) => mine(c.href));
      // An HR parent (Recruitment, Learning administration) never shows in My Day: its personal pages stand alone.
      if (!(i.ownPage ? mine(i.href) : kids.length && i.children.every((c) => mine(c.href)))) return kids;
      return [{ ...i, href: i.ownPage ? i.href : kids[0]!.href, children: kids }];
    }),
  })).filter((g) => g.items.length);
}

/**
 * The pages that are only about the person's own work. The HR Workspace view leaves them out for someone who has My
 * Day (30 November 2026: "do not mention My Work or Engagement & relationship in the HR Workspace"); they are in My Day.
 */
const PERSONAL_HREFS = new Set(['/leave', '/leave/apply', '/profile', '/recognition', '/surveys', '/payslips', '/salary', '/salary/payslips', '/expenses', '/appraisal', '/goals', '/learning', '/assets/mine', '/onboarding-documents/mine', '/recruitment/interviews', '/settings/signature']);

/**
 * Whether a tab is in an Employee Workspace menu (issue #102): one of the person's own sections' pages (never an HR page
 * under the same path: /attendance/overview is not /attendance), or a tab the Super Workspace opened to Employee
 * Workspaces in Menu management.
 */
export const employeeTab = (me: Pick<Me, 'sections' | 'menu'>, opts: { hidden?: boolean } = {}) => {
  const menu = me.menu ?? EMPTY_WORKSPACE_MENU;
  const extra = new Set(menu.employeeExtra);
  // Hidden section tabs leave the menu only: their pages still open (from a notification, say) while the section is given.
  const hidden = new Set(opts.hidden === false ? [] : menu.employeeHidden);
  return (href: string) => {
    const h = href.split('?')[0] ?? href;
    return (MY_DAY_HREFS.has(h) && inOwnSections(me, h) && !hidden.has(h)) || extra.has(h);
  };
};

/**
 * Whether a page is open to the person (31 December 2026, Kunal: "if any page is disabled then the employee should not
 * see that option at all"). A page switched off anywhere (its feature part: Console, plan, Super Workspace, HR Workspace,
 * or the person's own Page access) is closed; for an Employee Workspace, so is a page whose section is not theirs.
 * Every link the apps show besides the menu (Home cards and reminders, quick actions, search) goes through this, so a
 * person never sees an entry that opens a "switched off" page.
 */
export function pageOpen(me: Pick<Me, 'features' | 'sections' | 'levels'>, href: string): boolean {
  const path = href.split(/[?#]/)[0] || '/';
  const part = partForWebPath(path);
  if (part && !me.features.includes(part.key)) return false;
  if (isAdminLevel(me)) return true;
  const sec: EmployeeSection | undefined = sectionForPath(path);
  return !sec || Boolean(sec.basic) || sectionsOf(me).has(sec.key);
}

/** The person's Home with only what their pages allow: cards, reminders and activity links of closed pages go. */
export function openHome(me: Pick<Me, 'features' | 'sections' | 'levels'>, home: EmployeeHome | null): EmployeeHome | null {
  if (!home) return null;
  const open = (href: string | null | undefined) => !href || pageOpen(me, href);
  return {
    ...home,
    attendance: open('/attendance') ? home.attendance : null,
    leave: open('/leave') ? home.leave : null,
    learning: open('/learning') ? home.learning : null,
    announcements: open('/announcements') ? home.announcements : null,
    actions: home.actions.filter((a) => open(a.href)),
    activity: home.activity.map((x) => (open(x.href) ? x : { ...x, href: null })),
  };
}

/** The Home calendar without deadlines from closed pages (an appraisal when Appraisal is switched off ...). */
export function openCalendar(me: Pick<Me, 'features' | 'sections' | 'levels'>, calendar: MyCalendar | null): MyCalendar | null {
  if (!calendar) return null;
  return { ...calendar, days: calendar.days.map((d) => ({ ...d, events: d.events.filter((e) => !e.href || pageOpen(me, e.href)) })) };
}

/** HR Workspace tabs the Super Workspace switched off in Menu management (issue #102). */
const hrTabOff = (me: Pick<Me, 'menu'> | null | undefined) => {
  const off = new Set((me?.menu ?? EMPTY_WORKSPACE_MENU).hrOff);
  return (href: string) => off.has(href.split('?')[0] ?? href);
};

/**
 * The HR Workspace view's menu: everything for the organization, nothing personal (that is My Day), less the tabs the
 * Super Workspace switched off for HR Workspaces.
 */
export function hrWorkspaceNav(nav: NavGroup[], me?: Pick<Me, 'menu'>): NavGroup[] {
  const off = hrTabOff(me);
  return nav.filter((g) => g.label !== 'My work').map((g) => ({
    ...g,
    items: g.items.flatMap((i): NavItem[] => {
      if (!i.children) return PERSONAL_HREFS.has(i.href) || off(i.href) ? [] : [i];
      const kids = i.children.filter((c) => !PERSONAL_HREFS.has(c.href) && !off(c.href));
      if (!kids.length && !i.ownPage) return [];
      return [{ ...i, href: i.ownPage ? i.href : kids[0]!.href, children: kids }];
    }),
  })).filter((g) => g.items.length);
}

/**
 * The Super Workspace's Organization menu (1 December 2026, Kunal): the client's super admin manages, it does not
 * check in, raise requests or apply for leave, so the pages about a person's own work leave its menu ("My work" with
 * them). Everything it manages stays, with the Admin Control Centre first.
 */
export function superWorkspaceNav(nav: NavGroup[]): NavGroup[] {
  const hidden = new Set(SUPER_MENU_HIDDEN);
  const off = (href: string) => hidden.has(href.split('?')[0] ?? href);
  return nav.filter((g) => g.label !== 'My work').map((g) => ({
    ...g,
    items: g.items.flatMap((i): NavItem[] => {
      // Requests: the Super Workspace manages the request types instead of raising requests.
      if (i.href === '/requests') return [{ href: '/settings/requests', label: 'Request types', icon: 'send', keywords: 'request types wfh work from home comp off categories forms fields delete hide rename approvers' }];
      if (!i.children) return off(i.href) ? [] : [i];
      const kids = i.children.filter((c) => !off(c.href));
      if (!kids.length && !i.ownPage) return [];
      if (i.collapseSingle && kids.length === 1 && !i.ownPage) return [{ ...kids[0]!, label: i.label, icon: i.icon, countHrefs: i.countHrefs }];
      return [{ ...i, href: i.ownPage ? i.href : kids[0]!.href, children: kids }];
    }),
  })).filter((g) => g.items.length);
}

/**
 * The Super Workspace's Workspaces menu: one place for HR Workspaces, Employee Workspaces, the Employee Workspace
 * basics and field rules, with the older detailed pages under "More".
 */
export function workspacesNav(me: Me): NavGroup[] {
  const can = (p: string) => Boolean(me.permissions[p]);
  return [
    {
      label: 'Workspaces',
      items: [
        { href: '/workspaces', label: 'Overview', icon: 'layout-grid' },
        { href: '/workspaces/feature-flow', label: 'Feature flow', icon: 'workflow', keywords: 'feature flow why switched off enabled not showing reach sync console super hr employee turn on everywhere trace locked' },
        { href: '/workspaces/hr', label: 'HR Workspaces', icon: 'network', keywords: 'hr workspace modules permissions menu given pending not given' },
        { href: '/workspaces/employee-workspace', label: 'Employee Workspace rules', icon: 'toggle-right', keywords: 'employee workspace basics predefined default sections my day permissions fields menu' },
        { href: '/workspaces/employees', label: 'Employees one by one', icon: 'users-round', keywords: 'employee workspaces person sections override login' },
        { href: '/workspaces/menu', label: 'Menu management', icon: 'list-checks', keywords: 'sidebar menu tabs employee workspace hr workspace show hide enable disable' },
        { href: '/workspaces/fields', label: 'Field management', icon: 'text-cursor-input', keywords: 'fields hide lock required add employee form' },
        ...(can('hierarchy:read') ? [{ href: '/settings/sync-status', label: 'Sync status', icon: 'refresh-cw', keywords: 'sync delivered retry changes reached' }] : []),
      ],
    },
    {
      label: 'More',
      items: [
        ...(can('hierarchy:manage') ? [{ href: '/hr-workspaces', label: 'Create & set up HR Workspaces', icon: 'building' }] : []),
        ...(can('hierarchy:read') ? [{ href: '/settings/workspace-permissions', label: 'Workspace Permissions', icon: 'shield-check' }] : []),

        ...(can('users:read') ? [{ href: '/people', label: 'Logins & access', icon: 'users' }] : []),
        ...(can('users:read') ? [{ href: '/settings/password-resets', label: 'Password resets', icon: 'key' }] : []),
        ...(can('fields:manage') ? [{ href: '/settings/forms', label: 'Custom fields & forms', icon: 'list-checks' }] : []),
        ...(can('audit:read') ? [{ href: '/settings/audit', label: 'Audit trail', icon: 'scroll' }] : []),
      ],
    },
  ];
}

/**
 * The views of Home and the menu, switched at the top of the sidebar (issue #89, replacing the menu filter): the Super
 * Workspace's Organization and Workforce, and an HR Workspace's My Workforce. My Day is switched in the header instead
 * (workspaceModes). Empty or one entry means there is nothing to switch.
 */
export type HomeViewKey = 'organization' | 'workforce' | 'myday';
export const HOME_VIEW_COOKIE = 'crew_home_view';
export function homeViews(me: Me): { key: HomeViewKey; label: string }[] {
  const sup = Boolean(me.levels?.super);
  const seesWorkforce = isAdminLevel(me) && (me.permissions['employees:read'] ?? 'own') !== 'own';
  return [
    ...(sup ? [{ key: 'organization' as const, label: 'Organization' }] : []),
    ...(seesWorkforce ? [{ key: 'workforce' as const, label: sup ? 'Workforce' : 'My Workforce' }] : []),
  ];
}

/** Super Workspace or HR Workspace (company-wide or for named HR Workspaces). */
export const isAdminLevel = (me: Pick<Me, 'levels'>) => Boolean(me.levels?.super || me.levels?.companyHr || me.levels?.hrWorkspaces?.length);

export function visibleNav(me: Me): NavGroup[] {
  const employeeLevel = !isAdminLevel(me);
  // A tab the Super Workspace opened to Employee Workspaces in Menu management (issue #102) shows even when SampCrew
  // keeps it out of the Employee Workspace by default (Shared integrations).
  const opened = new Set((me.menu ?? EMPTY_WORKSPACE_MENU).employeeExtra);
  const allowed = (i: NavItem) =>
    !(i.employeeOnly && !(me.employee && (employeeLevel || canSwitchWorkView(me)))) && !(i.notForEmployees && employeeLevel && !opened.has(i.href)) &&
    (!i.permission || (me.permissions[i.permission] && !(i.beyondOwn && me.permissions[i.permission] === 'own'))) && (!i.anyPermission || i.anyPermission.some((p) => me.permissions[p] && me.permissions[p] !== 'own')) && !(i.hiddenWith && me.permissions[i.hiddenWith]) && !(i.superOnly && !me.levels?.super) && !(i.adminOnly && !isAdminLevel(me) && !opened.has(i.href)) && !(i.inWorkspaces && me.levels?.super) && !(i.candidateCrm && !me.candidateCrm) && !(i.careerEnquiry && !me.careerEnquiry);
  // A billing admin also sees each module the plan lacks once, with a lock, so they know it exists and can upgrade.
  const upsell = me.permissions['billing:manage'] ? new Set<string>() : null;
  const keep = (i: NavItem): NavItem[] => {
    if (i.children) {
      const kids = i.children.flatMap(keep);
      if (!kids.length && !i.ownPage) return [];
      if (i.collapseSingle && kids.length === 1 && !i.ownPage) return [{ ...kids[0]!, label: i.label, icon: i.icon, countHrefs: i.children.map((c) => c.href) }];
      // A merged entry opens its first page the person may open (or its own page).
      return [{ ...i, href: i.ownPage ? i.href : (kids.find((k) => !k.locked) ?? kids[0]!).href, children: kids }];
    }
    if (!allowed(i)) return [];
    if (employeeLevel && i.employeeLabel) i = { ...i, label: i.employeeLabel };
    // Feature management: a page switched off at any level (Console, Super Workspace, HR Workspace) leaves the menu.
    const part = partForWebPath(i.href);
    if (part && me.features.includes(part.feature) && !me.features.includes(part.key)) return [];
    if (!i.feature || me.features.includes(i.feature)) return [i];
    if (!upsell || upsell.has(i.feature) || NOT_SOLD.has(i.feature)) return [];
    upsell.add(i.feature);
    return [{ ...i, href: `/settings/billing?upgrade=${i.feature}`, locked: true }];
  };
  // An Employee Workspace's menu is built only from its own sections and the tabs the Super Workspace opened to it
  // (issue #102): a team lead's team-wide access no longer brings Employees, Logins & access, Leave balances or other
  // HR tabs into it. A Super Workspace or HR Workspace person keeps the menu their access gives (less the HR tabs the
  // Super Workspace switched off, see hrWorkspaceNav).
  const mine = employeeLevel ? employeeTab(me) : null;
  const hrOff = !employeeLevel && !me.levels?.super ? hrTabOff(me) : null;
  const inMenu = (i: NavItem): NavItem[] => {
    const on = (href: string) => (mine ? mine(href) : !hrOff?.(href));
    if (i.children) {
      const kids = i.children.filter((c) => on(c.href));
      if (!kids.length && !(i.ownPage && on(i.href))) return [];
      if (i.collapseSingle && kids.length === 1 && !i.ownPage) return [{ ...kids[0]!, label: i.label, icon: i.icon, countHrefs: i.countHrefs ?? i.children.map((c) => c.href) }];
      return [{ ...i, href: i.ownPage ? i.href : kids[0]!.href, children: kids }];
    }
    return on(i.href) ? [i] : [];
  };
  return NAV.map((g) => ({ ...g, items: g.items.flatMap(keep).flatMap(inMenu) })).filter((g) => g.items.length);
}

/** Every tab address in the menu catalogue (for Menu management and for closing pages that are not in a menu). */
export const MENU_TAB_HREFS: readonly string[] = [...new Set(flatNav(NAV).map((i) => i.href).filter(Boolean))];
const SUPER_ONLY_TABS = new Set(flatNav(NAV).filter((i) => i.href && i.superOnly).map((i) => i.href));
const TAB_PERMISSION = new Map(flatNav(NAV).filter((i) => i.href && i.permission).map((i) => [i.href, i.permission!] as const));

/**
 * Whether a page is outside the person's menu (issue #102): its tab is not in their Employee Workspace menu, or it is
 * an HR tab the Super Workspace switched off for HR Workspaces. The page then says so instead of showing its content.
 * The Super Workspace is never closed out; nor is a page no menu tab covers (request and approval detail pages ...).
 */
export function closedTab(me: Me, pathname: string): string | null {
  if (me.levels?.super) return null;
  // One profile update opens for the employee who sent it (their changes and HR's decision on each); the API shows it
  // only to them and to people who may review their profile (1 December 2026).
  if (/^\/profile\/updates\/[0-9a-f-]{36}$/i.test(pathname)) return null;
  const tab = menuTabForPath(MENU_TAB_HREFS, pathname);
  if (!tab || tab === '/') return null;
  // A page the person's permissions do not reach beyond their own record keeps its own handling (/no-access, or back
  // to their own page), as before the menu rules: only pages their access would otherwise open are closed.
  // Super Workspace pages (SampCrew Support ...) say for themselves that they are for the Super Workspace.
  if (SUPER_ONLY_TABS.has(tab)) return null;
  // A page switched off for the person (Page access, Feature management) says so itself ("Payslips is switched off.
  // It is not given to you."), which is clearer than "not in your Employee Workspace".
  const part = partForWebPath(pathname);
  if (part && !me.features.includes(part.key) && me.features.includes(part.feature) && (me.featureBlocks as Record<string, string> | undefined)?.[part.key]) return null;
  const perm = TAB_PERMISSION.get(tab);
  if (perm && (!me.permissions[perm] || me.permissions[perm] === 'own')) return null;
  // Employee Workspace: only the tabs of their menu (sections, and tabs opened to every Employee Workspace).
  if (!isAdminLevel(me)) return employeeTab(me, { hidden: false })(tab) ? null : tab;
  // HR Workspace: every tab its access gives, less the ones switched off for HR Workspaces.
  return hrTabOff(me)(tab) ? tab : null;
}

/** Modules agreed with SAMPLEDGE case by case rather than bought on Plan & billing. */
const NOT_SOLD = new Set(['email_signatures']);

export const can = (me: Me, permission: string) => Boolean(me.permissions[permission]);

/**
 * Quick actions on the HR and Super Workspace Home. Each one shows only when the person holds the permission and the
 * module behind it (the API refuses the rest anyway); Super Workspace actions need the Super Workspace level too.
 */
export function homeActions(me: Me, level: 'super' | 'hr'): QuickAction[] {
  const has = (p: string, f?: string) => Boolean(me.permissions[p]) && (!f || me.features.includes(f));
  const wide = (p: string) => Boolean(me.permissions[p]) && me.permissions[p] !== 'own';
  const out: QuickAction[] = [];
  if (level === 'super' && me.levels?.super) out.push({ key: 'control-centre', label: 'Admin Control Centre', href: '/control-centre', icon: 'sliders' });
  if (level === 'super' && me.levels?.super && has('hierarchy:read')) out.push({ key: 'hr-workspaces', label: 'Manage HR Workspaces', href: '/workspaces/hr', icon: 'network' });
  if (level === 'super' && me.levels?.super && has('hierarchy:read')) out.push({ key: 'employee-features', label: 'Manage Employee Workspaces', href: '/workspaces/employees', icon: 'toggle-right' });
  if (has('employees:create')) out.push({ key: 'employee', label: 'Add employee', href: '/employees?create=employee', icon: 'user-plus' });
  // Issue #134: the HR and Super Workspace dashboards start a bulk employee import straight away.
  if (has('employees:create') && has('imports:run', 'data_import')) out.push({ key: 'import-employees', label: 'Import employees in bulk', href: '/employees?import=1', icon: 'upload' });
  if (has('attendance:approve', 'attendance_basic')) out.push({ key: 'attendance', label: level === 'super' ? 'Manage attendance' : 'Mark attendance', href: '/attendance/team', icon: 'users-round' });
  if (has('leave:approve', 'leave')) out.push({ key: 'leave', label: 'Manage leave', href: '/leave/manage', icon: 'calendar' });
  if (has('leavetypes:create', 'leave')) out.push({ key: 'leave-type', label: 'Create leave type', href: '/leave/manage?tab=types', icon: 'calendar' });
  if (has('leave:assign', 'leave')) out.push({ key: 'leave-quantities', label: 'Assign leave quantities', href: '/leave/manage?tab=quantities', icon: 'calendar' });
  if (has('learning:configure', 'learning')) out.push({ key: 'learning-create', label: 'Create learning', href: '/learning/catalogue', icon: 'book-open' });
  if (has('learning:manage', 'learning')) out.push({ key: 'learning-assign', label: 'Assign learning', href: '/learning?view=team', icon: 'graduation-cap' });
  if (has('announcements:manage', 'announcements')) out.push({ key: 'announce', label: 'Send announcement', href: '/announcements/manage/new', icon: 'megaphone' });
  if (wide('employees:read')) out.push({ key: 'employees', label: 'View employees', href: '/employees', icon: 'contact' });
  if (level === 'super' && has('hierarchy:manage')) out.push({ key: 'workspace-permissions', label: 'Workspace Permissions', href: '/settings/workspace-permissions', icon: 'shield-check' });
  if (level === 'super' && has('roles:read')) out.push({ key: 'permissions', label: 'Manage access levels', href: '/people', icon: 'shield' });
  if (wide('employees:read')) out.push({ key: 'reports', label: 'View reports', href: '/insights', icon: 'chart' });
  if (wide('employees:read')) out.push({ key: 'export', label: 'Export report', href: '/employees-export?format=xlsx', icon: 'upload', download: true });
  return out;
}

/** One tab on the Menu management page (issue #102). */
export interface MenuTabRow {
  href: string;
  label: string;
  group: string;
  /** For Employee Workspace: the section the tab belongs to (null: an HR tab that can be opened to employees). */
  section: string | null;
  /** Always in the menu (Dashboard, Requests, approvals, notifications, the person's own settings). */
  basic: boolean;
}

/**
 * The tabs the Super Workspace manages, built from the menu itself so a tab added later shows up on the page without
 * code changes: the Employee Workspace list (every section tab, then every other tab that can be opened to employees)
 * and the HR Workspace list (every tab of the HR Workspace view). Super Workspace-only tabs are never listed.
 */
export function menuCatalogue(): { employee: MenuTabRow[]; hr: MenuTabRow[] } {
  const rows = (filter: (i: NavItem) => boolean) => NAV.flatMap((g) => g.items.flatMap((i): MenuTabRow[] => {
    const kids = i.children ? [...(i.ownPage ? [i] : []), ...i.children] : [i];
    return kids.filter((k) => k.href && k.href !== '/' && !k.superOnly && !k.inWorkspaces && filter(k)).map((k) => {
      const sec = MY_DAY_HREFS.has(k.href) ? sectionForPath(k.href) ?? null : null;
      return { href: k.href, label: i.children && k !== i ? `${i.label} › ${k.employeeLabel ?? k.label}` : (k.employeeLabel ?? k.label), group: g.label, section: sec?.key ?? null, basic: Boolean(sec?.basic) };
    });
  }));
  const employee = rows((i) => !i.candidateCrm && !i.careerEnquiry);
  // Section tabs first (the Employee Workspace's own pages), then the HR tabs that can be opened to it.
  employee.sort((a, b) => Number(!a.section) - Number(!b.section));
  const hr = rows((i) => !i.employeeOnly && !PERSONAL_HREFS.has(i.href)).map((r) => ({ ...r, section: null, basic: r.href === '/settings' }));
  return { employee, hr };
}
