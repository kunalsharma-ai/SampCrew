import type { HelpArticleKind, HelpAudience, HelpIcon } from '@crew/contracts';

/**
 * The built-in Help & Support library: categories, FAQs, guides, tutorials, troubleshooting and quick starts for
 * every feature of SampCrew, for each level. It is seeded into the help tables with the catalogue (syncHelpLibrary)
 * and managed in the Console from then on: a Console Admin can edit, unpublish or delete any of it and add their
 * own, and the sync never overwrites what they changed.
 *
 * Who sees an article is decided per person on the server: its audiences (a Super Workspace also sees HR Workspace
 * and Employee Workspace content, an HR Workspace also sees Employee Workspace content), its feature or feature part
 * (switched on for the person's company and level), and its permission. Articles for features of other open pull
 * requests name their permissions and features, so they appear by themselves once those features exist.
 *
 * Writing rules: plain words, the names people see on screen, level names (Super Workspace, HR Workspace, Employee
 * Workspace) and never personal job titles. Steps name the menu path and link the page.
 */

export interface LibCategory {
  key: string;
  name: string;
  description: string;
  icon: HelpIcon;
  audiences: HelpAudience[];
  feature?: string;
  parent?: string;
  sort: number;
}

export interface LibStep { title: string; body: string; href?: string }

export interface LibArticle {
  slug: string;
  category: string;
  kind: HelpArticleKind;
  title: string;
  summary: string;
  body: string;
  steps: LibStep[];
  audiences: HelpAudience[];
  feature?: string;
  permission?: string;
  keywords: string[];
  href?: string;
  related: string[];
  /** The card icon of a feature brief or article. */
  icon?: HelpIcon;
  sort: number;
  trouble?: LibTrouble;
}

interface Opts {
  audiences?: HelpAudience[];
  feature?: string;
  permission?: string;
  keywords?: string[];
  href?: string;
  related?: string[];
  summary?: string;
  body?: string;
  icon?: HelpIcon;
  /** Troubleshooting record: symptoms, possible reasons, verified fix / workaround / known unresolved, when to contact support. */
  trouble?: LibTrouble;
}

export interface LibTrouble {
  symptoms: string[];
  causes: string[];
  resolution: 'verified' | 'workaround' | 'unresolved';
  contactWhen: string;
}

const EVERYONE: HelpAudience[] = ['employee'];
const HR: HelpAudience[] = ['hr'];
const SUPER: HelpAudience[] = ['super'];
const CONSOLE: HelpAudience[] = ['console'];
/** The public Help & Support page (anyone, before signing in). */
const PUBLIC: HelpAudience[] = ['public'];

let order = 0;
const firstSentence = (s: string) => {
  const m = s.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1]! : s).slice(0, 300);
};
type StepTuple = [title: string, body: string, href?: string];
const steps = (list: StepTuple[]): LibStep[] => list.map(([title, body, href]) => ({ title, body, ...(href ? { href } : {}) }));

function make(kind: HelpArticleKind, category: string, slug: string, title: string, o: Opts & { steps?: StepTuple[] }): LibArticle {
  order += 1;
  const body = o.body ?? '';
  return {
    slug, category, kind, title,
    summary: o.summary ?? firstSentence(body),
    body,
    steps: steps(o.steps ?? []),
    audiences: o.audiences ?? EVERYONE,
    ...(o.feature ? { feature: o.feature } : {}),
    ...(o.permission ? { permission: o.permission } : {}),
    keywords: o.keywords ?? [],
    ...(o.href ? { href: o.href } : {}),
    related: o.related ?? [],
    ...(o.icon ? { icon: o.icon } : {}),
    ...(o.trouble ? { trouble: o.trouble } : {}),
    sort: order,
  };
}
/** A question and its answer. */
const faq = (category: string, slug: string, title: string, body: string, o: Opts = {}) => make('faq', category, slug, title, { ...o, body });
/** A step-by-step guide. */
const guide = (category: string, slug: string, title: string, summary: string, list: StepTuple[], o: Opts = {}) => make('guide', category, slug, title, { ...o, summary, steps: list });
/** An interactive tutorial: steps with "Go to page" and a tick per step, progress saved. */
const tutorial = (category: string, slug: string, title: string, summary: string, list: StepTuple[], o: Opts = {}) => make('tutorial', category, slug, title, { ...o, summary, steps: list });
/** A problem and how to fix it. */
const fix = (category: string, slug: string, title: string, body: string, o: Opts & { steps?: StepTuple[] } = {}) => make('troubleshooting', category, slug, title, { ...o, body });
/** A feature brief for the public "Our features" showcase. */
const brief = (slug: string, title: string, body: string, icon: HelpIcon, keywords: string[]) => make('feature', 'our-features', slug, title, { body, icon, keywords, audiences: PUBLIC });
/** A longer public article (offerings, facilities, security). */
const article = (category: string, slug: string, title: string, icon: HelpIcon, body: string, keywords: string[]) => make('article', category, slug, title, { body, icon, keywords, audiences: PUBLIC });
/** A signed-in product update (What's New). */
const news = (category: string, slug: string, title: string, icon: HelpIcon, body: string, keywords: string[]) => make('article', category, slug, title, { body, icon, keywords, audiences: ['employee', 'console'] });
/** A public FAQ. */
const pfaq = (category: string, slug: string, title: string, body: string, keywords: string[]) => make('faq', category, slug, title, { body, keywords, audiences: PUBLIC });
/** A first-day guide for a level. */
const quick = (category: string, slug: string, title: string, summary: string, list: StepTuple[], o: Opts = {}) => make('quickstart', category, slug, title, { ...o, summary, steps: list });

// ------------------------------------------------------------------------------------------------------ categories

let catSort = 0;
const cat = (key: string, name: string, description: string, icon: HelpIcon, audiences: HelpAudience[], o: { feature?: string; parent?: string } = {}): LibCategory => {
  catSort += 10;
  return { key, name, description, icon, audiences, sort: catSort, ...o };
};

export const HELP_LIBRARY_CATEGORIES: LibCategory[] = [
  cat('getting-started', 'Getting started', 'Quick starts for your first day, whatever your level.', 'rocket', ['employee', 'console']),
  cat('getting-started-employee', 'For Employee Workspace', 'Your own attendance, leave, payslips, requests and profile.', 'user', EVERYONE, { parent: 'getting-started' }),
  cat('getting-started-hr', 'For HR Workspace', 'Running the people you look after: records, approvals, attendance and leave.', 'users', HR, { parent: 'getting-started' }),
  cat('getting-started-super', 'For Super Workspace', 'Setting up your company, HR Workspaces, features and billing.', 'building', SUPER, { parent: 'getting-started' }),
  cat('account', 'Account registration & sign-in', 'Your invitation, signing in, password, two-step verification, sessions and appearance.', 'key', EVERYONE),
  cat('home-approvals', 'Dashboard, navigation & approvals', 'Your dashboard, the menu, the approval inbox and tasks from HR or your manager.', 'home', EVERYONE),
  cat('communication', 'Communication, SampConnect & email', 'Talking to colleagues and HR in SampConnect, announcements, help requests to HR and email templates.', 'messages', EVERYONE),
  cat('notifications', 'Notifications & reminders', 'The notification centre, sounds, push, email and what you are reminded about.', 'megaphone', EVERYONE),
  cat('employees', 'Employee management', 'Employee records, hiring, structure, logins and profile updates.', 'users', HR),
  cat('hr-workspaces', 'Workspace management', 'How Super, HR and Employee Workspaces fit together, and running HR Workspaces.', 'network', HR),
  cat('hr-management', 'HR management', 'HR policies, requests, profile changes and the HR Workspace admin tools.', 'checklist', HR),
  cat('roles-permissions', 'User roles & permissions', 'Roles, Workspace Permissions and why someone can or cannot do something.', 'shield', HR),
  cat('feature-management', 'Feature management', 'Switching modules, pages and buttons on or off for each level.', 'toggle', HR),
  cat('attendance', 'Attendance & time', 'Punching in and out, corrections, team attendance, late coming and shifts.', 'clock', EVERYONE, { feature: 'attendance_basic' }),
  cat('attendance-devices', 'Attendance machines & kiosks', 'Biometric and face machines, QR kiosks and geofences.', 'key', HR, { feature: 'attendance_basic', parent: 'attendance' }),
  cat('work-mode', 'Work from office & work from home', 'Office, home and hybrid work days, location checks and WFH requests.', 'building', EVERYONE, { feature: 'attendance_basic', parent: 'attendance' }),
  cat('shifts-schedules', 'Shifts & schedules', 'Shifts, rosters, weekly offs, holidays and special working days.', 'calendar', EVERYONE, { feature: 'attendance_basic' }),
  cat('leave', 'Leave management', 'Applying for leave, balances, leave types, policies, allocation and approvals.', 'calendar', EVERYONE, { feature: 'leave' }),
  cat('payroll', 'Payroll & payslips', 'Payslips, salaries, payroll runs and statutory settings.', 'wallet', EVERYONE, { feature: 'payroll' }),
  cat('expenses', 'Expenses', 'Claiming money back for work expenses.', 'receipt', EVERYONE, { feature: 'expenses' }),
  cat('recruitment', 'Recruitment & ATS', 'Job requisitions, candidates, pipelines, interviews and offers.', 'briefcase', EVERYONE, { feature: 'recruitment' }),
  cat('candidate-crm', 'Candidate CRM', 'Your candidate database: profiles, follow-ups, calls, imports and exports.', 'users', HR, { feature: 'recruitment', parent: 'recruitment' }),
  cat('staffing', 'Staffing & bids', 'Pricing staffing proposals, clients, rate cards and templates.', 'handshake', HR, { feature: 'staffing_bids' }),
  cat('performance', 'Performance management', 'Goals, reviews, appraisal forms and cycles.', 'target', EVERYONE, { feature: 'performance' }),
  cat('evaluation', 'Employee evaluation & improvement plans', 'Reviews and scoring, and the real status of Performance Improvement Plans.', 'chart', EVERYONE, { feature: 'performance', parent: 'performance' }),
  cat('learning', 'Learning & development', 'Courses, learning paths, quizzes, assignments and certificates.', 'graduation', EVERYONE, { feature: 'learning' }),
  cat('training', 'Training management', 'Assigning learning to people and following their progress.', 'checklist', HR, { feature: 'learning', parent: 'learning' }),
  cat('engagement', 'Recognition & surveys', 'Thanking colleagues and answering or running surveys.', 'heart', EVERYONE, { feature: 'engagement' }),
  cat('documents', 'Documents & verification', 'Your documents, document requests and background verification.', 'file', EVERYONE),
  cat('assets', 'Assets', 'Company laptops, phones and other assets: who holds what.', 'laptop', EVERYONE, { feature: 'asset_management' }),
  cat('onboarding', 'Employee onboarding', 'Checklists and documents that welcome each new joiner.', 'checklist', HR, { feature: 'onboarding' }),
  cat('offboarding', 'Employee offboarding', 'Recording a resignation or exit and what happens to access afterwards.', 'user', HR),
  cat('data-import', 'Data import & master data', 'Bringing data in from Excel or CSV, bulk changes and master lists.', 'upload', HR),
  cat('analytics', 'Reports, analytics & AI', 'HR analytics, Workforce Universe, attrition risk, Automation Studio and AI.', 'chart', HR),
  cat('compliance', 'Security, privacy & audit', 'Privacy requests, data retention, two-step verification policy and the audit trail.', 'scroll', HR),
  cat('workspace-settings', 'Workspace settings & integrations', 'Company settings, custom fields, single sign-on, integrations and email signatures.', 'settings', SUPER),
  cat('billing', 'Subscription & billing', 'Your plan, seats, add-ons, invoices and payments.', 'card', SUPER),
  cat('mobile', 'Mobile app', 'SampCrew on your Android or iPhone.', 'phone', EVERYONE),
  cat('help-support', 'Help & Support', 'Using this help centre, walkthroughs, module help and asking a question.', 'headset', ['employee', 'console']),
  cat('troubleshooting', 'Troubleshooting & technical issues', 'Verified fixes, workarounds and known issues for common problems.', 'wrench', EVERYONE),
  cat('faqs', 'Frequently asked questions', 'Quick answers to the questions people ask most.', 'book', EVERYONE),
  cat('whats-new', "New features & product updates", 'What changed in SampCrew, newest first.', 'sparkles', ['employee', 'console']),
  // Console Admin
  cat('console-start', 'Console: getting started', 'Your first day as a Console Admin.', 'rocket', CONSOLE),
  cat('console-companies', 'Companies & subscriptions', 'Workspaces, users, devices and activity of every customer.', 'building', CONSOLE),
  cat('console-plans', 'Plans, billing & revenue', 'Plans and pricing, invoices, add-ons, coupons and revenue.', 'tag', CONSOLE),
  cat('console-features', 'Feature management (Console)', 'What each company may use, for the whole application or one company.', 'toggle', CONSOLE),
  cat('console-support', 'Support inbox & help queries', 'Answering Super Workspaces and managing help queries.', 'headset', CONSOLE),
  cat('console-help', 'Managing the help centre', 'Writing FAQs, guides and tutorials, and setting up Raise a Query.', 'book', CONSOLE),
  cat('console-platform', 'Admins, integrations & health', 'Console admins, integrations, payroll country packs, health and audit.', 'activity', CONSOLE),
  // Public Help & Support (anyone, before signing in; signed-in people see it too)
  cat('about-sampcrew', 'About SampCrew', 'What SampCrew is, who it is for, what we offer and how we look after you.', 'sparkles', PUBLIC),
  cat('our-features', 'Our features', 'A short brief on every part of SampCrew: what it does and why it helps.', 'rocket', PUBLIC),
  cat('signing-in', 'Signing in & your account', 'Getting in, passwords, two-step verification and which address to use.', 'key', PUBLIC),
  cat('security-trust', 'Security & privacy', 'How your data is protected, stored, backed up and audited.', 'shield', PUBLIC),
  cat('plans-support', 'Plans, trials & support', 'Plans, free trials, add-ons, billing questions and how to reach us.', 'card', PUBLIC),
];

// ------------------------------------------------------------------------------------------------------ articles

