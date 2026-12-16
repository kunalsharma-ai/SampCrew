import { z } from 'zod';
import { MAIL_PROVIDERS, type MailProviderKey } from './email-connections';

/**
 * Mail setup (16 December 2026, Kunal): "no need for individual mailbox for any individual, only SMTP setup required
 * for sending notification, newsletter or any type of mail category". It replaces Communication Settings (3 December
 * 2026), which also had IMAP (receiving), mailboxes per person, workspace allocation and per-person email access.
 *
 *  - SMTP connections only: the servers SampCrew sends through. Nobody in SampCrew has a mailbox, and nothing is
 *    received or synced.
 *  - The Super Workspace sets them up on one page (Mail setup), and picks the company connection (the default) and,
 *    for each mail category (notifications, newsletters, payslips...), the connection it goes out from.
 *  - The activity log email copies what happens in SampCrew to one address, through the connection picked for it.
 */

/** Sign-in providers of SMTP connections connected with Google or Microsoft before 16 December 2026 (still refreshed). */
export const OAUTH_PROVIDERS = ['google', 'microsoft'] as const;
export type CommOAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const providerName = (p: MailProviderKey) => MAIL_PROVIDERS[p]?.name ?? 'Mail server';

// -------------------------------------------------------------------------------------------------------------
// Inputs
// -------------------------------------------------------------------------------------------------------------

