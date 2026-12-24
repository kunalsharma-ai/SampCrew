import { z } from 'zod';

/**
 * Password-confirmed, permission-gated deletion (2026-11-23).
 *
 * Every delete action, at every level, passes two checks on the server before it runs:
 *  1. Permission, from the level above:
 *     - Console Admin decides, per Super Workspace (company workspace), which areas it may delete in
 *       (tenant_access_controls.delete_areas_off, Console > Workspaces > Features & permissions > Delete permissions).
 *     - The Super Workspace decides, per area, what HR Workspace people (per HR Workspace, or company-wide HR) and
 *       Employee Workspace people may delete (Settings > Workspace Permissions > Delete permissions). Off by default:
 *       without a switch on, HR and Employee Workspace people have no delete option and the API refuses.
 *     - A Console Admin deletes in the Console only with the "Delete records" Console permission (records:delete).
 *     A level never gets more than the level above it gave: what the Console switched off is off for everyone below.
 *  2. The person's own password, typed just before the delete. POST /me/delete-confirmation (Console:
 *     /platform/auth/delete-confirmation) checks it and marks the session for ONE delete in the next two minutes.
 *     Wrong passwords count toward the account lock like sign-in.
 * Every delete that runs is written to the audit trail (delete.performed); every refusal too (delete.denied).
 *
 * The registry below lists every delete action of the API: each DELETE route, plus the archive, erase and
 * body-dependent routes that remove records (apps/api/test/delete-permissions.spec.ts fails when a new DELETE route is
 * neither listed nor exempted with a reason). The web and mobile apps hide the delete buttons of areas the person may
 * not delete in (data-delete-area) and ask for the password before the delete is sent.
 */

export const DELETE_AREAS = [
  'people', 'organization', 'leave', 'attendance', 'payroll', 'recruitment', 'performance', 'learning', 'documents', 'communication', 'assets', 'settings', 'personal',
] as const;
export type DeleteArea = (typeof DELETE_AREAS)[number];

export interface DeleteAreaInfo {
  key: DeleteArea;
  label: string;
  description: string;
  /** The plan module the area belongs to (null: always present). Shown as "module off" while it is off. */
  feature: string | null;
  /** The levels below the Super Workspace the area can be given to. */
  levels: readonly ('hr' | 'employee')[];
}

export const DELETE_AREA_INFO: Record<DeleteArea, DeleteAreaInfo> = {
  people: { key: 'people', label: 'Employees and profiles', description: 'Profile photos, onboarding checklists, background verification files, custom fields, skills and erasing personal data on request. For Employee Workspace: removing their own profile photo.', feature: null, levels: ['hr', 'employee'] },
  organization: { key: 'organization', label: 'Company structure', description: 'Departments, locations, business units, legal entities, job titles and archiving HR Workspaces.', feature: null, levels: ['hr'] },
  leave: { key: 'leave', label: 'Leave', description: 'Leave types, holiday calendars and holidays.', feature: 'leave', levels: ['hr'] },
  attendance: { key: 'attendance', label: 'Attendance and shifts', description: 'Location attendance rules, shift templates, draft rosters, work schedule and holiday entries, and attendance devices. For Employee Workspace: draft rosters of their own team.', feature: 'attendance_basic', levels: ['hr', 'employee'] },
  payroll: { key: 'payroll', label: 'Payroll and expenses', description: 'Salary components and structures, statutory settings, salary revisions, run adjustments and expense categories.', feature: 'payroll', levels: ['hr'] },
  recruitment: { key: 'recruitment', label: 'Recruitment and staffing', description: 'Pipeline stages, candidates (archive and erase), CRM documents, references, fields and import templates, staffing clients, bids and rate cards.', feature: 'recruitment', levels: ['hr'] },
  performance: { key: 'performance', label: 'Performance and engagement', description: 'Goals, review cycles, feedback requests, appraisal forms, surveys, company values and workforce scenarios.', feature: 'performance', levels: ['hr', 'employee'] },
  learning: { key: 'learning', label: 'Learning', description: 'Courses, learning paths, categories and modules.', feature: 'learning', levels: ['hr'] },
  documents: { key: 'documents', label: 'Documents and email signatures', description: 'Documents, signature logo and banners, and Outlook signature add-ins of other people.', feature: null, levels: ['hr', 'employee'] },
  communication: { key: 'communication', label: 'Communication and help', description: 'Chat messages, email drafts, groups, announcements, helpdesk articles and categories, and Email Studio templates, pictures and automation rules.', feature: null, levels: ['hr', 'employee'] },
  assets: { key: 'assets', label: 'Assets', description: 'Assets and their files.', feature: 'asset_management', levels: ['hr'] },
  settings: { key: 'settings', label: 'Workspace settings', description: 'Custom roles, add-ons, webhooks, single sign-on, reward rules, approval categories and automation workflows.', feature: null, levels: ['hr'] },
  personal: { key: 'personal', label: 'Own saved items', description: 'Their own saved list views and AI assistant conversations.', feature: null, levels: ['hr', 'employee'] },
};

