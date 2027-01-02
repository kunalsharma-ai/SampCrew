import { FEATURES, PLAN_TEMPLATES, type BooleanFeatureKey } from '@crew/contracts';
import type { ArticleSlug, FeatureSlug } from './routes';

/**
 * Words and pictures of the public SampCrew website. Everything here describes what SampCrew does today; anything
 * that depends on a plan says so (from the plan catalogue in @crew/contracts), and nothing is claimed that the product
 * does not do. No invented statistics, customers, reviews or ratings.
 *
 * SEO rule (Kunal, 2 January 2027): every new page, section or article follows the same framework automatically:
 * a unique title and description here (the Console can override both), one primary keyword, supporting keywords, one
 * h1, a breadcrumb, structured data and a sitemap entry (SITE_PAGES in routes.ts).
 */

export const BRAND = {
  name: 'SampCrew',
  company: 'SAMPLEDGE',
  tagline: 'People, simplified.',
  description:
    'SampCrew is cloud-based HR management software by SAMPLEDGE: employee management, smart attendance, leave, recruitment, payroll, performance, learning and engagement in one workforce platform, with one sign-in for every workspace.',
};

/** A real screenshot of the SampCrew application, captured from the demo workspace (public/site). */
export interface Shot {
  key: string;
  src: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}

const shot = (key: string, alt: string, caption: string): Shot => ({ key, src: `/site/shots/${key}`, alt, caption, width: 1440, height: 900 });

export const SHOTS = {
  superHome: shot('super-home', 'SampCrew Super Workspace dashboard showing organisation overview, workforce counts and HR Workspaces', 'Super Workspace dashboard'),
  hrHome: shot('hr-home', 'SampCrew HR Workspace dashboard with workforce attendance, approvals and people overview', 'HR Workspace dashboard'),
  employeeHome: shot('employee-home', 'SampCrew Employee Workspace home with attendance check-in, leave balance and requests', 'Employee Workspace home'),
  attendance: shot('attendance', 'SampCrew attendance management screen with daily attendance and work mode', 'Attendance'),
  leave: shot('leave', 'SampCrew leave management screen with leave balances and requests', 'Leave & holidays'),
  employees: shot('employees', 'SampCrew employee directory with filters, departments and locations', 'Employee management'),
  recruitment: shot('recruitment', 'SampCrew recruitment ATS board with candidates moving through hiring stages', 'Recruitment ATS'),
  performance: shot('performance', 'SampCrew performance management with goals and reviews', 'Performance'),
  learning: shot('learning', 'SampCrew learning management with courses and learning paths', 'Learning & development'),
  analytics: shot('analytics', 'SampCrew workforce analytics and insights dashboard', 'Analytics & insights'),
  payroll: shot('payroll', 'SampCrew payroll runs with salary, statutory deductions and payslips', 'Payroll'),
  requests: shot('requests', 'SampCrew Request Center with request cards for leave, attendance and HR requests', 'Request Center'),
  documents: shot('documents', 'SampCrew HR policies and compliance dashboard with acknowledgements', 'HR policies & documents'),
  announcements: shot('announcements', 'SampCrew announcements with rich posts and read receipts', 'Announcements'),
  automation: shot('automation', 'SampCrew workflow automation studio with triggers and actions', 'Workflow automation'),
  planning: shot('planning', 'SampCrew Workforce Universe showing skills and scenario planning', 'Workforce planning'),
  hierarchy: shot('hierarchy', 'SampCrew organization hierarchy chart with reporting lines', 'Organization hierarchy'),
  engagement: shot('engagement', 'SampCrew recognition wall and surveys for employee engagement', 'Engagement'),
  teamStatus: shot('team-status', 'SampCrew Team Status showing who is in, on leave or working from home by department', 'Team Status'),
  holidays: shot('holidays', 'SampCrew holiday calendar with public holidays, festivals and weekly offs', 'Holiday calendar'),
  payslips: shot('payslips', 'SampCrew payslips list with gross pay, deductions and net pay', 'Payslips'),
  helpdesk: shot('helpdesk', 'SampCrew HR helpdesk queue with cases, priorities and response targets', 'HR helpdesk'),
  phoneHome: { key: 'phone-home', src: '/site/shots/phone-home', alt: 'SampCrew Employee Workspace on a phone screen', caption: 'Employee Workspace on a phone', width: 390, height: 844 },
} satisfies Record<string, Shot>;
export type ShotKey = keyof typeof SHOTS;

/** The dashboards shown in the interactive showcase on the home page, in order. */
export const SHOWCASE: { label: string; shot: ShotKey; line: string }[] = [
  { label: 'Super Workspace', shot: 'superHome', line: 'The whole organisation at a glance: companies, HR Workspaces, people and modules.' },
  { label: 'HR Workspace', shot: 'hrHome', line: 'Attendance, approvals and the workforce each HR team looks after.' },
  { label: 'Employee Workspace', shot: 'employeeHome', line: 'Check in, apply for leave, follow requests and see what is next.' },
  { label: 'Attendance', shot: 'attendance', line: 'Office, home or hybrid, verified by location and office network.' },
  { label: 'Employees', shot: 'employees', line: 'Every employee record with filters, departments and reporting lines.' },
  { label: 'Recruitment', shot: 'recruitment', line: 'A hiring board from application to offer letter and onboarding.' },
  { label: 'Performance', shot: 'performance', line: 'Goals, reviews and appraisals that connect to rewards.' },
  { label: 'Learning', shot: 'learning', line: 'Courses, learning paths, assessments and certificates.' },
  { label: 'Analytics', shot: 'analytics', line: 'Workforce insight, trends and exports for every decision.' },
];

/** Workspace levels, top to bottom. Console is separate; the three client workspaces share one sign-in. */
export const LEVELS = [
  {
    key: 'console', name: 'Console Admin', audience: 'SampCrew platform team', restricted: true,
    summary: 'A separate, restricted portal where the SampCrew team registers client companies and controls what each one can use.',
    powers: ['Register and onboard client companies', 'Plans, subscriptions, modules and limits', 'Activate, suspend, archive or restore accounts', 'Email templates, SMTP and platform settings', 'Knowledge base and help resources'],
  },
  {
    key: 'super', name: 'Super Workspace', audience: 'Company leadership and primary administrators',
    summary: 'The company’s command centre. Receives the capabilities the Console enabled and decides who else gets them.',
    powers: ['Create HR Workspaces and set their reach', 'Switch features on or off per HR Workspace', 'Forms, fields, menus and page access', 'Company-wide policies, holidays and mail setup', 'Organisation-wide dashboards'],
  },
  {
    key: 'hr', name: 'HR Workspace', audience: 'HR teams',
    summary: 'Where HR runs daily operations for the employees it looks after, with only the powers the Super Workspace gave.',
    powers: ['Employee records and onboarding', 'Attendance, shifts and leave', 'Recruitment, offers and background checks', 'Payroll, performance and learning (when enabled)', 'Approvals and announcements'],
  },
  {
    key: 'employee', name: 'Employee Workspace', audience: 'Every employee',
    summary: 'A personal workspace for each employee: their day, their requests and their growth. Never HR or company administration.',
    powers: ['Check in from web or phone', 'Apply for leave and raise requests', 'Payslips, documents and profile', 'Learning, goals and tasks', 'Team approvals for people who lead a team'],
  },
] as const;