export const HELP_LIBRARY_ARTICLES: LibArticle[] = [
  // ============================================================================================ Getting started
  quick('getting-started-employee', 'quickstart-employee', 'Quick start for Employee Workspace', 'Everything you need on your first day: sign in safely, set up your profile, then attendance, leave and payslips.', [
    ['Secure your account', 'Open Security from your avatar menu, change your temporary password and turn on two-step verification with an authenticator app.', '/settings/security'],
    ['Check your profile', 'Open My profile and review your personal, contact, bank and emergency details. Changes go to HR for approval.', '/profile'],
    ['Look at Home', 'Home shows your hours, leave balances, tasks and announcements. Clock in at the top when you start work.', '/'],
    ['Learn how to ask for leave', 'Open Leave, press Apply for leave, choose the type and dates and send it. You can follow its status there.', '/leave'],
    ['Find your payslips', 'Payslips from finalised payroll runs are under Payslips. Open one to see how each amount was worked out.', '/payslips'],
    ['Get the phone app', 'Install SampCrew on your phone to punch in, apply for leave and read announcements on the go.'],
  ], { keywords: ['first day', 'new joiner', 'start', 'onboarding', 'employee'], related: ['how-to-apply-leave', 'how-to-punch-in', 'enable-two-step'] }),
  quick('getting-started-hr', 'quickstart-hr', 'Quick start for HR Workspace', 'Run the people you look after: find their records, work through approvals, and keep attendance and leave in order.', [
    ['See who you look after', 'Open Employees. You see the people of your HR Workspace (or the whole company if your access covers it).', '/employees'],
    ['Work through approvals', 'Approvals groups requests into cards. Open a card, read each request and approve or reject with remarks.', '/approvals'],
    ['Check attendance exceptions', 'Team attendance highlights missing punches and late arrivals for a day. Open a person to see how the day was counted.', '/attendance/team'],
    ['Allocate and approve leave', 'Leave management shows the leave types your Super Workspace made available to you, who has them and requests waiting for you.', '/leave/manage'],
    ['Answer help queries', 'Queries from your Employee Workspace members arrive in Help & Support > Queries inbox. Reply, set the status or escalate to the Super Workspace.', '/help/inbox'],
  ], { audiences: HR, keywords: ['hr admin', 'start', 'first day'], related: ['how-approvals-work', 'what-is-hr-workspace', 'answer-a-help-query'] }),
  quick('getting-started-super', 'quickstart-super', 'Quick start for Super Workspace', 'Set up your company once: structure, people, HR Workspaces, features, rules and billing.', [
    ['Finish workspace setup', 'The setup wizard takes you through company details, locations and departments. You can change everything later.', '/setup'],
    ['Build your structure', 'Structure holds legal entities, departments, locations, designations and grades. Employee records pick from these lists.', '/organization'],
    ['Add your people', 'Create employees one by one or import them from a spreadsheet. Give each one a login and an access level under Logins & access.', '/employees'],
    ['Create HR Workspaces', 'An HR Workspace is a unit (a branch, department or client team) with its own HR admins and modules. People not in one stay in the central group.', '/hr-workspaces'],
    ['Choose features for each level', 'Super Workspace Admin > Features decides which modules and pages HR Workspace and Employee Workspace may use.', '/settings/hr-admin?tab=features'],
    ['Set the rules', 'Attendance settings, Holidays, Leave rules, Leave management and Approval settings decide how requests are counted and approved.', '/settings/attendance'],
    ['Check plan and billing', 'Plan & billing shows your plan, seats, add-ons and invoices.', '/settings/billing'],
  ], { audiences: SUPER, keywords: ['owner', 'setup', 'company', 'admin'], related: ['what-is-hr-workspace', 'feature-switches-levels', 'import-employees'] }),
  faq('getting-started', 'what-is-sampcrew', 'What is SampCrew and how is it organised?', 'SampCrew is one platform for your whole workforce: people records, attendance, leave, payroll, recruitment, performance, learning, communication and more, on the web and on the phone app.\n\nIt has four levels:\n- Console Admin: the SAMPLEDGE team that runs SampCrew for every company.\n- Super Workspace: the people who run your company account and decide what everyone else may use.\n- HR Workspace: HR teams that look after a group of people (a branch, department or client team), or the whole company.\n- Employee Workspace: every person, for their own attendance, leave, payslips and requests.\n\nWhat you see in the menu follows your level, your permissions and the features your company switched on.', { keywords: ['levels', 'overview', 'about', 'four levels'], related: ['what-is-hr-workspace', 'why-cant-i-see-menu'] }),
  faq('getting-started', 'what-is-my-level', 'How do I know which level I am on?', 'Your level is shown under your name in the avatar menu and in Help & Support (for example "Help for HR Workspace"). It is given by your Super Workspace under Logins & access. Your job title or designation does not change your level.', { keywords: ['access level', 'role', 'my role'] }),
  faq('getting-started', 'where-is-help', 'Where can I find help while I work?', 'Four places:\n- The "i" icon next to page titles, sections and fields explains what each one is for.\n- The help button beside a module opens the articles and FAQs for that module.\n- Help & Support in the menu (and the ? button at the top) has guides, FAQs, tutorials, troubleshooting and walkthroughs for the features you have.\n- Submit a Question, inside Help & Support, when you cannot find an answer.', { keywords: ['info icon', 'help', 'i icon'], href: '/help', related: ['raise-a-query'] }),

  // ============================================================================================ Account
  guide('account', 'enable-two-step', 'Turn on two-step verification', 'Protect your account with a code from an authenticator app every time you sign in on a new device.', [
    ['Open Security', 'Choose Security from your avatar menu (Password & sign-in).', '/settings/security'],
    ['Start set-up', 'Press Set up two-step verification. A QR code appears.'],
    ['Scan the code', 'Scan it with an authenticator app (Google Authenticator, Microsoft Authenticator or similar).'],
    ['Confirm', 'Type the 6-digit code from the app and save. Keep your recovery codes somewhere safe.'],
  ], { keywords: ['mfa', '2fa', 'authenticator', 'otp', 'security'], href: '/settings/security', related: ['lost-authenticator', 'mfa-step-up'] }),
  guide('account', 'change-password', 'Change your password', 'Change it any time from Security; you stay signed in on this device.', [
    ['Open Security', 'Avatar menu > Password & sign-in.', '/settings/security'],
    ['Enter passwords', 'Type your current password and the new one twice. Use at least 12 characters with letters, numbers and a symbol.'],
    ['Save', 'Press Change password. Other devices are asked to sign in again.'],
  ], { keywords: ['password', 'reset', 'change'], href: '/settings/security', related: ['forgot-password'] }),
  guide('account', 'forgot-password', 'Forgot your password?', 'Reset it by email from the sign-in page, on the web or the phone app.', [
    ['Open Forgot password', 'On the sign-in page press Forgot password and type your work email.'],
    ['Open the email', 'You get a link that works for a short time. Check spam if it does not arrive.'],
    ['Choose a new password', 'Open the link, set a new password and sign in.'],
  ], { keywords: ['forgot password', 'reset password', 'cannot sign in', 'locked out'], related: ['reset-email-not-arriving'] }),
  faq('account', 'sign-out-devices', 'How do I sign out of a device I no longer use?', 'Open Security. The list of places you are signed in shows each browser and phone with its last activity. Press Sign out next to the one you do not recognise, or sign out everywhere.', { keywords: ['sessions', 'devices', 'sign out'], href: '/settings/security' }),
  faq('account', 'notification-settings', 'How do I choose which notifications I get?', 'Open Notification settings. Switch each category on or off for SampCrew and email, set the notification sound and its volume, and choose whether pop-ups show. Approvals and workspace notices always appear in SampCrew.', { keywords: ['notifications', 'email alerts', 'sound', 'mute'], href: '/settings/notifications' }),
  faq('account', 'notification-center', 'Where can I see all my notifications?', 'The bell at the top shows the latest ones. Notifications in the You menu lists everything by category, with important ones first; filter by unread, category or priority, mark read or unread, and open one to go to its record.', { keywords: ['bell', 'notification center', 'alerts'], href: '/notifications' }),
  faq('account', 'appearance', 'Can I change how SampCrew looks?', 'Yes. Appearance lets you choose light or dark mode, a theme, colours, density, motion and accessibility options, and upload your photo. Your choice follows you to every device.', { keywords: ['theme', 'dark mode', 'photo', 'colours', 'accessibility'], href: '/settings/appearance' }),
  faq('account', 'mfa-step-up', 'Why am I asked for my two-step code again?', 'Sensitive actions such as payroll figures, billing and changing features ask you to confirm your two-step verification code even when you are signed in. Enter the code from your authenticator app and the action continues where you left it.', { keywords: ['mfa required', 'verify again', 'step up'], related: ['enable-two-step'] }),
  faq('account', 'switch-workspace', 'I belong to two companies. How do I switch?', 'If your login is a member of more than one workspace, the workspace switcher in the avatar menu lists them. Choose one; SampCrew opens it with your access in that company.', { keywords: ['switch company', 'multiple workspaces'] }),

  // ============================================================================================ Home, approvals, tasks
  faq('home-approvals', 'what-is-home', 'What does Home show?', 'Home is your daily starting point: clock in and out, your hours, leave balances and attendance this month, your calendar and tasks, what needs you today, announcements and shortcuts. HR Workspace and Super Workspace also see numbers for the people they look after. Use Customize to add, move or hide cards.', { keywords: ['dashboard', 'home page', 'widgets'], href: '/' }),
  faq('home-approvals', 'how-approvals-work', 'How do approvals work?', 'Every request that needs a decision (leave, attendance corrections, expenses, profile updates, job requisitions and more) goes through an approval chain set in Approval settings. Each step is decided by a person or a level. The Approvals page groups requests into category cards; your remarks are shared with the person who asked, and remarks are required to reject.', { keywords: ['approve', 'reject', 'approval chain', 'inbox'], href: '/approvals', related: ['approve-a-request', 'change-approval-chain'] }),
  guide('home-approvals', 'approve-a-request', 'Approve or reject a request', 'Decide the requests waiting for you from the Approvals page.', [
    ['Open Approvals', 'The inbox icon at the top shows how many are waiting.', '/approvals'],
    ['Pick a card', 'Requests are grouped into cards such as Leave or Expenses. Open one.'],
    ['Read the request', 'Open a request to see its details, documents, who decided earlier steps and their remarks.'],
    ['Decide', 'Press Approve, or Reject with a remark. The person is notified and sees your remark.'],
  ], { audiences: EVERYONE, keywords: ['approve', 'reject', 'pending'], href: '/approvals' }),
  guide('home-approvals', 'change-approval-chain', 'Change who approves a kind of request', 'Approval settings decide who approves each kind of request and in what order.', [
    ['Open Approval settings', 'Administration > Approval settings.', '/settings/approvals'],
    ['Choose the request type', 'Pick leave, expenses, corrections or another type.'],
    ['Edit the chain', 'Add, remove or reorder steps. A step can be the reporting manager, an HR Workspace, the Super Workspace or a named person.'],
    ['Save', 'New requests follow the new chain. Requests already in progress keep theirs.'],
  ], { audiences: SUPER, permission: 'org:manage', keywords: ['approval chain', 'approver', 'workflow'], href: '/settings/approvals' }),
  faq('home-approvals', 'what-are-tasks', 'What are My tasks?', 'Tasks are work given to you: HR tasks (upload a document, fill in a form, acknowledge a policy) and manager tasks from your reporting manager. Each has a due date and priority. Open a task to start it, upload what it asks for or send it for review.', { keywords: ['tasks', 'to do', 'assign task'], href: '/tasks' }),
  guide('home-approvals', 'assign-a-task', 'Assign a task to someone', 'Managers and HR can give a person a task with a due date and an optional document to upload.', [
    ['Open My tasks', 'Workspace > My tasks.', '/tasks'],
    ['Press Assign a task', 'Choose the person, write what is needed, set the due date and priority.'],
    ['Ask for a document (optional)', 'Tick that the task needs a document; you or HR verify it when it arrives.'],
    ['Follow up', 'Tasks I assign shows progress. Accept, reopen with a reason or cancel.'],
  ], { audiences: HR, keywords: ['assign', 'task', 'manager task'], href: '/tasks' }),

  // ============================================================================================ Communication
  // SampCrew's own chat and HR emails were removed on 23 December 2026: talking happens in SampConnect.
  faq('communication', 'what-is-communication', 'How do I talk to colleagues and HR?', 'Conversations happen in SampConnect, the messaging app built into SampCrew. Press the SampConnect button at the bottom right of any page: it opens signed in as you, with your colleagues already there. Inside SampCrew you see the workplace view (chats, groups, calls and meetings with people from your company).\n\nSampCrew no longer has its own chat or HR email screens; old links open SampConnect instead. Announcements, help requests to HR and SampCrew notifications stay in SampCrew.', { keywords: ['chat', 'messages', 'sampconnect', 'talk', 'communication', 'email'], related: ['open-sampconnect', 'ask-hr'] }),
  guide('communication', 'open-sampconnect', 'Open SampConnect', 'Message a colleague, a group or HR from any page.', [
    ['Press the SampConnect button', 'It is at the bottom right of every page. The first time, your SampConnect account is made for you (it can take a minute for a new joiner).'],
    ['Find a person or group', 'Search by name. You see people from your own company.'],
    ['Write and send', 'Messages, files, calls and meetings all happen in SampConnect.'],
    ['Open it full size', 'Use Open full SampConnect when your company allows it.'],
  ], { keywords: ['sampconnect', 'chat', 'launcher', 'message'], related: ['what-is-communication'] }),
  faq('communication', 'ask-hr', 'How do I ask HR a question?', 'Use Help requests (Ask HR): search the HR help articles first, then choose a category, write your question and send it. HR answers there and you are notified. For questions about using SampCrew itself, use Submit a Question in Help & Support; that conversation continues in SampConnect.', { feature: 'helpdesk', permission: 'helpdesk:use', keywords: ['helpdesk', 'ask hr', 'hr question', 'case'], href: '/helpdesk', related: ['raise-a-query'] }),
  faq('communication', 'read-announcements', 'Where do I read company announcements?', 'Announcements lists news from HR and internal communications, urgent and pinned ones first. Open one to read it and download its files. If it asks you to acknowledge, press I have read this.', { feature: 'announcements', permission: 'announcements:read', keywords: ['news', 'notice', 'acknowledge'], href: '/announcements' }),
  guide('communication', 'publish-announcement', 'Publish an announcement', 'Write, target and publish news to everyone or chosen groups, now or on a schedule.', [
    ['Open Manage announcements', 'Engagement & relations > Manage announcements > New.', '/announcements/manage/new'],
    ['Choose the audience', 'Everyone, departments, designations, audience groups or chosen people.'],
    ['Write it', 'Add a title, formatted text, files, a category and priority. Urgent ones are also emailed.'],
    ['Ask for acknowledgement (optional)', 'Tick it to see who has read and acknowledged.'],
    ['Publish or schedule', 'Publish now or pick a date and time. Follow reads and remind people from the announcement page.'],
  ], { audiences: HR, feature: 'announcements', permission: 'announcements:manage', keywords: ['announcement', 'broadcast', 'schedule'], href: '/announcements/manage' }),
  faq('communication', 'email-templates', 'Where are the emails SampCrew sends, and can we change them?', 'SampCrew sends system emails (invitations, password resets, approvals, payslips and more) through your company\'s Mail setup. Settings > Email templates lets your Super Workspace or HR Workspace change the wording of the templates offered there. SampCrew does not send bulk HR emails any more; use Announcements or SampConnect.', { audiences: HR, keywords: ['email template', 'system email', 'mail setup', 'smtp'], href: '/settings/email-templates', related: ['notification-preferences'] }),
  faq('communication', 'sampcrew-support-chat', 'How does the Super Workspace contact SampCrew?', 'Submit a Question in Help & Support: questions from the Super Workspace go to the SampCrew Console Admin team. To chat, open SampConnect: the Console Admin team is in your company\'s SampConnect as guests marked "SampCrew Console".', { audiences: SUPER, keywords: ['support', 'contact sampledge', 'console admin'], href: '/help/queries/new', related: ['raise-a-query'] }),

  // ============================================================================================ Notifications
  faq('notifications', 'notification-centre', 'Where do I see my notifications?', 'The bell at the top shows what needs you: approvals, replies to your questions, announcements, new help articles and notices about SampCrew. Open one to go to the page it is about. The phone app shows the same notifications as push messages.', { keywords: ['bell', 'notifications', 'alerts', 'push'], href: '/notifications', related: ['notification-preferences'] }),
  guide('notifications', 'notification-preferences', 'Choose how you are notified', 'Turn sounds, push and email on or off for each kind of notification.', [
    ['Open notification settings', 'Settings > Notifications.', '/settings/notifications'],
    ['Pick per category', 'For each category choose in-app, push and email. Some security emails always go out.'],
    ['SampConnect notices', 'The SampConnect card decides which SampConnect notices from colleagues you see inside SampCrew.'],
  ], { keywords: ['notification settings', 'mute', 'email notifications', 'sound'], href: '/settings/notifications' }),

  // ============================================================================================ Roles & permissions
  faq('roles-permissions', 'workspace-permissions-explained', 'Who can do what? (roles and Workspace Permissions)', 'What a person can do depends on three things, checked on the server every time:\n- their level: Super Workspace, HR Workspace or Employee Workspace;\n- the roles and Workspace Permissions given to that level (Settings > Workspace permissions);\n- the features switched on for the company and level (Feature management).\nIf a button or page is missing, one of these is off. Your Super Workspace can see and change them.', { audiences: HR, keywords: ['permissions', 'roles', 'access', 'who can'], href: '/settings/workspace-permissions', related: ['why-cant-i-see-menu', 'no-access-page'] }),
  guide('roles-permissions', 'change-workspace-permissions', 'Change what a level can do', 'Give or take away permissions for HR Workspaces and the Employee Workspace.', [
    ['Open Workspace permissions', 'Settings > Workspace permissions (Super Workspace).', '/settings/workspace-permissions'],
    ['Choose the level', 'HR Workspace or Employee Workspace.'],
    ['Switch permissions', 'Turn each permission on or off. Changes apply at once; people may need to refresh the page.'],
  ], { audiences: SUPER, keywords: ['workspace permissions', 'grant', 'revoke'], href: '/settings/workspace-permissions' }),

  // ============================================================================================ Work mode, shifts
  faq('work-mode', 'wfo-wfh-explained', 'How do office, home and hybrid work days work?', 'HR sets each person\'s work mode: work from office, work from home or hybrid. On office days your punch may need to be inside an office geofence; on home days it is recorded as work from home. HR can also mark work-from-home days for everyone or chosen people, and you can ask for one through Requests if your company allows it.', { feature: 'attendance_basic', keywords: ['wfh', 'wfo', 'work from home', 'hybrid', 'office'], href: '/attendance', related: ['punch-refused-location', 'work-schedule'] }),
  fix('work-mode', 'gps-permission-denied', 'My browser or phone says location permission is denied', 'SampCrew asks for your location only when your company checks where you punch from.', { feature: 'attendance_basic', keywords: ['gps', 'location permission', 'latitude', 'longitude', 'denied'], related: ['punch-refused-location'], steps: [
    ['Allow location for SampCrew', 'In the browser: the lock icon in the address bar > Location > Allow. On the phone: Settings > Apps > SampCrew > Location > Allow while using.'],
    ['Turn on precise location', 'Approximate location can place you outside the office geofence.'],
    ['Reload and punch again', 'Close the page or app fully and open it again.'],
  ], trouble: { symptoms: ['"Location permission denied" when punching', 'The punch button keeps asking for location'], causes: ['Location blocked for the site or app', 'Location services off on the device', 'Precise location switched off'], resolution: 'verified', contactWhen: 'Contact your HR Workspace if location is allowed and the punch is still refused, so they can check your office geofence.' } }),
  faq('shifts-schedules', 'shifts-overview', 'Where do I see my shift and schedule?', 'Your shift (start and end time, grace minutes) decides when you are late. Attendance shows today\'s shift, and the schedule shows holidays, weekly offs, work-from-home days and special working days. HR manages shifts under Shifts and the schedule under Attendance > Work schedule.', { feature: 'attendance_basic', keywords: ['shift', 'roster', 'schedule', 'weekly off', 'holiday'], href: '/shifts', related: ['work-schedule'] }),

  // ============================================================================================ Offboarding, evaluation, training
  faq('offboarding', 'record-exit', 'How do I record an employee leaving?', 'Open the employee and use Record exit: choose resignation or termination, the last working day and a reason. Their access ends after the last working day, and the exit can be withdrawn until then.\n\nStatus: SampCrew records exits and ends access. A full offboarding checklist (handover tasks, exit interview, asset return workflow) is not available yet; use Assets to take back company items.', { audiences: HR, keywords: ['exit', 'resignation', 'termination', 'offboarding', 'last working day'], href: '/employees' }),
  faq('evaluation', 'pip-status', 'Are Performance Improvement Plans available?', 'Not yet. SampCrew has goals, review cycles, appraisal forms and reward payouts, but no Performance Improvement Plan (PIP) feature. Until it exists, record improvement goals as goals with a due date and follow them in reviews.', { keywords: ['pip', 'performance improvement plan', 'improvement'], href: '/goals', related: [] }),
  faq('evaluation', 'how-reviews-score', 'How are performance reviews scored?', 'Each review cycle uses an appraisal form with sections and ratings. The person (self review) and their reviewer fill it in; the final score comes from the form\'s ratings. HR sets up forms and cycles under Settings > Appraisals and follows progress under Reviews.', { feature: 'performance', keywords: ['score', 'rating', 'evaluation', 'appraisal'], href: '/reviews' }),
  faq('training', 'assign-training', 'How do I assign training to people?', 'In Learning, open a course and assign it to people, departments or groups with a due date. People see it under My learning; you follow progress, quiz scores and assignments from the course. Certificates are issued when a course with a certificate is completed.', { audiences: HR, feature: 'learning', keywords: ['assign course', 'training', 'due date', 'certificate'], href: '/learning/manage' }),

  // ============================================================================================ General FAQs
  faq('faqs', 'sampcrew-levels', 'How is SampCrew organised?', 'SampCrew is an HR platform with four levels: the SampCrew Console (the SampCrew team), a Super Workspace for each company, HR Workspaces for its departments or branches, and the Employee Workspace for everyone. Each level switches features on or off for the levels below it.', { keywords: ['what is', 'sampcrew', 'levels', 'workspaces'] }),
  faq('faqs', 'which-workspace', 'Which workspace am I in?', 'Your level is shown under your name in the account menu: Super Workspace, HR Workspace or Employee Workspace. Super and HR Workspace people can switch to their own Employee Workspace view from the account menu.', { keywords: ['level', 'workspace', 'switch view'] }),
  faq('faqs', 'where-to-get-help', 'Where do I get help?', 'Search Help & Support first. Every module also has a small help button beside its title that opens the articles for that module. If you still need help, press Submit a Question: it goes to the level that looks after you, and the conversation continues in SampConnect.', { keywords: ['help', 'support', 'contact'], href: '/help', related: ['raise-a-query'] }),

  // ============================================================================================ What's new
  news('whats-new', 'whats-new-help-centre', 'New Help & Support centre', 'sparkles', 'Help & Support now has a knowledge base, a Troubleshooting Centre, What\'s New, System status (known issues and maintenance), module help beside each module, first-use walkthroughs, and questions that continue in SampConnect. Your Super Workspace can also publish help for your own company when SampCrew allows it.', ['help', 'knowledge base', 'new']),
  news('whats-new', 'whats-new-sampconnect', 'SampConnect replaces SampCrew chat', 'messages', 'Chat, calls and meetings now happen in SampConnect, opened from the button at the bottom right of every page. SampCrew\'s own chat and HR email screens were removed; announcements and help requests stay in SampCrew.', ['sampconnect', 'chat', 'new']),

  // ============================================================================================ Employees
  guide('employees', 'create-employee', 'Create an employee', 'The Create employee form walks you through personal details, job, pay and access.', [
    ['Open Employees', 'Employee management > Employees > Create employee.', '/employees?create=employee'],
    ['Personal details', 'Name, date of birth (calendar), phone and personal email. Duplicates are checked as you type.'],
    ['Job details', 'Legal entity, department, location, designation, grade, reporting manager and joining date.'],
    ['Access', 'Choose whether the person gets a login and at which level (Employee, HR or Super Workspace).'],
    ['Save', 'The record is created; the onboarding checklist starts if one is set up.'],
  ], { audiences: HR, permission: 'employees:create', keywords: ['hire', 'add employee', 'new joiner'], href: '/employees', related: ['import-employees', 'invite-login'] }),
  guide('employees', 'import-employees', 'Import existing employees from a spreadsheet', 'Add many people at once from a template, checked row by row before anything is saved.', [
    ['Open Import employees', 'Employee management > Import employees.', '/employees/import'],
    ['Download the template', 'It has every column SampCrew reads, including one per leave type for opening balances.'],
    ['Fill it in', 'One row per person. Required columns are marked.'],
    ['Check the file', 'Upload it and press Check. Fix the rows with problems and check again.'],
    ['Import', 'Only rows that pass are imported. The result lists what was added.'],
  ], { audiences: HR, permission: 'employees:create', feature: 'core_hr.import', keywords: ['import', 'excel', 'csv', 'bulk', 'upload'], href: '/employees/import' }),
  faq('employees', 'effective-dated-changes', 'How do I change someone\'s job, department or manager?', 'Open the employee and change the job details. Job changes are effective-dated: pick the date the change takes effect. The history tab keeps every earlier value, and reports use the value valid on each date.', { audiences: HR, permission: 'employees:read', keywords: ['transfer', 'promotion', 'job change', 'manager change'], href: '/employees' }),
  guide('employees', 'invite-login', 'Give someone a login and an access level', 'Logins & access decides who can sign in and at which level.', [
    ['Open Logins & access', 'Employee management > Logins & access.', '/people'],
    ['Invite', 'Press Invite a colleague and enter their work email.'],
    ['Choose the level', 'Employee Workspace, HR Workspace (for the whole company or named HR Workspaces) or Super Workspace.'],
    ['Limit it (optional)', 'For HR Workspace, limit the access to HR Workspaces, legal entities, departments or areas.'],
    ['Send', 'They receive an email to set their password. Changes to access apply at their next request.'],
  ], { audiences: HR, permission: 'users:read', keywords: ['invite', 'login', 'access', 'user'], href: '/people', related: ['what-is-hr-workspace'] }),
  faq('employees', 'suspend-login', 'How do I stop someone from signing in?', 'Open Logins & access, find the person and suspend their login. Their employee record stays. Suspended logins do not count toward your Employee Workspace limit.', { audiences: HR, permission: 'users:read', keywords: ['suspend', 'block', 'deactivate', 'exit'], href: '/people' }),
  guide('employees', 'review-profile-updates', 'Review profile changes from employees', 'Employees update their own profile; the change waits for HR before it becomes the official record.', [
    ['Open Profile updates', 'Employee management > Profile updates.', '/profile/updates'],
    ['Open an update', 'Compare the old and new values and any proof attached.'],
    ['Decide', 'Approve to update the record at once, or reject or ask for more information with a remark the employee sees.'],
  ], { audiences: HR, permission: 'profiles:review', keywords: ['profile update', 'bank change', 'address change'], href: '/profile/updates' }),
  faq('employees', 'update-my-profile', 'How do I update my own details?', 'Open My profile, choose a section and press Update. Your change goes to HR for approval and your current details stay until HR approves. Bank and identity numbers are shown masked.', { keywords: ['profile', 'address', 'bank details', 'emergency contact'], href: '/profile' }),
  faq('employees', 'company-structure', 'What goes into Structure?', 'Structure holds your legal entities, business units, departments, locations, designations and grades, and shows the reporting tree. Set these up before hiring, because employee records pick from these lists.', { audiences: HR, permission: 'org:read', keywords: ['department', 'location', 'designation', 'org chart', 'legal entity'], href: '/organization' }),
  faq('employees', 'custom-fields', 'Can we add our own fields to employee records?', 'Yes. Custom fields lets the Super Workspace add fields such as blood group or T-shirt size, with validation and the places they are used. Archived fields keep their values.', { audiences: SUPER, permission: 'fields:manage', keywords: ['custom field', 'extra field'], href: '/settings/custom-fields' }),
  faq('employees', 'background-verification', 'How does background verification work?', 'HR opens a verification case for a person, chooses the checks and an agency, and uploads documents. The agency works on the case in its own portal; every step is recorded in the case history.', { audiences: HR, feature: 'background_verification', permission: 'bgv:view', keywords: ['bgv', 'verification', 'agency'], href: '/verification' }),

  // ============================================================================================ HR Workspaces & access
  faq('hr-workspaces', 'what-is-hr-workspace', 'What is an HR Workspace?', 'An HR Workspace is a unit inside your company, such as a branch, department or client team, with its own HR admins and a set of modules the Super Workspace gives it. Its admins reach only its people and none of the company-wide settings. Employees not in any HR Workspace stay in the central group, run by the Super Workspace and company-wide HR.', { audiences: HR, keywords: ['hr workspace', 'branch', 'unit', 'central group'], href: '/hr-workspaces', related: ['create-hr-workspace', 'feature-switches-levels'] }),
  guide('hr-workspaces', 'create-hr-workspace', 'Create an HR Workspace and add people', 'Split your company into HR Workspaces, each with its admins, modules and people.', [
    ['Open HR Workspaces', 'Employee management > HR Workspaces > New HR Workspace.', '/hr-workspaces'],
    ['Name it', 'Give it a name, kind and an optional limit on how many people it may hold. Your plan sets how many HR Workspaces you can have.'],
    ['Choose modules', 'Tick the company modules it may use and pass on to its people.'],
    ['Add admins', 'Choose the people who run it. They get the HR Workspace level for it.'],
    ['Move people in', 'From the central group, tick people and move them in. Each move is recorded with a reason.'],
  ], { audiences: SUPER, permission: 'hierarchy:manage', keywords: ['create hr workspace', 'move employees', 'transfer'], href: '/hr-workspaces' }),
  faq('hr-workspaces', 'access-levels', 'What can each level do?', 'Access levels lists what Super Workspace, HR Workspace and Employee Workspace may do in each module, and at what scope (own, team, department, entity or the whole company). Super Workspace always has everything. A person\'s level is set under Logins & access; designation and job title do not change it.', { audiences: HR, permission: 'roles:read', keywords: ['permissions', 'roles', 'access levels', 'scope'], href: '/settings/roles' }),
  faq('hr-workspaces', 'workspace-limits', 'Why can\'t I add another HR Workspace or login?', 'Your plan sets how many HR Workspaces and Employee Workspaces (people who can sign in) your company may have. The pages where you create them show used and allowed. Archive an unused HR Workspace or suspend old logins, or ask the Super Workspace to upgrade the plan in Plan & billing.', { audiences: HR, keywords: ['limit reached', 'workspace_limit_reached', '402', 'seats'], related: ['change-plan'] }),

  // ============================================================================================ Feature management
  faq('feature-management', 'feature-switches-levels', 'Who decides which features I can use?', 'Features flow down the levels:\n- SAMPLEDGE (Console) decides what your company holds, through your plan and its own switches.\n- The Super Workspace switches modules, pages and buttons on or off for the HR Workspace level and the Employee Workspace level.\n- An HR Workspace can switch Employee Workspace features off for its own people, within what the Super Workspace allowed.\n\nA feature switched off at any level disappears from the menu and its pages and API are closed. Nothing is deleted; switching it back on brings everything back.', { audiences: HR, keywords: ['feature management', 'modules', 'switch off', 'enable feature', 'hidden'], related: ['switch-features-super', 'why-cant-i-see-menu'] }),
  guide('feature-management', 'switch-features-super', 'Switch features on or off for HR and Employee Workspaces', 'Super Workspace Admin > Features shows each module and page with its state for each level.', [
    ['Open Super Workspace Admin', 'Administration > Super Workspace Admin > Features.', '/settings/hr-admin?tab=features'],
    ['Open a module', 'Each module lists its pages and buttons with Active, Inherited, Inactive or Restricted labels.'],
    ['Switch a level', 'Turn a page off for the HR Workspace level, the Employee Workspace level or both. Switching off asks you to confirm with two-step verification.'],
    ['Check the result', 'People see the change at their next request. The change is recorded in the audit trail.'],
  ], { audiences: SUPER, permission: 'modules:manage', keywords: ['feature', 'switch', 'help centre on off'], href: '/settings/hr-admin?tab=features' }),
  guide('feature-management', 'switch-features-hr', 'Choose Employee Workspace features for your people', 'HR Workspaces can switch features off for the people they look after, within what the Super Workspace allowed.', [
    ['Open Employee features', 'Employee management > Employee features.', '/employee-features'],
    ['Pick the scope', 'The central group or one of your HR Workspaces.'],
    ['Switch pages off or on', 'Only features your level was given can be switched.'],
  ], { audiences: HR, permission: 'modules:assign', keywords: ['employee features', 'switch'], href: '/employee-features' }),
  faq('feature-management', 'help-availability', 'Can we switch Help & Support on or off?', 'Yes. Help & Support has three parts: the help centre (guides, FAQs and tutorials), raising and tracking queries, and the queries inbox for those who answer. SAMPLEDGE controls them for your company; the Super Workspace switches them for the HR Workspace and Employee Workspace levels in Super Workspace Admin > Features (People module).', { audiences: SUPER, keywords: ['help centre', 'disable help', 'raise query off'], href: '/settings/hr-admin?tab=features' }),

  // ============================================================================================ Attendance
  guide('attendance', 'how-to-punch-in', 'Clock in and out', 'Record your working time on the web, the phone app, a site kiosk or an attendance machine.', [
    ['On the web', 'Press Clock in at the top of Home or on Attendance when you start; Clock out when you finish.', '/attendance'],
    ['On the phone', 'Open the Attendance tab and punch. If you are offline it is saved and sent when you are back online.'],
    ['At a kiosk', 'Scan the site\'s QR code with your phone and confirm the punch.'],
    ['Check the day', 'Attendance shows how each day was counted: present, half day, absent, leave or holiday.'],
  ], { feature: 'attendance_basic', permission: 'attendance:punch', keywords: ['punch', 'clock in', 'check in', 'mark attendance'], href: '/attendance', related: ['request-correction', 'punch-refused-location'] }),
  guide('attendance', 'request-correction', 'Fix a missing or wrong punch', 'Ask for a correction for any day; your approver decides it in Approvals.', [
    ['Open Attendance', 'My work > Attendance.', '/attendance'],
    ['Choose the day', 'Open the day with the missing or wrong punch.'],
    ['Request a correction', 'Give the right in and out times and a reason.'],
    ['Wait for approval', 'The day is recounted once it is approved. You are notified either way.'],
  ], { feature: 'attendance_basic', permission: 'attendance:punch', keywords: ['correction', 'regularise', 'missing punch', 'forgot to punch'], href: '/attendance' }),
  faq('attendance', 'how-day-counted', 'How is my day counted as present, half day or absent?', 'Attendance settings set your shift, the hours needed for a full and half day, grace minutes and weekly offs. SampCrew applies them to your punches, approved leave and holidays. Open a day to see the raw punches and the rules that decided it.', { feature: 'attendance_basic', keywords: ['half day', 'absent', 'present', 'status'], href: '/attendance' }),
  guide('attendance', 'review-team-attendance', 'Review attendance for the people you look after', 'Find exceptions every day and approve corrections.', [
    ['Open Team attendance', 'Attendance & time > Team attendance.', '/attendance/team'],
    ['Filter exceptions', 'Show missing punches, late or absent people for a day.'],
    ['Open a person', 'See their day in detail and the rules applied.'],
    ['Approve corrections', 'Correction requests wait for you in Approvals.', '/approvals'],
  ], { audiences: HR, feature: 'attendance_basic', permission: 'attendance:approve', keywords: ['team attendance', 'exceptions', 'register'], href: '/attendance/team' }),
  faq('attendance', 'all-employees-register', 'Where do I see attendance for everyone?', 'All employees attendance shows a month register for everyone you can see, and the HR Workspace and Employee Workspace attendance pages give dashboards by HR Workspace and person, with an Excel export. Employee Workspace members see only their own attendance.', { audiences: HR, feature: 'attendance_basic', permission: 'attendance:approve', keywords: ['register', 'monthly attendance', 'export attendance', 'excel'], href: '/attendance/register' }),
  guide('attendance', 'late-coming-penalties', 'Manage late coming reminders and penalties', 'See late arrivals, the reminders sent and the deductions payroll will make.', [
    ['Open Late coming & penalties', 'Attendance & time > Late coming & penalties.', '/attendance/late'],
    ['Pick a month', 'Each late day shows whether a reminder was sent.'],
    ['Act', 'Send a reminder, withdraw one sent in error, or waive a penalty with a reason.'],
  ], { audiences: HR, feature: 'attendance_basic', permission: 'attendance:approve', keywords: ['late', 'penalty', 'deduction', 'reminder'], href: '/attendance/late' }),
  guide('attendance', 'work-schedule', 'Mark holidays, weekly offs and work from home days', 'HR marks days for everyone, selected people or one person. Nobody is absent on a holiday or weekly off, and leave does not count them.', [
    ['Open Work schedule & holidays', 'Attendance & time > Work schedule & holidays.', '/attendance/schedule'],
    ['Add an entry', 'Choose Holiday, Weekly off, Work from home or Special working day, the dates or weekdays, and a reason.'],
    ['Choose who', 'Everyone you look after, or selected people (one person is a selection of one).'],
    ['Check a calendar', 'Pick a person to see their month with the entry applied, exactly as they see it.'],
  ], { audiences: HR, feature: 'attendance_basic', permission: 'shifts:manage', keywords: ['holiday', 'weekly off', 'wfh', 'work from home', 'schedule', 'special working day'], href: '/attendance/schedule' }),
  guide('attendance', 'attendance-settings', 'Set attendance rules', 'Shifts, punching rules, late-coming reminders, rewards, payroll locks and kiosks are set once in Attendance settings.', [
    ['Open Attendance settings', 'Attendance & time > Attendance settings.', '/settings/attendance'],
    ['Shifts and hours', 'Set shift times, full and half day hours, grace minutes and weekly offs.'],
    ['Punching rules', 'Choose where people may punch from (web, phone, kiosk, machines) and whether location is checked.'],
    ['Late coming', 'Set reminders and penalties.'],
    ['Payroll lock', 'Lock a month so attendance cannot change after payroll is run.'],
  ], { audiences: SUPER, feature: 'attendance_basic', permission: 'attendance:configure', keywords: ['attendance rules', 'shift', 'grace', 'weekly off'], href: '/settings/attendance' }),
  faq('attendance', 'shifts-rosters', 'How do shifts and rosters work?', 'Shifts shows your planned shifts and lets you ask a colleague to swap. People who schedule build a roster grid of who works which shift each day and publish it; everyone is notified of their shifts.', { feature: 'shift_scheduling', permission: 'shifts:read', keywords: ['roster', 'shift swap', 'schedule'], href: '/shifts' }),
  guide('attendance-devices', 'connect-attendance-machine', 'Connect a biometric or face attendance machine', 'Machines send punches straight to SampCrew.', [
    ['Open Attendance devices', 'Attendance & time > Attendance devices > Add machine.', '/settings/devices'],
    ['Follow the setup steps', 'Each machine type shows the server address and key to enter on the machine.'],
    ['Send a test punch', 'The log shows punches as they arrive.'],
    ['Map people', 'Map each employee to their user number on the machine.'],
  ], { audiences: SUPER, feature: 'attendance_advanced', permission: 'devices:manage', keywords: ['biometric', 'machine', 'zkteco', 'face', 'device'], href: '/settings/devices' }),
  faq('attendance-devices', 'qr-kiosk', 'How does the QR kiosk work?', 'A kiosk shows a QR code that changes often. People scan it with their phone to punch at that site. Set kiosks up in Attendance settings; geofences are set on each location under Structure.', { audiences: HR, feature: 'attendance_advanced', keywords: ['kiosk', 'qr code', 'site punch', 'geofence'], href: '/settings/attendance' }),
  fix('attendance', 'punch-refused-location', 'My punch was refused because of my location', 'Your company checks that phone punches are made at a work location.\n- Turn on location for SampCrew in your phone settings and try again outdoors or near a window.\n- Make sure you are inside the location\'s geofence; HR can see its radius under Structure > Locations.\n- If you work elsewhere today, punch anyway if allowed or ask for a correction afterwards.', { feature: 'attendance_basic', keywords: ['outside geofence', 'location', 'gps', 'punch refused'], related: ['request-correction'] }),

  // ============================================================================================ Leave
  guide('leave', 'how-to-apply-leave', 'Apply for leave', 'Ask for time off, attach a document if needed, and follow the decision.', [
    ['Open Leave', 'My work > Leave, or press Request time off in the Create menu.', '/leave'],
    ['Press Apply for leave', 'Choose the leave type. Your balance for it is shown.'],
    ['Choose the dates', 'Pick start and end dates, and half days if the type allows them.'],
    ['Add a reason and document', 'Some types ask for a document, such as a medical certificate.'],
    ['Send', 'The request goes to the approvers your company set. Follow it on the Leave page; you are notified of each decision.'],
  ], { feature: 'leave', permission: 'leave:request', keywords: ['apply leave', 'time off', 'holiday', 'vacation', 'sick leave'], href: '/leave', related: ['cancel-leave', 'leave-balance-wrong'] }),
  faq('leave', 'cancel-leave', 'Can I change or cancel my leave?', 'Yes. While a request waits for approval you can change or cancel it. Approved leave can be cancelled before it starts, and a change to approved leave goes for approval again. Open the request on the Leave page to do either.', { feature: 'leave', permission: 'leave:request', keywords: ['cancel leave', 'withdraw', 'change dates'], href: '/leave' }),
  faq('leave', 'leave-year-view', 'How do I see my leave for the whole year?', 'On the Leave page switch to Year view to see all twelve months, with holidays, approved and pending leave. Your balances per type are at the top.', { feature: 'leave', permission: 'leave:request', keywords: ['calendar', 'year view', 'holidays'], href: '/leave' }),
  faq('leave', 'who-approves-leave', 'Who approves my leave?', 'Each leave type has its approval route: your HR Workspace, the Super Workspace, or both in order, often after your reporting manager. The request page shows where it was sent and each decision with remarks.', { feature: 'leave', keywords: ['approver', 'leave approval', 'manager'], href: '/leave' }),
  guide('leave', 'create-leave-type', 'Create a leave type and its policy', 'The Super Workspace creates leave types, with their policy and approval route, in Leave management.', [
    ['Open Leave management', 'Attendance & time > Leave management > Leave types.', '/leave/manage'],
    ['Add a type', 'Pick a standard type (casual, sick, earned and more) or create your own with a code and colour.'],
    ['Set the policy', 'Yearly entitlement, accrual (monthly or quarterly), carry forward, half days, notice, documents and limits.'],
    ['Set approval', 'Choose HR Workspace, Super Workspace or both, and the order.'],
    ['Save', 'Every change is versioned; requests keep the rules they were made under.'],
  ], { audiences: SUPER, feature: 'leave', permission: 'leave:allocate', keywords: ['leave type', 'leave policy', 'accrual', 'carry forward'], href: '/leave/manage', related: ['allocate-leave'] }),
  guide('leave', 'allocate-leave', 'Allocate leave to people or HR Workspaces', 'Give leave types to employees, or make them available to HR Workspaces to allocate to their people.', [
    ['Open Leave management', 'Attendance & time > Leave management > Allocations.', '/leave/manage'],
    ['Choose the type', 'Pick a leave type the Super Workspace created.'],
    ['Choose who gets it', 'Employees (by department, location or people) or HR Workspaces. An HR Workspace allocates what it was given to its own people.'],
    ['Save', 'Balances appear for the people at once.'],
  ], { audiences: HR, feature: 'leave', permission: 'leave:allocate', keywords: ['allocate', 'assign leave', 'entitlement'], href: '/leave/manage' }),
  guide('leave', 'adjust-balance', 'Adjust someone\'s leave balance', 'Add or deduct days with a remark, for example to credit comp-off.', [
    ['Open Leave balances', 'Attendance & time > Leave balances.', '/leave/balances'],
    ['Find the person', 'Filter by department or search a name.'],
    ['Adjust', 'Press Adjust, choose the type, add or deduct days and write the remark (required; the person sees it).'],
    ['Check history', 'Adjustment history lists every change.'],
  ], { audiences: HR, feature: 'leave', permission: 'leave:approve', keywords: ['comp off', 'balance', 'credit leave', 'deduct'], href: '/leave/balances' }),
  guide('leave', 'holiday-calendars', 'Set up holiday calendars', 'Holidays per location or legal entity are added before the year starts.', [
    ['Open Holiday lists', 'Holidays > Holiday lists tab. Days marked on the Holiday calendar tab count too, for attendance, leave, payroll and Team Status.', '/holidays?tab=lists'],
    ['Add a calendar', 'Name it and choose the locations or entities it covers.'],
    ['Add holidays', 'Add each date with a name. Optional holidays can be marked.'],
  ], { audiences: SUPER, feature: 'leave', permission: 'leave:allocate', keywords: ['holiday', 'public holiday', 'calendar', 'holiday list'], href: '/holidays?tab=lists' }),
  fix('leave', 'leave-balance-wrong', 'My leave balance looks wrong', 'Balances come from your allocation, accrual and the requests you made.\n- Check that pending requests are counted as used until they are decided.\n- Accrual may add days monthly or quarterly, so early in the year you may not have the full year yet.\n- Open Leave and the type to see each credit and deduction.\n- If it is still wrong, ask HR: they can adjust the balance with a remark, or raise a query here.', { feature: 'leave', keywords: ['balance', 'wrong balance', 'missing leave'], related: ['adjust-balance', 'raise-a-query'] }),
  fix('leave', 'cannot-apply-leave', 'I cannot apply for a leave type', 'A type may be missing or refused because:\n- it was not allocated to you or your HR Workspace yet;\n- its policy needs notice days, a document or a minimum service period;\n- the dates overlap another request or a holiday;\n- the type is switched off for your level.\nThe form shows the reason when it refuses. Ask HR if the type should be available to you.', { feature: 'leave', keywords: ['leave refused', 'not allowed', 'leave type missing'] }),

  // ============================================================================================ Payroll
  faq('payroll', 'read-payslip', 'How do I read my payslip?', 'Open Payslips and choose a month. The payslip shows earnings, deductions, net pay and year-to-date totals; "How this was worked out" explains each line. Use Print for a paper or PDF copy. Payslips appear when payroll for the month is finalised.', { feature: 'payroll', permission: 'payslips:read', keywords: ['payslip', 'salary slip', 'net pay', 'deductions'], href: '/payslips' }),
  tutorial('payroll', 'run-payroll', 'Run monthly payroll', 'Start, compute, check and finalise a payroll run for one legal entity.', [
    ['Check salaries', 'Every employee needs a current salary. Add revisions under Salaries.', '/payroll/salaries'],
    ['Start a run', 'Payroll runs > New run, pick the month and legal entity.', '/payroll'],
    ['Compute', 'SampCrew uses attendance, leave, loss-of-pay days and adjustments.'],
    ['Review payslips', 'Open payslips with warnings, change loss-of-pay days or add one-off adjustments; the run recomputes.'],
    ['Send for approval', 'The approver finalises the run. Payslips are published to employees.'],
    ['Download files', 'Download the payroll register and the bank file for payment.'],
  ], { audiences: HR, feature: 'payroll', permission: 'payroll:read', keywords: ['payroll run', 'salary processing', 'bank file', 'register'], href: '/payroll' }),
  guide('payroll', 'salary-revision', 'Add a salary revision', 'Salaries are effective-dated annual CTC split into pay components.', [
    ['Open Salaries', 'Payroll > Salaries, then the employee.', '/payroll/salaries'],
    ['Add a revision', 'Enter the new CTC and the date it takes effect.'],
    ['Preview the split', 'Check the components before saving.'],
  ], { audiences: HR, feature: 'payroll', permission: 'payroll:read', keywords: ['ctc', 'increment', 'salary change', 'hike'], href: '/payroll/salaries' }),
  faq('payroll', 'payroll-settings', 'Where are statutory and pay component settings?', 'Payroll settings hold pay components, statutory schemes per country (India by default, with packs for the UK, US, UAE, Saudi Arabia, Qatar, Singapore and Australia, or a custom scheme) and payroll defaults. Changes apply to runs started afterwards.', { audiences: SUPER, feature: 'payroll', permission: 'payroll:configure', keywords: ['pf', 'esi', 'tax', 'statutory', 'components', 'country'], href: '/settings/payroll' }),
  faq('payroll', 'payroll-mfa', 'Why do payroll pages ask for two-step verification?', 'Pay figures are sensitive, so payroll pages need a session confirmed with two-step verification. If you have not turned it on yet, do it from Security.', { audiences: HR, feature: 'payroll', keywords: ['payroll mfa', 'verification'], related: ['enable-two-step'] }),

  // ============================================================================================ Expenses
  guide('expenses', 'claim-expense', 'Claim an expense', 'Get money back for work expenses with a receipt.', [
    ['Open Expenses', 'My work > Expenses > New claim.', '/expenses'],
    ['Fill it in', 'Category, date, amount and a short description.'],
    ['Attach the receipt', 'A photo or PDF of the receipt.'],
    ['Submit', 'Your approvers decide it. Approved claims are paid with your next salary.'],
  ], { feature: 'expenses', permission: 'expenses:submit', keywords: ['reimbursement', 'receipt', 'claim', 'travel'], href: '/expenses' }),

  // ============================================================================================ Recruitment
  tutorial('recruitment', 'hire-end-to-end', 'Hire someone from job requisition to offer', 'The full hiring flow in SampCrew.', [
    ['Open the job', 'Recruitment > Jobs lists the job requisitions you can see. Open one to check its role, headcount, skills and pay range.', '/recruitment'],
    ['Get it approved', 'Send it for approval; approvers decide it in Approvals.'],
    ['Publish the job', 'Publish it to your career site and share the link.'],
    ['Add candidates', 'Candidates apply online, or add them yourself or in bulk.', '/recruitment/candidates'],
    ['Interview', 'Schedule interviews; panel members submit scorecards under My interviews.', '/recruitment/interviews'],
    ['Compare and offer', 'Compare shortlisted candidates side by side, then make the offer and move them to Hired.'],
  ], { audiences: HR, feature: 'recruitment', permission: 'requisitions:read', keywords: ['hiring', 'job', 'ats', 'requisition', 'offer'], href: '/recruitment' }),
  faq('recruitment', 'pipeline-stages', 'How do I move candidates through the pipeline?', 'Open a job and drag candidates between stages on its board, or open a candidate and change the stage. Select several on Candidates to move, email or export them in bulk. Stages are set in Recruitment settings.', { audiences: HR, feature: 'recruitment', permission: 'candidates:read', keywords: ['pipeline', 'stage', 'kanban', 'move candidate'], href: '/recruitment/candidates' }),
  guide('recruitment', 'submit-scorecard', 'Submit an interview scorecard', 'Interview panel members rate the candidate after the interview.', [
    ['Open My interviews', 'Recruitment & ATS > My interviews.', '/recruitment/interviews'],
    ['Open the interview', 'See the role and the candidate\'s profile.'],
    ['Rate and recommend', 'Rate each skill with evidence and give your recommendation.'],
    ['Submit', 'Recruiters see your scorecard when comparing candidates.'],
  ], { feature: 'recruitment', permission: 'requisitions:read', keywords: ['scorecard', 'interview feedback', 'panel'], href: '/recruitment/interviews' }),
  faq('recruitment', 'recruitment-settings', 'What is in Recruitment settings?', 'Pipeline stages, sources, career site, offer templates and email templates used across hiring. Changes apply to new jobs and candidates.', { audiences: SUPER, feature: 'recruitment', permission: 'recruitment:configure', keywords: ['career site', 'stages', 'offer template'], href: '/settings/recruitment' }),
  faq('candidate-crm', 'what-is-candidate-crm', 'What is the Candidate CRM?', 'The Candidate CRM is your candidate database inside Recruitment & ATS: every candidate with a Candidate ID (CAN-…), their experience, pay, notice period, stage, recruiter, remarks, calls, follow-ups, documents and full timeline. The Super Workspace always has it and switches it on for each HR Workspace in CRM Settings.', { audiences: HR, feature: 'recruitment.crm', keywords: ['crm', 'candidate database', 'talent pool'], href: '/recruitment/crm' }),
  guide('candidate-crm', 'crm-add-candidate', 'Add a candidate to the CRM', 'Record a candidate with their details; duplicates are checked first.', [
    ['Open All candidates', 'Recruitment & ATS > Candidate CRM > Add candidate.', '/recruitment/crm/candidates/new'],
    ['Fill in details', 'Give an email or phone number, experience, pay, notice period, preferences and recruiter insights.'],
    ['Save', 'The candidate gets a Candidate ID. If a duplicate is found you can open the existing one instead.'],
  ], { audiences: HR, feature: 'recruitment.crm', keywords: ['add candidate', 'new candidate'], href: '/recruitment/crm/candidates' }),
  guide('candidate-crm', 'crm-follow-ups', 'Schedule and complete follow-ups', 'Never miss a call back: follow-ups remind you before they are due.', [
    ['Open a candidate', 'From All candidates or the pipeline.', '/recruitment/crm/candidates'],
    ['Schedule a follow-up', 'Choose the date, time and what to do. Log a call with its outcome at the same time if you like.'],
    ['Work the list', 'Follow-ups shows overdue, today and upcoming. Complete, reschedule or mark missed.', '/recruitment/crm/follow-ups'],
  ], { audiences: HR, feature: 'recruitment.crm', keywords: ['follow up', 'reminder', 'call back'], href: '/recruitment/crm/follow-ups' }),
  guide('candidate-crm', 'crm-import', 'Import candidates from Excel or CSV', 'Bring a spreadsheet of candidates in, with column matching and duplicate rules.', [
    ['Open Import', 'Candidate CRM > Import.', '/recruitment/crm/import'],
    ['Download the sample', 'Use it as a guide for your columns.'],
    ['Upload and match columns', 'SampCrew suggests a match for each column.'],
    ['Check every row', 'Choose what to do with duplicates, then import. Rows with problems go into an error report.'],
  ], { audiences: HR, feature: 'recruitment.crm', keywords: ['import candidates', 'excel', 'csv'], href: '/recruitment/crm/import' }),
  faq('candidate-crm', 'crm-access', 'Why can\'t my HR Workspace open the Candidate CRM?', 'The Super Workspace switches the CRM, and each of its powers (import, export, delete), on or off for each HR Workspace in Candidate CRM > Settings. Switching off keeps the data. Ask your Super Workspace to switch it on.', { audiences: HR, feature: 'recruitment', keywords: ['crm access', 'crm hidden'], href: '/recruitment/crm/settings' }),

  // ============================================================================================ Staffing
  guide('staffing', 'create-bid', 'Create and send a staffing bid', 'Price a staffing proposal, get it approved and send it to the client.', [
    ['Start a bid', 'Staffing bids > Quick Bid for a fast price, or New bid for the full editor.', '/staffing/bids'],
    ['Add roles', 'Pick the client and template, add roles with headcount, pay and bill rates. The margin updates as you type.'],
    ['Send for approval', 'Finance approves before the proposal can be sent.'],
    ['Email the proposal', 'The client accepts or declines online with a private link.'],
  ], { audiences: HR, feature: 'staffing_bids', permission: 'bids:read', keywords: ['bid', 'proposal', 'quote', 'margin', 'staffing'], href: '/staffing/bids' }),
  faq('staffing', 'rate-cards', 'What are rate cards and proposal templates?', 'Rate cards hold standard monthly pay and bill rates per role, for all clients or one client; picking one fills a bid\'s rates. Proposal templates hold the cover note, terms, validity and pricing defaults new bids start from; Quick Bid uses the default one.', { audiences: HR, feature: 'staffing_bids', permission: 'bids:read', keywords: ['rate card', 'template', 'bill rate'], href: '/staffing/rate-cards' }),

  // ============================================================================================ Performance
  faq('performance', 'set-goals', 'How do I set goals and check in?', 'Open Goals and press Set a goal: give it a period, weight and measurable key results. Add check-ins with your progress and confidence as you go; your manager sees every check-in.', { feature: 'performance', permission: 'performance:read', keywords: ['goals', 'okr', 'key results', 'check in'], href: '/goals' }),
  guide('performance', 'fill-appraisal', 'Complete your appraisal', 'Fill in your self-appraisal before the deadline; your manager and HR follow.', [
    ['Open Appraisal', 'My work > Appraisal, then the current cycle.', '/appraisal'],
    ['Answer each question', 'Pick a score for rated questions and add comments and written answers.'],
    ['Save drafts', 'Save as you go; nothing is shared until you submit.'],
    ['Submit', 'Your part locks. Your manager evaluates, HR reviews and you see the final result when HR shares it.'],
  ], { feature: 'performance', permission: 'performance:read', keywords: ['appraisal', 'self review', 'self appraisal', 'rating'], href: '/appraisal' }),
  tutorial('performance', 'run-appraisal-cycle', 'Build an appraisal form and launch a cycle', 'Set up appraisals for the whole company or a group.', [
    ['Open Appraisal forms & cycles', 'Performance & learning > Appraisal forms & cycles.', '/settings/appraisals'],
    ['Create a form', 'Start from a template or blank: sections, questions, weights, rating scale and performance categories.'],
    ['Create a cycle', 'Choose the form, period, people and deadlines for each stage.'],
    ['Launch', 'Appraisals are created for everyone in the cycle and they are notified.'],
    ['Review and share', 'HR reviews, then shares finalised results and closes the cycle.'],
  ], { audiences: HR, feature: 'performance', permission: 'performance:configure', keywords: ['appraisal cycle', 'review cycle', 'form builder'], href: '/settings/appraisals' }),
  faq('performance', 'review-cycles', 'What is the difference between Reviews and Appraisals?', 'Reviews are performance reviews with self, manager and peer feedback, run in review cycles. Appraisals are the scored yearly or half-yearly evaluation built from appraisal forms. Your company may use one or both.', { feature: 'performance', permission: 'performance:read', keywords: ['reviews', 'feedback', '360'], href: '/reviews' }),

  // ============================================================================================ Learning
  faq('learning', 'my-learning', 'Where are the courses assigned to me?', 'My learning lists the modules and learning paths assigned to you, with due dates and progress. Open one to start it; some have quizzes or assignments, and you can download a certificate when you complete it.', { feature: 'learning', permission: 'learning:read', keywords: ['course', 'training', 'certificate', 'quiz'], href: '/learning' }),
  tutorial('learning', 'create-learning-module', 'Create and assign a learning module', 'Build a module with lessons, quizzes and assignments and assign it to people.', [
    ['Open Learning management', 'Performance & learning > Learning management > New module.', '/learning/manage'],
    ['Add content', 'Lessons (text, video links, files), quizzes with a pass mark and assignments to review.'],
    ['Target it', 'Choose departments, designations, HR Workspaces or people, and the due date.'],
    ['Publish', 'People are notified and see it in My learning.'],
    ['Follow progress', 'Reports show completion, scores and overdue learners; review submitted assignments.'],
  ], { audiences: HR, feature: 'learning', permission: 'learning:manage', keywords: ['lms', 'module', 'assign training', 'quiz'], href: '/learning/manage' }),
  faq('learning', 'learning-paths', 'What is a learning path?', 'A learning path groups courses in order, such as an induction programme. HR builds paths under Learning paths (Course catalogue) and assigns them like a single course.', { audiences: HR, feature: 'learning', permission: 'learning:configure', keywords: ['learning path', 'catalogue', 'curriculum'], href: '/learning/catalogue' }),

  // ============================================================================================ Engagement
  faq('engagement', 'give-recognition', 'How do I thank a colleague?', 'Open Recognition, pick the person and a company value, say what they did and post it on the wall. They are notified.', { feature: 'engagement', permission: 'recognition:give', keywords: ['kudos', 'thanks', 'appreciation', 'recognition'], href: '/recognition' }),
  faq('engagement', 'answer-survey', 'Are surveys anonymous?', 'Anonymous surveys never show your name. Results for groups smaller than the anonymity threshold are hidden, so nobody can work out who answered. Open Surveys to answer the ones sent to you before they close.', { feature: 'engagement', permission: 'surveys:respond', keywords: ['survey', 'anonymous', 'pulse'], href: '/surveys' }),
  guide('engagement', 'run-survey', 'Run a survey', 'Ask a group questions and read the results by department.', [
    ['Open Survey results', 'Engagement & relations > Survey results > New survey.', '/surveys/manage'],
    ['Write questions', 'Add rating, choice and text questions.'],
    ['Choose the audience', 'Pick the people and an anonymity threshold.'],
    ['Open it', 'People are notified. Results update as answers come in.'],
  ], { audiences: HR, feature: 'engagement', permission: 'engagement:manage', keywords: ['survey', 'engagement', 'questionnaire'], href: '/surveys/manage' }),

  // ============================================================================================ Documents
  faq('documents', 'my-documents', 'Where are my documents?', 'Documents keeps your identity proofs, certificates, letters and other files, with their verification status. Upload what HR asks for, follow document requests and download what HR shared with you.', { permission: 'documents:read', feature: 'documents', keywords: ['documents', 'upload document', 'id proof', 'certificate'], href: '/documents' }),
  guide('documents', 'verify-documents', 'Verify or reject documents', 'HR checks uploaded documents and approves or rejects them with a comment.', [
    ['Open Documents', 'Find the person or the document request.', '/documents'],
    ['Open the document', 'Check the file and its details.'],
    ['Decide', 'Approve, or reject with a reason (required). The person sees your comment and can upload again.'],
  ], { audiences: HR, permission: 'documents:manage', feature: 'documents', keywords: ['verify document', 'reject document', 'document approval'], href: '/documents' }),
  faq('documents', 'document-access', 'Who can see employee documents?', 'Document access (Super Workspace) decides which levels and HR Workspaces may view, upload or verify each kind of document. Every download is recorded.', { audiences: SUPER, permission: 'documents:manage', feature: 'documents', keywords: ['document access', 'privacy', 'permissions'], href: '/settings/document-access' }),

  // ============================================================================================ Assets
  faq('assets', 'my-assets', 'How do I acknowledge a laptop or phone given to me?', 'My assets lists company assets given to you. Check each one and press Acknowledge. When you return it, HR records the return and its condition.', { feature: 'asset_management', permission: 'assets:view', keywords: ['laptop', 'asset', 'acknowledge', 'equipment'], href: '/assets/mine' }),
  guide('assets', 'assign-asset', 'Add and assign an asset', 'Keep track of who holds each company asset.', [
    ['Open Assets', 'Employee management > Assets > Add asset.', '/assets'],
    ['Describe it', 'Code, category, make, serial number, purchase and warranty details, and documents such as the invoice.'],
    ['Assign it', 'Choose the person and date. They are asked to acknowledge it.'],
    ['Record returns and repairs', 'The asset history keeps every change.'],
  ], { audiences: HR, feature: 'asset_management', permission: 'assets:view', keywords: ['inventory', 'assign laptop', 'asset register'], href: '/assets' }),

  // ============================================================================================ Onboarding
  guide('onboarding', 'onboarding-checklist', 'Build an onboarding checklist', 'Templates of tasks for HR, the manager and IT, copied onto each new joiner.', [
    ['Open Onboarding checklists', 'Employee management > Onboarding checklists.', '/settings/onboarding'],
    ['Create a template', 'Add tasks with who does each one and when, relative to the joining date.'],
    ['Use it', 'New employees get a copy when they are created. Changing a template does not change checklists already started.'],
  ], { audiences: HR, feature: 'onboarding', permission: 'employees:create', keywords: ['onboarding', 'joining', 'checklist', 'induction'], href: '/settings/onboarding' }),

  // ============================================================================================ Data import
  tutorial('data-import', 'data-import-wizard', 'Import data with the import wizard', 'Bring employees, attendance, leave balances and more in from Excel or CSV.', [
    ['Open Data import', 'Data import > New import.', '/imports/new'],
    ['Upload the file', 'Choose what you are importing and upload the spreadsheet.'],
    ['Match columns', 'SampCrew suggests a field for each column; create a new field if one is missing.'],
    ['Check problems', 'Every row is checked. Decide what to do with each problem row.'],
    ['Import', 'Finished imports are listed with what was added, changed or skipped.', '/imports'],
  ], { audiences: HR, feature: 'data_import', permission: 'imports:run', keywords: ['import', 'bulk upload', 'migration', 'excel'], href: '/imports' }),
  faq('data-import', 'master-data', 'What is master data?', 'Master data holds the lists other records pick from, such as designations, grades, banks and reasons, with a library of ready-made values. Change them in one place and every form uses the new values.', { audiences: HR, permission: 'org:read', feature: 'core_hr.master_data', keywords: ['master data', 'lists', 'dropdown values'], href: '/settings/master-data' }),

  // ============================================================================================ Analytics, AI, automation
  faq('analytics', 'hr-analytics', 'What does HR analytics show?', 'Live workforce numbers: headcount, joiners, leavers, attendance, leave, hiring and pay trends, calculated from live records when you open the page. Use the module tabs to switch.', { audiences: HR, permission: 'employees:read', feature: 'core_hr.analytics', keywords: ['analytics', 'reports', 'headcount', 'attrition'], href: '/insights' }),
  faq('analytics', 'workforce-universe', 'What is the Workforce Universe?', 'An interactive map of your workforce with skills, flows and locations. Switch lenses at the top, click a group to drill in, and build what-if scenarios to plan headcount and cost.', { audiences: HR, feature: 'workforce_universe', permission: 'employees:read', keywords: ['universe', 'workforce map', 'scenario'], href: '/insights/universe' }),
  faq('analytics', 'attrition-risk', 'How is attrition risk worked out?', 'A rules-based score from inputs such as tenure, pay changes, leave patterns and reviews. Open a person to see the reasons, talk to them or their manager, and record a review of what you did.', { audiences: HR, feature: 'workforce_analytics', permission: 'insights:attrition', keywords: ['attrition', 'flight risk', 'retention'], href: '/insights/attrition' }),
  tutorial('analytics', 'build-workflow', 'Build an automation workflow', 'Let SampCrew do repetitive work on its own, such as a welcome email when someone joins.', [
    ['Open Automation Studio', 'Analytics & AI > Automation Studio > New workflow.', '/automation/new'],
    ['Choose the trigger', 'What starts it, for example an employee joining or a leave request approved.'],
    ['Add steps', 'Send an email, create a task, post to Slack and more.'],
    ['Test it', 'Run it with sample values. It is saved inactive until you activate it.'],
    ['Activate and monitor', 'Workflow runs lists every run; open a failed one to see the step that failed and retry.', '/automation/runs'],
  ], { audiences: HR, feature: 'automation', permission: 'automation:manage', keywords: ['automation', 'workflow', 'trigger'], href: '/automation' }),
  faq('analytics', 'ai-settings', 'How is AI used in SampCrew?', 'AI features are off until your company switches them on in AI settings, where you choose what the assistant may do. AI activity records every request with who made it. SAMPLEDGE sets up the AI provider.', { audiences: SUPER, feature: 'ai_copilot', permission: 'ai:configure', keywords: ['ai', 'copilot', 'assistant'], href: '/settings/ai' }),

  // ============================================================================================ Compliance
  guide('compliance', 'privacy-request', 'Handle a privacy request', 'When someone asks for a copy of their data or for it to be erased.', [
    ['Log it', 'Compliance > Privacy requests > New request. Record who asked and what for.', '/privacy'],
    ['Prepare', 'For a copy, prepare and download the data. For erasure, review what would be removed.'],
    ['Complete', 'Confirm the erasure or send the copy, then close the request. Reject with a reason if it cannot be done.'],
  ], { audiences: HR, permission: 'privacy:manage', keywords: ['gdpr', 'dpdp', 'erase data', 'data copy'], href: '/privacy' }),
  faq('compliance', 'audit-trail', 'How do I find out who changed something?', 'Audit trail is a tamper-evident record of every change: who, what, when and from where. Filter by person, area or date, and open an event to see exactly what changed, before and after.', { audiences: HR, permission: 'audit:read', keywords: ['audit', 'history', 'who changed', 'log'], href: '/settings/audit' }),

  // ============================================================================================ Workspace settings
  faq('workspace-settings', 'workspace-defaults', 'Where do I change the company name, time zone or currency?', 'Workspace settings hold your organisation-wide defaults: name, time zone, currency, locale and brand colour. Legal entities and locations can override time zone and currency.', { audiences: SUPER, permission: 'tenant:read', keywords: ['company name', 'time zone', 'currency', 'logo'], href: '/settings/workspace' }),
  guide('workspace-settings', 'setup-sso', 'Set up single sign-on', 'Let people sign in with your company identity provider.', [
    ['Open Single sign-on', 'Administration > Single sign-on.', '/settings/single-sign-on'],
    ['Enter provider details', 'OIDC or SAML details from your identity provider.'],
    ['Test with one account', 'Make sure sign-in works before switching it on for everyone.'],
    ['Provision with SCIM (optional)', 'Create and remove users automatically from your directory.'],
  ], { audiences: SUPER, feature: 'sso', permission: 'security:manage', keywords: ['sso', 'saml', 'oidc', 'azure ad', 'okta', 'scim'], href: '/settings/single-sign-on' }),
  faq('workspace-settings', 'integrations', 'How do we connect SampCrew to other systems?', 'Integrations has API keys for your own systems, webhooks that post signed messages to your endpoint when something happens, and Slack for Automation Studio. Only workspace owners can change them.', { audiences: SUPER, feature: 'integrations_advanced', permission: 'integrations:manage', keywords: ['api', 'webhook', 'slack', 'integration'], href: '/settings/integrations' }),
  guide('workspace-settings', 'email-signature', 'Set up your Outlook email signature', 'Pick a design and keep it up to date in Outlook on your Windows computer.', [
    ['Open Email signature', 'You > Email signature.', '/settings/signature'],
    ['Choose a design', 'Pick one of 20 designs shown with your details.'],
    ['Customise', 'Colours, font, what is shown and your own links.'],
    ['Install', 'Download the setup file and open it on your Windows computer.'],
  ], { audiences: EVERYONE, feature: 'email_signatures', keywords: ['signature', 'outlook', 'email footer'], href: '/settings/signature' }),
  faq('workspace-settings', 'support-access', 'How do we let SAMPLEDGE support look at our workspace?', 'Support access lets the SAMPLEDGE support team see your workspace for a limited time and reason you choose. You can revoke it any time, and everything they do is audited.', { audiences: SUPER, permission: 'tenant:read', keywords: ['support access', 'grant access', 'sampledge'], href: '/settings/support' }),
  faq('workspace-settings', 'mobile-app-settings', 'Can we choose what the phone app shows?', 'Yes. Mobile app (Super Workspace) lets you choose the modules and tabs the central SampCrew app shows for each level, preview it and publish. The app only hides; it never gives access someone does not have.', { audiences: SUPER, permission: 'mobileapp:manage', keywords: ['mobile app config', 'phone tabs'], href: '/settings/mobile-app' }),

  // ============================================================================================ Billing
  faq('billing', 'change-plan', 'How do I change our plan or add seats?', 'Plan & billing shows your plan, seats in use, add-ons, invoices and every plan you can buy. Switch plan, start a free trial of a plan, add modules, and pay invoices online when SAMPLEDGE has set up Razorpay or Stripe. Enterprise is requested from SAMPLEDGE.', { audiences: SUPER, permission: 'billing:read', keywords: ['upgrade', 'plan', 'seats', 'pricing', 'subscription'], href: '/settings/billing' }),
  faq('billing', 'invoices', 'Where are our invoices?', 'Plan & billing lists every invoice with its status. Open one to download the GST invoice PDF or pay it online.', { audiences: SUPER, permission: 'billing:read', keywords: ['invoice', 'gst', 'payment', 'receipt'], href: '/settings/billing' }),
  fix('billing', 'workspace-read-only', 'Our workspace became read-only', 'A workspace turns read-only when an invoice stays unpaid past its due date. People can still sign in and read, but changes are refused. Pay the invoice in Plan & billing, or raise a query in Help & Support if you have already paid; SAMPLEDGE can lift the lock for 7 days.', { audiences: SUPER, keywords: ['locked', 'read only', 'unpaid', 'cannot save'], href: '/settings/billing', related: ['sampcrew-support-chat'] }),

  // ============================================================================================ Mobile
  faq('mobile', 'install-app', 'How do I get the SampCrew phone app?', 'Install SampCrew from the Play Store or App Store (your company may send you a link), open it and sign in with your work email and password. You can turn on fingerprint or face unlock after the first sign-in.', { keywords: ['android', 'iphone', 'ios', 'install', 'download app'], related: ['quickstart-employee'] }),
  faq('mobile', 'app-features', 'What can I do in the app?', 'Punch in and out (also offline), apply for and follow leave, read payslips and announcements, approve requests, follow tasks and reach Help & Support with the same guides and queries as on the web. What it shows follows your level and the features your company switched on.', { keywords: ['mobile features', 'app'] }),
  fix('mobile', 'app-stuck-loading', 'The app is stuck on the loading screen', 'Close the app fully and open it again. Check your internet connection. If it still does not open, update the app from the store, then sign in again. Your saved punches are kept and sent once you are back online.', { keywords: ['splash', 'loading', 'app not opening', 'crash'] }),
  fix('mobile', 'offline-punch', 'I punched while offline. Was it saved?', 'Yes. Punches made without a connection are kept on the phone (the Attendance tab shows a badge with how many are waiting) and sent with their original time once you are online.', { feature: 'attendance_basic', keywords: ['offline', 'no internet', 'queue'] }),

  // ============================================================================================ Help & Support
  guide('help-support', 'raise-a-query', 'Raise a query', 'When you cannot find an answer, ask the people who look after you. Every query gets a ticket ID you can follow.', [
    ['Open Help & Support', 'Press Help & Support in the menu, or the ? button at the top.', '/help'],
    ['Search first', 'Type your question or the error message. Most answers are already here.'],
    ['Press Raise a query', 'Choose a category (or Other), the page or feature it is about, a subject and a description.', '/help/queries/new'],
    ['Attach a screenshot', 'Add up to 5 files if they help explain the problem. Your name and email are filled in from your account.'],
    ['Submit and follow it', 'You get a ticket ID such as HQ-00012. Follow its status under My support requests; you are notified of every reply and status change.', '/help/queries'],
    ['Continue in SampConnect', 'Once SampConnect is set up for your company, the question becomes a SampConnect conversation with the people who answer it. Press Open in SampConnect on the request. If SampConnect is unavailable, the question is kept and joins SampConnect as soon as it is back.'],
  ], { keywords: ['raise query', 'ticket', 'support request', 'contact', 'other'], href: '/help/queries/new', related: ['where-does-my-query-go', 'query-statuses'] }),
  faq('help-support', 'where-does-my-query-go', 'Who answers my query?', 'Queries go to the level that looks after you:\n- Employee Workspace: the HR Workspace that runs your group (or company-wide HR for the central group).\n- HR Workspace: the Super Workspace.\n- Super Workspace: the SampCrew Console Admin team.\nSome categories (for example product problems) go straight to SampCrew. Whoever handles it can escalate it to the level above.', { keywords: ['who answers', 'routing', 'escalate'], related: ['raise-a-query'] }),
  faq('help-support', 'query-statuses', 'What do the question statuses mean?', '- Submitted: received, nobody has picked it up yet.\n- Under Review: someone is looking at it.\n- In Progress: someone is working on it.\n- Waiting for Information: the team needs something from you. Reply to move it on.\n- Resolved: the team thinks it is answered. You can reopen it for a while if it is not.\n- Closed: finished; submit a new question if you need more help.', { keywords: ['status', 'submitted', 'under review', 'waiting for information', 'resolved', 'closed'], href: '/help/queries', related: ['raise-a-query', 'reopen-query'] }),
  faq('help-support', 'reopen-query', 'My query was resolved but the problem is back. What can I do?', 'Open it under My queries and press Reopen with a note. You can reopen a resolved query for a number of days set by SampCrew (14 by default). After that, or once it is closed, raise a new query and mention the old ticket ID.', { keywords: ['reopen', 'not fixed', 'resolved'], href: '/help/queries' }),
  tutorial('help-support', 'answer-a-help-query', 'Answer queries in the inbox', 'For HR Workspace and Super Workspace: answer the queries raised by the people you look after.', [
    ['Open the queries inbox', 'Help & Support > Queries inbox. New queries are at the top, with unassigned ones marked.', '/help/inbox'],
    ['Assign it', 'Assign it to yourself or a colleague so others know it is taken. The status moves to In Progress.'],
    ['Reply', 'Write the answer and attach files. Your reply sets Awaiting User Response unless you choose another status. Add an internal note the person does not see if useful.'],
    ['Resolve', 'Set Resolved once it is answered. The person can reopen it for a while, or rate the answer.'],
    ['Escalate if needed', 'If it needs the level above, press Escalate with a reason. It moves to the Super Workspace or SampCrew.'],
  ], { audiences: HR, feature: 'core_hr.help_inbox', keywords: ['answer query', 'inbox', 'support queue', 'tickets'], href: '/help/inbox' }),
  tutorial('getting-started-employee', 'my-first-week', 'Your first week in SampCrew', 'A hands-on tour for the Employee Workspace: your profile, attendance, leave and payslips, one page at a time.', [
    ['Check your profile', 'Open My profile and check your contact, bank and ID details. Changes HR must approve show as pending.', '/profile'],
    ['Clock in', 'On Home or Attendance press Clock in when you start work, and Clock out when you finish.', '/attendance'],
    ['Look at your leave balances', 'Leave shows what you have left for each leave type and your requests.', '/leave'],
    ['Open your payslips', 'Payslips lists each month once payroll is finalised. Open one to download the PDF.', '/payslips'],
    ['Turn on notifications', 'Use the bell to see what needs you; install the phone app to get them as push notifications.', '/notifications'],
  ], { keywords: ['first week', 'tour', 'new joiner', 'onboarding', 'walkthrough'], href: '/', related: ['how-to-punch-in', 'how-to-apply-leave'] }),
  tutorial('help-support', 'raise-and-follow-query', 'Raise a query and follow it to the end', 'Practise the whole Raise a Query flow: write it, follow replies, then close or reopen it.', [
    ['Search first', 'Type your question in the Help & Support search; many answers are already there.', '/help'],
    ['Raise a Query', 'Choose a category (or Other), write a subject and description, and attach a screenshot if it helps.', '/help/queries/new'],
    ['Note your ticket ID', 'The confirmation shows a ticket ID such as HQ-00012. Quote it if you talk to HR about it.'],
    ['Follow the replies', 'My queries shows every query with its status. A reply marks it Awaiting User Response: answer to move it on.', '/help/queries'],
    ['Close, reopen or rate', 'Close it when sorted, reopen a resolved one within the allowed days, and rate the answer.'],
  ], { feature: 'core_hr.help_queries', keywords: ['raise query', 'ticket', 'follow query', 'practice'], href: '/help/queries', related: ['query-statuses', 'reopen-query'] }),
  faq('help-support', 'question-in-sampconnect', 'Where do I talk about my question?', 'In SampConnect. Each question gets one private SampConnect conversation with you and the people who answer it (your HR Workspace, Super Workspace or SampCrew Support). Nobody else in your company can see it. Press Open in SampConnect on the request.\n\nWhile SampConnect is being set up or cannot be reached, you can still submit questions and add information here: everything is kept and sent to the conversation, in order and only once, as soon as SampConnect is available. The status, ticket ID and history stay in Help & Support.', { keywords: ['sampconnect', 'conversation', 'reply', 'chat with support'], href: '/help/queries', related: ['raise-a-query', 'query-statuses'] }),
  faq('help-support', 'module-help', 'What is the help button beside a module?', 'Most modules have a small help button next to their title. It opens the help articles, FAQs and troubleshooting for that module only, with a search, so you do not have to search the whole help centre.', { keywords: ['help icon', 'contextual help', 'module help', 'i button'] }),
  faq('help-support', 'walkthroughs', 'What are walkthroughs?', 'The first time you open some modules, a short walkthrough points at the main buttons and explains what to do. Skip it any time. You can replay any walkthrough from Help & Support > Walkthroughs.', { keywords: ['walkthrough', 'tour', 'guide me', 'first time'], href: '/help/walkthroughs' }),
  faq('help-support', 'system-status', 'How do I know if a problem is already being fixed?', 'Help & Support > System status lists known issues the SampCrew team is working on, planned maintenance and recently fixed bugs, with updates. Serious ones also show as a banner at the top of the page.', { keywords: ['known issue', 'maintenance', 'outage', 'status', 'down'], href: '/help/status' }),
  guide('help-support', 'company-help-content', 'Publish help for your own company', 'Super Workspace: write FAQs and guides for your own people, when SampCrew has allowed it for your company.', [
    ['Open Help & Support > Company help', 'You see it only when SampCrew has switched it on for your company.', '/help/manage'],
    ['Write the article', 'Choose a category, the levels it is for (HR Workspace, Employee Workspace or both) and write it. Do not include personal details.'],
    ['Submit or publish', 'Depending on what SampCrew allowed, it is published at once or sent to SampCrew for approval. You are told when it is approved or sent back.'],
    ['Change or unpublish', 'You can edit, unpublish or delete your company\'s own articles. SampCrew articles cannot be changed from your workspace.'],
  ], { audiences: SUPER, keywords: ['company article', 'internal faq', 'publish help', 'organization help'], href: '/help/manage' }),
  faq('help-support', 'tutorial-progress', 'How do tutorials work?', 'Tutorials are step-by-step walkthroughs of important workflows. Each step has a Go to page button that opens the right page, and a tick to mark it done. Your progress is saved, so you can come back later and carry on.', { keywords: ['tutorial', 'walkthrough', 'interactive'] }),

  // ============================================================================================ Troubleshooting
  fix('troubleshooting', 'why-cant-i-see-menu', 'I cannot see a menu item or page', 'Menu items show only when all three are true:\n- your company\'s plan includes the module and SAMPLEDGE has it switched on;\n- your level has it switched on (the Super Workspace, or your HR Workspace, may have switched it off);\n- you hold the permission it needs.\nAsk your Super Workspace (or HR Workspace) which of these applies, or raise a query.', { keywords: ['missing menu', 'not visible', 'hidden page', 'no access', 'cannot find'], related: ['feature-switches-levels', 'raise-a-query'] }),
  fix('troubleshooting', 'no-access-page', 'I see "You do not have access" or a 403 error', 'The page or action needs a permission or level you do not have, or the feature was switched off for your level. If you think you should have it, ask your Super Workspace to check Logins & access, or raise a query with the page you tried to open.', { keywords: ['403', 'forbidden', 'no access', 'not allowed', 'permission denied'], related: ['why-cant-i-see-menu'] }),
  fix('troubleshooting', 'session-expired', 'I keep getting signed out', 'Sessions end after a period without activity and when your password or access changes. Sign in again. If it happens every few minutes, clear the site\'s cookies, check your computer\'s clock is right and make sure your browser accepts cookies for SampCrew.', { keywords: ['signed out', 'session expired', 'login loop', '401'] }),
  fix('troubleshooting', 'lost-authenticator', 'I lost the phone with my authenticator app', 'Use one of your recovery codes to sign in, then set up two-step verification again on your new phone from Security. If you have no recovery codes, ask your Super Workspace (or SAMPLEDGE for a Super Workspace) to reset your two-step verification.', { keywords: ['lost phone', 'mfa reset', 'authenticator', 'recovery code'], related: ['enable-two-step'] }),
  fix('troubleshooting', 'reset-email-not-arriving', 'The password reset email does not arrive', 'Check spam and the address you typed. Reset emails need email delivery set up for SampCrew; the Super Workspace can see every reset in Password resets, where "Email not set up" means SAMPLEDGE must set up email delivery first. Your Super Workspace can also set a temporary password for you.', { keywords: ['reset email', 'no email', 'forgot password'], related: ['forgot-password'] }),
  fix('troubleshooting', 'upload-refused', 'My file upload was refused', 'Files can be up to 10 MB, and must be a PDF, image (PNG, JPEG or WebP), Office document, text or CSV file whose content matches its type. Renaming a file to a different extension makes it fail the check. Reduce the size or export it again as PDF.', { keywords: ['upload failed', 'file too large', 'unsupported type', 'content mismatch'] }),
  fix('troubleshooting', 'mfa-required-error', 'An action fails with "two-step verification required"', 'Sensitive pages (payroll, billing, feature switches) need two-step verification. Turn it on in Security, then try again; you will be asked for the code in place.', { keywords: ['mfa_required', 'mfa required', 'verification required'], related: ['enable-two-step', 'mfa-step-up'] }),
  fix('troubleshooting', 'page-slow-or-error', 'A page shows "Something went wrong"', 'Reload the page. If it keeps happening, note what you were doing and the time, then raise a query with a screenshot. The team can find the error from the time and page.', { keywords: ['error', 'something went wrong', '500', 'crash', 'bug'], related: ['raise-a-query'] }),
  fix('troubleshooting', 'notifications-not-appearing', 'I do not get notifications', 'Check your notification settings first; most missing notifications are switched off there.', { keywords: ['no notifications', 'push not working', 'email not received'], href: '/settings/notifications', related: ['notification-preferences'], steps: [
    ['Check Settings > Notifications', 'Make sure in-app, push or email is on for that category.', '/settings/notifications'],
    ['Allow notifications on the device', 'Browser: allow notifications for the site. Phone: allow notifications for the SampCrew app.'],
    ['Check the bell', 'Everything also appears in the bell, even when push and email are off.', '/notifications'],
  ], trouble: { symptoms: ['No push messages on the phone', 'No emails for approvals or replies'], causes: ['The category is switched off in your settings', 'Notifications blocked on the device or browser', 'Your company\'s Mail setup is not working (emails only)'], resolution: 'verified', contactWhen: 'Submit a question if the bell shows the notification but email never arrives for anyone in your company (Mail setup may need fixing).' } }),
  fix('troubleshooting', 'report-not-downloading', 'An export or report does not download', 'Large exports are prepared first and then downloaded; your browser may also block the file.', { audiences: HR, keywords: ['export', 'excel', 'download', 'report'], steps: [
    ['Wait for it to finish', 'Big exports show progress; keep the page open until the file is offered.'],
    ['Allow downloads', 'If the browser blocks it, allow downloads (and pop-ups) for SampCrew and try again.'],
    ['Narrow it down', 'Choose a shorter date range or fewer people and export again.'],
  ], trouble: { symptoms: ['Nothing happens after pressing Export', 'The browser shows a blocked download'], causes: ['The browser blocked the download', 'A very large date range'], resolution: 'workaround', contactWhen: 'Submit a question with the page, date range and time if a small export also fails.' } }),
  fix('troubleshooting', 'video-not-playing', 'A training video does not play', 'Learning videos are streamed from SampCrew or the link the course uses.', { feature: 'learning', keywords: ['video', 'course video', 'not playing', 'learning'], steps: [
    ['Reload the lesson', 'Close and open the lesson again; a link that expired is renewed.'],
    ['Try another browser or network', 'Some office networks block video sites used by linked videos.'],
  ], trouble: { symptoms: ['A black video box', 'The video stops loading'], causes: ['An expired link', 'The network blocks the video host'], resolution: 'workaround', contactWhen: 'Tell the person who runs the course (HR Workspace) if it fails on two networks.' } }),
  fix('troubleshooting', 'profile-not-updating', 'My profile change does not show', 'Many profile fields need HR approval; the change shows once it is approved.', { keywords: ['profile', 'update', 'pending', 'approval'], href: '/profile', steps: [
    ['Look for Pending', 'My profile marks fields waiting for approval as pending.', '/profile'],
    ['Check Requests', 'The change is a profile request; you can follow or withdraw it there.', '/requests'],
  ], trouble: { symptoms: ['The old value is still shown after saving', 'A field shows Pending'], causes: ['The change is waiting for HR approval', 'HR sent it back with a reason'], resolution: 'verified', contactWhen: 'Ask your HR Workspace (Help requests) if a change stays pending for several days.' } }),
  fix('troubleshooting', 'leave-not-appearing', 'My leave application does not appear', 'Check My requests and the filters on Leave first.', { feature: 'leave', keywords: ['leave missing', 'leave not showing', 'application'], href: '/leave', related: ['cannot-apply-leave'], steps: [
    ['Open Leave > My requests', 'Clear any status or date filter.', '/leave'],
    ['Check for an error after submitting', 'If the form showed an error, the request was not saved; apply again.'],
  ], trouble: { symptoms: ['The request is not listed after applying'], causes: ['A filter hides it', 'The form refused it (for example not enough balance) and it was not saved'], resolution: 'verified', contactWhen: 'Ask your HR Workspace if it is still missing and you saw a confirmation.' } }),

  // ============================================================================================ Console Admin
  quick('console-start', 'quickstart-console', 'Quick start for Console Admin', 'Your first day in the SampCrew Console.', [
    ['Secure your account', 'Two-step verification is required for every Console action. Change your temporary password when asked.'],
    ['Look at the Overview', 'Workspaces, trials, subscriptions and revenue across all customers.', '/'],
    ['Open a workspace', 'Workspaces lists every customer with plan, status and seats.', '/tenants'],
    ['Answer support', 'Help queries has queries raised in the help centre; chat with a company from SampConnect (Chat with this Super Workspace).', '/help-queries'],
    ['Know your role', 'Super admin, Support, Billing operations and Viewer roles see different menus.'],
  ], { audiences: CONSOLE, keywords: ['console', 'start', 'admin'], related: ['console-roles'] }),
  faq('console-start', 'console-roles', 'What can each Console role do?', '- Super admin: everything, including Console admins, integrations, plans and Help content.\n- Support: workspaces (read), help queries, health and audit.\n- Billing operations: billing, plans and revenue.\n- Viewer: read-only overview, billing and health.', { audiences: CONSOLE, keywords: ['console roles', 'capabilities', 'permissions'], href: '/admins' }),
  guide('console-companies', 'console-create-workspace', 'Create a workspace for a customer', 'Set up a new company with its plan and first Super Workspace.', [
    ['Open Workspaces', 'Press New workspace.', '/tenants'],
    ['Company details', 'Name, slug, country and the first Super Workspace person\'s email.'],
    ['Plan', 'Choose the plan, seats, billing period and an optional trial.'],
    ['Create', 'The Super Workspace receives an invitation to sign in.'],
  ], { audiences: CONSOLE, keywords: ['new tenant', 'new customer', 'create workspace'], href: '/tenants' }),
  faq('console-companies', 'console-tenant-users', 'How do I help a customer with a login?', 'Open the workspace > Users. Reset a password, force a password change, lock or unlock a login, or sign someone out everywhere. A reason is required and recorded in both audit trails.', { audiences: CONSOLE, keywords: ['reset password', 'unlock user', 'login help'], href: '/tenants' }),
  faq('console-companies', 'console-suspend', 'How do I suspend a workspace?', 'Open the workspace and choose Suspend with a reason. People cannot sign in until it is reactivated. The change is recorded in the platform audit and the customer\'s audit trail.', { audiences: CONSOLE, keywords: ['suspend', 'deactivate tenant'], href: '/tenants' }),
  faq('console-plans', 'console-plans', 'How do plans work?', 'Plans & pricing defines each plan\'s modules, limits (employees, HR Workspaces, Employee Workspaces) and prices per currency. A customer\'s features come from their plan, add-ons, deals and Console overrides, worked out on every request.', { audiences: CONSOLE, keywords: ['plans', 'pricing', 'limits', 'modules'], href: '/plans' }),
  faq('console-plans', 'console-billing', 'What is in Billing & revenue?', 'MRR and ARR, every invoice, the add-on catalogue, coupon codes, seller details and GST, reminders, and notifications from Razorpay and Stripe. Record bank transfers with Mark paid. Payment keys are kept in Integrations.', { audiences: CONSOLE, keywords: ['revenue', 'mrr', 'invoices', 'coupons', 'razorpay', 'stripe'], href: '/billing' }),
  faq('console-features', 'console-feature-management', 'How do I switch a feature off for every company or one company?', 'Feature management (Console) switches each module and page for the whole application: new features start Pending until you activate them. For one company, open the workspace > Features & permissions and use the Pages and buttons board. Company admins then decide within what you allowed.', { audiences: CONSOLE, keywords: ['feature flags', 'pending', 'activate', 'per company'], href: '/features' }),
  faq('console-features', 'console-help-availability', 'How do I control Help & Support for a company?', 'Help & Support has three parts in the People module: Help centre (guides, FAQs and tutorials), Raise and track queries, and Queries inbox. Switch them for every company in Feature management, or for one company in its Features & permissions board. The Super Workspace then switches them for HR and Employee Workspace levels.', { audiences: CONSOLE, keywords: ['help centre on off', 'disable queries'], href: '/features' }),
  guide('console-support', 'console-support-inbox', 'Chat with a Super Workspace', 'Chats with each company happen in SampConnect, where Console Admins are guests of the company.', [
    ['Open SampConnect', 'Console > SampConnect lists every company that has SampConnect.', '/sam-connect'],
    ['Chat', 'Press Chat on a company (or Chat with this Super Workspace on its workspace). SampConnect opens in a new tab, on your chat with the company\'s Super Workspace.'],
    ['Messages stay in SampConnect', 'SampCrew keeps no copy of chats. Help queries still arrive in Help queries.'],
  ], { audiences: CONSOLE, keywords: ['support inbox', 'chat', 'customer'], href: '/sam-connect' }),
  tutorial('console-support', 'console-help-queries', 'Handle help queries from Super Workspaces', 'Queries raised in the help centre by Super Workspaces, and escalated from HR Workspaces, come to the Console team.', [
    ['Open Help queries', 'The list shows every company\'s queries with status, category and assignee.', '/help-queries'],
    ['Assign', 'Assign a query to yourself or another Console Admin.'],
    ['Reply or ask for more', 'Reply sets Awaiting User Response by default. Add internal notes the company does not see.'],
    ['Update the status', 'Move it to In Progress, Resolved or Closed. The raiser is notified of each change.'],
  ], { audiences: CONSOLE, keywords: ['help queries', 'tickets', 'support queue'], href: '/help-queries' }),
  tutorial('console-help', 'console-write-article', 'Add a FAQ, guide or tutorial', 'Write new help content when a feature changes or is added.', [
    ['Open Help content', 'Help content > Articles > New article.', '/help-content'],
    ['Choose the kind and category', 'FAQ, Guide, Tutorial, Troubleshooting or Quick start, in a category or subcategory.'],
    ['Write it', 'Title, summary and body. Guides and tutorials have steps, each with an optional page link.'],
    ['Target it', 'Choose the levels (Console Admin, Super, HR, Employee Workspace), and optionally the feature and permission it needs. People without them never see it.'],
    ['Publish or save as draft', 'Drafts are only visible here. Publish when ready; unpublish any time.'],
  ], { audiences: CONSOLE, keywords: ['write article', 'new faq', 'help content', 'cms'], href: '/help-content' }),
  faq('console-help', 'console-builtin-content', 'What happens to built-in help content when SampCrew is updated?', 'SampCrew comes with a built-in library. Updates add new built-in articles and refresh ones you have not touched. Once you edit, unpublish or delete a built-in article or category, updates leave it as you set it.', { audiences: CONSOLE, keywords: ['built in', 'library', 'update', 'seed'], href: '/help-content' }),
  guide('console-help', 'console-query-categories', 'Manage query categories and settings', 'Choose what people pick from when they raise a query, and how queries behave.', [
    ['Open Help content > Query categories', 'Add, rename, reorder or switch off categories. Other is always last and cannot be removed.', '/help-content?tab=categories'],
    ['Send some straight to SampCrew', 'Tick "Goes to SampCrew Support" for categories such as product problems.'],
    ['Settings', 'Allow attachments, how many days a resolved query may be reopened, whether handlers may escalate, and the welcome text.', '/help-content?tab=settings'],
  ], { audiences: CONSOLE, keywords: ['query categories', 'other', 'settings', 'attachments'], href: '/help-content' }),
  faq('console-platform', 'console-admins', 'How do I add another Console Admin?', 'Console admins (Super admin only) lets you invite an admin with a role, reset their password or disable them. Every admin must use two-step verification. If everyone is locked out, the recovery command on the server (pnpm db:admin) creates or resets one.', { audiences: CONSOLE, keywords: ['console admin', 'invite admin', 'recovery'], href: '/admins' }),
  faq('console-platform', 'console-integrations', 'Where are API keys for email, payments and AI?', 'Integrations keeps every key in the database: email delivery, Razorpay and Stripe, AI provider and more. The server\'s .env file only holds the database connection.', { audiences: CONSOLE, keywords: ['integrations', 'smtp', 'api keys', 'razorpay'], href: '/integrations' }),
  faq('console-platform', 'console-health', 'How do I check the system is healthy?', 'System health shows the API, database replication, backups (including point-in-time backups) and background jobs. Platform audit records every Console action.', { audiences: CONSOLE, keywords: ['health', 'backups', 'status', 'audit'], href: '/health' }),
  faq('console-platform', 'console-statutory-packs', 'What are payroll country packs?', 'Payroll country packs hold the statutory rules (contributions, taxes, limits) for each supported country. Companies pick them in Payroll settings; India is the default.', { audiences: CONSOLE, keywords: ['statutory', 'country pack', 'payroll rules'], href: '/statutory-packs' }),
  // ---------------------------------------------------------------------------------- public Help & Support
  // Feature briefs: one per part of SampCrew, for the "Our features" showcase on the public page.
  brief('core-people', 'Employee records & structure', 'One record for every person: personal and job details, documents, reporting lines, departments, locations and legal entities, with custom fields for anything your company tracks.', 'users', ['employee records', 'org chart', 'hire', 'custom fields']),
  brief('leave-brief', 'Leave management', 'Standard and custom leave types, allocations, balances and a year view. People apply in two taps; approvals go to the right level, with policies scoped by HR Workspace, department or location.', 'calendar', ['leave', 'time off', 'holidays', 'balances']),
  brief('attendance-brief', 'Attendance & time', 'Punch in from the web, phone, QR kiosk or biometric machine, with geofences, shifts, late-coming rules, corrections and monthly registers you can export to Excel.', 'clock', ['attendance', 'punch', 'biometric', 'shifts']),
  brief('payroll-brief', 'Payroll & payslips', 'Salary structures, monthly payroll runs and payslips, with statutory packs for India, the UK, the US, the UAE, Saudi Arabia, Qatar, Singapore and Australia, and a custom scheme for any other country.', 'wallet', ['payroll', 'payslip', 'salary', 'statutory']),
  brief('recruitment-brief', 'Recruitment, ATS & Candidate CRM', 'Job requisitions, a careers page, pipelines you drag candidates through, interviews, offers and a candidate database with follow-ups, imports and exports.', 'briefcase', ['recruitment', 'ats', 'candidates', 'hiring']),
  brief('performance-brief', 'Performance & appraisals', 'Goals, review cycles, appraisal forms and reward payouts, so every review is fair, on time and on record.', 'target', ['performance', 'appraisal', 'goals', 'reviews']),
  brief('learning-brief', 'Learning & development', 'Courses, learning paths, quizzes, assignments and certificates, with progress for each person and team.', 'graduation', ['learning', 'lms', 'courses', 'training']),
  brief('communication-brief', 'Communication & announcements', 'SampConnect for chat, calls and meetings, plus announcements and one notification centre with sound, push and email, so nobody misses what matters.', 'messages', ['communication', 'chat', 'announcements', 'notifications']),
  brief('documents-brief', 'Documents & verification', 'Collect, approve and store documents with comments and reasons, and run background verification with outside agencies.', 'file', ['documents', 'bgv', 'verification']),
  brief('expenses-assets-brief', 'Expenses & assets', 'Expense claims with receipts and approvals, and a register of every laptop, phone and asset and who holds it.', 'receipt', ['expenses', 'claims', 'assets']),
  brief('engagement-brief', 'Recognition & surveys', 'Thank colleagues in public, run pulse and engagement surveys, and see how your people really feel.', 'heart', ['recognition', 'surveys', 'engagement']),
  brief('analytics-brief', 'Analytics, AI & automation', 'Dashboards for every level, attrition risk, Workforce Universe and Automation Studio, so routine HR work runs by itself.', 'chart', ['analytics', 'ai', 'automation', 'dashboards']),
  brief('levels-brief', 'Four levels, one platform', 'SampCrew Console for the SAMPLEDGE team, a Super Workspace for each company, HR Workspaces for its departments or branches, and an Employee Workspace for everyone. Each level switches features on or off for the levels below it.', 'network', ['levels', 'super workspace', 'hr workspace', 'employee workspace']),
  brief('mobile-brief', 'SampCrew on your phone', 'The Android and iPhone app has attendance, leave, payslips, approvals and notifications, with the same sign-in as the web.', 'phone', ['mobile', 'app', 'android', 'iphone']),

  // Articles: offerings, facilities, security and getting started.
  article('about-sampcrew', 'sampcrew-overview', 'What is SampCrew?', 'sparkles', 'SampCrew by SAMPLEDGE is one place to run everything about your people: hiring, records, attendance, leave, payroll, performance, learning and communication. People, simplified.\n\nIt is built for companies of every size, from a team of ten to groups with many branches and legal entities.\n\n- One record for every person, shared by every module\n- Four levels (Console, Super Workspace, HR Workspace, Employee Workspace), each seeing exactly what it should\n- The same experience on the web and on Android and iPhone\n- Your data in your own self-hosted database, backed up and audited', ['about', 'what is', 'overview', 'sampledge']),
  article('about-sampcrew', 'our-offerings', 'Our offerings', 'briefcase', 'SampCrew comes as plans that grow with you, and add-ons you switch on when you need them.\n\n- Core HR in every plan: employee records, structure, documents, Help & Support and the phone app\n- Modules by plan: leave, attendance, payroll, recruitment, performance, learning, engagement, expenses, assets and analytics\n- Add-ons: extra seats, payroll for more countries, biometric machines, AI and automation\n- Free trials: try a plan or an add-on before you buy it\n- Set-up help: data import from Excel or CSV and guided set-up for your first HR Workspace', ['offerings', 'plans', 'modules', 'add-ons', 'pricing']),
  article('about-sampcrew', 'our-facilities', 'Facilities and support we provide', 'headset', 'Everyone who uses SampCrew can get help in the way that suits them.\n\n- This Help & Support centre, with feature briefs, FAQs, guides and step-by-step tutorials\n- An "i" help icon next to fields and pages inside the app\n- Raise a Query from inside SampCrew: you get a ticket ID and replies by notification and email\n- Queries go to the right level: your HR Workspace, your Super Workspace, then the SampCrew team\n- Live support chat between your Super Workspace and the SampCrew team', ['facilities', 'support', 'help', 'contact', 'ticket']),
  article('security-trust', 'how-we-protect-data', 'How we protect your data', 'shield', 'Security is part of every screen in SampCrew.\n\n- Passwords are stored as strong one-way hashes and sign-in attempts are rate limited\n- Two-step verification for every level, required for every SampCrew Console admin\n- Sensitive fields such as bank details are encrypted in the database\n- Each company only ever reaches its own data; every request is checked on the server\n- Every sign-in and every change is recorded in an audit trail\n- Point-in-time backups with an off-site copy', ['security', 'privacy', 'encryption', 'backup', 'audit']),
  article('signing-in', 'which-sign-in-page', 'Which sign-in page do I use?', 'globe', 'SampCrew has one sign-in page for every company and level. Use your work email and password; SampCrew opens the workspace you belong to.\n\n- Super Workspace, HR Workspace and Employee Workspace all sign in on the same page, and each sees its own welcome\n- If you belong to more than one company, you choose which one after signing in\n- Companies with single sign-on show a "Sign in with single sign-on" button\n- The SampCrew Console has its own address, for SAMPLEDGE staff only', ['sign in', 'login page', 'address', 'url', 'workspace']),

  // Public FAQs
  pfaq('signing-in', 'public-forgot-password', 'I forgot my password. What do I do?', 'Choose "Forgot password?" under the password box on the sign-in page. Enter your work email and we send you a 6-digit code. Enter the code with a new password and sign in. The code works once and expires after a short time. On the phone app it is the same link under the password.', ['forgot password', 'reset password', 'lost password', 'cannot sign in']),
  pfaq('signing-in', 'public-show-password', 'How can I check the password I typed?', 'Select the eye button at the right of the password box to show what you typed, and select it again to hide it. It is on every sign-in, reset and change-password form, on the web and on the phone app.', ['show password', 'eye', 'hidden password', 'typo']),
  pfaq('signing-in', 'public-no-account', 'How do I get a SampCrew account?', 'Your company creates it. When your HR Workspace adds you, you get an email invitation or a temporary password. If your company is new to SampCrew, the person setting it up creates the workspace with "Create a workspace" on the sign-in page.', ['account', 'invitation', 'join', 'register', 'sign up']),
  pfaq('signing-in', 'public-two-step', 'What is two-step verification?', 'After your password, SampCrew asks for a 6-digit code from an authenticator app on your phone. Even someone who knows your password cannot sign in without it. Turn it on in Settings > Security once you are signed in.', ['two step', 'mfa', '2fa', 'authenticator', 'code']),
  pfaq('signing-in', 'public-locked-out', 'My sign-in keeps failing. Why?', 'Check that you use your work email and that Caps Lock is off; the eye button shows what you typed. After several wrong tries SampCrew pauses sign-in for a few minutes to protect you. If your account was switched off or your company uses single sign-on, ask your HR Workspace.', ['login failed', 'wrong password', 'locked', 'too many attempts']),
  pfaq('signing-in', 'public-light-dark', 'Can I change the colours of the sign-in page?', 'Yes. Use the sun and moon buttons at the top of the sign-in page for light or dark mode, and "Colours" to choose a palette. Your choice is remembered on that device.', ['dark mode', 'light mode', 'theme', 'colours', 'palette']),
  pfaq('about-sampcrew', 'public-who-for', 'Who is SampCrew for?', 'Any company that wants one simple place for its people: start-ups, growing companies and groups with many branches. Super Workspace runs the company, HR Workspaces run departments or branches, and every employee gets their own Employee Workspace.', ['who', 'company size', 'industries']),
  pfaq('about-sampcrew', 'public-levels', 'What are Super Workspace, HR Workspace and Employee Workspace?', 'They are the levels of SampCrew. The Super Workspace controls the whole company and decides which features each HR Workspace has. An HR Workspace looks after the people of its department or branch. The Employee Workspace is your own self-service: attendance, leave, payslips, requests and profile.', ['levels', 'super workspace', 'hr workspace', 'employee workspace']),
  pfaq('about-sampcrew', 'public-mobile-app', 'Is there a phone app?', 'Yes, SampCrew works on Android and iPhone with the same sign-in. Punch attendance, apply for leave, see payslips, approve requests and get notifications on your phone.', ['mobile app', 'android', 'iphone', 'download']),
  pfaq('plans-support', 'public-free-trial', 'Can we try SampCrew before buying?', 'Yes. Plans and add-ons such as payroll can start with a free trial. Your Super Workspace sees the trial days left in Plan & billing and can upgrade at any time without losing data.', ['trial', 'free', 'demo', 'try']),
  pfaq('plans-support', 'public-billing-questions', 'Who answers billing questions?', 'The SampCrew team. Your Super Workspace raises a query under "Plan & billing" in Help & Support, or uses the support chat with SampCrew. Invoices, including GST invoices, are in Plan & billing.', ['billing', 'invoice', 'payment', 'gst']),
  pfaq('plans-support', 'public-contact-support', 'How do I contact support?', 'Sign in and open Help & Support, then choose Raise a Query. Pick a category, describe the problem and attach a screenshot if it helps. You get a ticket ID and are told about every reply. If you cannot sign in, ask your HR Workspace or use Forgot password.', ['contact', 'support', 'raise query', 'ticket', 'help']),
  pfaq('security-trust', 'public-data-location', 'Where is our data stored?', 'In SampCrew\'s own self-hosted database, with point-in-time backups and an off-site copy. Each company\'s data is kept apart from every other company\'s and is checked on every request.', ['data location', 'hosting', 'database', 'backup']),
  pfaq('security-trust', 'public-who-sees-what', 'Who can see my personal details?', 'Only the people your company allows. Your HR Workspace sees the people it looks after, and the Super Workspace sees the company. SampCrew Console staff see company names and settings, not your personal records. Every view of sensitive data and every change is audited.', ['privacy', 'personal data', 'who can see', 'access']),

  // Public guides
  guide('signing-in', 'public-reset-password-guide', 'Reset your password', 'Get back in with a code sent to your work email.', [
    ['Open Forgot password', 'Under the password box on the sign-in page, choose "Forgot password?".', '/forgot-password'],
    ['Enter your work email', 'We send a 6-digit code to it. Check your spam folder if it does not arrive within a minute.'],
    ['Enter the code and a new password', 'Use 12 or more characters with three of: lowercase, uppercase, numbers and symbols. The eye button shows what you typed.'],
    ['Sign in', 'Sign in with your new password on the web or the phone app.'],
  ], { audiences: PUBLIC, icon: 'key', keywords: ['forgot password', 'reset', 'code'], related: ['public-forgot-password'] }),
  guide('signing-in', 'public-first-sign-in', 'Sign in for the first time', 'From your invitation to your own Employee Workspace.', [
    ['Open your invitation', 'Use the link in the email from your company, or the sign-in page with the temporary password HR gave you.', '/login'],
    ['Choose your password', 'With a temporary password you are asked to choose your own straight away.'],
    ['Turn on two-step verification', 'Settings > Security. It keeps your account safe even if your password leaks.'],
    ['Install the phone app', 'Sign in with the same email and password on Android or iPhone.'],
  ], { audiences: PUBLIC, icon: 'rocket', keywords: ['first time', 'invitation', 'new joiner', 'welcome'], related: ['public-no-account'] }),
];