export const DELETE_AREA_LIST: readonly DeleteAreaInfo[] = DELETE_AREAS.map((a) => DELETE_AREA_INFO[a]);

export interface DeleteAction {
  method: 'DELETE' | 'POST' | 'PUT' | 'PATCH';
  /** An API path below /api/v1, with * for one id segment. */
  path: string;
  area: DeleteArea;
  /** What is deleted, for the password prompt and the audit trail. */
  label: string;
  /** Only when the body asks for it (archiving through a status change, a bulk archive). null matches a field left out. */
  when?: { field: string; values: readonly (string | boolean | null)[] };
  /** The area comes from the record kind named in the body (`kind`): the Delete centre's bulk delete. */
  areaFromKind?: boolean;
  /** The record kind it deletes (Recently deleted shows it). */
  kind?: string;
  /** Deletes many records at once with one password (Recently deleted keeps them as one batch). */
  bulk?: boolean;
  /** Clears field values on records it keeps (Recently deleted puts the values back). */
  fields?: boolean;
}

/**
 * Delete anything (2026-11-28, Kunal): every record of the workspace can be deleted, with the same two checks
 * (permission from the level above, and the person's own password). The records below had no delete of their own; they
 * are deleted through one route, DELETE /records/<kind>/<id>, which removes the record and what only exists because of
 * it (approval requests, balance entries, files, messages), and puts back what it changed (leave balances, the asset
 * it held). Only three things are never deleted, because the law or the audit needs them: the audit trail, finalised
 * payroll runs (and the payslips in them) and issued invoices.
 */
export interface RecordDeleteKind {
  kind: string;
  area: DeleteArea;
  /** What is deleted, as the password prompt and the audit trail name it. */
  label: string;
  /** What else goes with it, for the confirmation text. */
  alsoDeletes?: string;
  /** Not listed in the Delete centre (a person's own items). */
  ownOnly?: boolean;
}

const k = (kind: string, area: DeleteArea, label: string, alsoDeletes?: string, extra: Partial<RecordDeleteKind> = {}): RecordDeleteKind => ({ kind, area, label, ...(alsoDeletes ? { alsoDeletes } : {}), ...extra });