/** Plans that include a feature, from the launch plan catalogue (the Console can change plans per client). */
export function planAvailability(keys: readonly BooleanFeatureKey[]): { from: string; plans: string[] } | null {
  const plans = PLAN_TEMPLATES.filter((p) => keys.every((k) => p.features.includes(k))).map((p) => p.name);
  return plans.length ? { from: plans[0]!, plans } : null;
}

export function featureNames(keys: readonly BooleanFeatureKey[]): string[] {
  return keys.map((k) => FEATURES.find((f) => f.key === k)?.name ?? k);
}

export interface SiteFeature {
  slug: FeatureSlug;
  name: string;
  short: string;
  icon: string;
  accent: 'rose' | 'pink' | 'violet';
  seoTitle: string;
  description: string;
  primaryKeyword: string;
  keywords: string[];
  headline: string;
  intro: string;
  capabilities: { title: string; text: string }[];
  sections: { heading: string; body: string }[];
  /** Feature switches in the plan catalogue that this page depends on. */
  featureKeys: BooleanFeatureKey[];
  /** Honest notes: what is optional, partial or needs setup. */
  note?: string;
  shot: ShotKey;
  levels: ('super' | 'hr' | 'employee')[];
  faqs: { q: string; a: string }[];
  related: FeatureSlug[];
}