/** Categories people choose from when raising a query. "other" is required and always last. */
export const HELP_QUERY_CATEGORY_SEED: { key: string; label: string; description: string; toConsole: boolean; sort: number }[] = [
  { key: 'account', label: 'Account, sign-in & security', description: 'Passwords, two-step verification, sessions and access.', toConsole: false, sort: 10 },
  { key: 'people', label: 'Employee records & profile', description: 'Employee details, profile updates, structure and logins.', toConsole: false, sort: 20 },
  { key: 'attendance', label: 'Attendance & shifts', description: 'Punches, corrections, late coming, shifts and machines.', toConsole: false, sort: 30 },
  { key: 'leave', label: 'Leave', description: 'Applying, balances, leave types and approvals.', toConsole: false, sort: 40 },
  { key: 'payroll', label: 'Payroll, payslips & expenses', description: 'Payslips, salaries, payroll runs and expense claims.', toConsole: false, sort: 50 },
  { key: 'recruitment', label: 'Recruitment & Candidate CRM', description: 'Jobs, candidates, interviews and the CRM.', toConsole: false, sort: 60 },
  { key: 'performance-learning', label: 'Performance & learning', description: 'Goals, appraisals, reviews and courses.', toConsole: false, sort: 70 },
  { key: 'communication', label: 'Communication & announcements', description: 'SampConnect, announcements and notifications.', toConsole: false, sort: 80 },
  { key: 'mobile', label: 'Mobile app', description: 'Installing, signing in and using the phone app.', toConsole: false, sort: 90 },
  { key: 'access-features', label: 'Access & features', description: 'Missing menus, permissions and feature switches.', toConsole: false, sort: 100 },
  { key: 'billing', label: 'Plan & billing', description: 'Plans, seats, invoices and payments (answered by SampCrew).', toConsole: true, sort: 110 },
  { key: 'bug', label: 'Something is not working (SampCrew product)', description: 'An error or a problem with SampCrew itself (answered by SampCrew).', toConsole: true, sort: 120 },
  { key: 'feedback', label: 'Suggestion or feedback', description: 'An idea to make SampCrew better.', toConsole: false, sort: 130 },
  { key: 'other', label: 'Other', description: 'Anything that does not fit the categories above.', toConsole: false, sort: 10000 },
];