export const RECORD_DELETE_KINDS: readonly RecordDeleteKind[] = [
  // people
  k('employee', 'people', 'Employee', 'their profile, job history, documents, leave, attendance, tasks, requests and other records; their sign-in to this workspace is switched off'),
  k('employee-task', 'people', 'Task'),
  k('bgv-case', 'people', 'Background verification', 'its checks, files and agency links'),
  k('bgv-agency', 'people', 'Verification agency'),
  k('onboarding-checklist', 'people', 'Onboarding checklist', 'the document requests in it'),
  k('onboarding-library-request', 'people', 'Onboarding library request'),
  k('privacy-request', 'people', 'Privacy request', 'its export file'),
  k('employee-document', 'people', 'Employee document', 'its file'),
  k('employee-skill', 'people', 'Employee skill'),
  k('custom-field', 'people', 'Custom field', 'every value and file saved in it'),
  // organization
  k('master-value', 'organization', 'Master data value'),
  k('department', 'organization', 'Department'),
  k('location', 'organization', 'Location'),
  k('business-unit', 'organization', 'Business unit'),
  k('legal-entity', 'organization', 'Legal entity'),
  k('designation', 'organization', 'Designation (job title)'),
  k('hierarchy-node', 'organization', 'Organization Hierarchy box', 'every box below it (people stay in Employees)'),
  // leave
  k('leave-request', 'leave', 'Leave request', 'its approval and the days it took from the balance, which come back'),
  k('leave-adjustment', 'leave', 'Leave balance adjustment', 'the days it added or took away'),
  k('leave-allocation', 'leave', 'Leave allocation'),
  k('leave-policy', 'leave', 'Leave policy'),
  k('comp-off-request', 'leave', 'Comp-off request', 'the days it credited'),
  k('leave-type', 'leave', 'Leave type', 'its versions'),
  k('holiday-calendar', 'leave', 'Holiday calendar', 'its holidays'),
  k('holiday', 'leave', 'Holiday'),
  // attendance
  k('attendance-day', 'attendance', 'Attendance record of a day', 'the punches of that day'),
  k('attendance-correction', 'attendance', 'Attendance correction', 'its approval'),
  k('overtime-claim', 'attendance', 'Overtime claim', 'its approval'),
  k('shift-swap', 'attendance', 'Shift swap request', 'its approval'),
  k('shift-assignment', 'attendance', 'Shift assignment'),
  k('late-reminder', 'attendance', 'Late coming reminder'),
  k('attendance-penalty', 'attendance', 'Attendance penalty'),
  k('attendance-kiosk', 'attendance', 'Attendance kiosk'),
  k('attendance-lock', 'attendance', 'Attendance period lock'),
  k('shift-template', 'attendance', 'Shift template'),
  k('work-site', 'attendance', 'Approved work site'),
  // payroll
  k('payroll-run', 'payroll', 'Payroll run (not finalised)', 'its payslip drafts and adjustments'),
  k('expense-claim', 'payroll', 'Expense claim', 'its receipt and approval'),
  k('salary-component', 'payroll', 'Salary component'),
  k('salary-structure', 'payroll', 'Salary structure', 'its lines'),
  k('expense-category', 'payroll', 'Expense category'),
  // recruitment
  k('requisition', 'recruitment', 'Job requisition', 'its job posting, applications, interviews and offers'),
  k('job-posting', 'recruitment', 'Job posting'),
  k('application', 'recruitment', 'Application', 'its interviews, feedback and offers'),
  k('interview', 'recruitment', 'Interview', 'its feedback'),
  k('offer', 'recruitment', 'Offer', 'its approval'),
  k('candidate', 'recruitment', 'Candidate', 'their applications, files, notes, activities and follow-ups'),
  k('career-site', 'recruitment', 'Career site'),
  k('candidate-activity', 'recruitment', 'Candidate activity'),
  k('candidate-follow-up', 'recruitment', 'Candidate follow-up'),
  k('candidate-import', 'recruitment', 'Candidate import'),
  k('pipeline-stage', 'recruitment', 'Pipeline stage'),
  k('staffing-client', 'recruitment', 'Staffing client', 'its contacts'),
  // performance
  k('appraisal-cycle', 'performance', 'Appraisal cycle', 'every appraisal in it'),
  k('appraisal', 'performance', 'Appraisal'),
  k('review', 'performance', 'Performance review', 'its feedback'),
  k('recognition', 'performance', 'Recognition'),
  k('goal-checkin', 'performance', 'Goal check-in'),
  k('goal', 'performance', 'Goal', 'its check-ins and key results'),
  k('review-cycle', 'performance', 'Review cycle', 'its reviews'),
  k('survey', 'performance', 'Survey', 'its invitations and answers'),
  k('company-value', 'performance', 'Company value'),
  k('appraisal-form', 'performance', 'Appraisal form'),
  // learning
  k('learning-file', 'learning', 'Learning file'),
  k('learning-enrolment', 'learning', 'Learning enrolment', 'progress and quiz attempts'),
  k('learning-module', 'learning', 'Learning module or course', 'its versions, audiences, enrolments, progress, quiz attempts and submissions'),
  k('learning-path', 'learning', 'Learning path', 'its enrolments'),
  k('learning-category', 'learning', 'Learning category'),
  // documents
  k('document-request', 'documents', 'Document request', 'its history'),
  k('document-category', 'documents', 'Document category'),
  k('document-type', 'documents', 'Document type'),
  k('onboarding-template', 'documents', 'Onboarding checklist template', 'its tasks'),
  // communication
  k('chat-conversation', 'communication', 'Chat conversation', 'every message and file in it'),
  k('helpdesk-case', 'communication', 'Helpdesk case', 'its messages and history'),
  k('help-query', 'communication', 'Help query', 'its messages'),
  k('email-template', 'communication', 'Email template'),
  k('announcement', 'communication', 'Announcement', 'who read it'),
  k('helpdesk-article', 'communication', 'Helpdesk article'),
  k('communication-group', 'communication', 'Audience group'),
  // assets
  k('asset-category', 'assets', 'Asset category'),
  k('asset-assignment', 'assets', 'Asset assignment record'),
  k('asset', 'assets', 'Asset', 'its assignments, history and files'),
  // settings
  k('api-key', 'settings', 'API key'),
  k('integration-connection', 'settings', 'Integration connection'),
  k('workflow', 'settings', 'Automation workflow', 'its versions and run history'),
  k('import-job', 'settings', 'Data import record'),
  k('webhook', 'settings', 'Webhook', 'its deliveries'),
  k('reward-rule', 'settings', 'Attendance reward rule'),
  // personal
  k('notification', 'personal', 'Notification', undefined, { ownOnly: true }),
];