export const SITE_FEATURES: SiteFeature[] = [
  {
    slug: 'employee-management', name: 'Employee Management', short: 'Every employee record, organised and searchable.', icon: 'users', accent: 'violet',
    seoTitle: 'Employee Management Software for Growing Companies',
    description: 'Manage every employee record in one place with SampCrew: profiles, departments, locations, reporting lines, documents, custom fields, bulk import and full export.',
    primaryKeyword: 'employee management software',
    keywords: ['employee database software', 'employee records management', 'HR employee directory', 'bulk employee import', 'organization hierarchy software'],
    headline: 'Every person, every detail, one trusted record',
    intro: 'SampCrew keeps a single employee record from the day someone is added to the day they leave. HR teams add people one at a time or import hundreds from Excel, and every change is tracked.',
    capabilities: [
      { title: 'Rich employee profiles', text: 'Personal, job, address, bank and statutory details with country, state and city pickers and PIN checks.' },
      { title: 'Bulk import and export', text: 'Import employees from Excel or CSV with a sample file and a clear report of any rows to fix; export the full directory.' },
      { title: 'Custom forms and fields', text: 'Add, hide or require fields on the Add Employee and profile forms without a developer.' },
      { title: 'Organization hierarchy', text: 'Departments, locations, legal entities and a live reporting-line chart.' },
      { title: 'Profile changes by request', text: 'Employees propose changes to their own details; HR approves each field before it is saved.' },
      { title: 'Lifecycle history', text: 'Joining, transfers, confirmations and exits recorded with a tamper-evident audit trail.' },
    ],
    sections: [
      { heading: 'One employee record for every workspace', body: 'The Super Workspace sees the whole company, each HR Workspace sees the employees it looks after, and each employee sees their own profile. The record is the same everywhere, so there is no copy to keep in sync and no spreadsheet on the side.' },
      { heading: 'Built for real HR data', body: 'Employee filters by department, location, status, tags and more make large directories easy to work with. Role tags, special tags and reporting lines keep approvals and visibility accurate as the organisation changes.' },
    ],
    featureKeys: ['core_hr', 'data_import'], shot: 'employees', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'Can we import our existing employee data?', a: 'Yes. Download the import template, fill it from your current system or spreadsheet and upload it. SampCrew checks every row and tells you exactly which cells need fixing before anything is saved.' },
      { q: 'Can employees update their own details?', a: 'Employees can propose changes to their profile. The changes go to HR as one request, and HR approves or rejects each field.' },
    ],
    related: ['employee-self-service', 'document-management', 'workforce-planning'],
  },
  {
    slug: 'attendance-time-tracking', name: 'Attendance & Time Tracking', short: 'Smart attendance for office, home and hybrid work.', icon: 'clock', accent: 'rose',
    seoTitle: 'Attendance Management Software with Geofencing & WFH',
    description: 'SampCrew attendance management software tracks check-ins from web and phone, verifies office attendance by location and office network, and handles WFH, hybrid work, shifts and late-coming rules.',
    primaryKeyword: 'attendance management software',
    keywords: ['time and attendance system', 'geofencing attendance app', 'work from home attendance tracking', 'shift management software', 'biometric attendance integration'],
    headline: 'Attendance that knows where work happens',
    intro: 'Employees check in from the web or the SampCrew phone app. SampCrew classifies each day as office, home or hybrid using the office geofence and the office network, so HR sees an honest picture without chasing anyone.',
    capabilities: [
      { title: 'Web and phone check-in', text: 'One tap to check in and out, with offline punches on the phone that sync when the signal returns.' },
      { title: 'Location and network checks', text: 'Office geofences and office network addresses decide office attendance; a rough internet location alone never does.' },
      { title: 'WFO, WFH and hybrid', text: 'Single or bulk work-from-home assignments and hybrid rules per person or team.' },
      { title: 'Shifts and weekly offs', text: 'Shift templates, rosters, work schedules and weekly off rules at company or person level.' },
      { title: 'Late-coming reminders', text: 'Friendly reminders, grace periods and optional same-day penalties, all configurable.' },
      { title: 'Calendars and reports', text: 'A colour attendance calendar for each person and team, corrections, locks and Excel exports.' },
    ],
    sections: [
      { heading: 'Verified office attendance, without guesswork', body: 'Office attendance is confirmed when a check-in falls inside the office geofence or comes from a registered office network. Readings that are too imprecise decide nothing, which keeps classification fair for people who work from home.' },
      { heading: 'Devices, kiosks and advanced rules', body: 'Kiosks and biometric devices can record attendance alongside the phone app. Advanced attendance features such as geofencing, kiosks and biometric devices are included from the Professional plan.' },
    ],
    featureKeys: ['attendance_basic'], note: 'Geofencing, kiosks and biometric devices need the advanced attendance feature (Professional plan and above).', shot: 'attendance', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'How does SampCrew know if someone is in the office?', a: 'A check-in counts as office attendance when it is inside the office geofence or made from a registered office network address. HR can add several networks per location.' },
      { q: 'Does it work on phones?', a: 'Yes. Employees use the SampCrew phone app to check in, including offline punches that sync later.' },
    ],
    related: ['leave-holiday-management', 'workforce-planning', 'hr-analytics-reporting'],
  },
  {
    slug: 'leave-holiday-management', name: 'Leave & Holiday Management', short: 'Leave policies, balances and holiday calendars.', icon: 'calendar', accent: 'pink',
    seoTitle: 'Leave Management System with Holiday Calendars',
    description: 'A leave management system with leave types, balances, credits and carry forward, unpaid leave, multi-step approvals and company holiday calendars with festive greetings.',
    primaryKeyword: 'leave management system',
    keywords: ['leave tracking software', 'holiday calendar for employees', 'leave approval workflow', 'leave balance management', 'unpaid leave LOP'],
    headline: 'Leave that is clear for employees and simple for HR',
    intro: 'Employees see their balances and apply in a few taps. Managers and HR approve in the order the company sets, and balances update the moment a request is decided.',
    capabilities: [
      { title: 'Leave types and quantities', text: 'Define each leave type with its own quantity, visibility and rules.' },
      { title: 'Credits and carry forward', text: 'Credit leave on a schedule and carry unused balances into the next period.' },
      { title: 'Unpaid leave (LOP)', text: 'A ready template for loss-of-pay leave with no quota, controlled by HR.' },
      { title: 'Approval chains', text: 'Approvers and people in copy per request type, with emails when a decision is made.' },
      { title: 'Holiday calendars', text: 'Company holiday calendars by location, with festive greetings on the dashboard.' },
      { title: 'Team visibility', text: 'Leads see who is away today and what is waiting for them.' },
    ],
    sections: [
      { heading: 'Leave as part of one request system', body: 'Leave applications use the same Request Center as other HR requests, so employees learn one way of asking and approvers have one list of decisions. Every request shows where it is and who is next.' },
      { heading: 'Holidays everyone can see', body: 'Holiday calendars appear on dashboards, in attendance calendars and on phones, so nobody has to ask which days are off.' },
    ],
    featureKeys: ['leave'], shot: 'holidays', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'Can we set different holidays for different offices?', a: 'Yes. Holiday calendars can be set per location, and employees see the calendar that applies to them.' },
      { q: 'Who approves leave?', a: 'Each request type has its own approval chain, for example the reporting manager and then HR. You decide the order.' },
    ],
    related: ['attendance-time-tracking', 'employee-self-service', 'workflow-automation'],
  },
  {
    slug: 'recruitment-onboarding', name: 'Recruitment & Onboarding', short: 'From application to first day, in one flow.', icon: 'briefcase', accent: 'violet',
    seoTitle: 'Recruitment Management Software & ATS with Onboarding',
    description: 'SampCrew recruitment management software: an ATS hiring board, candidate CRM, website applications, offer letters on your letterhead, background verification and onboarding documents.',
    primaryKeyword: 'recruitment management software',
    keywords: ['applicant tracking system', 'candidate CRM', 'offer letter software', 'employee onboarding software', 'background verification'],
    headline: 'Hire faster and welcome people properly',
    intro: 'Applications arrive from your careers page and job posts into one hiring board. Recruiters move candidates through stages, send offer letters on the company letterhead and hand new joiners to onboarding without retyping anything.',
    capabilities: [
      { title: 'ATS hiring board', text: 'Stages, interviews, scorecards and a clear view of every opening.' },
      { title: 'Candidate CRM', text: 'Keep talent pools, notes and follow-ups for people you may hire later.' },
      { title: 'Website applications', text: 'Applications from the company website land in Career Enquiry automatically.' },
      { title: 'Offer letters', text: 'Import your Word template, fill the blanks automatically and send the PDF with the welcome email.' },
      { title: 'Background verification', text: 'Run checks internally or with agencies through their own portal.' },
      { title: 'Onboarding documents', text: 'Collect and verify joining documents with a checklist for each new joiner.' },
    ],
    sections: [
      { heading: 'One pipeline from enquiry to employee', body: 'A candidate who accepts an offer becomes an employee record with the details already captured, so onboarding starts on day one instead of with data entry.' },
      { heading: 'Plans', body: 'Recruitment CRM and ATS are included from the Professional plan. Onboarding checklists and background verification are included in every plan.' },
    ],
    featureKeys: ['recruitment', 'onboarding'], shot: 'recruitment', levels: ['super', 'hr'],
    faqs: [
      { q: 'Can applications come from our own website?', a: 'Yes. Career Enquiry connects to your company website so applications and CVs arrive in SampCrew without copying.' },
      { q: 'Can we use our own offer letter format?', a: 'Yes. Import your Word offer letter; SampCrew recognises the blanks, fills them and sends the letter as a PDF on your letterhead.' },
    ],
    related: ['employee-management', 'document-management', 'workflow-automation'],
  },
  {
    slug: 'payroll-compensation', name: 'Payroll & Compensation', short: 'Salary, statutory deductions and payslips.', icon: 'wallet', accent: 'rose',
    seoTitle: 'Payroll Software with Statutory Compliance & Payslips',
    description: 'SampCrew payroll software runs monthly payroll with salary structures, statutory deductions for India and configurable country packs, payslips, My Salary for employees and reward payouts.',
    primaryKeyword: 'payroll software',
    keywords: ['payroll management system', 'payslip software', 'statutory compliance payroll', 'salary structure software', 'India payroll software'],
    headline: 'Payroll that employees understand',
    intro: 'Payroll runs from the same employee, attendance and leave data HR already keeps. Every deduction on a payslip carries a plain explanation, and employees see their salary and payslips in their own workspace.',
    capabilities: [
      { title: 'Salary structures', text: 'Earnings, deductions and employer contributions per employee or group.' },
      { title: 'Statutory settings by country', text: 'India statutory deductions, plus configurable country packs for other countries.' },
      { title: 'Attendance and leave linked', text: 'Loss-of-pay and attendance flow into the run automatically.' },
      { title: 'Payslips and My Salary', text: 'Employees download payslips and see their salary breakdown.' },
      { title: 'Reward payouts', text: 'Pay rewards as a payroll bonus or credit them as leave.' },
      { title: 'Protected by step-up', text: 'Payroll screens ask for a second check before sensitive actions.' },
    ],
    sections: [
      { heading: 'Where supported, and how it is sold', body: 'Payroll is included from the Business plan. Integrations with global payroll providers are planned and recorded as an Enterprise entitlement; they are not available in the product yet.' },
      { heading: 'Transparent calculations', body: 'Each line on a payslip explains how it was worked out, such as the rate applied and the amount it was applied to, so questions are answered before they are asked.' },
    ],
    featureKeys: ['payroll'], note: 'Global payroll provider integrations are planned, not yet available.', shot: 'payroll', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'Which countries does payroll support?', a: 'India statutory payroll is built in. Other countries use configurable statutory packs that the SampCrew team maintains in the Console.' },
      { q: 'Can employees download payslips?', a: 'Yes. Payslips and a salary breakdown are in My Salary in the Employee Workspace.' },
    ],
    related: ['attendance-time-tracking', 'leave-holiday-management', 'employee-self-service'],
  },
  {
    slug: 'performance-management', name: 'Performance Management', short: 'Goals, reviews, appraisals and rewards.', icon: 'target', accent: 'pink',
    seoTitle: 'Employee Performance Management Software',
    description: 'SampCrew employee performance management: goals, continuous feedback, review cycles, appraisals reviewed on web or phone, and reward rules linked to payroll.',
    primaryKeyword: 'employee performance management',
    keywords: ['performance review software', 'appraisal management system', 'OKR and goals software', 'employee feedback tool', 'rewards and recognition'],
    headline: 'Growth that is visible, fair and rewarded',
    intro: 'Employees and managers agree goals, share feedback during the year and complete appraisals together. HR runs review cycles and turns results into rewards.',
    capabilities: [
      { title: 'Goals', text: 'Individual and team goals with progress updates.' },
      { title: 'Review cycles', text: 'Launch appraisal cycles for the whole company or selected teams.' },
      { title: 'Phone reviews', text: 'Managers and HR review scores and approve appraisals from the phone app.' },
      { title: 'Reward rules', text: 'Attendance and performance rewards paid as bonus or leave credit.' },
      { title: 'Feedback', text: 'Continuous feedback between reviews.' },
      { title: 'History', text: 'Every cycle, score and decision kept for later reviews.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Goals, performance reviews and feedback are included from the Business plan.' },
      { heading: 'Connected to the rest of HR', body: 'Because performance sits next to attendance, learning and payroll, rewards and development plans use the same data HR already trusts.' },
    ],
    featureKeys: ['performance'], shot: 'performance', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'Can managers review appraisals on their phone?', a: 'Yes. Managers and HR can review appraisal scores and approve them in the SampCrew phone app.' },
      { q: 'Can performance results trigger rewards?', a: 'Yes. Reward rules can pay a bonus through payroll or credit leave.' },
    ],
    related: ['learning-development', 'employee-engagement', 'hr-analytics-reporting'],
  },
  {
    slug: 'learning-development', name: 'Learning & Development', short: 'A simple LMS for courses and learning paths.', icon: 'graduation', accent: 'violet',
    seoTitle: 'Employee Learning Management System (LMS)',
    description: 'SampCrew employee learning management: courses with video, documents and embeds, learning paths, assignments by team, progress tracking and certificates in My Learning.',
    primaryKeyword: 'employee learning management',
    keywords: ['learning management system for employees', 'corporate LMS', 'employee training software', 'learning paths', 'training certificates'],
    headline: 'Learning that fits into the workday',
    intro: 'HR builds courses from videos, documents and lessons, groups them into learning paths and assigns them to teams. Employees learn in My Learning and earn certificates when they finish.',
    capabilities: [
      { title: 'Course builder', text: 'Lessons with video, documents, embedded content and text.' },
      { title: 'Learning paths', text: 'Ordered courses for roles, onboarding or compliance.' },
      { title: 'Assignments', text: 'Assign to people, departments or the whole company with due dates.' },
      { title: 'Progress tracking', text: 'See who started, who finished and who needs a nudge.' },
      { title: 'Certificates', text: 'Certificates issued automatically and verifiable online.' },
      { title: 'My Learning', text: 'One simple place for employees to continue where they stopped.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Learning, courses and learning paths are included from the Business plan.' },
      { heading: 'Part of onboarding and growth', body: 'New joiners can be given a learning path on their first day, and review cycles can point to courses that help people grow.' },
    ],
    featureKeys: ['learning'], shot: 'learning', levels: ['super', 'hr', 'employee'],
    faqs: [
      { q: 'Can we upload our own training content?', a: 'Yes. Upload documents and videos or embed content from supported learning sites into lessons.' },
      { q: 'Do employees get certificates?', a: 'Yes. A certificate is issued when an employee completes a course, and it can be verified online.' },
    ],
    related: ['training-assessments', 'performance-management', 'employee-self-service'],
  },
  {
    slug: 'training-assessments', name: 'Training & Assessments', short: 'Quizzes, question banks and results.', icon: 'check', accent: 'rose',
    seoTitle: 'Employee Training & Assessment Software',
    description: 'Create employee assessments in SampCrew: question banks imported from Excel, quizzes inside courses, pass marks, attempts and results that feed certificates and reports.',
    primaryKeyword: 'employee training software',
    keywords: ['online assessment software for employees', 'training quiz maker', 'question bank import', 'compliance training', 'training reports'],
    headline: 'Measure what people learned',
    intro: 'Add assessments to any course. Import questions from a spreadsheet, set pass marks and attempts, and see results for every learner and team.',
    capabilities: [
      { title: 'Question import', text: 'Download the question template and import a full question bank from Excel.' },
      { title: 'Quizzes in courses', text: 'Assessments inside lessons or at the end of a course.' },
      { title: 'Pass marks and attempts', text: 'Decide what passing means and how many tries are allowed.' },
      { title: 'Results and exports', text: 'Results per learner and team, exportable for audits.' },
      { title: 'Certificates on pass', text: 'Certificates only when the assessment is passed.' },
      { title: 'Compliance training', text: 'Pair assessments with HR policy acknowledgements.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Assessments are part of Learning, included from the Business plan.' },
      { heading: 'Training you can prove', body: 'Assessment results, completion dates and certificates are kept for each employee, so compliance training can be shown when it is asked for.' },
    ],
    featureKeys: ['learning'], shot: 'learning', levels: ['hr', 'employee'],
    faqs: [
      { q: 'Can we import questions from Excel?', a: 'Yes. Use the question template, fill in your questions and answers, and import them in one step.' },
    ],
    related: ['learning-development', 'document-management', 'hr-analytics-reporting'],
  },
  {
    slug: 'employee-engagement', name: 'Employee Engagement', short: 'Recognition, surveys and celebrations.', icon: 'heart', accent: 'pink',
    seoTitle: 'Employee Engagement Platform: Recognition & Surveys',
    description: 'SampCrew employee engagement platform: a recognition wall, company values, pulse surveys, rich announcements, festive greetings and birthday and anniversary moments.',
    primaryKeyword: 'employee engagement platform',
    keywords: ['employee recognition software', 'employee survey tool', 'company culture platform', 'employee appreciation', 'internal announcements'],
    headline: 'A workplace people want to be part of',
    intro: 'Celebrate good work on the recognition wall, listen with surveys and share news that people actually read, with read receipts to prove it.',
    capabilities: [
      { title: 'Recognition wall', text: 'Public thank-yous tied to company values.' },
      { title: 'Surveys', text: 'Pulse and engagement surveys with results by team.' },
      { title: 'Rich announcements', text: 'Beautiful posts with images, audiences and read receipts.' },
      { title: 'Festive greetings', text: 'Holiday greetings on dashboards and email signatures.' },
      { title: 'Wishes', text: 'Birthday and festival wishes through email templates and signature banners.' },
      { title: 'Rewards', text: 'Recognition that can connect to reward rules.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Recognition, company values and surveys are included from the Business plan. Announcements are included in every plan.' },
      { heading: 'Engagement where work already happens', body: 'Recognition, announcements and surveys appear on the same home page people open to check in, so taking part needs no extra app.' },
    ],
    featureKeys: ['engagement'], shot: 'engagement', levels: ['super', 'hr', 'employee'],
    faqs: [{ q: 'Can we see who read an announcement?', a: 'Yes. Announcements have read receipts, and you can target them to groups.' }],
    related: ['organizational-communication', 'performance-management', 'employee-self-service'],
  },
  {
    slug: 'hr-analytics-reporting', name: 'HR Analytics & Reporting', short: 'Workforce insight and exports.', icon: 'chart', accent: 'violet',
    seoTitle: 'HR Analytics & Reporting Software',
    description: 'SampCrew HR analytics and reporting: role-based dashboards, workforce trends, attendance and leave reports, Excel and CSV exports, audit log export and the SampCrew IQ assistant.',
    primaryKeyword: 'HR analytics software',
    keywords: ['HR reporting software', 'workforce analytics', 'HR dashboard', 'attendance reports', 'people analytics'],
    headline: 'Decisions backed by your own workforce data',
    intro: 'Every workspace opens on a dashboard made for its level. Reports cover attendance, leave, people, hiring and learning, and every list can be exported.',
    capabilities: [
      { title: 'Role-based dashboards', text: 'Super, HR and Employee dashboards with the numbers each level needs.' },
      { title: 'Workforce trends', text: 'Headcount, attendance and movement over time.' },
      { title: 'Reports and exports', text: 'Excel and CSV exports of the lists you filter.' },
      { title: 'Ask SampCrew IQ', text: 'An in-app assistant that answers questions from your data.' },
      { title: 'Audit trail', text: 'A tamper-evident record of who changed what, exportable on higher plans.' },
      { title: 'Team Status', text: 'Who is in, away or working from home today, by department.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Dashboards, reports and the SampCrew IQ assistant are in every plan. Workforce analytics with Ask Anything is included from the Business plan.' },
      { heading: 'Insight that respects access', body: 'Every report shows only the people the viewer is allowed to see, so the same report is safe for the Super Workspace and for an HR team with a narrower reach.' },
    ],
    featureKeys: ['crew_iq'], shot: 'analytics', levels: ['super', 'hr'],
    faqs: [{ q: 'Can we export reports to Excel?', a: 'Yes. Lists and reports can be exported to Excel or CSV, and exports are recorded in the audit trail.' }],
    related: ['workforce-planning', 'attendance-time-tracking', 'performance-management'],
  },
  {
    slug: 'document-management', name: 'Document Management', short: 'Documents, verification and policies.', icon: 'file', accent: 'rose',
    seoTitle: 'HR Document Management Software',
    description: 'SampCrew HR document management: employee documents with verification and approval, onboarding document checklists, HR policies with acknowledgements, letters and secure storage.',
    primaryKeyword: 'HR document management software',
    keywords: ['employee document management', 'document verification workflow', 'HR policy management', 'digital employee files', 'policy acknowledgement'],
    headline: 'Every document in its place, verified',
    intro: 'Employees upload documents once. HR verifies and approves them, policies are acknowledged in the app, and everything is stored securely with each employee.',
    capabilities: [
      { title: 'Document center', text: 'Upload, review, verify or reject with reasons.' },
      { title: 'Onboarding checklists', text: 'The documents each new joiner must provide, tracked to completion.' },
      { title: 'HR policies', text: 'Publish policies and collect acknowledgements.' },
      { title: 'Letters', text: 'Offer letters and other letters on your letterhead.' },
      { title: 'Secure storage', text: 'Files served only to people allowed to see them.' },
      { title: 'Previews', text: 'Preview PDFs and images without downloading.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Documents are included in every plan, with storage that grows by plan.' },
      { heading: 'Proof when you need it', body: 'Verification status, approvals and policy acknowledgements are recorded with dates and people, ready for audits.' },
    ],
    featureKeys: ['documents'], shot: 'documents', levels: ['super', 'hr', 'employee'],
    faqs: [{ q: 'Can employees upload their documents from a phone?', a: 'Yes. Employees can upload photos and files from the phone app or the web.' }],
    related: ['recruitment-onboarding', 'employee-management', 'employee-self-service'],
  },
  {
    slug: 'employee-self-service', name: 'Employee Self-Service', short: 'A personal workspace for every employee.', icon: 'user', accent: 'pink',
    seoTitle: 'Employee Self Service Portal & App',
    description: 'The SampCrew employee self service portal and phone app: attendance, leave, requests, payslips, documents, learning, tasks and profile changes in a personal Employee Workspace.',
    primaryKeyword: 'employee self service portal',
    keywords: ['ESS portal', 'employee app', 'self service HR', 'employee request portal', 'HR mobile app'],
    headline: 'Employees help themselves, HR gets time back',
    intro: 'Every employee gets a personal workspace on the web and the phone. Most everyday HR questions are answered there without an email to HR.',
    capabilities: [
      { title: 'Request Center', text: 'Leave, attendance corrections, WFH and HR requests from one place.' },
      { title: 'My Day', text: 'Check-in, shift, tasks and approvals on one screen.' },
      { title: 'My Salary and payslips', text: 'Salary breakdown and payslips to download.' },
      { title: 'Profile and documents', text: 'Propose changes and upload documents.' },
      { title: 'My Learning', text: 'Courses and certificates.' },
      { title: 'Help & Support', text: 'Answers and guides before raising a question.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Employee and manager self-service is included in every plan.' },
      { heading: 'Only what is theirs', body: 'The Employee Workspace never shows HR or company administration. People who lead a team also see their team’s approvals and who is in today.' },
    ],
    featureKeys: ['self_service'], shot: 'employeeHome', levels: ['employee'],
    faqs: [{ q: 'Is there a mobile app?', a: 'Yes. The SampCrew phone app gives employees check-in, leave, requests, payslips and notifications.' }],
    related: ['leave-holiday-management', 'attendance-time-tracking', 'organizational-communication'],
  },
  {
    slug: 'organizational-communication', name: 'Organizational Communication', short: 'Announcements, chat and notifications.', icon: 'message', accent: 'violet',
    seoTitle: 'Internal Communication Platform for Employees',
    description: 'SampCrew internal communication: rich announcements with read receipts, SampConnect chat and calls in a verified workplace, web and phone notifications, branded email templates and signatures.',
    primaryKeyword: 'internal communication platform',
    keywords: ['employee communication app', 'company announcements software', 'workplace chat', 'HR notifications', 'email signature management'],
    headline: 'Everyone hears what matters',
    intro: 'Share announcements with the right people, talk in SampConnect and keep everyone informed with notifications on web and phone.',
    capabilities: [
      { title: 'Announcements', text: 'Rich posts for all employees or chosen groups, with read receipts.' },
      { title: 'SampConnect', text: 'Workplace chat, calls and meetings with verified members only.' },
      { title: 'Notifications', text: 'Web and phone notifications with sounds and preferences.' },
      { title: 'Email Studio', text: 'Branded templates for every email SampCrew sends.' },
      { title: 'Email signatures', text: 'Consistent signatures with Outlook sync and festival banners.' },
      { title: 'Mail setup', text: 'Send from your own SMTP, per email category.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Announcements, email signatures and Email Studio are included in every plan.' },
      { heading: 'One place to reach everyone', body: 'Because communication sits with the HR data, audiences follow departments, locations and HR Workspaces automatically as people join and move.' },
    ],
    featureKeys: ['announcements'], shot: 'announcements', levels: ['super', 'hr', 'employee'],
    faqs: [{ q: 'Can emails come from our own domain?', a: 'Yes. Super Workspace Mail setup sends SampCrew emails through your own SMTP, with a separate connection per email category if you need it.' }],
    related: ['employee-engagement', 'workflow-automation', 'employee-self-service'],
  },
  {
    slug: 'workflow-automation', name: 'Workflow Automation', short: 'Approvals, rules and integrations.', icon: 'zap', accent: 'rose',
    seoTitle: 'HR Automation Software: Approvals & Workflows',
    description: 'SampCrew HR automation software: multi-step approval chains, request forms per type, automation rules, events and webhooks, an integration hub, APIs and single sign-on.',
    primaryKeyword: 'HR automation software',
    keywords: ['HR workflow automation', 'approval workflow software', 'HR integrations', 'webhooks for HR', 'SSO and SCIM'],
    headline: 'Let routine HR run itself',
    intro: 'Approvals follow the chain you define, emails go out when something changes and other systems hear about events through webhooks.',
    capabilities: [
      { title: 'Approval chains', text: 'Multi-step approvers and people in copy per request type.' },
      { title: 'Typed request forms', text: 'Each request type with its own fields.' },
      { title: 'Automation Studio', text: 'Rules that act on HR events.' },
      { title: 'Events and webhooks', text: 'Tell other systems when something happens.' },
      { title: 'Integration hub and API', text: 'Connect the tools you already use.' },
      { title: 'SSO and SCIM', text: 'Single sign-on and user provisioning on Enterprise.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Approval chains are in every plan. The Workflow Automation Studio is included from Professional, advanced integrations and webhooks from Business, and single sign-on with SCIM on Enterprise.' },
      { heading: 'Automation with control', body: 'Every automated action is recorded in the audit trail, and deletes always ask for a password and the right permission.' },
    ],
    featureKeys: ['automation'], shot: 'automation', levels: ['super', 'hr'],
    faqs: [{ q: 'Can SampCrew connect to our other systems?', a: 'Yes. Use the API, events and webhooks, and the integration hub. Advanced integrations are included from the Business plan.' }],
    related: ['leave-holiday-management', 'organizational-communication', 'hr-analytics-reporting'],
  },
  {
    slug: 'workforce-planning', name: 'Workforce Planning', short: 'Structure, skills and scenarios.', icon: 'layers', accent: 'pink',
    seoTitle: 'Workforce Planning Software & Organization Design',
    description: 'Plan your workforce with SampCrew: organization hierarchy, shifts and rosters, headcount scenarios, Workforce Universe skills and scenario planning, workspace limits and staffing bids.',
    primaryKeyword: 'workforce planning software',
    keywords: ['workforce management software', 'headcount planning', 'skills mapping', 'scenario planning HR', 'workforce productivity software'],
    headline: 'See the organisation you have, plan the one you need',
    intro: 'Map reporting lines, model headcount changes by department and explore skills and scenarios before you hire or move people.',
    capabilities: [
      { title: 'Organization hierarchy', text: 'A live chart of reporting lines and departments.' },
      { title: 'Headcount scenarios', text: 'Planned role changes by department with start month and monthly cost.' },
      { title: 'Workforce Universe', text: 'Skills and scenario planning in an interactive view.' },
      { title: 'Shifts and rosters', text: 'Plan coverage across shifts and locations.' },
      { title: 'Staffing bids', text: 'Clients, rate cards and proposals for staffing work.' },
      { title: 'Workspace limits', text: 'Keep HR and Employee Workspaces within plan limits.' },
    ],
    sections: [
      { heading: 'Plans', body: 'Workforce Universe is in every plan. Shift and roster management and staffing bids are included from Professional.' },
      { heading: 'Honest about scope', body: 'Workforce planning in SampCrew covers structure, headcount scenarios, skills and shifts. It does not replace a full financial planning tool.' },
    ],
    featureKeys: ['workforce_universe'], shot: 'planning', levels: ['super', 'hr'],
    faqs: [{ q: 'Can we plan new roles before hiring?', a: 'Yes. Workforce Universe scenarios let you model planned role changes by department with a start month and monthly cost.' }],
    related: ['hr-analytics-reporting', 'employee-management', 'attendance-time-tracking'],
  },
];

