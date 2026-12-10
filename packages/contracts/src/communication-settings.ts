import { z } from 'zod';
import { CENTRAL_GROUP } from './attendance-overview';
import { MAIL_PROVIDERS, type MailProviderKey, type MailServer } from './email-connections';

/**
 * Communication Settings (3 December 2026, Kunal's spec): one place for every SMTP and IMAP connection of the company.
 *
 * The parts, kept apart on purpose:
 *  - SMTP connections (sending) and IMAP connections (receiving) are separate records, each with its own server,
 *    sign-in and health. One SMTP account can send while another IMAP account receives.
 *  - An email account (mailbox) joins an address with its SMTP and/or IMAP connection. People are given access to the
 *    account, never to a copy of its password: one central record, many people.
 *  - Workspace allocation says which workspaces (Super Workspace, the company HR team, each HR Workspace) may use an
 *    account. Access says which person may do what with it (View Inbox, Read, Send, Reply...), or Read-Only.
 *  - The Super Workspace hands parts of this to an HR Workspace (delegation), one switch at a time.
 *
 * This is not the place for email campaigns or tracking: SampCrew has no campaign or open-tracking module. "View
 * Tracking" shows SampCrew's own delivery status (queued, sent, failed). Read receipts and opens are not available.
 */

export const COMM_GROUP_SUPER = 'super';
/** A workspace an email account can belong to: the Super Workspace, the company HR team ("central") or an HR Workspace id. */
export type CommGroupId = string;
export const commGroupLabel = (id: string, hrNames: Map<string, string> | Record<string, string>) =>
  id === COMM_GROUP_SUPER ? 'Super Workspace' : id === CENTRAL_GROUP ? 'Company HR team' : (hrNames instanceof Map ? hrNames.get(id) : hrNames[id]) ?? 'HR Workspace';

// -------------------------------------------------------------------------------------------------------------
// Providers
// -------------------------------------------------------------------------------------------------------------

/** The four choices of the connection wizard (step 1). Others are found from the address and work as Custom. */
export const COMM_WIZARD_PROVIDERS = ['google', 'microsoft365', 'zoho', 'custom'] as const;
export type CommWizardProvider = (typeof COMM_WIZARD_PROVIDERS)[number];

export const IMAP_SECURITY = ['tls', 'starttls', 'none'] as const;
export type ImapSecurity = (typeof IMAP_SECURITY)[number];

/** The usual incoming (IMAP) server of each provider. */
export const IMAP_SERVERS: Record<MailProviderKey, { host: string; port: number; security: ImapSecurity } | null> = {
  microsoft365: { host: 'outlook.office365.com', port: 993, security: 'tls' },
  google: { host: 'imap.gmail.com', port: 993, security: 'tls' },
  zoho: { host: 'imap.zoho.in', port: 993, security: 'tls' },
  yahoo: { host: 'imap.mail.yahoo.com', port: 993, security: 'tls' },
  godaddy: { host: 'imap.secureserver.net', port: 993, security: 'tls' },
  hostinger: { host: 'imap.hostinger.com', port: 993, security: 'tls' },
  custom: null,
};

/** Zoho's IMAP region follows its SMTP host (smtp.zoho.eu -> imap.zoho.eu). */
export function imapServerFor(provider: MailProviderKey, smtp?: MailServer | null) {
  if (provider === 'zoho' && smtp?.host?.startsWith('smtp.zoho.')) return { host: smtp.host.replace(/^smtp\./, 'imap.'), port: 993, security: 'tls' as const };
  return IMAP_SERVERS[provider];
}

export const OAUTH_PROVIDERS = ['google', 'microsoft'] as const;
export type CommOAuthProvider = (typeof OAUTH_PROVIDERS)[number];
export const OAUTH_PROVIDER_LABEL: Record<CommOAuthProvider, string> = { google: 'Google Workspace / Gmail', microsoft: 'Microsoft 365 / Outlook' };
export const oauthProviderOf = (p: MailProviderKey): CommOAuthProvider | null => (p === 'google' ? 'google' : p === 'microsoft365' ? 'microsoft' : null);

