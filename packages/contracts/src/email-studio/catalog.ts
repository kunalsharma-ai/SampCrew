/**
 * Email Studio (23 December 2026, Kunal): the library of every email SampCrew can send, by activity.
 *
 * Each event says where it comes from, so the library never claims an email that nothing sends:
 *  - `mail`: emails SampCrew already sends (the `template` an email is queued with, or a notification kind). Email
 *    Studio gives them their design, subject and on/off switch at the moment they are sent.
 *  - `notice`: in-app notifications of this kind. They are emailed when the module already emails them, and always
 *    when the Super Workspace switches the email on in Email Studio.
 *  - `audit`: an action in the audit trail (sign-in, sign-out, password changed...). Email Studio sends these itself.
 *  - `punch`: a check-in or check-out (attendance_events). Email Studio sends these itself.
 *  - `daily`: a daily check (birthdays, work anniversaries, task deadlines, leave tomorrow...). Email Studio sends.
 *  - none: a ready template for automation rules and test sends; the library shows "No automatic trigger yet".
 *
 * New events are added here only: the library, the editor, automation rules and Console controls pick them up.
 */

export const STUDIO_CATEGORIES = ['account', 'super', 'hr', 'employee', 'attendance', 'leave', 'recruitment', 'learning', 'performance', 'payroll', 'exit', 'system'] as const;
export type StudioCategory = (typeof STUDIO_CATEGORIES)[number];

export const STUDIO_DESIGNS = [
  'corporate',
  'premium_minimal',
  'modern_gradient',
  'royal_blue',
  'dark_premium',
  'white_gold',
  'vibrant',
  'glass',
  'colourful',
  'minimal',
  'executive',
  'modern_3d',
  'card_layout',
] as const;
export type StudioDesignKey = (typeof STUDIO_DESIGNS)[number];

/** Illustrations shipped with SampCrew (apps/api/assets/email-art), drawn for SampCrew: free to use in any email. */
export const STUDIO_ART = [
  'welcome',
  'shield',
  'key',
  'calendar',
  'clock',
  'beach',
  'briefcase',
  'trophy',
  'cap',
  'wallet',
  'megaphone',
  'cake',
  'chart',
  'rocket',
  'door',
  'gear',
  'check',
  'bell',
  'heart',
  'document',
  'star',
  'handshake',
] as const;
export type StudioArtKey = (typeof STUDIO_ART)[number];

export const STUDIO_CATEGORY_INFO: Record<StudioCategory, { letter: string; label: string; description: string; design: StudioDesignKey; art: StudioArtKey }> = {
  account: { letter: 'A', label: 'Account registration & authentication', description: 'Welcome, verification, passwords, sign-in alerts and account status.', design: 'corporate', art: 'shield' },
  super: { letter: 'B', label: 'Super Workspace notifications', description: 'What the Super Workspace hears about the whole company.', design: 'executive', art: 'chart' },
  hr: { letter: 'C', label: 'HR Workspace notifications', description: 'Onboarding, documents, leave, attendance and people events for HR.', design: 'royal_blue', art: 'briefcase' },
  employee: { letter: 'D', label: 'Employee Workspace notifications', description: 'Everyday emails to employees about their own work.', design: 'modern_gradient', art: 'bell' },
  attendance: { letter: 'E', label: 'Attendance & time management', description: 'Check-ins, reminders, corrections, location and reports.', design: 'minimal', art: 'clock' },
  leave: { letter: 'F', label: 'Leave management', description: 'Applications, decisions, balances and reminders.', design: 'premium_minimal', art: 'beach' },
  recruitment: { letter: 'G', label: 'Recruitment & onboarding', description: 'Candidates, interviews, offers, joining and probation.', design: 'white_gold', art: 'handshake' },
  learning: { letter: 'H', label: 'Learning & development', description: 'Courses, training, assignments, certificates and badges.', design: 'vibrant', art: 'cap' },
  performance: { letter: 'I', label: 'Performance & engagement', description: 'Reviews, goals, PIPs, recognition and surveys.', design: 'glass', art: 'trophy' },
  payroll: { letter: 'J', label: 'Payroll & finance', description: 'Salary, payslips, bonuses, reimbursements and tax.', design: 'dark_premium', art: 'wallet' },
  exit: { letter: 'K', label: 'Resignation & exit', description: 'Resignation, notice period, clearance and letters.', design: 'premium_minimal', art: 'door' },
  system: { letter: 'L', label: 'System & administration', description: 'Settings, permissions, features, subscription and data jobs.', design: 'minimal', art: 'gear' },
};

/** Who the email is for. Used to pick the default recipient and to group the library. */
export type StudioAudience = 'employee' | 'hr' | 'super' | 'console' | 'candidate' | 'manager';

export type StudioDaily =
  | 'birthday'
  | 'anniversary'
  | 'task_due'
  | 'task_overdue'
  | 'leave_tomorrow'
  | 'leave_return'
  | 'no_check_in'
  | 'no_check_out'
  | 'probation_due'
  | 'joining_tomorrow'
  | 'subscription_expiry'
  | 'learning_due'
  | 'notice_period_end'
  | 'pending_leave';
export const STUDIO_DAILY: readonly StudioDaily[] = [
  'birthday',
  'anniversary',
  'task_due',
  'task_overdue',
  'leave_tomorrow',
  'leave_return',
  'no_check_in',
  'no_check_out',
  'probation_due',
  'joining_tomorrow',
  'subscription_expiry',
  'learning_due',
  'notice_period_end',
  'pending_leave',
];

export interface StudioSource {
  mail?: readonly string[];
  notice?: readonly string[];
  audit?: readonly string[];
  punch?: 'in' | 'out';
  daily?: StudioDaily;
}

export interface StudioBlockDef {
  type: string;
  [k: string]: unknown;
}

export interface StudioEventDef {
  key: string;
  category: StudioCategory;
  name: string;
  audience: StudioAudience;
  /** Account and security emails: never switched off, never unsubscribed (Kunal: must not compromise security). */
  security: boolean;
  /** Everyday work emails a person cannot unsubscribe from (they are part of the job); engagement emails can be. */
  essential: boolean;
  source: StudioSource;
  /** Whether Email Studio sends it (audit, punch, daily) before anyone changes the switch. */
  defaultOn: boolean;
  design: StudioDesignKey;
  /** A large illustration on top. Used on welcome, celebration and achievement emails, not on routine notices. */
  art: StudioArtKey | null;
  subject: string;
  preheader: string;
  blocks: StudioBlockDef[];
}

interface Opts {
  /** subject */ s: string;
  /** heading */ h?: string;
  /** intro text */ t?: string;
  /** info rows: "Label=var;Label=var" */ i?: string;
  /** button: "Label|{{var}}" */ b?: string;
  /** status: "tone:Label" */ st?: string;
  /** progress: "Label|{{var}}" (percent) */ pr?: string;
  src?: StudioSource;
  aud?: StudioAudience;
  sec?: boolean;
  /** engagement email: may be unsubscribed */ opt?: boolean;
  on?: boolean;
  d?: StudioDesignKey;
  /** illustration, or '-' for none */ art?: StudioArtKey | '-';
  /** show the SampCrew message (what the module wrote) — default true for mail/notice events */ msg?: boolean;
}

/** Illustrations are kept for these: everything else is a light notice (Kunal: avoid making routine notifications heavy). */
const HERO_WORDS = /welcome|birthday|anniversar|congrat|recognition|appreciation|badge|achievement|certificate|completed|confirmed|selected|offer|bonus|joining|onboarding/i;