export const RECORD_DELETE_KIND: Record<string, RecordDeleteKind> = Object.fromEntries(RECORD_DELETE_KINDS.map((x) => [x.kind, x]));

/** The records of an area deleted through DELETE /records (for the Delete permissions screens). */
export const recordKindsOfArea = (area: DeleteArea) => RECORD_DELETE_KINDS.filter((x) => x.area === area);

/** The record kind of an approval request's resource (approval_requests.resource_type), for its Delete button. */
export const RECORD_KIND_OF_APPROVAL: Record<string, string> = {
  leave_request: 'leave-request', attendance_correction: 'attendance-correction', overtime_claim: 'overtime-claim', shift_swap: 'shift-swap',
  expense_claim: 'expense-claim', comp_off: 'comp-off-request', document_request: 'document-request', offer: 'offer', job_requisition: 'requisition',
  payroll_run: 'payroll-run', onboarding_library_request: 'onboarding-library-request', review: 'review', appraisal: 'appraisal', application: 'application',
};

/** The API path of a record delete (below /api/v1). */
export const recordDeletePath = (kind: string, id: string) => `/records/${kind}/${id}`;

const d = (path: string, area: DeleteArea, label: string): DeleteAction => ({ method: 'DELETE', path, area, label });
const p = (path: string, area: DeleteArea, label: string, when?: DeleteAction['when']): DeleteAction => ({ method: 'POST', path, area, label, ...(when ? { when } : {}) });