/** What each provider supports, so the screens say plainly what is not available instead of failing quietly. */
export interface ProviderCapabilities {
  oauth: boolean;
  /** The provider keeps a copy of what SMTP sends in the Sent folder by itself (SampCrew then does not add one). */
  savesSentCopy: boolean;
  readReceipts: false;
  openTracking: false;
  note: string;
}
export const PROVIDER_CAPABILITIES: Record<MailProviderKey, ProviderCapabilities> = {
  google: { oauth: true, savesSentCopy: true, readReceipts: false, openTracking: false, note: 'Gmail keeps a copy of sent emails itself. Password sign-in needs an app password; Sign in with Google needs the Google client keys under OAuth apps.' },
  microsoft365: { oauth: true, savesSentCopy: false, readReceipts: false, openTracking: false, note: 'Password sign-in (Authenticated SMTP and IMAP) is often switched off by Microsoft 365 admins; Sign in with Microsoft needs the Microsoft client keys under OAuth apps.' },
  zoho: { oauth: false, savesSentCopy: false, readReceipts: false, openTracking: false, note: 'IMAP access must be on in Zoho Mail settings. With two-factor sign-in, use an app-specific password.' },
  yahoo: { oauth: false, savesSentCopy: true, readReceipts: false, openTracking: false, note: 'Yahoo needs an app password.' },
  godaddy: { oauth: false, savesSentCopy: false, readReceipts: false, openTracking: false, note: 'The mailbox password of the GoDaddy mailbox.' },
  hostinger: { oauth: false, savesSentCopy: false, readReceipts: false, openTracking: false, note: 'The mailbox password of the Hostinger mailbox.' },
  custom: { oauth: false, savesSentCopy: false, readReceipts: false, openTracking: false, note: 'Your own mail server: the server names and ports come from your IT team.' },
};

export const providerName = (p: MailProviderKey) => MAIL_PROVIDERS[p]?.name ?? 'Mail server';

// -------------------------------------------------------------------------------------------------------------
// Email permissions (per person, per email account)
// -------------------------------------------------------------------------------------------------------------

export const MAIL_PERMISSIONS = [
  'view_inbox', 'read', 'send', 'reply', 'reply_all', 'forward', 'compose', 'edit_drafts', 'delete',
  'download_attachments', 'manage_folders', 'view_sent', 'view_tracking', 'manage_smtp', 'manage_imap',
] as const;
export type MailPermission = (typeof MAIL_PERMISSIONS)[number];

export const MAIL_PERMISSION_INFO: Record<MailPermission, { label: string; description: string }> = {
  view_inbox: { label: 'View Inbox', description: 'See the list of received emails' },
  read: { label: 'Read Emails', description: 'Open and read email content and conversations' },
  send: { label: 'Send Emails', description: 'Compose and send new emails' },
  reply: { label: 'Reply', description: 'Reply to existing email threads' },
  reply_all: { label: 'Reply All', description: 'Reply to all recipients' },
  forward: { label: 'Forward', description: 'Forward emails' },
  compose: { label: 'Compose', description: 'Create new email drafts' },
  edit_drafts: { label: 'Edit Drafts', description: 'Modify saved drafts' },
  delete: { label: 'Delete Emails', description: 'Delete emails (moved to Trash where the provider has one)' },
  download_attachments: { label: 'Download Attachments', description: 'Download email attachments' },
  manage_folders: { label: 'Manage Folders', description: 'Create folders and move emails between them' },
  view_sent: { label: 'View Sent Items', description: 'Access sent email history' },
  view_tracking: { label: 'View Tracking', description: "See SampCrew's delivery status (queued, sent, failed)" },
  manage_smtp: { label: 'Manage SMTP', description: 'Change the outgoing (SMTP) settings of this account' },
  manage_imap: { label: 'Manage IMAP', description: 'Change the incoming (IMAP) settings of this account' },
};

/** What Read-Only Email Access still allows: reading, never composing, replying, forwarding, deleting or settings. */
export const READ_ONLY_ALLOWED: ReadonlySet<MailPermission> = new Set(['view_inbox', 'read', 'download_attachments', 'view_sent', 'view_tracking']);

