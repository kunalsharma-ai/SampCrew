/**
 * Email Studio variables: {{name}} in a subject or a block is replaced with data from SampCrew when the email is sent.
 * A variable without data never shows as a raw name or an empty gap: the fallback below is used, or the one written
 * in the template as {{name|fallback}}.
 */
export const STUDIO_VARIABLE_GROUPS = ['recipient', 'company', 'employee', 'time', 'sign_in', 'attendance', 'leave', 'work', 'pay', 'recruitment', 'exit', 'message'] as const;
export type StudioVariableGroup = (typeof STUDIO_VARIABLE_GROUPS)[number];
export const STUDIO_VARIABLE_GROUP_LABEL: Record<StudioVariableGroup, string> = {
  recipient: 'The person receiving it',
  company: 'Company & workspace',
  employee: 'The employee it is about',
  time: 'Date & time',
  sign_in: 'Sign-in & security',
  attendance: 'Attendance',
  leave: 'Leave & requests',
  work: 'Tasks, training & goals',
  pay: 'Salary & subscription',
  recruitment: 'Recruitment',
  exit: 'Exit',
  message: 'The SampCrew message',
};

export interface StudioVariable {
  key: string;
  group: StudioVariableGroup;
  description: string;
  /** Shown in previews and test emails. */
  sample: string;
  /** Used when SampCrew has no value for it. */
  fallback: string;
}

const v = (group: StudioVariableGroup, key: string, description: string, sample: string, fallback = ''): StudioVariable => ({ key, group, description, sample, fallback });

export const STUDIO_VARIABLES: readonly StudioVariable[] = [
  v('recipient', 'recipient_name', 'Full name of the person the email goes to', 'Priya Sharma', 'there'),
  v('recipient', 'recipient_first_name', 'First name of the person the email goes to', 'Priya', 'there'),
  v('recipient', 'recipient_email', 'Email address it is sent to', 'priya@example.com', 'your address'),
  v('company', 'company_name', 'Company name (Branding)', 'Acme Industries', 'your company'),
  v('company', 'company_logo', 'Link to the company logo (Branding)', 'https://example.com/logo.png'),
  v('company', 'company_tagline', 'Company tagline (Branding)', 'People first, always'),
  v('company', 'company_website', 'Company website (Branding)', 'https://acme.example.com'),
  v('company', 'company_email', 'Company email address (Branding)', 'hello@acme.example.com'),
  v('company', 'company_phone', 'Company contact number (Branding)', '+91 98765 43210'),
  v('company', 'company_address', 'Registered office address (Branding)', '12 MG Road, Bengaluru 560001'),
  v('company', 'workspace_name', 'The workspace the email is about (HR Workspace, else the company)', 'Acme Bengaluru', 'your workspace'),
  v('company', 'support_email', 'Where to ask for help (Branding, else the company email)', 'hr@acme.example.com', 'your HR team'),
  v('company', 'support_contact', 'Help phone number (Branding, else the company phone)', '+91 98765 43210', 'your HR team'),
  v('company', 'app_url', 'Address of the SampCrew Web Portal', 'https://app.sampcrew.com'),
  v('employee', 'employee_name', 'Full name of the employee the email is about', 'Rahul Verma', 'the employee'),
  v('employee', 'employee_first_name', 'First name of that employee', 'Rahul', 'the employee'),
  v('employee', 'employee_id', 'Employee ID (code)', 'EMP-0042', '-'),
  v('employee', 'employee_email', 'Work email of that employee', 'rahul@acme.example.com', '-'),
  v('employee', 'department_name', 'Department', 'Engineering', 'not set'),
  v('employee', 'designation', 'Designation', 'Senior Developer', 'not set'),
  v('employee', 'manager_name', 'Reporting manager', 'Anita Desai', 'your manager'),
  v('employee', 'hr_name', 'HR manager', 'Kavya Iyer', 'HR'),
  v('employee', 'hr_workspace_name', 'HR Workspace', 'Acme Bengaluru', 'the central HR team'),
  v('employee', 'joining_date', 'Date of joining', '2 January 2027', 'not set'),
  v('employee', 'work_location', 'Office or place of work', 'Bengaluru HQ', 'not set'),
  v('employee', 'years_of_service', 'Completed years at the company', '3', 'many'),
  v('time', 'current_date', 'Today in the company time zone', '23 December 2026'),
  v('time', 'current_time', 'Now in the company time zone', '18:40'),
  v('time', 'current_year', 'This year', '2026'),
  v('sign_in', 'login_time', 'When the person signed in', '23 Dec 2026, 09:02', 'just now'),
  v('sign_in', 'logout_time', 'When the person signed out', '23 Dec 2026, 18:31', 'just now'),
  v('sign_in', 'login_device', 'Browser or app used to sign in', 'Chrome on Windows', 'an unknown device'),
  v('sign_in', 'login_ip', 'IP address of the sign-in', '203.0.113.24', 'unknown'),
  v('sign_in', 'failed_attempts', 'Failed sign-ins in a row', '3', 'several'),
  v('sign_in', 'lock_until', 'When a locked account opens again', '23 Dec 2026, 19:10', 'a short while'),
  v('sign_in', 'otp_code', 'A one-time code', '482 913', '(see SampCrew)'),
  v('sign_in', 'otp_minutes', 'How long the code works', '10', '10'),
  v('attendance', 'attendance_status', 'Attendance status of the day', 'Present', 'not marked'),
  v('attendance', 'check_in_time', 'Check-in time', '09:02', 'not recorded'),
  v('attendance', 'check_out_time', 'Check-out time', '18:31', 'not recorded'),
  v('attendance', 'work_mode', 'Work from office or home', 'Work from office', 'not set'),
  v('leave', 'leave_type', 'Leave type', 'Casual leave', 'leave'),
  v('leave', 'leave_start_date', 'First day of leave', '12 January 2027', 'see SampCrew'),
  v('leave', 'leave_end_date', 'Last day of leave', '13 January 2027', 'see SampCrew'),
  v('leave', 'leave_days', 'Number of days', '2', '-'),
  v('leave', 'leave_status', 'Status of the leave', 'Approved', 'in progress'),
  v('leave', 'leave_reason', 'Reason given', 'Family function', '-'),
  v('leave', 'request_type', 'Type of request', 'Work from home', 'request'),
  v('leave', 'request_status', 'Status of the request', 'Approved', 'in progress'),
  v('work', 'task_name', 'Task', 'Submit address proof', 'your task'),
  v('work', 'task_deadline', 'Task due date', '24 December 2026', 'no due date'),
  v('work', 'task_status', 'Task status', 'Open', 'open'),
  v('work', 'training_name', 'Course or training', 'Information Security Basics', 'your training'),
  v('work', 'training_status', 'Training status', 'In progress', 'assigned'),
  v('work', 'training_due_date', 'Training due date', '31 December 2026', 'no due date'),
  v('work', 'score', 'Assessment score (percent)', '86', '0'),
  v('work', 'progress', 'Progress (percent)', '60', '0'),
  v('work', 'goal_name', 'Goal', 'Ship the mobile app', 'your goal'),
  v('work', 'feature_name', 'SampCrew feature', 'Email Studio', 'a feature'),
  v('pay', 'salary_month', 'Salary month', 'December 2026', 'this month'),
  v('pay', 'payslip_link', 'Link to the payslip', 'https://app.sampcrew.com/payslips'),
  v('pay', 'subscription_plan', 'SampCrew plan', 'Business', 'your plan'),
  v('pay', 'subscription_end_date', 'When the plan ends or renews', '31 January 2027', 'soon'),
  v('pay', 'maintenance_date', 'Planned maintenance date', '28 December 2026', 'soon'),
  v('recruitment', 'candidate_name', 'Candidate name', 'Neha Kapoor', 'there'),
  v('recruitment', 'job_title', 'Job title', 'Product Designer', 'the role'),
  v('recruitment', 'interview_date', 'Interview date and time', '28 December 2026, 11:00', 'see the invitation'),
  v('exit', 'last_working_day', 'Last working day', '31 January 2027', 'to be confirmed'),
  v('message', 'notice_title', 'Title of the SampCrew notification or email', 'Leave approved', 'An update from SampCrew'),
  v('message', 'message', 'The message SampCrew wrote for this activity (block "SampCrew message")', 'Your leave request for 2 days from 12 January was approved.'),
  v('message', 'action_url', 'The page the email opens in SampCrew', 'https://app.sampcrew.com/leave'),
  v('message', 'action_label', 'Words for that link', 'Open in SampCrew', 'Open in SampCrew'),
];