export const FEATURE_BY_SLUG = Object.fromEntries(SITE_FEATURES.map((f) => [f.slug, f])) as Record<FeatureSlug, SiteFeature>;

/** What makes SampCrew different (home "Why SampCrew" and /why-sampcrew). Every point is something the product does. */
export const DIFFERENTIATORS = [
  { title: 'One sign-in for every workspace', text: 'Super, HR and Employee Workspaces share one address. SampCrew recognises each account and opens the right workspace.', icon: 'key' },
  { title: 'Four levels of control', text: 'Console, Super Workspace, HR Workspace and Employee Workspace, each with exactly the powers the level above allows.', icon: 'layers' },
  { title: 'Switch features per team', text: 'Turn modules, pages, forms and fields on or off for each company, HR Workspace and person.', icon: 'toggle' },
  { title: 'Multi-company ready', text: 'Several legal entities, locations and countries in one organisation, each with its own rules.', icon: 'building' },
  { title: 'Honest attendance', text: 'Office attendance confirmed by geofence or office network, with fair rules for home and hybrid work.', icon: 'pin' },
  { title: 'Web and phone, live', text: 'Changes made on one screen appear on others within moments, including the phone app.', icon: 'phone' },
  { title: 'Secure by design', text: 'Each company isolated, optional two-step sign-in, lockout after failed attempts and a tamper-evident audit trail.', icon: 'shield' },
  { title: 'Configurable without code', text: 'Forms, approval chains, email templates, menus and policies are set up in the app.', icon: 'sliders' },
] as const;