// ------------------------------------------------------------------------------------------------------ walkthroughs

export interface LibWalkthrough {
  key: string;
  title: string;
  route: string;
  feature?: string;
  audiences: ('super' | 'hr' | 'employee')[];
  steps: { target: string; title: string; body: string }[];
}

const ALL_LEVELS: LibWalkthrough['audiences'] = ['super', 'hr', 'employee'];

/**
 * First-use walkthroughs: shown once per person the first time they open the page (and again when the steps change).
 * A step's target is a data-tour name on the page; a step without one (or whose element is not on the page) shows
 * as a card in the middle. A Console Admin can change, switch off or add walkthroughs in Help content > Walkthroughs.
 */
export const HELP_WALKTHROUGHS: LibWalkthrough[] = [
  { key: 'help-centre', title: 'Help & Support', route: '/help', audiences: ALL_LEVELS, steps: [
    { target: 'help-search', title: 'Search first', body: 'Type a question, a feature name or an error message. Suggestions appear as you type.' },
    { target: 'help-cards', title: 'Browse by need', body: 'Getting started, guides, FAQs, troubleshooting, videos and What\'s New are one click away.' },
    { target: 'help-ask', title: 'Still stuck?', body: 'Submit a Question. It goes to the people who look after you, and the conversation continues in SampConnect.' },
  ] },
  { key: 'leave', title: 'Leave', route: '/leave', feature: 'leave', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Your leave', body: 'Balances for each leave type, your requests and the calendar are on this page.' },
    { target: 'module-help', title: 'Help for this page', body: 'This button opens the leave articles and FAQs whenever you need them.' },
    { target: '', title: 'Apply for leave', body: 'Press Apply, choose the type and dates, add a reason and submit. You are notified when it is approved or refused.' },
  ] },
  { key: 'attendance', title: 'Attendance', route: '/attendance', feature: 'attendance_basic', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Your attendance', body: 'Clock in when you start work and clock out when you finish. Your days, late marks and corrections are listed here.' },
    { target: '', title: 'Office or home', body: 'On office days your company may check that you are at an office. Allow location when your browser or phone asks.' },
    { target: 'module-help', title: 'Something wrong?', body: 'Open help for attendance: location problems, missed punches and corrections are explained there.' },
  ] },
  { key: 'requests', title: 'Requests', route: '/requests', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Requests', body: 'Ask HR for letters, profile changes, work from home and more. Each card is one kind of request.' },
    { target: '', title: 'Follow it', body: 'Your requests show their status. You are notified when someone approves or answers.' },
  ] },
  { key: 'learning', title: 'Learning', route: '/learning', feature: 'learning', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Your learning', body: 'Courses assigned to you are here with their due dates. Open one to watch, read, take quizzes and submit assignments.' },
    { target: '', title: 'Progress is saved', body: 'Leave any time and carry on later. Completed courses can give a certificate.' },
  ] },
  { key: 'payslips', title: 'Payslips', route: '/payslips', feature: 'payroll', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Your payslips', body: 'Each month appears once payroll is finalised. Open one to see the details or download the PDF.' },
  ] },
  { key: 'employees', title: 'Employees', route: '/employees', audiences: ['super', 'hr'], steps: [
    { target: 'page-title', title: 'Employee records', body: 'Everyone you look after, with filters for department, location, status and more.' },
    { target: '', title: 'Add people', body: 'Create one employee with the form, or import many from Excel under Imports.' },
    { target: 'module-help', title: 'Help for this module', body: 'Guides for hiring, profile changes, logins and exits are one click away.' },
  ] },
  { key: 'approvals', title: 'Approvals', route: '/approvals', audiences: ['super', 'hr', 'employee'], steps: [
    { target: 'page-title', title: 'Waiting for you', body: 'Leave, requests and changes that need your decision. Approve or refuse with a reason; the person is told at once.' },
  ] },
  { key: 'announcements', title: 'Announcements', route: '/announcements', feature: 'announcements', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Company news', body: 'Urgent and pinned announcements come first. Some ask you to confirm you have read them.' },
  ] },
  { key: 'profile', title: 'My profile', route: '/profile', audiences: ALL_LEVELS, steps: [
    { target: 'page-title', title: 'Your details', body: 'Check your contact, bank and ID details. Changes HR must approve show as pending until they do.' },
  ] },
];