/** Every delete action of a workspace (Super, HR and Employee Workspace). */
export const WORKSPACE_DELETE_ACTIONS: readonly DeleteAction[] = [
  // people
  d('employees/*/photo', 'people', 'Profile photo'),
  d('onboarding/templates/*', 'people', 'Onboarding checklist'),
  p('onboarding-documents/library/categories/*/archive', 'people', 'Onboarding document category (archive)'),
  p('onboarding-documents/library/documents/*/archive', 'people', 'Onboarding document (archive)'),
  p('onboarding-documents/library/templates/*/archive', 'people', 'Onboarding document template (archive)'),
  d('bgv/files/*', 'people', 'Background verification file'),
  d('custom-fields/*', 'people', 'Custom field'),
  p('custom-fields/*/archive', 'people', 'Custom field (archive)', { field: 'archived', values: [true] }),
  d('skills/*', 'people', 'Skill'),
  p('privacy/requests/*/erase', 'people', 'Personal data (erasure request)'),
  // organization
  d('org/legal-entities/*', 'organization', 'Legal entity'),
  d('org/business-units/*', 'organization', 'Business unit'),
  d('org/locations/*', 'organization', 'Location'),
  d('org/departments/*', 'organization', 'Department'),
  d('designations/*', 'organization', 'Job title'),
  d('org-hierarchy/nodes/*', 'organization', 'Organization Hierarchy box'),
  // HR Policies (1 December 2026): a deleted policy leaves HR and Employee Workspaces, but its versions and every
  // acknowledgment stay in the history (and the delete can be restored for 30 days).
  d('hr-policies/admin/*', 'documents', 'HR policy'),
  d('hr-policies/admin/*/files/*', 'documents', 'HR policy attachment'),
  p('hr-workspaces/*/status', 'organization', 'HR Workspace (archive)', { field: 'status', values: ['archived'] }),
  // leave
  d('leave/types/*', 'leave', 'Leave type'),
  d('leave/calendars/*', 'leave', 'Holiday calendar'),
  d('leave/calendars/*/holidays/*', 'leave', 'Holiday'),
  // attendance
  d('attendance/policies/*', 'attendance', 'Location attendance rules'),
  d('shifts/templates/*', 'attendance', 'Shift template'),
  d('shifts/rosters/*', 'attendance', 'Draft roster'),
  d('attendance/devices/mappings/*', 'attendance', 'Device mapping'),
  d('attendance/devices/*', 'attendance', 'Attendance device'),
  d('attendance/work-mode/sites/*', 'attendance', 'Approved work site'),
  d('attendance/schedules/*', 'attendance', 'Work schedule or holiday entry'),
  d('holiday-calendar/marks/*', 'attendance', 'Holiday calendar day'),
  // payroll
  d('payroll/components/*', 'payroll', 'Salary component'),
  d('payroll/structures/*', 'payroll', 'Salary structure'),
  d('payroll/statutory/*', 'payroll', 'Statutory settings'),
  d('payroll/salary-revisions/*', 'payroll', 'Salary revision'),
  d('payroll/runs/*/adjustments/*', 'payroll', 'Payroll adjustment'),
  d('salary/adjustments/*', 'payroll', 'Salary adjustment'),
  d('expenses/categories/*', 'payroll', 'Expense category'),
  // recruitment
  d('recruitment/settings/stages/*', 'recruitment', 'Pipeline stage'),
  p('recruitment/candidates/*/erase', 'recruitment', 'Candidate (erase)'),
  p('recruitment/crm/candidates/bulk', 'recruitment', 'Candidates (bulk archive)', { field: 'action', values: ['archive'] }),
  p('recruitment/crm/candidates/*/archive', 'recruitment', 'Candidate (archive)', { field: 'archived', values: [true] }),
  p('recruitment/crm/candidates/*/erase', 'recruitment', 'Candidate (erase)'),
  d('recruitment/crm/candidates/*/photo', 'recruitment', 'Candidate photo'),
  d('recruitment/crm/references/*', 'recruitment', 'Candidate reference'),
  d('recruitment/crm/documents/*', 'recruitment', 'Candidate document'),
  p('recruitment/crm/fields/*/archive', 'recruitment', 'Candidate field (archive)', { field: 'archived', values: [true] }),
  d('recruitment/crm/import-templates/*', 'recruitment', 'Import template'),
  d('staffing/clients/*', 'recruitment', 'Staffing client'),
  d('staffing/clients/*/contacts/*', 'recruitment', 'Client contact'),
  d('staffing/templates/*', 'recruitment', 'Proposal template'),
  d('staffing/rate-cards/*', 'recruitment', 'Rate card'),
  d('staffing/bids/*', 'recruitment', 'Bid'),
  // performance
  d('goals/*', 'performance', 'Goal'),
  d('review-cycles/*', 'performance', 'Review cycle'),
  d('reviews/*/feedback-requests/*', 'performance', 'Feedback request'),
  d('appraisals/forms/*', 'performance', 'Appraisal form'),
  d('surveys/*', 'performance', 'Survey'),
  d('company-values/*', 'performance', 'Company value'),
  d('insights/scenarios/*', 'performance', 'Workforce scenario'),
  // learning
  d('learning/courses/*', 'learning', 'Course'),
  d('learning/paths/*', 'learning', 'Learning path'),
  d('learning/categories/*', 'learning', 'Learning category'),
  p('learning/modules/*/archive', 'learning', 'Learning module (archive)', { field: 'restore', values: [false, null] }),
  // documents
  d('documents/*', 'documents', 'Document'),
  d('signatures/settings/logo', 'documents', 'Signature logo'),
  d('signatures/banners/*', 'documents', 'Signature banner'),
  d('signatures/banners/*/image', 'documents', 'Signature banner image'),
  d('signatures/agents/*', 'documents', 'Outlook signature add-in'),
  // communication
  d('communication/groups/*', 'communication', 'Audience group'),
  p('announcements/*/archive', 'communication', 'Announcement (archive)'),
  d('announcements/*', 'communication', 'Announcement'),
  d('announcements/templates/*', 'communication', 'Announcement template'),
  p('helpdesk/categories/*/archive', 'communication', 'Helpdesk category (archive)'),
  d('helpdesk/articles/*', 'communication', 'Helpdesk article'),
  d('help/manage/articles/*', 'communication', "Company help article"),
  // assets
  d('assets/*', 'assets', 'Asset'),
  d('assets/files/*', 'assets', 'Asset file'),
  // settings
  d('roles/*', 'settings', 'Custom role'),
  d('billing/addons/*', 'settings', 'Add-on'),
  d('integrations/webhooks/*', 'settings', 'Webhook'),
  d('security/sso', 'settings', 'Single sign-on settings'),
  d('workspace/reward-rules/*', 'settings', 'Reward rule'),
  d('approvals/categories/*', 'settings', 'Approval category'),
  p('automation/workflows/*/archive', 'settings', 'Automation workflow (archive)'),
  // Mail setup: deleting an SMTP connection erases its saved sign-in (password or token)
  d('communication-settings/smtp/*', 'settings', 'SMTP connection'),
  // personal
  d('me/views/*', 'personal', 'Saved view'),
  d('iq/conversations/*', 'personal', 'AI conversation'),
  d('iq/conversations', 'personal', 'All AI conversations'),
  // form fields and request types (Form management, Request types): deleted, with Bring back
  d('forms/*/fields/*', 'settings', 'Form field'),
  d('requests/types/*', 'settings', 'Request type'),
  // Email Studio (the company's own templates, branding pictures and automation rules; system templates are refused by the service)
  d('email-studio/templates/*', 'communication', 'Email template'),
  d('email-studio/assets/*', 'communication', 'Email branding picture'),
  d('email-studio/rules/*', 'communication', 'Email automation rule'),
  // every other record (RECORD_DELETE_KINDS)
  ...RECORD_DELETE_KINDS.map((x) => ({ ...d(`records/${x.kind}/*`, x.area, x.label), kind: x.kind })),
  // Delete centre: many records of one kind at once, and field values of employees
  { method: 'POST', path: 'delete-centre/delete', area: 'settings', label: 'Records (bulk delete)', areaFromKind: true, bulk: true },
  { method: 'POST', path: 'delete-centre/employee-fields/clear', area: 'people', label: 'Employee field values', fields: true },
  // Recently deleted: delete a batch for good before its restore window ends
  d('deleted/*', 'settings', 'Recently deleted item (for good)'),
];