export const WHY_POINTS = [
  'Unified workforce management', 'Centralized HR administration', 'Employee lifecycle management', 'Smart attendance management',
  'Leave and holiday management', 'Recruitment and onboarding', 'Employee performance tracking', 'Learning and development',
  'Training and assessments', 'Workforce productivity', 'Employee engagement', 'Organizational communication',
  'Centralized reporting and analytics', 'Customizable company workflows', 'Role-based access control', 'Multi-company management',
];

/** Comparison on /why-sampcrew: SampCrew against the usual way of working (spreadsheets and separate tools), not named competitors. */
export const COMPARISON: { topic: string; usual: string; sampcrew: string }[] = [
  { topic: 'Signing in', usual: 'A different link for admins, HR and employees', sampcrew: 'One sign-in; the right workspace opens itself' },
  { topic: 'Employee data', usual: 'Copies in spreadsheets and separate tools', sampcrew: 'One employee record used by every module' },
  { topic: 'Attendance', usual: 'Self-reported or device-only', sampcrew: 'Web and phone, verified by geofence or office network' },
  { topic: 'Approvals', usual: 'Emails and chat messages', sampcrew: 'Request Center with approval chains and history' },
  { topic: 'Access control', usual: 'All or nothing', sampcrew: 'Features, pages, forms and fields per level and team' },
  { topic: 'Audit', usual: 'Hard to prove who changed what', sampcrew: 'Tamper-evident audit trail of every change' },
];