const VARS = new Map(STUDIO_VARIABLES.map((x) => [x.key, x]));
export const studioVariable = (key: string) => VARS.get(key);

export type StudioVars = Record<string, string | null | undefined>;

export const STUDIO_SAMPLE_VARS: StudioVars = Object.fromEntries(STUDIO_VARIABLES.map((x) => [x.key, x.sample]));

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const studioEscape = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

const TOKEN = /\{\{\s*([a-z_][a-z0-9_]*)\s*(?:\|([^}]*))?\}\}/gi;

/** The value of one variable: data, else the template's own fallback, else the library fallback. Never the raw name. */
export function studioValue(vars: StudioVars, key: string, fallback?: string): string {
  const v = vars[key];
  if (v != null && String(v).trim() !== '') return String(v);
  if (fallback != null && fallback.trim() !== '') return fallback.trim();
  return VARS.get(key)?.fallback ?? '';
}

/** Fills {{variables}} in plain text (a subject). */
export function fillText(text: string, vars: StudioVars): string {
  return text.replace(TOKEN, (_, k: string, f?: string) => studioValue(vars, k.toLowerCase(), f));
}

/** Fills {{variables}} in text that goes into HTML: values are escaped. */
export function fillHtml(text: string, vars: StudioVars): string {
  return text.replace(TOKEN, (_, k: string, f?: string) => studioEscape(studioValue(vars, k.toLowerCase(), f)));
}

/** Variable names a template uses that SampCrew does not know (shown as a warning in the editor). */
export function unknownVariables(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TOKEN)) if (!VARS.has(m[1]!.toLowerCase())) out.add(m[1]!);
  return [...out];
}