const host = z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, 'Enter a server name such as smtp.office365.com (no https:// or port)');
const email = z.email('Enter an email address').max(200).transform((v) => v.trim().toLowerCase());
const name = z.string().trim().min(1, 'Give it a name').max(120);
const displayName = z.string().trim().max(100).regex(/^[^<>"\r\n]*$/, 'Use letters and spaces, without < > or "').default('');
const provider = z.enum(['microsoft365', 'google', 'zoho', 'yahoo', 'godaddy', 'hostinger', 'custom']);

export const commSmtpInput = z.object({
  name,
  email,
  displayName,
  provider,
  host,
  port: z.number().int().min(1).max(65535),
  security: z.enum(['starttls', 'tls', 'none']),
  username: z.string().trim().max(200).default(''),
  /** Empty keeps the saved one (when editing). */
  password: z.string().max(2000).optional(),
  replyTo: z.union([z.literal(''), z.email().max(200)]).default(''),
  /** The company connection: every email without a category connection of its own goes out from it. */
  isDefault: z.boolean().optional(),
}).strict();
export type CommSmtpInput = z.infer<typeof commSmtpInput>;

export const commStatusInput = z.object({ status: z.enum(['active', 'disabled']) }).strict();

export const commActivityQuery = z.object({
  kind: z.enum(['smtp', 'config']).optional(),
  outcome: z.enum(['ok', 'failed']).optional(),
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// -------------------------------------------------------------------------------------------------------------
// Views
// -------------------------------------------------------------------------------------------------------------

export type CommConnectionStatus = 'active' | 'disabled' | 'suspended';
export type CommHealth = 'ok' | 'failed' | 'unknown';
export interface CommCheck { at: string; ok: boolean; title: string | null; fix: string | null; raw: string | null; code?: string | null }

export interface CommProblem {
  /** auth, oauth_expired, connection, rate_limit, never_tested, disabled */
  code: string;
  title: string;
  fix: string;
}

export interface CommSmtpView {
  id: string;
  name: string;
  email: string;
  displayName: string;
  provider: MailProviderKey;
  providerName: string;
  host: string;
  port: number;
  security: 'starttls' | 'tls' | 'none';
  authMethod: 'password' | 'oauth2';
  username: string;
  /** The saved password's last characters (never the password itself). */
  passwordHint: string | null;
  replyTo: string;
  status: CommConnectionStatus;
  health: CommHealth;
  isDefault: boolean;
  lastCheck: CommCheck | null;
  problems: CommProblem[];
  lastSentAt: string | null;
  rateLimitedUntil: string | null;
  sentToday: number;
  /** The mail categories that go out through it (besides everything else when it is the company connection). */
  categories: EmailCategory[];
  /** The activity log email goes out through it. */
  activityLog: boolean;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
}

export interface CommActivityRow {
  id: string;
  at: string;
  kind: string;
  event: string;
  outcome: 'ok' | 'failed' | 'info';
  summary: string;
  connectionName: string | null;
  actor: string | null;
  detail: string | null;
}

/** One email of the outgoing queue, as the delivery log shows it (never its body). */
export interface CommQueueRow { id: string; to: string; subject: string; status: string; at: string; via: string | null; from: string | null; error: string | null; category: EmailCategory }

export interface CommActivityPage {
  rows: CommActivityRow[];
  next: string | null;
  queue: CommQueueRow[];
}

export interface CommTestResult {
  ok: boolean;
  message: string;
  check: CommCheck;
}

// ---------------------------------------------------------------------------------------------------------------------
// Mail categories and the activity log email (10 December 2026, Kunal)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Kunal, 10 December 2026: "add one particular email, and this email maintains our activity log: if somebody checks
 * in, checks out, all the information should be recorded in that email", sent through its own SMTP connection; and
 * one SMTP connection, set by the Super Workspace, that every workspace's email goes out from.
 *
 *  - The company connection is the default SMTP connection. Since 16 December 2026 (Mail setup) every email goes out
 *    from it, or from its category's connection: there are no personal sending accounts any more.
 *  - The activity log email copies what happens in SampCrew to one address: check-ins and check-outs (web, phone, QR,
 *    biometric device), leave, requests and approvals, people changes and, if ticked, everything else in the audit
 *    trail. Either one email per activity or one summary every N minutes. It goes through the SMTP connection picked
 *    for it (or the company connection).
 */
export const ACTIVITY_MAIL_CATEGORIES = ['attendance', 'leave', 'requests', 'people', 'other'] as const;
export type ActivityMailCategory = (typeof ACTIVITY_MAIL_CATEGORIES)[number];
export const ACTIVITY_MAIL_CATEGORY_INFO: Record<ActivityMailCategory, { label: string; description: string }> = {
  attendance: { label: 'Attendance', description: 'Check-ins, check-outs and breaks (web, phone, QR, biometric devices), corrections, overtime, shifts' },
  leave: { label: 'Leave', description: 'Leave applied, approved, rejected, cancelled; balances and comp-offs' },
  requests: { label: 'Requests & approvals', description: 'Requests submitted, approved, rejected, cancelled; profile changes; expenses' },
  people: { label: 'People', description: 'Employees added, changed, moved or exited; invitations, onboarding, offers, assets' },
  other: { label: 'Everything else', description: 'Every other action in the audit trail (settings, sign-ins, payroll, recruitment...)' },
};
export const ACTIVITY_MAIL_DEFAULT_CATEGORIES: ActivityMailCategory[] = ['attendance', 'leave', 'requests', 'people'];
export const ACTIVITY_MAIL_INTERVALS = [15, 30, 60, 240, 1440] as const;

const CATEGORY_PREFIXES: [ActivityMailCategory, readonly string[]][] = [
  ['leave', ['leave', 'comp_off']],
  ['attendance', ['attendance', 'work_mode', 'overtime_claim', 'shift', 'roster', 'late_reminder', 'weekly_off', 'work_schedule', 'kiosk', 'device', 'holiday']],
  ['requests', ['staff_request', 'request', 'approval', 'profile_update', 'expense', 'document_request', 'helpdesk']],
  ['people', ['employee', 'membership', 'member', 'invitation', 'onboarding', 'offer', 'profile', 'hierarchy', 'org_hierarchy', 'bgv', 'asset', 'discipline']],
];

/** The category of an audit action ("leave_request.approved" is leave), for the activity log email's filter. */
export function activityCategoryOf(action: string): ActivityMailCategory {
  const head = action.split(/[.:]/)[0] ?? '';
  for (const [cat, prefixes] of CATEGORY_PREFIXES) if (prefixes.some((p) => head === p || head.startsWith(`${p}_`))) return cat;
  return 'other';
}

/** "leave_request.partly_approved" -> "Leave request partly approved". */
export function activityActionLabel(action: string): string {
  const words = action.replace(/[.:_]+/g, ' ').trim().toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : action;
}


/**
 * Email categories (10 December 2026, Kunal: "list all email types to choose the category, to send common
 * acknowledgements, newsletters or employee emails from one email"). Every email SampCrew sends has a type (its
 * template key); each type falls in one category, and the Super Workspace picks the SMTP connection of each category.
 * A category without its own connection uses the company connection.
 */
export const EMAIL_CATEGORIES = ['acknowledgements', 'announcements', 'employee', 'payroll', 'recruitment', 'account', 'other'] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];
export const EMAIL_CATEGORY_INFO: Record<EmailCategory, { label: string; description: string; examples: string[] }> = {
  acknowledgements: {
    label: 'Acknowledgements', description: 'Confirmations that something was received or recorded',
    examples: ['Approved request confirmations (WFH, leave, on duty...)', 'Leave application emails', 'Career application and enquiry received', 'Helpdesk case and help query received', 'Asset and policy acknowledgements', 'Documents and onboarding forms submitted'],
  },
  announcements: {
    label: 'Announcements & newsletters', description: 'Messages to many people at once',
    examples: ['Announcements and newsletters', 'Announcement reminders', 'Surveys', 'Recognition and team shout-outs', 'Holiday and festive greetings'],
  },
  employee: {
    label: 'Employee notifications', description: 'Everyday emails to employees, managers and HR about their work',
    examples: ['Leave and request decisions, approvals waiting', 'Attendance reminders, penalties, work mode', 'Shifts, rosters, swaps', 'Documents, onboarding, assets, policies', 'Goals, reviews, appraisals, learning, tasks', 'Job, transfer, confirmation and exit notices', 'Helpdesk replies'],
  },
  payroll: {
    label: 'Payroll & payslips', description: 'Salary and payslip emails',
    examples: ['Payslips', 'Salary revisions and adjustments', 'Payroll cycle reviews and payments'],
  },
  recruitment: {
    label: 'Recruitment & candidates', description: 'Emails to candidates and hiring teams',
    examples: ['Messages to candidates', 'Interview invitations and changes', 'Offers and offer letters', 'Rejections', 'Requisitions, proposals and bids'],
  },
  account: {
    label: 'Accounts & sign-in', description: 'Invitations, welcome emails and account changes',
    examples: ['Invitations to SampCrew', 'Welcome emails with the first password', 'Access and role changes', 'Workspace and HR Workspace changes', 'Security alerts'],
  },
  other: {
    label: 'Everything else', description: 'Any other email SampCrew sends',
    examples: ['Automation and webhook alerts', 'Biometric device alerts', 'Support chat', 'Billing notices'],
  },
};

const EMAIL_CATEGORY_PREFIXES: [EmailCategory, readonly string[]][] = [
  ['acknowledgements', ['request.confirmation', 'leave.application', 'career.received', 'career.application_received', 'career.enquiry_received', 'application.received', 'candidate.received', 'helpdesk.case_received', 'helpdesk.case_logged', 'help.query_submitted', 'asset.acknowledged', 'hr_policy.all_acknowledged', 'onboarding.all_submitted', 'document.submitted', 'approval.submitted']],
  ['account', ['invitation', 'membership', 'tenant', 'auth', 'employee.welcome', 'employee.invitation_sent', 'security', 'workspace', 'hr_workspace', 'company']],
  ['recruitment', ['candidate', 'career', 'interview', 'offer', 'requisition', 'employee.offer_letter', 'bid', 'staffing']],
  ['payroll', ['salary', 'payroll', 'payroll_run', 'payslip']],
  ['announcements', ['communication.announcement', 'announcement', 'survey', 'recognition', 'holiday', 'greeting', 'newsletter']],
  ['employee', ['leave', 'request', 'approval', 'attendance', 'shift_swap', 'roster', 'document', 'documents', 'employee', 'profile', 'profile_update', 'onboarding', 'asset', 'goal', 'review', 'appraisal', 'learning', 'task', 'hr_policy', 'helpdesk', 'help', 'bgv', 'import', 'expense']],
];

/** The category of an email type (its template key), e.g. "request.confirmation.wfh" is an acknowledgement. */
export function emailCategoryOf(template: string | null | undefined): EmailCategory {
  const t = (template ?? '').toLowerCase();
  for (const [cat, prefixes] of EMAIL_CATEGORY_PREFIXES) if (prefixes.some((p) => t === p || t.startsWith(`${p}.`))) return cat;
  return 'other';
}

/** Emails that never follow a category route: the activity log (it has its own connection) and template tests. */
export const routesByCategory = (template: string | null | undefined) => !/^(comm\.|email_template\.test$)/.test(template ?? '');

/** "request.confirmation.wfh" -> "Request confirmation wfh", for the list of email types. */
export const emailTypeLabel = (template: string) => activityActionLabel(template);

export const commSendingInput = z.object({
  activityMail: z.object({
    enabled: z.boolean(),
    to: z.union([z.literal(''), z.email('Enter a valid email address').max(200)]),
    /** null: the company connection (the default SMTP connection). */
    smtpConnectionId: z.uuid().nullable(),
    mode: z.enum(['instant', 'digest']),
    everyMinutes: z.coerce.number().int().refine((n) => (ACTIVITY_MAIL_INTERVALS as readonly number[]).includes(n), 'Pick 15, 30, 60, 240 or 1440 minutes'),
    categories: z.array(z.enum(ACTIVITY_MAIL_CATEGORIES)).max(ACTIVITY_MAIL_CATEGORIES.length),
  }).strict().superRefine((v, ctx) => {
    if (v.enabled && !v.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Enter the address that receives the activity log' });
    if (v.enabled && !v.categories.length) ctx.addIssue({ code: 'custom', path: ['categories'], message: 'Tick at least one kind of activity' });
  }),
  /** The SMTP connection of each email category; a category left out (or null) uses the company connection. */
  categoryRoutes: z.partialRecord(z.enum(EMAIL_CATEGORIES), z.uuid().nullable()).default({}),
}).strict();
export type CommSendingInput = z.infer<typeof commSendingInput>;

export interface CommSendingView {
  /** The company connection: the default SMTP connection every workspace's email goes out from. */
  company: { id: string; name: string; email: string; health: CommHealth; status: CommConnectionStatus } | null;
  /** SampCrew's own email server (Super Admin Console) is used when the company has no connection of its own. */
  platformFallback: boolean;
  /** Active SMTP connections the activity log can go through. */
  connections: { id: string; name: string; email: string; isDefault: boolean; health: CommHealth }[];
  /** Every email category, its connection (null: the company connection) and the email types sent in the last 90 days. */
  categories: {
    key: EmailCategory; label: string; description: string; examples: string[];
    smtpConnectionId: string | null;
    /** What it goes through now, in words, or null when nothing can send it. */
    route: string | null;
    types: { template: string; label: string; sent: number; failed: number; lastAt: string | null }[];
  }[];
  activityMail: {
    enabled: boolean;
    to: string;
    smtpConnectionId: string | null;
    /** What the log goes through now, in words ("Activity log (log@acme.com)"), or null when nothing can send it. */
    route: string | null;
    mode: 'instant' | 'digest';
    everyMinutes: number;
    categories: ActivityMailCategory[];
    lastSentAt: string | null;
    lastError: string | null;
    sentCount: number;
    /** The latest activity emails in the outgoing queue (queued, sent, failed). */
    recent: { id: string; subject: string; status: string; at: string; error: string | null }[];
    updatedAt: string | null;
    updatedBy: string | null;
  };
}