export const SOLUTIONS = [
  { key: 'growing', title: 'Growing companies', text: 'Start with core HR, attendance and leave, then switch on recruitment, payroll or learning when you need them. Plans grow with headcount.', points: ['Quick import from Excel', 'Self-service from day one', 'Add modules without migrating'] },
  { key: 'multi', title: 'Multi-location and multi-company groups', text: 'Run several legal entities, offices and countries in one organisation. HR Workspaces let each team manage only its own people.', points: ['Legal entities and locations', 'HR Workspaces with their own reach', 'Company-wide view in the Super Workspace'] },
  { key: 'hybrid', title: 'Hybrid and field teams', text: 'People who work from the office, from home or on the move check in from the phone with fair, verified rules.', points: ['Geofence and office network checks', 'WFH and hybrid assignments', 'Offline phone punches'] },
  { key: 'shift', title: 'Shift-based operations', text: 'Plants, warehouses and service teams plan shifts and rosters, use kiosks or biometric devices and track late coming.', points: ['Shift templates and rosters', 'Kiosks and biometric devices', 'Late-coming reminders and penalties'] },
  { key: 'staffing', title: 'Staffing and services firms', text: 'Recruit at volume, keep a candidate CRM and prepare staffing bids with rate cards and proposals.', points: ['ATS and candidate CRM', 'Staffing bids and proposals', 'Offer letters on letterhead'] },
  { key: 'hr-teams', title: 'HR teams of every size', text: 'Whether HR is one person or many teams, SampCrew gives each team the powers it needs and nothing more.', points: ['Permission centre', 'Approval chains', 'Reports and exports'] },
];

export interface Article {
  slug: ArticleSlug;
  title: string;
  /** A shorter title for search results, when the title is longer than about 55 characters. */
  seoTitle?: string;
  description: string;
  category: 'HR Insights' | 'Workforce Management Guides' | 'Employee Management Resources' | 'Product Guides';
  primaryKeyword: string;
  keywords: string[];
  published: string;
  readMinutes: number;
  sections: { heading: string; paragraphs: string[]; bullets?: string[] }[];
  related: FeatureSlug[];
}