export const MAILBOX_PRESETS = ['read_only', 'read_reply', 'read_compose_send', 'read_reply_forward', 'monitor', 'full', 'full_manage', 'custom'] as const;
export type MailPreset = (typeof MAILBOX_PRESETS)[number];
const ALL_MAIL_ACTIONS = MAIL_PERMISSIONS.filter((p) => p !== 'manage_smtp' && p !== 'manage_imap');
export const MAILBOX_PRESET_INFO: Record<Exclude<MailPreset, 'custom'>, { label: string; description: string; permissions: readonly MailPermission[]; readOnly: boolean }> = {
  read_only: { label: 'Read only', description: 'View the inbox and read emails. No compose, reply, forward or delete.', permissions: ['view_inbox', 'read'], readOnly: true },
  read_reply: { label: 'Read + Reply', description: 'Read and reply (also to all).', permissions: ['view_inbox', 'read', 'reply', 'reply_all', 'view_sent'], readOnly: false },
  read_compose_send: { label: 'Read + Compose + Send', description: 'Read, write drafts and send new emails.', permissions: ['view_inbox', 'read', 'compose', 'edit_drafts', 'send', 'view_sent'], readOnly: false },
  read_reply_forward: { label: 'Read + Reply + Forward', description: 'Read, reply and forward.', permissions: ['view_inbox', 'read', 'reply', 'forward'], readOnly: false },
  monitor: { label: 'Monitor', description: 'View Inbox, View Sent Items and View Tracking, without opening emails.', permissions: ['view_inbox', 'view_sent', 'view_tracking'], readOnly: false },
  full: { label: 'Full email access', description: 'Every email action. Settings stay with the admins.', permissions: ALL_MAIL_ACTIONS, readOnly: false },
  full_manage: { label: 'Full access + settings', description: 'Every email action, and may change this account’s SMTP and IMAP settings.', permissions: MAIL_PERMISSIONS, readOnly: false },
};

/** Tidies a set of permissions: replying, forwarding, deleting or downloading needs reading; reading needs the inbox. */
export function normaliseMailPermissions(perms: readonly string[]): MailPermission[] {
  const set = new Set(perms.filter((p): p is MailPermission => (MAIL_PERMISSIONS as readonly string[]).includes(p)));
  if (['reply', 'reply_all', 'forward', 'delete', 'download_attachments'].some((p) => set.has(p as MailPermission))) set.add('read');
  if (set.has('reply_all')) set.add('reply');
  if (set.has('edit_drafts')) set.add('compose');
  if (set.has('read')) set.add('view_inbox');
  return MAIL_PERMISSIONS.filter((p) => set.has(p));
}

/** What a person may really do: Read-Only takes away everything but reading, whatever else is ticked. */
export function effectiveMailPermissions(perms: readonly string[], readOnly: boolean): MailPermission[] {
  const n = normaliseMailPermissions(perms);
  if (!readOnly) return n;
  const kept = new Set(n.filter((p) => READ_ONLY_ALLOWED.has(p)));
  kept.add('view_inbox');
  kept.add('read');
  return MAIL_PERMISSIONS.filter((p) => kept.has(p));
}

/** The preset a set of permissions matches, or custom. */
export function presetOf(perms: readonly string[], readOnly: boolean): MailPreset {
  const eff = effectiveMailPermissions(perms, readOnly).join(',');
  for (const [k, v] of Object.entries(MAILBOX_PRESET_INFO)) {
    if (v.readOnly === readOnly && effectiveMailPermissions(v.permissions, v.readOnly).join(',') === eff) return k as MailPreset;
  }
  return 'custom';
}

// -------------------------------------------------------------------------------------------------------------
// HR Workspace delegation
// -------------------------------------------------------------------------------------------------------------

export const COMM_DELEGATION_KEYS = ['manageSmtp', 'manageImap', 'connectOwn', 'assignEmployees', 'changeEmployeePermissions', 'viewActivity'] as const;
export type CommDelegationKey = (typeof COMM_DELEGATION_KEYS)[number];
export const COMM_DELEGATION_INFO: Record<CommDelegationKey, { label: string; description: string }> = {
  manageSmtp: { label: 'Manage SMTP', description: 'Add, change, test and switch off SMTP connections of this HR Workspace' },
  manageImap: { label: 'Manage IMAP', description: 'Add, change, test, sync and switch off IMAP connections of this HR Workspace' },
  connectOwn: { label: 'Connect own email', description: 'HR people connect their own email account through the wizard' },
  assignEmployees: { label: 'Assign accounts to employees', description: 'Give employees of this HR Workspace access to its approved email accounts' },
  changeEmployeePermissions: { label: 'Change employee permissions', description: 'Change what those employees may do (Read-Only, Reply, Send...) or revoke it' },
  viewActivity: { label: 'View email activity', description: 'See the activity log and health of this HR Workspace’s accounts' },
};
export type CommDelegation = Record<CommDelegationKey, boolean>;
export const NO_DELEGATION: CommDelegation = { manageSmtp: false, manageImap: false, connectOwn: false, assignEmployees: false, changeEmployeePermissions: false, viewActivity: false };