// ------------------------------------------------------------------------------------------------------ sync

interface SyncTables {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  collection(name: string): any;
}

/**
 * Seeds and refreshes the built-in library. Rows a Console Admin edited (customised_at) or deleted (deleted_at) are
 * left exactly as they are; a key or slug a Console Admin already used for their own content is skipped. Safe to run
 * on every catalogue sync.
 */
export async function syncHelpLibraryMongo(tx: SyncTables): Promise<{ categories: number; articles: number; queryCategories: number }> {
  const out = { categories: 0, articles: 0, queryCategories: 0 };
  const cats = tx.collection('help_categories');
  const ids = new Map<string, string>();
  // Parents first, so subcategories can name them.
  const ordered = [...HELP_LIBRARY_CATEGORIES.filter((c) => !c.parent), ...HELP_LIBRARY_CATEGORIES.filter((c) => c.parent)];
  for (const c of ordered) {
    const fields = {
      key: c.key, name: c.name, description: c.description, icon: c.icon, audiences: c.audiences, feature: c.feature ?? null,
      parent_id: c.parent ? ids.get(c.parent) ?? null : null, sort: c.sort, status: 'published',
    };
    const existing = await cats.findOne({ key: c.key });
    if (!existing) {
      const row = await cats.insert({ ...fields, builtin_key: c.key });
      ids.set(c.key, row.id);
      out.categories += 1;
      continue;
    }
    ids.set(c.key, existing.id);
    if (existing.builtin_key !== c.key || existing.customised_at || existing.deleted_at) continue;
    await cats.updateOne({ id: existing.id }, { $set: fields });
  }
  const arts = tx.collection('help_articles');
  for (const a of HELP_LIBRARY_ARTICLES) {
    const categoryId = ids.get(a.category);
    if (!categoryId) continue;
    const fields = {
      slug: a.slug, category_id: categoryId, kind: a.kind, title: a.title, summary: a.summary, body: a.body, steps: a.steps,
      audiences: a.audiences, feature: a.feature ?? null, permission: a.permission ?? null, keywords: a.keywords, href: a.href ?? null,
      related: a.related, icon: a.icon ?? null, sort: a.sort, status: 'published',
      troubleshooting: a.kind === 'troubleshooting' ? { symptoms: a.trouble?.symptoms ?? [], causes: a.trouble?.causes ?? [], resolution: a.trouble?.resolution ?? 'verified', contact_when: a.trouble?.contactWhen ?? '' } : null,
    };
    const existing = await arts.findOne({ slug: a.slug });
    if (!existing) {
      await arts.insert({ ...fields, builtin_key: a.slug });
      out.articles += 1;
      continue;
    }
    if (existing.builtin_key !== a.slug || existing.customised_at || existing.deleted_at) continue;
    await arts.updateOne({ id: existing.id }, { $set: fields });
  }
  // Built-in articles SampCrew no longer ships (features that were removed) are archived, unless a Console Admin
  // changed them: they keep their history and can be published again.
  const shipped = new Set(HELP_LIBRARY_ARTICLES.map((a) => a.slug));
  for (const old of await arts.find({ builtin_key: { $ne: null }, customised_at: null, deleted_at: null, status: 'published' })) {
    if (!shipped.has(old.builtin_key)) await arts.updateOne({ id: old.id }, { $set: { status: 'archived', archived_at: new Date() } });
  }
  const walks = tx.collection('help_walkthroughs');
  for (const w of HELP_WALKTHROUGHS) {
    const fields = { key: w.key, title: w.title, route: w.route, feature: w.feature ?? null, audiences: w.audiences, steps: w.steps };
    const existing = await walks.findOne({ key: w.key });
    if (!existing) {
      await walks.insert({ ...fields, active: true, version: 1, builtin_key: w.key });
      continue;
    }
    if (existing.builtin_key !== w.key || existing.customised_at || existing.deleted_at) continue;
    const changed = JSON.stringify(existing.steps ?? []) !== JSON.stringify(w.steps);
    await walks.updateOne({ id: existing.id }, { $set: { ...fields, ...(changed ? { version: ((existing.version as number) ?? 1) + 1 } : {}) } });
  }
  const qcats = tx.collection('help_query_categories');
  for (const q of HELP_QUERY_CATEGORY_SEED) {
    const fields = { key: q.key, label: q.label, description: q.description, to_console: q.toConsole, sort: q.sort, active: true };
    const existing = await qcats.findOne({ key: q.key });
    if (!existing) {
      await qcats.insert({ ...fields, builtin_key: q.key });
      out.queryCategories += 1;
      continue;
    }
    if (existing.builtin_key !== q.key || existing.customised_at || existing.deleted_at) continue;
    await qcats.updateOne({ id: existing.id }, { $set: fields });
  }
  const settings = tx.collection('help_settings');
  if (!(await settings.exists({ key: 'default' }))) {
    await settings.insert({ key: 'default', attachments: true, reopen_days: 14, escalation: true, welcome: 'Explore guides, find answers, resolve common issues, and learn how to make the most of SampCrew.' });
  }
  return out;
}