/** DELETE routes that do not delete a record, with the reason. No permission or password is asked for them. */
export const NOT_DELETE_ACTIONS: readonly { method: 'DELETE'; path: string; reason: string }[] = [
  { method: 'DELETE', path: 'me/sessions/*', reason: 'Signs one of your own devices out' },
  { method: 'DELETE', path: 'profile/me/draft/sections/*', reason: 'Takes one section out of your own profile changes that were not sent to HR yet (nothing on your record changes)' },
  { method: 'DELETE', path: 'profile/me/draft', reason: 'Discards your own profile changes that were not sent to HR yet (nothing on your record changes)' },
  { method: 'DELETE', path: 'employees/drafts/*', reason: 'Discards your own unfinished hire form (no record was saved yet); also done automatically once the hire is saved' },
  { method: 'DELETE', path: 'billing/scheduled-change', reason: 'Cancels a plan change that has not happened yet' },
  { method: 'DELETE', path: 'workspace-permissions/templates/*', reason: 'Resets a permission template to its defaults' },
  { method: 'DELETE', path: 'offer-letters/templates/*/design/*', reason: 'Takes the letterhead, header or footer picture off an offer letter template (the template and letters already sent stay; a new picture can be uploaded)' },
  { method: 'DELETE', path: 'attendance/work-mode/saved-reports/*', reason: 'Removes one of your own saved report filters' },
  { method: 'DELETE', path: 'signatures/me/agents/*', reason: 'Disconnects your own Outlook signature add-in' },
  { method: 'DELETE', path: 'mail/*/drafts/*', reason: 'Discards your own email draft that was never sent' },
  { method: 'DELETE', path: 'scim/v2/Users/*', reason: 'SCIM provisioning from the identity provider (token, no person signed in); it deactivates, never deletes' },
  { method: 'DELETE', path: 'platform/email-studio/templates/*', reason: 'Puts a Console default email template back to SampCrew\'s built-in design (the email itself stays)' },
  { method: 'DELETE', path: 'scim/v2/Groups/*', reason: 'SCIM provisioning from the identity provider (token, no person signed in)' },
];