// -------------------------------------------------------------------------------------------------------------
// Inputs
// -------------------------------------------------------------------------------------------------------------

const host = z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, 'Enter a server name such as smtp.office365.com (no https:// or port)');
const email = z.email('Enter an email address').max(200).transform((v) => v.trim().toLowerCase());
const name = z.string().trim().min(1, 'Give it a name').max(120);
const displayName = z.string().trim().max(100).regex(/^[^<>"\r\n]*$/, 'Use letters and spaces, without < > or "').default('');
const groupId = z.string().min(1).max(64);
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
  ownerGroup: groupId.optional(),
  isDefault: z.boolean().optional(),
}).strict();
export type CommSmtpInput = z.infer<typeof commSmtpInput>;

export const commImapInput = z.object({
  name,
  email,
  provider,
  host,
  port: z.number().int().min(1).max(65535),
  security: z.enum(IMAP_SECURITY),
  username: z.string().trim().max(200).default(''),
  password: z.string().max(2000).optional(),
  ownerGroup: groupId.optional(),
  /** Minutes between automatic syncs. */
  syncFrequencyMin: z.number().int().min(5).max(1440).default(15),
  /** Inbox always; Sent is added where the server marks a Sent folder. */
  syncSent: z.boolean().default(true),
}).strict();
export type CommImapInput = z.infer<typeof commImapInput>;

/** Test settings before saving (wizard step 5). The password is used once and not stored. */
export const commSmtpTestInput = commSmtpInput.extend({ name: name.optional(), sendTo: z.union([z.literal(''), z.email().max(200)]).optional() });
export const commImapTestInput = commImapInput.extend({ name: name.optional() });

export const commAccountInput = z.object({
  name: name.optional(),
  email,
  displayName,
  smtpConnectionId: z.uuid().nullable(),
  imapConnectionId: z.uuid().nullable(),
  /** Shared: several people may be given access. Private: one person only. */
  sharing: z.enum(['shared', 'private']).default('shared'),
  ownerGroup: groupId.optional(),
}).strict();
export type CommAccountInput = z.infer<typeof commAccountInput>;

export const commStatusInput = z.object({ status: z.enum(['active', 'disabled', 'suspended']) }).strict();

export const commAccessGrant = z.object({
  membershipId: z.uuid(),
  permissions: z.array(z.enum(MAIL_PERMISSIONS)).max(MAIL_PERMISSIONS.length).default([]),
  readOnly: z.boolean().default(false),
  /** The account this person's own emails (approved requests and such) go out from. */
  isDefaultSender: z.boolean().default(false),
}).strict();
export type CommAccessGrant = z.infer<typeof commAccessGrant>;

export const commAccessInput = commAccessGrant.omit({ membershipId: true });
export const commBulkAccessInput = z.object({
  membershipIds: z.array(z.uuid()).min(1).max(500),
  permissions: z.array(z.enum(MAIL_PERMISSIONS)).max(MAIL_PERMISSIONS.length).default([]),
  readOnly: z.boolean().default(false),
}).strict();

export const commAllocationInput = z.object({ groups: z.array(groupId).max(200) }).strict();

export const commDelegationInput = z.object({
  groupId,
  manageSmtp: z.boolean(), manageImap: z.boolean(), connectOwn: z.boolean(), assignEmployees: z.boolean(), changeEmployeePermissions: z.boolean(), viewActivity: z.boolean(),
}).strict();