function build(category: StudioCategory, key: string, name: string, o: Opts): StudioEventDef {
  const info = STUDIO_CATEGORY_INFO[category];
  const src = o.src ?? {};
  const fromModule = Boolean(src.mail?.length || src.notice?.length);
  const blocks: StudioBlockDef[] = [];
  const art = o.art === '-' ? null : (o.art ?? (HERO_WORDS.test(name) ? info.art : null));
  if (art) blocks.push({ type: 'hero', art });
  blocks.push({ type: 'heading', text: o.h ?? name });
  if (o.st) {
    const [tone, label] = o.st.split(':');
    blocks.push({ type: 'status', tone, label });
  }
  blocks.push({ type: 'text', text: o.t ?? 'Hello {{recipient_first_name}},' });
  if (o.msg ?? fromModule) blocks.push({ type: 'message' });
  if (o.i)
    blocks.push({
      type: 'info',
      rows: o.i.split(';').map((r) => {
        const [label, v] = r.split('=');
        return { label: label!.trim(), value: `{{${v!.trim()}}}` };
      }),
    });
  if (o.pr) {
    const [label, value] = o.pr.split('|');
    blocks.push({ type: 'progress', label, value });
  }
  const [bl, bu] = (o.b ?? (fromModule ? 'Open in SampCrew|{{action_url}}' : 'Open SampCrew|{{app_url}}')).split('|');
  blocks.push({ type: 'button', label: bl, url: bu });
  blocks.push({ type: 'signature' });
  return {
    key: `${category}.${key}`,
    category,
    name,
    audience: o.aud ?? 'employee',
    security: o.sec ?? false,
    essential: !o.opt,
    source: src,
    defaultOn: o.on ?? (o.sec ? true : false),
    design: o.d ?? (art && category !== 'account' && category !== 'payroll' ? (o.opt ? 'colourful' : 'modern_3d') : info.design),
    art,
    subject: o.s,
    // Variables are kept (filled in per person); cut at a space, so a {{variable}} is never split.
    preheader: o.t ? (o.t.length <= 140 ? o.t : o.t.slice(0, o.t.lastIndexOf(' ', 140))) : name,
    blocks,
  };
}

type Row = [key: string, name: string, opts: Opts];
const group = (category: StudioCategory, rows: Row[]) => rows.map(([k, n, o]) => build(category, k, n, o));

const SIGN_IN = 'Time=login_time;Device=login_device;IP address=login_ip';