export const ARTICLES: Article[] = [
  {
    slug: 'one-sign-in-every-workspace', category: 'Product Guides', published: '2027-01-02', readMinutes: 4,
    title: 'One sign-in for every workspace: how SampCrew opens the right place',
    seoTitle: 'One Sign-in for Every HR Workspace, Explained',
    description: 'Why SampCrew uses one sign-in address for Super, HR and Employee Workspaces, how it decides which workspace to open, and why the Console stays separate.',
    primaryKeyword: 'single login HR software', keywords: ['unified login', 'HR software login', 'role based login', 'employee portal login'],
    sections: [
      { heading: 'The problem with many login pages', paragraphs: ['Many HR systems give administrators, HR teams and employees different login links. People bookmark the wrong one, support teams answer the same question every week, and every new role adds another address to remember.', 'SampCrew takes a simpler route. There are only two addresses in the whole platform: one for the SampCrew Console, used only by the SampCrew team, and one sign-in for everyone in every client company.'] },
      { heading: 'How SampCrew decides where you go', paragraphs: ['You enter your work email and password on the one sign-in page. SampCrew checks them, applies two-step verification or single sign-on if your company uses it, and then looks at your account: which company you belong to, whether you are part of the Super Workspace, which HR Workspaces you work in and whether you lead a team.', 'That decision is made by the SampCrew server after sign-in, not by the page you used. The same page therefore works for a managing director, an HR executive and a machine operator, and nobody can reach a workspace just by typing a different address.'], bullets: ['Super Workspace members open the organisation dashboard', 'HR Workspace members open the workforce they look after', 'Everyone else opens their Employee Workspace', 'People in more than one company choose the company once'] },
      { heading: 'Why the Console stays separate', paragraphs: ['The Console is where the SampCrew team registers client companies, sets plans and controls features. It has its own address, its own accounts and its own security rules, and a client account can never sign in to it. Keeping it apart protects every client.'] },
      { heading: 'What this means for your company', paragraphs: ['Share one link with everyone. New HR teams, new managers and new employees all use it, and SampCrew takes each of them to the right place as your organisation changes.'] },
    ],
    related: ['employee-self-service', 'workflow-automation'],
  },
  {
    slug: 'how-to-choose-hrms-software', category: 'HR Insights', published: '2027-01-02', readMinutes: 6,
    title: 'How to choose HRMS software: a practical checklist',
    description: 'A practical checklist for choosing HRMS software: employee records, attendance, leave, payroll, access control, self-service, security, data import and total cost.',
    primaryKeyword: 'how to choose HRMS software', keywords: ['HRMS software', 'human resource management system', 'HR software checklist', 'cloud-based HR software'],
    sections: [
      { heading: 'Start with your processes, not features', paragraphs: ['Before comparing products, write down how your company hires, onboards, records attendance, approves leave and pays people today. Note where spreadsheets, emails and chat messages fill the gaps. The right human resource management system removes those gaps instead of adding another place to look.'] },
      { heading: 'The core checklist', paragraphs: ['Use these questions with every vendor you talk to. Ask to see each one working in the product rather than on a slide.'], bullets: ['Is there one employee record that every module uses?', 'Can employees check in from the phone, and how is office attendance verified?', 'Can leave types, approval chains and holiday calendars be configured without code?', 'Does payroll use the same attendance and leave data?', 'Can you control features and data access for each HR team?', 'Is there a self-service portal and a phone app for employees?', 'Can you import your existing data from Excel and export everything later?', 'How are companies isolated from each other, and is there an audit trail?'] },
      { heading: 'Access control is a deciding factor', paragraphs: ['As a company grows, different HR teams look after different people. Good HRMS software lets you give each team exactly the reach and powers it needs. In SampCrew that is done with HR Workspaces, feature switches and a permission centre, all managed by the Super Workspace.'] },
      { heading: 'Think about sign-in early', paragraphs: ['How people sign in affects support load every day. A single sign-in address that sends each person to their own workspace is easier to roll out than separate links for each role.'] },
      { heading: 'Count the real cost', paragraphs: ['Compare the price per employee, the modules included in each plan, the cost of add-ons and the time your team will spend on setup and data entry. A system that imports your data and needs little custom work often costs less overall than a cheaper licence.'] },
    ],
    related: ['employee-management', 'attendance-time-tracking', 'payroll-compensation'],
  },
  {
    slug: 'attendance-management-geofencing-office-network-wfh', category: 'Workforce Management Guides', published: '2027-01-02', readMinutes: 5,
    title: 'Attendance management: geofencing, office networks and WFH explained',
    seoTitle: 'Attendance Management: Geofencing, Office & WFH',
    description: 'How modern attendance management software verifies office attendance with geofencing and office networks, and how to handle work from home and hybrid work fairly.',
    primaryKeyword: 'attendance management software', keywords: ['geofencing attendance', 'office network attendance', 'work from home attendance', 'hybrid attendance policy'],
    sections: [
      { heading: 'Why location alone is not enough', paragraphs: ['Phones report location with very different accuracy. Indoors, or on a laptop, the reading can be kilometres away from the real position. Attendance systems that trust every reading end up marking people at home when they are in the office, or the other way round.'] },
      { heading: 'Geofences and office networks together', paragraphs: ['A geofence is a circle around the office. A check-in inside it, with a precise reading, is strong evidence of office attendance. An office network check adds a second signal: if the check-in comes from a network address registered for the office, it is in the office even when the location reading is weak.', 'SampCrew uses both signals and ignores readings that are too imprecise to decide anything, so classification stays fair.'] },
      { heading: 'Work from home and hybrid rules', paragraphs: ['Hybrid work needs clear rules. Decide which days people are expected in the office, who may work from home and how exceptions are requested. In SampCrew, HR assigns work from home to one person or many at once, and employees can request it through the Request Center.'], bullets: ['Publish the hybrid policy where employees can read it', 'Use single or bulk WFH assignments for planned days', 'Keep corrections as requests with approvals, not edits', 'Review attendance calendars weekly, not only at payroll time'] },
      { heading: 'Connect attendance to payroll and leave', paragraphs: ['Attendance matters most when it feeds leave balances and payroll without re-keying. When they share one system, loss-of-pay and late-coming rules apply consistently every month.'] },
    ],
    related: ['attendance-time-tracking', 'leave-holiday-management', 'payroll-compensation'],
  },
  {
    slug: 'leave-management-best-practices', category: 'Employee Management Resources', published: '2027-01-02', readMinutes: 5,
    title: 'Leave management best practices for growing teams',
    description: 'Best practices for a leave management system: clear leave types, fair credits and carry forward, approval chains, holiday calendars and visibility for managers.',
    primaryKeyword: 'leave management system', keywords: ['leave policy best practices', 'leave approval process', 'holiday calendar', 'leave tracking'],
    sections: [
      { heading: 'Keep leave types few and clear', paragraphs: ['Every leave type needs a name people understand, a quantity and a rule for who can use it. Too many types confuse employees and slow approvals. Start with the types your policy actually needs and add more only when a real case appears.'] },
      { heading: 'Decide credits and carry forward up front', paragraphs: ['Write down when leave is credited, how much can be carried into the next period and what happens to the rest. Put the same rules in the system so balances are always right without manual adjustments.'] },
      { heading: 'Make approvals predictable', paragraphs: ['A leave request should always follow the same path: for example the reporting manager, then HR. People in copy are informed but do not approve. When everyone can see where a request is, nobody has to chase it.'], bullets: ['Set one approval chain per request type', 'Send an email when a decision is made', 'Let managers see who is away before approving', 'Keep unpaid leave (LOP) as its own type without a quota'] },
      { heading: 'Publish holiday calendars early', paragraphs: ['Publish the year’s holidays for each location before the year starts. Showing them on dashboards and in attendance calendars removes a large share of questions to HR.'] },
    ],
    related: ['leave-holiday-management', 'employee-self-service', 'workflow-automation'],
  },
  {
    slug: 'employee-self-service-portal-guide', category: 'Employee Management Resources', published: '2027-01-02', readMinutes: 4,
    title: 'What a good employee self service portal should do',
    description: 'What employees should be able to do in an employee self service portal and app: attendance, leave, requests, payslips, documents, learning and profile updates.',
    primaryKeyword: 'employee self service portal', keywords: ['ESS portal', 'employee app', 'HR self service', 'employee experience'],
    sections: [
      { heading: 'Self-service saves time on both sides', paragraphs: ['Most questions employees send to HR are about their own data: a balance, a payslip, a document or the status of a request. An employee self service portal answers them immediately and gives HR time for work that needs people.'] },
      { heading: 'The essentials', paragraphs: ['A useful portal covers the daily and monthly moments of work, on the web and on the phone.'], bullets: ['Check in and out, with a clear record of the day', 'Apply for leave and see balances', 'Raise requests and follow them to a decision', 'Download payslips and see the salary breakdown', 'Upload documents and propose profile changes', 'Continue learning and see certificates', 'Find answers in help articles before asking'] },
      { heading: 'Keep it personal and safe', paragraphs: ['A self-service portal must show people only their own information, and their team’s when they lead one. It should never expose HR or company administration. In SampCrew that is the Employee Workspace, opened automatically after sign-in.'] },
    ],
    related: ['employee-self-service', 'leave-holiday-management', 'document-management'],
  },
  {
    slug: 'role-based-access-hr-software', category: 'HR Insights', published: '2027-01-02', readMinutes: 5,
    title: 'Role-based access in HR software: Super, HR and Employee levels',
    seoTitle: 'Role-based Access in HR Software, Explained',
    description: 'How to structure role-based access control in HR software with company, HR team and employee levels, feature switches, page access and field-level control.',
    primaryKeyword: 'role-based access control HR software', keywords: ['HR permissions', 'access control', 'HR data security', 'workspace permissions'],
    sections: [
      { heading: 'Why HR data needs levels', paragraphs: ['HR data is some of the most sensitive data a company holds. Salaries, documents and performance reviews should be visible only to the people who need them. Role-based access control makes that possible without slowing work down.'] },
      { heading: 'A four-level model', paragraphs: ['SampCrew uses four levels. The Console, run by the SampCrew team, decides what each client company can use. The Super Workspace receives those capabilities and decides what each HR Workspace gets. HR Workspaces manage the employees they look after. The Employee Workspace gives each person their own information.'], bullets: ['Console: client companies, plans, modules and limits', 'Super Workspace: HR Workspaces, features, forms and policies', 'HR Workspace: day-to-day HR for its employees', 'Employee Workspace: personal work and, for leads, team approvals'] },
      { heading: 'Control below the module level', paragraphs: ['Switching a whole module on or off is not always enough. Good HR software lets you hide pages, fields and forms, and decide who may delete records. In SampCrew, deletes always ask for a password and permission from the level above.'] },
      { heading: 'Check access on the server', paragraphs: ['Hiding a button is not security. Every request should be checked on the server against the person’s level and permissions, and every change recorded in an audit trail. That is how SampCrew is built.'] },
    ],
    related: ['workflow-automation', 'employee-management', 'hr-analytics-reporting'],
  },
];