/** Every delete action of the Console (Console Admins). They need records:delete and the admin's password. */
export const CONSOLE_DELETE_ACTIONS: readonly DeleteAction[] = [
  p('platform/clients/*/archive', 'settings', 'Client company (archive)', { field: 'archived', values: [true] }),
  d('platform/plans/*', 'settings', 'Plan'),
  p('platform/plans/*/archive', 'settings', 'Plan (archive)'),
  d('platform/statutory-packs/*', 'settings', 'Payroll country pack'),
  d('platform/integrations/*', 'settings', 'Integration keys'),
  d('platform/roles/*', 'settings', 'Console role'),
  d('platform/help/manage/categories/*', 'settings', 'Help category'),
  d('platform/help/manage/articles/*', 'settings', 'Help article'),
  d('platform/help/manage/query-categories/*', 'settings', 'Help query category'),
  d('platform/help/manage/notices/*', 'settings', 'Known issue or maintenance notice'),
  d('platform/help/manage/walkthroughs/*', 'settings', 'Walkthrough'),
];

/** The Console permission a Console Admin needs to delete anything in the Console. */
export const CONSOLE_DELETE_PERMISSION = 'records:delete';

/** How long a typed password allows one delete. */
export const DELETE_CONFIRMATION_TTL_MS = 2 * 60_000;

/** The error code the API answers with when a delete needs the password first. */
export const DELETE_PASSWORD_REQUIRED = 'delete_password_required';

const norm = (s: string) => s.split('?')[0]!.replace(/^.*?\/api\/v\d+\//, '').replace(/^\/+|\/+$/g, '');

function pathMatches(pattern: string, path: string): boolean {
  const want = norm(pattern).split('/');
  const parts = norm(path).split('/');
  return want.length === parts.length && want.every((w, i) => w === '*' || w === parts[i]);
}

/**
 * The delete action a request is, or null. Literal segments win over `*` (attendance/devices/mappings/x before
 * attendance/devices/x). With `when`, the body decides (an HR Workspace status change is a delete only when it archives).
 */
export function deleteActionFor(actions: readonly DeleteAction[], path: string, method: string, body?: unknown): DeleteAction | null {
  const m = method.toUpperCase();
  const hits = actions.filter((a) => a.method === m && pathMatches(a.path, path));
  hits.sort((a, b) => a.path.split('*').length - b.path.split('*').length);
  for (const a of hits) {
    if (a.areaFromKind) {
      const kind = RECORD_DELETE_KIND[String((body as Record<string, unknown> | null | undefined)?.kind ?? '')];
      return kind ? { ...a, area: kind.area, kind: kind.kind, label: `${kind.label} records (bulk delete)` } : a;
    }
    if (!a.when) return a;
    const v = (body as Record<string, unknown> | null | undefined)?.[a.when.field] ?? null;
    if (a.when.values.includes(v as string | boolean | null)) return a;
    return null;
  }
  return null;
}

/** Is this DELETE route listed as not deleting anything? */
export function isNotDeleteAction(path: string, method: string): boolean {
  return method.toUpperCase() === 'DELETE' && NOT_DELETE_ACTIONS.some((a) => pathMatches(a.path, path));
}

/** Workspace Permissions switch key of an area (Settings > Workspace Permissions > Delete permissions). */
export const deleteSwitchKey = (area: DeleteArea) => `delete.${area}`;

/** Console > Features & permissions > Delete permissions: the areas switched off for one Super Workspace. */
export const deleteRightsInput = z.object({
  areasOff: z.array(z.enum(DELETE_AREAS)).max(DELETE_AREAS.length),
  reason: z.string().trim().min(3).max(300).optional(),
}).strict();
export type DeleteRightsInput = z.infer<typeof deleteRightsInput>;

export const deleteConfirmationInput = z.object({ password: z.string().min(1).max(200) }).strict();
export type DeleteConfirmationInput = z.infer<typeof deleteConfirmationInput>;

export interface DeleteRightsView {
  areas: { key: DeleteArea; label: string; description: string; allowed: boolean }[];
  updatedAt: string | null;
}