// ---------------------------------------------------------------------------------------------------------------------
// A. Account registration & authentication
// ---------------------------------------------------------------------------------------------------------------------
const ACCOUNT = group('account', [
  [
    'welcome',
    'Welcome to SampCrew',
    {
      s: 'Welcome to {{company_name}} on SampCrew',
      t: 'Hello {{recipient_first_name}}, your {{company_name}} workspace is ready. Everything about your work, in one place.',
      src: { mail: ['employee.welcome'] },
      art: 'welcome',
      sec: true,
    },
  ],
  [
    'registration',
    'New account registration confirmation',
    {
      s: 'Your SampCrew account is registered',
      t: 'Hello {{recipient_first_name}}, your account for {{company_name}} was registered with {{recipient_email}}.',
      src: { audit: ['membership.login_created'] },
      sec: true,
    },
  ],
  ['verify_email', 'Email address verification', { s: 'Verify your email address', t: 'Please confirm that {{recipient_email}} is your address.', sec: true, b: 'Verify my email|{{action_url}}' }],
  [
    'verify_otp',
    'Email verification OTP',
    { s: 'Your verification code: {{otp_code}}', t: 'Use this code to verify your email. It expires in {{otp_minutes|10}} minutes.', i: 'Code=otp_code', sec: true },
  ],
  [
    'activated',
    'Account activation confirmation',
    {
      s: 'Your account is active',
      t: 'Your SampCrew account in {{company_name}} is now active. You can sign in from the Web Portal or the phone app.',
      src: { audit: ['membership.activated'] },
      st: 'success:Active',
      sec: true,
    },
  ],
  [
    'created',
    'Account successfully created',
    {
      s: 'Your account was created',
      t: 'An account was created for you in {{company_name}}. Follow the invitation to set your password.',
      src: { mail: ['invitation'] },
      sec: true,
      b: 'Accept the invitation|{{action_url}}',
    },
  ],
  [
    'password_reset',
    'Password reset request',
    {
      s: 'Reset your password',
      t: 'We received a request to reset the password for {{recipient_email}}. If it was not you, ignore this email.',
      src: { mail: ['password_reset'] },
      sec: true,
      art: 'key',
      d: 'corporate',
    },
  ],
  [
    'password_changed',
    'Password successfully changed',
    {
      s: 'Your password was changed',
      t: 'The password for {{recipient_email}} was changed on {{current_date}} at {{current_time}}. If this was not you, reset it straight away.',
      src: { audit: ['auth.password_changed'], mail: ['password_reset_done'] },
      st: 'warning:Security notice',
      sec: true,
    },
  ],
  [
    'forgot_password',
    'Forgot password instructions',
    {
      s: 'How to get back into SampCrew',
      t: 'Open the sign-in page, choose "Forgot password" and enter {{recipient_email}}. We will email you a link and a code.',
      sec: true,
      b: 'Go to sign-in|{{app_url}}',
    },
  ],
  ['login_otp', 'Login verification OTP', { s: 'Your sign-in code: {{otp_code}}', t: 'Use this code to finish signing in. Never share it with anyone.', i: 'Code=otp_code', sec: true }],
  [
    'new_device',
    'New device login alert',
    {
      s: 'New sign-in to your account from {{login_device}}',
      t: 'Your account was just used to sign in from a device we have not seen before.',
      i: SIGN_IN,
      st: 'warning:New device',
      src: { audit: ['auth.login'] },
      sec: true,
    },
  ],
  [
    'new_location',
    'Login from an unfamiliar location',
    {
      s: 'Sign-in from a new network',
      t: 'Your account was used from an IP address it has not used before. If this was you, nothing to do.',
      i: SIGN_IN,
      st: 'warning:New network',
      src: { audit: ['auth.login'] },
      sec: true,
    },
  ],
  [
    'login_success',
    'Successful login notification',
    { s: 'You signed in to {{company_name}}', t: 'You signed in to SampCrew at {{login_time}}.', i: SIGN_IN, st: 'success:Signed in', src: { audit: ['auth.login'] }, on: false, sec: false },
  ],
  [
    'login_failed',
    'Failed login attempt notification',
    {
      s: 'Someone tried to sign in to your account',
      t: 'A sign-in to {{recipient_email}} failed because the password was wrong ({{failed_attempts}} in a row).',
      i: 'Time=current_time;IP address=login_ip',
      st: 'danger:Failed sign-in',
      src: { audit: ['auth.login_failed'] },
      sec: true,
    },
  ],
  [
    'locked',
    'Account temporarily locked',
    {
      s: 'Your account is locked for a while',
      t: 'After too many failed sign-ins your account is locked until {{lock_until}}. Reset your password to unlock it now.',
      st: 'danger:Locked',
      src: { audit: ['employee.login_lock', 'auth.login_failed'], notice: ['security.admin_locked'] },
      sec: true,
    },
  ],
  ['unlocked', 'Account unlocked', { s: 'Your account is unlocked', t: 'You can sign in again.', st: 'success:Unlocked', src: { audit: ['employee.login_unlock'] }, sec: true }],
  [
    'deactivated',
    'Account deactivated',
    {
      s: 'Your SampCrew account was deactivated',
      t: 'Your access to {{company_name}} on SampCrew was switched off. Contact {{support_email}} if you think this is a mistake.',
      st: 'neutral:Deactivated',
      sec: true,
    },
  ],
  ['reactivated', 'Account reactivated', { s: 'Welcome back: your account is active again', t: 'Your access to {{company_name}} on SampCrew is back.', st: 'success:Active', sec: true }],
  [
    'session_expired',
    'Session expiration notification',
    { s: 'You were signed out after a period of inactivity', t: 'For your security we signed you out of SampCrew after it was left idle.', src: { audit: ['auth.idle_timeout'] }, on: false },
  ],
  [
    'logout',
    'Logout confirmation',
    { s: 'You signed out of SampCrew', t: 'You signed out of {{company_name}} at {{logout_time}}.', i: 'Time=logout_time;IP address=login_ip', src: { audit: ['auth.logout'] }, on: false },
  ],
  [
    'invitation',
    'Workspace invitation',
    {
      s: "You're invited to {{company_name}} on SampCrew",
      t: 'Hello, you were invited to join {{company_name}}.',
      src: { mail: ['invitation'] },
      sec: true,
      art: 'welcome',
      b: 'Accept the invitation|{{action_url}}',
    },
  ],
  [
    'two_step_on',
    'Two-step sign-in switched on',
    { s: 'Two-step sign-in is on', t: 'Your account now asks for an authenticator code at sign-in.', st: 'success:Protected', src: { audit: ['auth.mfa_enabled'] }, sec: true },
  ],
  [
    'two_step_off',
    'Two-step sign-in switched off',
    {
      s: 'Two-step sign-in was switched off',
      t: 'Your account no longer asks for an authenticator code. If this was not you, change your password now.',
      st: 'warning:Less protected',
      src: { audit: ['auth.mfa_disabled'] },
      sec: true,
    },
  ],
  [
    'sessions_revoked',
    'Signed out everywhere',
    { s: 'You were signed out on your other devices', t: 'Every other device signed in to your account was signed out.', src: { audit: ['auth.other_sessions_revoked'] }, sec: true },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// B. Super Workspace notifications
// ---------------------------------------------------------------------------------------------------------------------
const SUPER = group('super', [
  [
    'hr_workspace_created',
    'New HR Workspace created',
    { s: 'New HR Workspace: {{hr_workspace_name}}', aud: 'super', src: { notice: ['workspace.created', 'hr_workspace.people_joined'], audit: ['hr_workspace.created'] } },
  ],
  [
    'employee_added',
    'New employee added',
    {
      s: 'New employee: {{employee_name}}',
      aud: 'super',
      i: 'Employee=employee_name;Employee ID=employee_id;Department=department_name;Joining date=joining_date',
      src: { audit: ['employee.created'] },
    },
  ],
  ['invite_sent', 'Employee invitation sent', { s: 'Invitation sent to {{employee_email}}', aud: 'super', src: { audit: ['membership.invited'] } }],
  ['invite_accepted', 'Employee invitation accepted', { s: '{{employee_name}} accepted the invitation', aud: 'super', st: 'success:Joined', src: { audit: ['membership.activated'] } }],
  ['invite_expired', 'Employee invitation expired', { s: 'Invitation to {{employee_email}} expired', aud: 'super', st: 'warning:Expired' }],
  ['department_created', 'New department created', { s: 'New department: {{department_name}}', aud: 'super', src: { audit: ['department.created'] } }],
  ['designation_added', 'New designation added', { s: 'New designation: {{designation}}', aud: 'super', src: { audit: ['designation.created'] } }],
  ['branch_created', 'New branch or office created', { s: 'New office: {{work_location}}', aud: 'super', src: { audit: ['work_mode.office_created'] } }],
  [
    'profile_updated',
    'Employee profile updated',
    { s: "{{employee_name}}'s profile was updated", aud: 'super', src: { notice: ['profile.updated_by_hr', 'profile_update.changed_by_hr'], audit: ['employee.updated'] } },
  ],
  ['documents_submitted', 'Employee documents submitted', { s: '{{employee_name}} submitted documents', aud: 'super', src: { notice: ['document.submitted', 'onboarding.all_submitted'] } }],
  ['documents_pending', 'Employee documents pending', { s: 'Documents still pending', aud: 'super', st: 'warning:Pending', src: { notice: ['document.overdue', 'document.deadline'] } }],
  ['employee_deactivated', 'Employee account deactivated', { s: "{{employee_name}}'s account was deactivated", aud: 'super', src: { audit: ['employee.login_lock'] } }],
  ['employee_terminated', 'Employee account terminated', { s: '{{employee_name}} left {{company_name}}', aud: 'super', src: { audit: ['employee.exited'] } }],
  ['resignation_submitted', 'Employee resignation submitted', { s: '{{employee_name}} submitted a resignation', aud: 'super', src: { notice: ['employee.exit_scheduled'] } }],
  [
    'leave_received',
    'Leave request received',
    { s: 'Leave request from {{employee_name}}', aud: 'super', i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date', src: { notice: ['approval.requested', 'leave.type_approval'] } },
  ],
  [
    'attendance_irregular',
    'Attendance irregularity alert',
    { s: 'Attendance needs a look: {{employee_name}}', aud: 'super', st: 'warning:Irregular', src: { notice: ['attendance.verification_needed', 'attendance.location_unverified'] } },
  ],
  [
    'payroll_processing',
    'Payroll processing notification',
    { s: 'Payroll for {{salary_month}} is being processed', aud: 'super', src: { notice: ['salary.cycle_calculated', 'salary.cycle_review', 'salary.cycle_finalised'] } },
  ],
  ['hr_announcement', 'Important HR announcements', { s: '{{notice_title}}', aud: 'super', art: 'megaphone', src: { mail: ['communication.announcement'], notice: ['announcement.reminder'] } }],
  [
    'subscription_expiry',
    'Subscription expiry notification',
    {
      s: 'Your SampCrew plan ends on {{subscription_end_date}}',
      aud: 'super',
      st: 'warning:Renew soon',
      i: 'Plan=subscription_plan;Ends on=subscription_end_date',
      src: { daily: 'subscription_expiry' },
      on: true,
    },
  ],
  ['usage_summary', 'Workspace usage and activity summaries', { s: '{{company_name}}: activity summary', aud: 'super', src: { mail: ['comm.activity_log.digest', 'comm.activity_log'] }, art: '-' }],
  [
    'general',
    'Other Super Workspace notices',
    {
      s: '{{notice_title}}',
      aud: 'super',
      src: { notice: ['company.created', 'billing.plan_request_declined', 'payments.refund_issued', 'device.offline', 'workflow.failed', 'workflow.notice', 'webhook.disabled'] },
    },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// C. HR Workspace notifications
// ---------------------------------------------------------------------------------------------------------------------
const HR = group('hr', [
  [
    'onboarding_new',
    'New employee onboarding',
    { s: 'Onboarding started for {{employee_name}}', aud: 'hr', src: { notice: ['onboarding.created', 'onboarding.assigned', 'onboarding.checklist_assigned'] } },
  ],
  ['joining_confirmed', 'Employee joining confirmation', { s: '{{employee_name}} joined today', aud: 'hr', st: 'success:Joined', src: { notice: ['employee.joining'] } }],
  [
    'info_update',
    'Employee information update',
    {
      s: '{{employee_name}} asked to update their details',
      aud: 'hr',
      src: { notice: ['profile_update.info_requested', 'employee.sensitive_changed', 'employee.job_changed', 'employee.transferred', 'employee.role_tags_changed'] },
    },
  ],
  [
    'doc_verification',
    'Employee document verification',
    { s: 'Documents to verify: {{employee_name}}', aud: 'hr', src: { notice: ['document.added', 'document.requested', 'documents.access_changed'] } },
  ],
  ['doc_missing', 'Missing employee documents', { s: 'Missing documents: {{employee_name}}', aud: 'hr', st: 'warning:Missing', src: { notice: ['document.expired', 'document.cancelled'] } }],
  [
    'leave_application',
    'Leave application received',
    {
      s: 'Leave application: {{employee_name}}',
      aud: 'hr',
      i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date;Days=leave_days',
      src: { mail: ['leave.application'], notice: ['approval.submitted'] },
    },
  ],
  [
    'leave_approved',
    'Leave approved (HR copy)',
    { s: "{{employee_name}}'s leave was approved", aud: 'hr', st: 'success:Approved', src: { notice: ['approval.progressed', 'approval.auto_approved'] } },
  ],
  ['leave_rejected', 'Leave rejected (HR copy)', { s: "{{employee_name}}'s leave was not approved", aud: 'hr', st: 'danger:Rejected' }],
  ['leave_cancelled', 'Leave cancelled (HR copy)', { s: '{{employee_name}} cancelled leave', aud: 'hr', st: 'neutral:Cancelled', src: { notice: ['request.cancelled'] } }],
  ['attendance_correction', 'Attendance correction request', { s: 'Attendance correction from {{employee_name}}', aud: 'hr' }],
  ['late_arrival', 'Late arrival notification', { s: '{{employee_name}} is late today', aud: 'hr', st: 'warning:Late', src: { notice: ['attendance.late_reminder_team'] } }],
  ['early_departure', 'Early departure notification', { s: '{{employee_name}} left early', aud: 'hr', st: 'warning:Early out' }],
  ['absence', 'Absence notification', { s: '{{employee_name}} has not checked in', aud: 'hr', st: 'danger:Absent' }],
  ['wfh_approved', 'Work-from-home approval', { s: "{{employee_name}}'s work from home was approved", aud: 'hr', st: 'success:Approved', src: { notice: ['attendance.work_mode_changed'] } }],
  ['wfh_rejected', 'Work-from-home rejection', { s: "{{employee_name}}'s work from home was not approved", aud: 'hr', st: 'danger:Rejected', src: { notice: ['attendance.work_mode_corrected'] } }],
  ['shift_allocation', 'Shift allocation', { s: 'Shifts allocated', aud: 'hr', src: { notice: ['roster.published'] } }],
  ['shift_change', 'Shift change notification', { s: 'Shift change request', aud: 'hr', src: { notice: ['shift_swap.asked', 'shift_swap.approved', 'shift_swap.declined'] } }],
  ['birthday', 'Employee birthday notification', { s: "Today is {{employee_name}}'s birthday", aud: 'hr', art: 'cake', opt: true, src: { daily: 'birthday' } }],
  ['anniversary', 'Work anniversary notification', { s: '{{employee_name}} completes {{years_of_service}} years today', aud: 'hr', art: 'star', opt: true, src: { daily: 'anniversary' } }],
  ['review', 'Performance review notification', { s: 'Reviews to complete', aud: 'hr', src: { notice: ['appraisal.hr_pending', 'appraisal.manager_submitted', 'review.manager_requested'] } }],
  ['pip', 'PIP initiation notification', { s: 'Performance improvement plan for {{employee_name}}', aud: 'hr' }],
  ['training_assigned', 'Training assignment notification', { s: 'Training assigned to {{employee_name}}', aud: 'hr', src: { notice: ['learning.submission'] } }],
  [
    'training_completed',
    'Training completion notification',
    { s: '{{employee_name}} completed {{training_name}}', aud: 'hr', st: 'success:Completed', src: { notice: ['learning.learner_completed', 'learning.learner_failed'] } },
  ],
  ['resignation', 'Employee resignation notification', { s: 'Resignation: {{employee_name}}', aud: 'hr', src: { notice: ['employee.exit_scheduled'] } }],
  ['exit_interview', 'Exit interview notification', { s: 'Exit interview with {{employee_name}}', aud: 'hr' }],
  ['clearance', 'Employee clearance notification', { s: 'Clearance for {{employee_name}}', aud: 'hr', src: { notice: ['asset.returned'] } }],
  [
    'general',
    'Other HR notices',
    {
      s: '{{notice_title}}',
      aud: 'hr',
      src: {
        notice: [
          'help.query_assigned',
          'help.query_submitted',
          'helpdesk.assigned',
          'helpdesk.case_new',
          'hr_policy.concern_raised',
          'hr_policy.observation',
          'hr_policy.observation_comment',
          'hr_policy.review_due',
          'hr_policy.salary_review',
          'hr_policy.all_acknowledged',
          'bgv.agency_report',
          'bgv.assigned',
          'employee.confirmation_due',
          'hr_workspace.admin_added',
          'hr_workspace.admin_removed',
          'import.finished',
        ],
      },
    },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// D. Employee Workspace notifications
// ---------------------------------------------------------------------------------------------------------------------
const EMPLOYEE = group('employee', [
  [
    'welcome',
    'Welcome and onboarding',
    {
      s: 'Welcome aboard, {{recipient_first_name}}!',
      t: 'We are glad you are here. Your first days at {{company_name}} are all set out in SampCrew.',
      art: 'welcome',
      src: { notice: ['onboarding.assigned'] },
    },
  ],
  ['activation', 'Employee account activation', { s: 'Your employee account is ready', st: 'success:Active', src: { audit: ['membership.activated'] }, on: false }],
  ['login', 'Login confirmation', { s: 'You signed in at {{login_time}}', i: SIGN_IN, src: { audit: ['auth.login'] }, on: false }],
  ['password_changed', 'Password change confirmation', { s: 'Your password was changed', st: 'warning:Security notice', sec: true }],
  [
    'attendance_marked',
    'Attendance marked successfully',
    { s: 'Checked in at {{check_in_time}}', i: 'Check-in=check_in_time;Work mode=work_mode;Place=work_location', st: 'success:Present', src: { punch: 'in' }, on: false, opt: true },
  ],
  ['attendance_missing', 'Attendance not marked', { s: 'You have not checked in today', st: 'danger:Not marked', src: { daily: 'no_check_in' }, on: false }],
  ['check_in_reminder', 'Check-in reminder', { s: 'Reminder: check in for today', src: { notice: ['attendance.late_reminder'] } }],
  ['check_out_reminder', 'Check-out reminder', { s: "Don't forget to check out", src: { notice: ['attendance.missing_check_out'] } }],
  [
    'late_alert',
    'Late arrival alert',
    {
      s: 'You checked in late today',
      st: 'warning:Late',
      src: { notice: ['attendance.penalty_applied', 'attendance.penalty_cancelled', 'attendance.penalty_waived', 'attendance.late_reminder_withdrawn'] },
    },
  ],
  [
    'leave_submitted',
    'Leave application submitted',
    { s: 'Your leave application was sent', i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date', st: 'info:Submitted', src: { mail: ['request.confirmation.*'] } },
  ],
  [
    'leave_approved',
    'Leave approved',
    { s: 'Your leave is approved', st: 'success:Approved', i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date', src: { notice: ['leave.approved', 'leave.type_decided'] } },
  ],
  ['leave_rejected', 'Leave rejected', { s: 'Your leave was not approved', st: 'danger:Not approved' }],
  ['leave_balance', 'Leave balance updated', { s: 'Your leave balance changed', src: { notice: ['leave.adjusted', 'leave.quantity_assigned'] } }],
  ['wfh_submitted', 'Work-from-home request submitted', { s: 'Your work from home request was sent', st: 'info:Submitted' }],
  ['wfh_approved', 'Work-from-home approved', { s: 'Work from home approved', st: 'success:Approved' }],
  ['wfh_rejected', 'Work-from-home rejected', { s: 'Work from home not approved', st: 'danger:Not approved' }],
  ['task_assigned', 'New task assigned', { s: 'New task: {{task_name}}', i: 'Task=task_name;Due=task_deadline', src: { notice: ['task.assigned'] } }],
  ['task_reminder', 'Task deadline reminder', { s: 'Due tomorrow: {{task_name}}', i: 'Task=task_name;Due=task_deadline', st: 'warning:Due soon', src: { daily: 'task_due' }, on: false }],
  ['task_completed', 'Task completed', { s: 'Task completed: {{task_name}}', st: 'success:Done', src: { notice: ['task.updated'] } }],
  ['task_overdue', 'Task overdue', { s: 'Overdue: {{task_name}}', st: 'danger:Overdue', src: { daily: 'task_overdue' }, on: false }],
  ['training_new', 'New training assigned', { s: 'New training: {{training_name}}', src: { notice: ['learning.assigned'] } }],
  ['training_reminder', 'Training reminder', { s: 'Reminder: finish {{training_name}}', src: { daily: 'learning_due' }, on: false }],
  ['training_done', 'Training completed', { s: 'You completed {{training_name}}', st: 'success:Completed', src: { notice: ['learning.completed'] } }],
  ['announcement', 'New company announcement', { s: '{{notice_title}}', art: 'megaphone', opt: true, src: { mail: ['communication.announcement'] } }],
  [
    'birthday',
    'Birthday wishes',
    { s: 'Happy birthday, {{recipient_first_name}}!', t: 'Everyone at {{company_name}} wishes you a wonderful year ahead.', art: 'cake', opt: true, src: { daily: 'birthday' }, on: false },
  ],
  [
    'anniversary',
    'Work anniversary wishes',
    { s: 'Happy work anniversary, {{recipient_first_name}}!', t: 'Thank you for {{years_of_service}} years with {{company_name}}.', art: 'star', opt: true, src: { daily: 'anniversary' }, on: false },
  ],
  ['review_scheduled', 'Performance review scheduled', { s: 'Your performance review is scheduled', src: { notice: ['review.self_requested', 'appraisal.assigned'] } }],
  [
    'payslip',
    'Payslip available',
    { s: 'Your payslip for {{salary_month}}', art: 'wallet', src: { mail: ['salary.payslip'], notice: ['payslip.published', 'salary.payslip_generated', 'salary.payslip_emailed'] } },
  ],
  ['salary_processed', 'Salary processed notification', { s: 'Your salary for {{salary_month}} is processed', st: 'success:Paid', src: { notice: ['salary.paid'] } }],
  ['policy_update', 'Policy update notification', { s: 'Policy update: {{notice_title}}', src: { notice: ['hr_policy.deadline', 'hr_policy.concern_answered'] } }],
  ['resignation_confirmation', 'Resignation submission confirmation', { s: 'We received your resignation', st: 'info:Received' }],
  ['exit_process', 'Exit process notification', { s: 'Your exit process', src: { notice: ['employee.exit_scheduled'] } }],
  [
    'general',
    'Other employee notices',
    {
      s: '{{notice_title}}',
      src: {
        notice: [
          'request.commented',
          'request.reminder',
          'helpdesk.reply',
          'helpdesk.status',
          'helpdesk.case_logged',
          'helpdesk.case_received',
          'asset.assigned',
          'asset.acknowledged',
          'support.message',
          'support.reply',
          'support.started',
          'support.assigned',
          'employee.permanent',
          'employee.confirmed',
        ],
      },
    },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// E. Attendance & time management
// ---------------------------------------------------------------------------------------------------------------------
const ATTENDANCE = group('attendance', [
  ['daily_summary', 'Daily attendance summary', { s: 'Attendance today: {{company_name}}', aud: 'hr', src: { mail: ['comm.activity_log.digest'] } }],
  ['missing_check_in', 'Missing check-in', { s: 'No check-in recorded today', st: 'danger:Missing', src: { daily: 'no_check_in' }, on: false }],
  ['missing_check_out', 'Missing check-out', { s: 'No check-out recorded', st: 'warning:Missing', src: { daily: 'no_check_out' }, on: false }],
  ['late', 'Late attendance', { s: 'Late check-in at {{check_in_time}}', st: 'warning:Late' }],
  ['early_out', 'Early check-out', { s: 'Early check-out at {{check_out_time}}', i: 'Check-out=check_out_time', st: 'warning:Early', src: { punch: 'out' }, on: false }],
  ['unauthorised_absence', 'Unauthorised absence', { s: 'Absence without leave', st: 'danger:Absent' }],
  ['overtime', 'Overtime approval', { s: 'Overtime to approve', aud: 'manager', src: { notice: ['attendance.offday_work'] } }],
  ['correction_request', 'Attendance correction request', { s: 'Attendance correction requested', aud: 'manager' }],
  ['correction_approved', 'Attendance correction approval', { s: 'Your attendance correction was approved', st: 'success:Approved', src: { audit: ['attendance.regularized'] } }],
  ['correction_rejected', 'Attendance correction rejection', { s: 'Your attendance correction was not approved', st: 'danger:Not approved' }],
  [
    'wfo',
    'WFO attendance confirmation',
    { s: 'Checked in at the office at {{check_in_time}}', i: 'Check-in=check_in_time;Place=work_location', st: 'success:Office', src: { punch: 'in' }, on: false, opt: true },
  ],
  ['wfh', 'WFH attendance confirmation', { s: 'Checked in from home at {{check_in_time}}', i: 'Check-in=check_in_time', st: 'success:Home', src: { punch: 'in' }, on: false, opt: true }],
  [
    'check_out',
    'Check-out confirmation',
    { s: 'Checked out at {{check_out_time}}', i: 'Check-in=check_in_time;Check-out=check_out_time', st: 'success:Checked out', src: { punch: 'out' }, on: false, opt: true },
  ],
  ['location_mismatch', 'Office location mismatch', { s: 'Your check-in was away from the office', st: 'warning:Location', src: { notice: ['attendance.location_unverified'] } }],
  ['geo_failure', 'Geo-location verification failure', { s: 'We could not verify your location', st: 'danger:Not verified', src: { notice: ['attendance.verification_needed'] } }],
  ['weekly_report', 'Weekly attendance report', { s: 'Your attendance this week', art: 'chart' }],
  ['monthly_report', 'Monthly attendance report', { s: 'Your attendance for {{salary_month}}', art: 'chart' }],
  [
    'regularisation_reminder',
    'Attendance regularisation reminder',
    { s: 'Please regularise your attendance', src: { notice: ['attendance.schedule', 'attendance.weekly_off', 'attendance.reward_granted'] } },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// F. Leave management
// ---------------------------------------------------------------------------------------------------------------------
const LEAVE_INFO = 'Employee=employee_name;Leave type=leave_type;From=leave_start_date;To=leave_end_date;Days=leave_days';
const LEAVE = group('leave', [
  ['new_application', 'New leave application', { s: 'New leave application: {{employee_name}}', aud: 'manager', i: LEAVE_INFO, src: { mail: ['leave.application'] } }],
  [
    'approval_request',
    'Leave approval request',
    { s: 'Leave to approve: {{employee_name}}', aud: 'manager', i: LEAVE_INFO, b: 'Approve or decline|{{action_url}}', src: { notice: ['approval.requested'] } },
  ],
  [
    'approved',
    'Leave approval confirmation',
    {
      s: 'Leave approved: {{leave_start_date}} to {{leave_end_date}}',
      st: 'success:Approved',
      i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date',
      src: { notice: ['leave.approved'] },
    },
  ],
  ['rejected', 'Leave rejection', { s: 'Leave not approved', st: 'danger:Not approved', i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date' }],
  ['cancelled', 'Leave cancellation', { s: 'Leave cancelled', st: 'neutral:Cancelled', src: { notice: ['leave.cancelled'] } }],
  ['balance_update', 'Leave balance update', { s: 'Your leave balance was updated', src: { notice: ['leave.adjusted'] } }],
  ['insufficient', 'Insufficient leave balance', { s: 'Not enough leave balance', st: 'warning:Low balance', src: { notice: ['leave.same_day_penalty'] } }],
  ['pending_reminder', 'Pending leave approval reminder', { s: 'Leave requests are waiting for you', aud: 'manager', src: { notice: ['request.reminder'], daily: 'pending_leave' } }],
  [
    'upcoming',
    'Upcoming approved leave reminder',
    { s: 'Your leave starts tomorrow', art: 'beach', i: 'Leave type=leave_type;From=leave_start_date;To=leave_end_date', src: { daily: 'leave_tomorrow' }, on: false },
  ],
  ['returning', 'Employee returning from leave', { s: '{{employee_name}} is back tomorrow', aud: 'manager', src: { daily: 'leave_return' }, on: false }],
  ['escalation', 'HR escalation for pending leave requests', { s: 'Escalation: leave waiting more than 3 days', aud: 'hr', st: 'danger:Escalated' }],
]);

// ---------------------------------------------------------------------------------------------------------------------
// G. Recruitment & onboarding
// ---------------------------------------------------------------------------------------------------------------------
const CAND = 'Candidate=candidate_name;Role=job_title';
const RECRUITMENT = group('recruitment', [
  [
    'interview_invitation',
    'Interview invitation',
    {
      s: 'Interview for {{job_title}} at {{company_name}}',
      aud: 'candidate',
      i: 'Role=job_title;When=interview_date',
      art: 'calendar',
      src: { mail: ['candidate.interview', 'career.interview'], notice: ['interview.scheduled'] },
    },
  ],
  ['interview_confirmed', 'Interview scheduling confirmation', { s: 'Your interview is confirmed', aud: 'candidate', st: 'success:Confirmed', src: { notice: ['career.interview_reminder'] } }],
  ['interview_rescheduled', 'Interview rescheduling', { s: 'Your interview has a new time', aud: 'candidate', st: 'warning:Rescheduled' }],
  [
    'interview_cancelled',
    'Interview cancellation',
    { s: 'Your interview is cancelled', aud: 'candidate', st: 'neutral:Cancelled', src: { mail: ['career.interview_cancelled'], notice: ['interview.cancelled'] } },
  ],
  ['selected', 'Selection confirmation', { s: 'Congratulations, you have been selected', aud: 'candidate', art: 'trophy', st: 'success:Selected', src: { notice: ['offer.approved'] } }],
  ['offer_letter', 'Offer letter notification', { s: 'Your offer from {{company_name}}', aud: 'candidate', art: 'document', src: { mail: ['candidate.offer', 'employee.offer_letter'] } }],
  ['offer_accepted', 'Offer acceptance confirmation', { s: 'Thank you for accepting our offer', aud: 'candidate', st: 'success:Accepted' }],
  ['offer_declined', 'Offer rejection', { s: 'We received your answer', aud: 'candidate', st: 'neutral:Declined' }],
  ['joining_reminder', 'Joining date reminder', { s: 'See you on {{joining_date}}!', aud: 'employee', art: 'calendar', src: { daily: 'joining_tomorrow' }, on: false }],
  ['documents_request', 'Document submission request', { s: 'Documents we need before you join', aud: 'employee', src: { notice: ['document.requested'] } }],
  ['bgv_update', 'Background verification update', { s: 'Background verification update', aud: 'hr', src: { mail: ['bgv.agency_request'] } }],
  [
    'onboarding_checklist',
    'Onboarding checklist',
    { s: 'Your onboarding checklist', aud: 'employee', src: { notice: ['onboarding.checklist_assigned', 'onboarding.request_decided', 'onboarding.library_changed', 'onboarding.completed'] } },
  ],
  ['new_employee_welcome', 'New employee welcome', { s: 'Welcome to {{company_name}}, {{recipient_first_name}}!', aud: 'employee', art: 'welcome' }],
  ['probation_review', 'Probation review reminder', { s: "{{employee_name}}'s probation ends soon", aud: 'manager', src: { notice: ['employee.confirmation_due'], daily: 'probation_due' } }],
  [
    'probation_confirmed',
    'Probation confirmation',
    { s: 'Your employment is confirmed', aud: 'employee', art: 'trophy', st: 'success:Confirmed', src: { notice: ['employee.confirmed', 'employee.permanent'] } },
  ],
  [
    'application_received',
    'Application received',
    { s: 'We received your application', aud: 'candidate', i: CAND, src: { mail: ['candidate.received', 'career.received'], notice: ['application.received'] } },
  ],
  ['candidate_rejected', 'Application not taken forward', { s: 'An update on your application', aud: 'candidate', src: { mail: ['candidate.rejected'] } }],
  ['candidate_message', 'Message to a candidate', { s: '{{notice_title}}', aud: 'candidate', src: { mail: ['candidate.message', 'career.message'] } }],
  [
    'general',
    'Other recruitment notices',
    {
      s: '{{notice_title}}',
      aud: 'hr',
      src: {
        notice: [
          'candidate.assigned',
          'candidate.follow_up_assigned',
          'candidate.updated',
          'career.follow_up_due',
          'career.moved_to_crm',
          'career.status_changed',
          'career.sync_failed',
          'interview.feedback',
          'requisition.approved',
          'requisition.rejected',
          'bid.accepted',
          'bid.declined',
          'bid.viewed',
        ],
        mail: ['bid.proposal'],
      },
    },
  ],
]);

// ---------------------------------------------------------------------------------------------------------------------
// H. Learning & development
// ---------------------------------------------------------------------------------------------------------------------
const LEARNING = group('learning', [
  ['course_assigned', 'New course assigned', { s: 'New course: {{training_name}}', i: 'Course=training_name;Due=training_due_date', src: { notice: ['learning.assigned'] } }],
  ['invitation', 'Training invitation', { s: "You're invited: {{training_name}}", art: 'cap' }],
  ['schedule', 'Training schedule', { s: 'Training schedule: {{training_name}}', art: 'calendar' }],
  ['starting', 'Training starting reminder', { s: '{{training_name}} starts soon' }],
  ['assignment_reminder', 'Assignment submission reminder', { s: 'Assignment due: {{training_name}}', src: { daily: 'learning_due' }, on: false }],
  ['assignment_submitted', 'Assignment submitted', { s: 'Assignment submitted', st: 'info:Submitted', aud: 'hr', src: { notice: ['learning.submission'] } }],
  ['assignment_evaluated', 'Assignment evaluated', { s: 'Your assignment was evaluated', src: { notice: ['learning.quiz_result'] } }],
  ['certificate', 'Training completion certificate', { s: 'Your certificate for {{training_name}}', art: 'cap', st: 'success:Certified', src: { notice: ['learning.completed'] } }],
  ['overdue', 'Course overdue', { s: 'Overdue: {{training_name}}', st: 'danger:Overdue' }],
  ['achievement', 'Learning achievement', { s: 'Well done, {{recipient_first_name}}!', art: 'trophy', opt: true, src: { notice: ['learning.content_done'] } }],
  ['badge', 'New badge earned', { s: 'You earned a new badge', art: 'star', opt: true }],
  ['assessment', 'Assessment result', { s: 'Your assessment result', pr: 'Score|{{score}}', src: { notice: ['learning.quiz_result', 'learning.failed'] } }],
  ['feedback', 'Training feedback request', { s: 'How was {{training_name}}?', opt: true }],
]);

// ---------------------------------------------------------------------------------------------------------------------
// I. Performance & engagement
// ---------------------------------------------------------------------------------------------------------------------
const PERFORMANCE = group('performance', [
  ['review_announcement', 'Performance review announcement', { s: 'Performance reviews are open', art: 'chart', src: { notice: ['review.released', 'appraisal.published'] } }],
  ['self_assessment', 'Self-assessment request', { s: 'Time for your self-assessment', src: { notice: ['review.self_requested', 'appraisal.assigned'] } }],
  [
    'manager_evaluation',
    'Manager evaluation request',
    { s: 'Evaluate {{employee_name}}', aud: 'manager', src: { notice: ['review.manager_requested', 'review.self_submitted', 'appraisal.self_submitted'] } },
  ],
  ['review_completed', 'Review completion notification', { s: 'Your review is complete', st: 'success:Completed', src: { notice: ['appraisal.finalized', 'appraisal.reopened'] } }],
  ['pip_start', 'Performance improvement plan initiation', { s: 'Your performance improvement plan', d: 'premium_minimal' }],
  ['pip_progress', 'PIP progress reminder', { s: 'PIP check-in', pr: 'Progress|{{progress}}' }],
  ['pip_review', 'PIP review notification', { s: 'PIP review scheduled' }],
  ['goal_assigned', 'Goal assignment', { s: 'New goal: {{goal_name}}', src: { notice: ['goal.assigned', 'goal.at_risk'] } }],
  ['goal_completed', 'Goal completion', { s: 'Goal completed: {{goal_name}}', art: 'trophy', st: 'success:Achieved' }],
  ['recognition', 'Employee recognition', { s: '{{recipient_first_name}}, you were recognised!', art: 'trophy', opt: true, src: { notice: ['recognition.received', 'recognition.team'] } }],
  ['appreciation', 'Employee appreciation', { s: 'Thank you, {{recipient_first_name}}', art: 'heart', opt: true }],
  ['feedback_request', 'Employee feedback request', { s: 'Your feedback is requested', src: { notice: ['review.feedback_requested'] } }],
  ['survey', 'Employee survey invitation', { s: 'Tell us what you think', art: 'megaphone', opt: true, src: { notice: ['survey.opened'] } }],
]);

// ---------------------------------------------------------------------------------------------------------------------
// J. Payroll & finance
// ---------------------------------------------------------------------------------------------------------------------
const PAYROLL = group('payroll', [
  ['salary_processed', 'Salary processing confirmation', { s: 'Salary for {{salary_month}} processed', st: 'success:Processed', src: { notice: ['salary.paid', 'salary.cycle_finalised'] } }],
  ['payslip_generated', 'Payslip generated', { s: 'Payslip generated for {{salary_month}}', src: { notice: ['salary.payslip_generated', 'salary.breakdown_ready'] } }],
  [
    'payslip_available',
    'Payslip available for download',
    {
      s: 'Your payslip for {{salary_month}} is ready',
      b: 'Download payslip|{{action_url}}',
      art: 'wallet',
      src: { mail: ['salary.payslip'], notice: ['payslip.published', 'salary.payslip_emailed'] },
    },
  ],
  ['delayed', 'Payroll processing delayed', { s: 'Salary for {{salary_month}} is delayed', st: 'warning:Delayed', src: { notice: ['payroll_run.rejected', 'salary.cycle_sent_back'] } }],
  ['revision', 'Salary revision notification', { s: 'Your salary has been revised', art: 'chart', src: { notice: ['salary.revision_applied'] } }],
  ['bonus', 'Bonus notification', { s: 'A bonus is on its way!', art: 'trophy', src: { notice: ['salary.adjustment'] } }],
  ['reimbursement_received', 'Reimbursement request received', { s: 'Reimbursement request received', st: 'info:Received' }],
  ['reimbursement_approved', 'Reimbursement approved', { s: 'Reimbursement approved', st: 'success:Approved' }],
  ['reimbursement_rejected', 'Reimbursement rejected', { s: 'Reimbursement not approved', st: 'danger:Not approved' }],
  ['tax_document', 'Tax document available', { s: 'Your tax document is available', art: 'document' }],
  ['discrepancy', 'Payroll discrepancy notification', { s: 'A payroll difference needs your attention', st: 'warning:Check', aud: 'hr', src: { notice: ['salary.payment_due'] } }],
]);

// ---------------------------------------------------------------------------------------------------------------------
// K. Resignation & exit
// ---------------------------------------------------------------------------------------------------------------------
const EXIT = group('exit', [
  ['submitted', 'Resignation submitted', { s: 'Resignation submitted', st: 'info:Submitted' }],
  ['received', 'Resignation received by HR', { s: 'Resignation received: {{employee_name}}', aud: 'hr', src: { notice: ['employee.exit_scheduled'] } }],
  ['approved', 'Resignation approval', { s: 'Your resignation was accepted', st: 'neutral:Accepted', i: 'Last working day=last_working_day' }],
  ['rejected', 'Resignation rejection', { s: 'About your resignation', st: 'warning:Discuss' }],
  ['notice_confirmation', 'Notice period confirmation', { s: 'Your notice period', i: 'Last working day=last_working_day' }],
  ['notice_reminder', 'Notice period reminder', { s: 'Your last working day is {{last_working_day}}', src: { daily: 'notice_period_end' }, on: false }],
  ['exit_interview', 'Exit interview scheduled', { s: 'Your exit interview', art: 'calendar' }],
  ['handover', 'Handover reminder', { s: 'Handover reminder' }],
  ['clearance_pending', 'Clearance pending', { s: 'Clearance pending', st: 'warning:Pending' }],
  ['settlement', 'Full and final settlement update', { s: 'Your full and final settlement', art: 'wallet' }],
  ['experience_letter', 'Experience letter available', { s: 'Your experience letter is ready', art: 'document' }],
  ['relieving_letter', 'Relieving letter available', { s: 'Your relieving letter is ready', art: 'document' }],
  ['account_deactivation', 'Account deactivation notification', { s: 'Your SampCrew access ends on {{last_working_day}}', sec: true }],
]);

// ---------------------------------------------------------------------------------------------------------------------
// L. System & administration
// ---------------------------------------------------------------------------------------------------------------------
const SYSTEM = group('system', [
  ['settings_updated', 'Workspace settings updated', { s: 'Workspace settings changed', aud: 'super' }],
  ['permissions_granted', 'New user permissions granted', { s: 'You have new permissions', src: { audit: ['membership.roles_changed'] } }],
  ['permissions_changed', 'User permissions changed', { s: 'Your permissions changed', src: { audit: ['membership.access_changed'] } }],
  ['permissions_revoked', 'User permissions revoked', { s: 'Some permissions were removed', st: 'warning:Changed' }],
  ['feature_enabled', 'New feature enabled', { s: 'New in SampCrew: {{feature_name}}', art: 'rocket', aud: 'super' }],
  ['feature_disabled', 'Feature disabled', { s: '{{feature_name}} was switched off', aud: 'super' }],
  [
    'renewal_reminder',
    'Subscription renewal reminder',
    { s: 'Your plan renews on {{subscription_end_date}}', aud: 'super', i: 'Plan=subscription_plan;Renews=subscription_end_date', src: { daily: 'subscription_expiry' }, on: true },
  ],
  ['subscription_expired', 'Subscription expired', { s: 'Your SampCrew plan has ended', aud: 'super', st: 'danger:Expired' }],
  ['access_restricted', 'Workspace access restricted', { s: 'Workspace access is restricted', aud: 'super', st: 'danger:Restricted' }],
  ['maintenance', 'System maintenance announcement', { s: 'Planned maintenance on {{maintenance_date}}', aud: 'super', art: 'gear' }],
  ['maintenance_reminder', 'Scheduled maintenance reminder', { s: 'Maintenance tomorrow', aud: 'super' }],
  ['security_alert', 'Security alert', { s: 'Security alert for {{company_name}}', aud: 'super', st: 'danger:Security', sec: true, src: { audit: ['auth.refresh_reuse_detected'] } }],
  ['export_done', 'Data export completed', { s: 'Your data export is ready', aud: 'super' }],
  ['import_done', 'Data import completed', { s: 'Your data import finished', aud: 'hr', src: { notice: ['import.finished'] } }],
  ['backup', 'Backup completed or failed', { s: 'Backup report', aud: 'console' }],
  ['announcement', 'Important system announcement', { s: '{{notice_title}}', aud: 'super', art: 'megaphone' }],
  ['test', 'Template test email', { s: 'Test: {{notice_title}}', aud: 'super', src: { mail: ['email_template.test', 'salary.payslip.test', 'comm.activity_log.test'] } }],
]);

export const STUDIO_EVENTS: readonly StudioEventDef[] = [
  ...ACCOUNT,
  ...SUPER,
  ...HR,
  ...EMPLOYEE,
  ...ATTENDANCE,
  ...LEAVE,
  ...RECRUITMENT,
  ...LEARNING,
  ...PERFORMANCE,
  ...PAYROLL,
  ...EXIT,
  ...SYSTEM,
];

const BY_KEY = new Map(STUDIO_EVENTS.map((e) => [e.key, e]));
export const studioEvent = (key: string): StudioEventDef | undefined => BY_KEY.get(key);

/** Whether Email Studio itself sends the event (from the audit trail, a punch or a daily check). */
export const studioSends = (e: StudioEventDef) => Boolean(e.source.audit?.length || e.source.punch || e.source.daily);
/** Whether something in SampCrew triggers it at all. */
export const studioHasTrigger = (e: StudioEventDef) => studioSends(e) || Boolean(e.source.mail?.length || e.source.notice?.length);

const matches = (pattern: string, value: string) => (pattern.endsWith('*') ? value.startsWith(pattern.slice(0, -1)) : pattern === value);

/** Category of a SampCrew email or notification kind that no event names, by its prefix. */
const PREFIX_CATEGORY: [StudioCategory, string[]][] = [
  ['account', ['auth', 'security', 'invitation', 'membership', 'employee.welcome']],
  ['attendance', ['attendance', 'roster', 'shift_swap', 'device']],
  ['leave', ['leave', 'approval', 'request']],
  ['recruitment', ['candidate', 'career', 'interview', 'offer', 'requisition', 'application', 'onboarding', 'bgv', 'bid']],
  ['learning', ['learning']],
  ['performance', ['appraisal', 'review', 'goal', 'recognition', 'survey']],
  ['payroll', ['salary', 'payslip', 'payroll', 'payroll_run', 'payments', 'expense']],
  ['system', ['workflow', 'webhook', 'import', 'billing', 'company', 'workspace', 'comm', 'email_template']],
  ['hr', ['hr_policy', 'hr_workspace', 'helpdesk', 'help', 'document', 'documents', 'asset', 'employee', 'profile', 'profile_update']],
];

export function studioCategoryOfKind(kind: string): StudioCategory {
  for (const [cat, prefixes] of PREFIX_CATEGORY) if (prefixes.some((p) => kind === p || kind.startsWith(`${p}.`))) return cat;
  return 'employee';
}

/**
 * The event a queued email belongs to: the event naming its template as `mail`, else as `notice`, else the
 * category's "Other ... notices" event when the category has one. For a notice kind named by several events (one kind
 * can serve an employee and HR copy) the event whose audience fits the recipient wins.
 */
export function studioEventForTemplate(template: string, audience?: StudioAudience): StudioEventDef | undefined {
  if (template.startsWith('studio.')) return BY_KEY.get(template.slice(7));
  const pick = (list: StudioEventDef[]) => (audience ? list.find((e) => e.audience === audience) : undefined) ?? list[0];
  const byMail = STUDIO_EVENTS.filter((e) => e.source.mail?.some((p) => matches(p, template)));
  if (byMail.length) return pick(byMail);
  const byNotice = STUDIO_EVENTS.filter((e) => e.source.notice?.some((p) => matches(p, template)));
  if (byNotice.length) return pick(byNotice);
  const cat = studioCategoryOfKind(template);
  return BY_KEY.get(`${cat}.general`) ?? BY_KEY.get(cat === 'account' ? 'account.created' : 'employee.general');
}

/** Events fired by a notification kind (for automation rules and switching the email on). */
export const studioEventsForNotice = (kind: string) => STUDIO_EVENTS.filter((e) => e.source.notice?.some((p) => matches(p, kind)) || e.source.mail?.some((p) => matches(p, kind)));
export const studioEventsForAudit = (action: string) => STUDIO_EVENTS.filter((e) => e.source.audit?.includes(action));
export const studioEventsForPunch = (direction: 'in' | 'out') => STUDIO_EVENTS.filter((e) => e.source.punch === direction);
export const studioEventsForDaily = (d: StudioDaily) => STUDIO_EVENTS.filter((e) => e.source.daily === d);

/** Plain words for the library: where the email comes from. */
export function studioTriggerLabel(e: StudioEventDef): string {
  const s = e.source;
  const parts: string[] = [];
  if (s.mail?.length || s.notice?.length) parts.push('Sent by SampCrew when this happens');
  if (s.audit?.length) parts.push('Sent by Email Studio from the audit trail');
  if (s.punch) parts.push(`Sent by Email Studio on every check-${s.punch}`);
  if (s.daily) parts.push('Sent by Email Studio’s daily check');
  return parts.join(' · ') || 'No automatic trigger yet: use it in an automation rule or send it yourself';
}