export const ARTICLE_BY_SLUG = Object.fromEntries(ARTICLES.map((a) => [a.slug, a])) as Record<ArticleSlug, Article>;

export const FAQS: { q: string; a: string }[] = [
  { q: 'What is SampCrew?', a: 'SampCrew is cloud-based HR management software by SAMPLEDGE. It brings employee management, attendance, leave, recruitment, payroll, performance, learning, engagement and communication together in one platform with web and phone access.' },
  { q: 'How do people sign in?', a: 'Everyone in a client company uses one sign-in page. After the email and password are checked, SampCrew opens the Super Workspace, an HR Workspace or the Employee Workspace depending on the account. There is no separate link for each workspace.' },
  { q: 'What is the Console?', a: 'The Console is a separate, restricted portal for the SampCrew team. It is used to register client companies, set plans and modules, and manage platform settings. Client accounts cannot sign in to it.' },
  { q: 'What are Super, HR and Employee Workspaces?', a: 'The Super Workspace is for company leadership and primary administrators. HR Workspaces are for HR teams and manage the employees they look after. The Employee Workspace is each employee’s personal space for attendance, leave, requests, payslips and learning.' },
  { q: 'Can we choose which modules we use?', a: 'Yes. Modules depend on your plan, and within it the Super Workspace can switch features, pages, forms and fields on or off for each HR Workspace and person.' },
  { q: 'Is there a mobile app?', a: 'Yes. The SampCrew phone app supports check-in with offline punches, leave, requests, payslips, approvals and notifications.' },
  { q: 'How is attendance verified?', a: 'Office attendance is confirmed by the office geofence or a registered office network address. Work from home and hybrid rules are supported, and readings that are too imprecise do not decide anything.' },
  { q: 'Does SampCrew support payroll?', a: 'Yes, from the Business plan: salary structures, India statutory deductions, configurable country packs, payslips and reward payouts. Global payroll provider integrations are planned and not available yet.' },
  { q: 'Can we import our existing data?', a: 'Yes. Employees and other records can be imported from Excel or CSV using templates, with a report of any rows that need fixing.' },
  { q: 'How is our data protected?', a: 'Each company’s data is isolated, sign-in supports optional two-step verification and single sign-on, accounts lock after repeated failed attempts, sessions expire, and every change is recorded in a tamper-evident audit trail.' },
  { q: 'Can emails come from our own domain?', a: 'Yes. The Super Workspace can connect your own SMTP server, with separate connections per email category, and customise email templates.' },
  { q: 'How do we get started?', a: 'Send us your details on the contact page. The SampCrew team registers your company in the Console, sets up your plan and sends your primary administrator their sign-in.' },
];

export const NAV = [
  { label: 'Platform', href: '/platform' },
  { label: 'Features', href: '/features' },
  { label: 'Workspaces', href: '/ecosystem' },
  { label: 'Solutions', href: '/solutions' },
  { label: 'Why SampCrew', href: '/why-sampcrew' },
  { label: 'Resources', href: '/resources' },
] as const;

export const RESOURCE_LINKS = [
  { label: 'Blogs and Articles', href: '/resources' },
  { label: 'HR Insights', href: '/resources?category=hr-insights' },
  { label: 'Workforce Management Guides', href: '/resources?category=workforce-management-guides' },
  { label: 'Employee Management Resources', href: '/resources?category=employee-management-resources' },
  { label: 'Help and Support', href: '/help-and-support' },
  { label: 'Frequently Asked Questions', href: '/faq' },
] as const;

export const CATEGORY_SLUG: Record<Article['category'], string> = {
  'HR Insights': 'hr-insights',
  'Workforce Management Guides': 'workforce-management-guides',
  'Employee Management Resources': 'employee-management-resources',
  'Product Guides': 'product-guides',
};