/** The whole wizard in one call: provider, connections (tested), workspaces, people, then activate. */
export const commWizardInput = z.object({
  email,
  displayName,
  name: name.optional(),
  provider,
  /** Set when the account was connected with Sign in with Google / Microsoft (the saved grant replaces passwords). */
  oauthGrantId: z.uuid().optional(),
  smtp: z.object({ host, port: z.number().int().min(1).max(65535), security: z.enum(['starttls', 'tls', 'none']), username: z.string().trim().max(200).default(''), password: z.string().max(2000).optional() }).nullable(),
  imap: z.object({ host, port: z.number().int().min(1).max(65535), security: z.enum(IMAP_SECURITY), username: z.string().trim().max(200).default(''), password: z.string().max(2000).optional(), syncFrequencyMin: z.number().int().min(5).max(1440).default(15) }).nullable(),
  ownerGroup: groupId.optional(),
  groups: z.array(groupId).max(200).default([]),
  sharing: z.enum(['shared', 'private']).default('shared'),
  access: z.array(commAccessGrant).max(500).default([]),
  /** The company's default sending account (Super Workspace only). */
  isDefault: z.boolean().default(false),
  activate: z.boolean().default(true),
}).strict();
export type CommWizardInput = z.infer<typeof commWizardInput>;

export const commOAuthAppInput = z.object({
  provider: z.enum(OAUTH_PROVIDERS),
  clientId: z.string().trim().min(1).max(300),
  /** Empty keeps the saved secret. */
  clientSecret: z.string().max(500).optional(),
  /** Microsoft: the directory (tenant) id, or "organizations" / "common". */
  directory: z.string().trim().max(100).default('organizations'),
}).strict();

export const commOAuthStartInput = z.object({ provider: z.enum(OAUTH_PROVIDERS), loginHint: z.union([z.literal(''), z.email().max(200)]).optional() }).strict();
export const commOAuthCompleteInput = z.object({ state: z.string().min(10).max(200), code: z.string().min(1).max(4000) }).strict();

export const commActivityQuery = z.object({
  accountId: z.uuid().optional(),
  kind: z.enum(['smtp', 'imap', 'access', 'config', 'mail']).optional(),
  outcome: z.enum(['ok', 'failed']).optional(),
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// Mail (people using an account)
const recipients = z.array(z.email('Enter valid email addresses').max(200)).max(100).default([]);
export const mailSendInput = z.object({
  mode: z.enum(['new', 'reply', 'reply_all', 'forward']),
  /** The email replied to or forwarded. */
  messageId: z.uuid().optional(),
  to: recipients,
  cc: recipients,
  bcc: recipients,
  subject: z.string().max(500).default(''),
  text: z.string().max(200_000).default(''),
  /** The draft this was written in (deleted once sent). */
  draftId: z.uuid().optional(),
}).strict();
export type MailSendInput = z.infer<typeof mailSendInput>;

export const mailDraftInput = z.object({
  mode: z.enum(['new', 'reply', 'reply_all', 'forward']).default('new'),
  messageId: z.uuid().optional(),
  to: recipients, cc: recipients, bcc: recipients,
  subject: z.string().max(500).default(''),
  text: z.string().max(200_000).default(''),
}).strict();

export const mailListQuery = z.object({
  folder: z.string().max(200).default('INBOX'),
  q: z.string().trim().max(200).optional(),
  unread: z.enum(['true', 'false']).optional(),
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const mailFlagsInput = z.object({ seen: z.boolean().optional(), flagged: z.boolean().optional() }).strict();
export const mailFolderInput = z.object({ name: z.string().trim().min(1).max(100).regex(/^[^/\\*%"\r\n]+$/, 'Use letters, numbers and spaces') }).strict();
export const mailMoveInput = z.object({ folder: z.string().min(1).max(200) }).strict();

// -------------------------------------------------------------------------------------------------------------
// Views
// -------------------------------------------------------------------------------------------------------------

export type CommConnectionStatus = 'active' | 'disabled' | 'suspended';
export type CommHealth = 'ok' | 'failed' | 'unknown';
export interface CommCheck { at: string; ok: boolean; title: string | null; fix: string | null; raw: string | null; code?: string | null }

export interface CommProblem {
  /** auth, oauth_expired, connection, sync, rate_limit, quota, disconnected, never_tested, disabled */
  code: string;
  title: string;
  fix: string;
}

interface CommConnectionBase {
  id: string;
  name: string;
  email: string;
  provider: MailProviderKey;
  providerName: string;
  host: string;
  port: number;
  authMethod: 'password' | 'oauth2';
  username: string;
  /** The saved password's last characters (never the password itself). */
  passwordHint: string | null;
  ownerGroup: string;
  ownerGroupName: string;
  status: CommConnectionStatus;
  health: CommHealth;
  lastCheck: CommCheck | null;
  problems: CommProblem[];
  accounts: { id: string; email: string; name: string }[];
  /** Workspaces and people using it, through the accounts it is part of. */
  workspaces: string[];
  hrCount: number;
  employeeCount: number;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  canEdit: boolean;
}

export interface CommSmtpView extends CommConnectionBase {
  displayName: string;
  security: 'starttls' | 'tls' | 'none';
  replyTo: string;
  isDefault: boolean;
  lastSentAt: string | null;
  rateLimitedUntil: string | null;
  sentToday: number;
}

export interface CommImapView extends CommConnectionBase {
  security: ImapSecurity;
  syncFrequencyMin: number;
  syncSent: boolean;
  syncStatus: 'idle' | 'syncing' | 'error';
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  lastReceivedAt: string | null;
  folders: { path: string; specialUse: string | null; messages: number }[];
  quota: { usedKb: number; limitKb: number | null; percent: number | null } | null;
  capabilities: string[];
  messageCount: number;
}

export interface CommAccessView {
  id: string;
  accountId: string;
  membershipId: string;
  name: string;
  email: string | null;
  level: 'super' | 'hr' | 'employee';
  levelLabel: string;
  workspace: string | null;
  permissions: MailPermission[];
  effective: MailPermission[];
  readOnly: boolean;
  preset: MailPreset;
  isDefaultSender: boolean;
  status: 'active' | 'revoked';
  grantedBy: string | null;
  grantedAt: string;
  canChange: boolean;
}

export interface CommAccountView {
  id: string;
  name: string;
  email: string;
  displayName: string;
  provider: MailProviderKey;
  providerName: string;
  sharing: 'shared' | 'private';
  status: CommConnectionStatus;
  ownerGroup: string;
  ownerGroupName: string;
  smtp: { id: string; name: string; status: CommConnectionStatus; health: CommHealth; isDefault: boolean } | null;
  imap: { id: string; name: string; status: CommConnectionStatus; health: CommHealth; lastSyncAt: string | null } | null;
  groups: { id: string; name: string }[];
  access: CommAccessView[];
  problems: CommProblem[];
  capabilities: ProviderCapabilities;
  createdAt: string;
  createdBy: string | null;
  canEdit: boolean;
  canAssign: boolean;
}

export interface CommScope {
  level: 'super' | 'hr' | 'employee';
  /** The HR groups the person runs (central or HR Workspace ids). */
  groups: { id: string; name: string }[];
  /** Union of what the Super Workspace handed over (all true for the Super Workspace). */
  abilities: CommDelegation;
  /** Workspaces new connections and accounts can belong to. */
  ownerChoices: { id: string; name: string }[];
  /** Workspaces accounts can be allocated to. */
  groupChoices: { id: string; name: string }[];
}

export interface CommOverview {
  scope: CommScope;
  totals: {
    accounts: number; smtp: number; imap: number; active: number; inactive: number; failed: number;
    hrAssigned: number; employeeAssigned: number; allocations: number; attention: number; readOnly: number;
  };
  byWorkspace: { id: string; name: string; accounts: number; people: number; failed: number }[];
  byProvider: { provider: MailProviderKey; name: string; count: number }[];
  /** Emails sent per day (last 14 days) and received, for the chart. */
  traffic: { day: string; sent: number; received: number; failed: number }[];
  attention: { kind: 'smtp' | 'imap' | 'account'; id: string; name: string; email: string; problem: CommProblem }[];
  companyRoute: { kind: 'account' | 'sampcrew' | 'none'; email: string | null; name: string | null };
  migrated: { at: string; smtp: number; accounts: number } | null;
}

export interface CommPersonOption {
  membershipId: string;
  name: string;
  email: string | null;
  level: 'super' | 'hr' | 'employee';
  levelLabel: string;
  workspace: string | null;
}

export interface CommDelegationView extends CommDelegation {
  groupId: string;
  name: string;
  people: number;
  accounts: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface CommOAuthAppView {
  provider: CommOAuthProvider;
  label: string;
  configured: boolean;
  clientId: string | null;
  secretHint: string | null;
  directory: string | null;
  redirectUri: string;
  updatedAt: string | null;
}

export interface CommOAuthGrantView {
  id: string;
  provider: CommOAuthProvider;
  email: string;
  displayName: string;
  /** Wizard defaults for this provider (servers), sign-in through the grant. */
  smtp: { host: string; port: number; security: 'starttls' | 'tls' | 'none' };
  imap: { host: string; port: number; security: ImapSecurity };
}

export interface CommActivityRow {
  id: string;
  at: string;
  kind: 'smtp' | 'imap' | 'access' | 'config' | 'mail';
  event: string;
  outcome: 'ok' | 'failed' | 'info';
  summary: string;
  accountEmail: string | null;
  connectionName: string | null;
  actor: string | null;
  detail: string | null;
}

export interface CommHealthRow {
  kind: 'smtp' | 'imap';
  id: string;
  name: string;
  email: string;
  provider: string;
  status: CommConnectionStatus;
  health: CommHealth;
  authMethod: 'password' | 'oauth2';
  lastCheck: CommCheck | null;
  lastSuccessAt: string | null;
  lastSentAt: string | null;
  lastReceivedAt: string | null;
  lastSyncAt: string | null;
  problems: CommProblem[];
  quota: CommImapView['quota'];
  canEdit: boolean;
}

export interface CommTestResult {
  ok: boolean;
  message: string;
  check: CommCheck;
  /** IMAP: the folders found, and what the server supports. */
  folders?: string[];
  capabilities?: string[];
}

// Mail screens
export interface MailboxSummary {
  id: string;
  name: string;
  email: string;
  displayName: string;
  permissions: MailPermission[];
  readOnly: boolean;
  isDefaultSender: boolean;
  canSend: boolean;
  canReceive: boolean;
  unread: number;
  lastSyncAt: string | null;
  syncProblem: string | null;
  via: 'access' | 'super';
}

export interface MailFolderView { path: string; name: string; specialUse: string | null; unread: number; total: number }

export interface MailAddress { name: string; address: string }
export interface MailMessageSummary {
  id: string;
  threadKey: string;
  folder: string;
  from: MailAddress | null;
  to: MailAddress[];
  subject: string;
  snippet: string;
  date: string;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
  direction: 'in' | 'out';
  /** SampCrew's delivery status of an email sent from here (only with View Tracking). */
  delivery: 'queued' | 'sent' | 'failed' | null;
  threadCount: number;
}
export interface MailMessageView extends MailMessageSummary {
  cc: MailAddress[];
  replyTo: MailAddress[];
  text: string;
  /** Cleaned HTML, shown in a sandboxed frame with no scripts. */
  html: string | null;
  attachments: { index: number; filename: string; contentType: string; size: number }[];
  messageIdHeader: string | null;
  sentBy: string | null;
  deliveryError: string | null;
}
export interface MailThreadView { threadKey: string; subject: string; messages: MailMessageView[] }
export interface MailDraftView { id: string; mode: 'new' | 'reply' | 'reply_all' | 'forward'; messageId: string | null; to: string[]; cc: string[]; bcc: string[]; subject: string; text: string; updatedAt: string }

export const isCommGroup = (id: string) => id === COMM_GROUP_SUPER || id === CENTRAL_GROUP || /^[0-9a-f-]{36}$/i.test(id);

// ---------------------------------------------------------------------------------------------------------------------
// Sending rules and the activity log email (10 December 2026, Kunal)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Kunal, 10 December 2026: "add one particular email, and this email maintains our activity log: if somebody checks
 * in, checks out, all the information should be recorded in that email", sent through its own SMTP connection; and
 * one SMTP connection, set by the Super Workspace, that every workspace's email goes out from.
 *
 *  - The company connection is the default SMTP connection of SMTP Management. "Every email from the company
 *    connection" stops people's own default sending accounts being used for app emails (an email written in a
 *    mailbox on the Email page still goes out from that mailbox: the person chose it).
 *  - The activity log email copies what happens in SampCrew to one address: check-ins and check-outs (web, phone, QR,
 *    biometric device), leave, requests and approvals, people changes and, if ticked, everything else in the audit
 *    trail. Either one email per activity or one summary every N minutes. It goes through the SMTP connection picked
 *    for it (or the company connection), never through a person's own account.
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

/** Emails that never follow a category route: written in a mailbox on the Email page, the activity log, template tests. */
export const routesByCategory = (template: string | null | undefined) => !/^(comm\.|email_template\.test$)/.test(template ?? '');

/** "request.confirmation.wfh" -> "Request confirmation wfh", for the list of email types. */
export const emailTypeLabel = (template: string) => activityActionLabel(template);

export const commSendingInput = z.object({
  forceDefaultSender: z.boolean(),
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
  forceDefaultSender: boolean;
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
