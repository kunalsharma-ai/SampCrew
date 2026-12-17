import { z } from 'zod';
import { emailDomain } from './enterprise';
import { SMTP_SECURITY } from './platform-integrations';

/**
 * Email connections (1 December 2026, Kunal's spec): every employee's own work mailbox, connected once by the Super
 * Workspace (or by an HR Workspace the Super Workspace allowed) so that emails an employee sends from SampCrew to their
 * HR manager and reporting manager (the approved-request email) go out from their own address, not a shared one.
 *
 * The list is made from Add Employee: each employee's name and work email. An admin types the mailbox password (or an
 * app password) and presses Connect. SampCrew finds the mail server from the address, signs in once to check it, and
 * shows Connected or Failed with the reason in plain words. The password is encrypted with the field key and is never
 * sent back to the browser.
 */

/** The mail services SampCrew recognises from an address, with their usual outgoing server. */
export const MAIL_PROVIDER_KEYS = ['microsoft365', 'google', 'zoho', 'yahoo', 'godaddy', 'hostinger', 'custom'] as const;
export type MailProviderKey = (typeof MAIL_PROVIDER_KEYS)[number];

export interface MailServer { host: string; port: number; security: (typeof SMTP_SECURITY)[number] }

export interface MailProvider {
  key: MailProviderKey;
  name: string;
  server: MailServer | null;
  /** What to type in the password box, in one sentence a non-technical person understands. */
  passwordHint: string;
  /** Where the person can make an app password, when the service needs one. */
  appPasswordUrl?: string;
}

export const MAIL_PROVIDERS: Record<MailProviderKey, MailProvider> = {
  microsoft365: {
    key: 'microsoft365', name: 'Microsoft 365 / Outlook', server: { host: 'smtp.office365.com', port: 587, security: 'starttls' },
    passwordHint: 'The password this person signs in to Outlook with. If they confirm sign-ins on their phone, use an app password instead.',
    appPasswordUrl: 'https://mysignins.microsoft.com/security-info',
  },
  google: {
    key: 'google', name: 'Google Workspace / Gmail', server: { host: 'smtp.gmail.com', port: 587, security: 'starttls' },
    passwordHint: 'Gmail needs an app password: 16 letters made in the Google account under Security > App passwords.',
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
  },
  zoho: {
    // Zoho's server for company domains (hr@yourcompany.com hosted on Zoho). Personal @zoho.in addresses use smtp.zoho.in.
    key: 'zoho', name: 'Zoho Mail', server: { host: 'smtppro.zoho.in', port: 465, security: 'tls' },
    passwordHint: 'The Zoho Mail password, or an app-specific password when two-factor sign-in is on. IMAP access must be on for the mailbox (Zoho Mail > Settings > Mail Accounts).',
    appPasswordUrl: 'https://accounts.zoho.in/home#security/app_password',
  },
  yahoo: {
    key: 'yahoo', name: 'Yahoo Mail', server: { host: 'smtp.mail.yahoo.com', port: 465, security: 'tls' },
    passwordHint: 'Yahoo needs an app password, made under Account security > Generate app password.',
    appPasswordUrl: 'https://login.yahoo.com/account/security',
  },
  godaddy: {
    key: 'godaddy', name: 'GoDaddy Email', server: { host: 'smtpout.secureserver.net', port: 465, security: 'tls' },
    passwordHint: 'The password of this GoDaddy mailbox.',
  },
  hostinger: {
    key: 'hostinger', name: 'Hostinger Email', server: { host: 'smtp.hostinger.com', port: 465, security: 'tls' },
    passwordHint: 'The password of this Hostinger mailbox.',
  },
  custom: {
    key: 'custom', name: 'Your own mail server', server: null,
    passwordHint: 'The password of this mailbox. Ask your IT team for the server name if SampCrew cannot find it.',
  },
};

/** Free mail domains SampCrew knows without looking anything up. */
const KNOWN_DOMAINS: Record<string, MailProviderKey> = {
  'outlook.com': 'microsoft365', 'hotmail.com': 'microsoft365', 'live.com': 'microsoft365', 'msn.com': 'microsoft365', 'outlook.in': 'microsoft365',
  'gmail.com': 'google', 'googlemail.com': 'google',
  'zoho.com': 'zoho', 'zohomail.com': 'zoho', 'zohomail.in': 'zoho', 'zoho.in': 'zoho',
  'yahoo.com': 'yahoo', 'yahoo.co.in': 'yahoo', 'ymail.com': 'yahoo',
};


/**
 * The provider and server for an address, from the domain itself or, for a company domain, from its MX records
 * (where the domain's mail is delivered). Zoho's region follows its MX host (zoho.com, zoho.eu, zoho.in).
 */
export function detectMailProvider(email: string, mxHosts: readonly string[] = []): { provider: MailProviderKey; server: MailServer | null } {
  const domain = emailDomain(email);
  const known = KNOWN_DOMAINS[domain];
  // A personal Zoho address signs in at smtp.zoho.*; company domains on Zoho use smtppro.zoho.*.
  if (known === 'zoho') return { provider: 'zoho', server: { host: domain.endsWith('.in') ? 'smtp.zoho.in' : 'smtp.zoho.com', port: 465, security: 'tls' } };
  if (known) return { provider: known, server: MAIL_PROVIDERS[known].server };
  const mx = mxHosts.map((h) => h.toLowerCase().replace(/\.$/, ''));
  const has = (re: RegExp) => mx.some((h) => re.test(h));
  if (has(/\.mail\.protection\.outlook\.com$|\.outlook\.com$/)) return { provider: 'microsoft365', server: MAIL_PROVIDERS.microsoft365.server };
  if (has(/(^|\.)google\.com$|(^|\.)googlemail\.com$/)) return { provider: 'google', server: MAIL_PROVIDERS.google.server };
  const zoho = mx.find((h) => /(^|\.)zoho(mail)?\.(com|eu|in|com\.au|jp)$/.test(h));
  if (zoho) {
    const region = /\.eu$/.test(zoho) ? 'eu' : /\.in$/.test(zoho) ? 'in' : /\.com\.au$/.test(zoho) ? 'com.au' : 'com';
    return { provider: 'zoho', server: { host: `smtppro.zoho.${region}`, port: 465, security: 'tls' } };
  }
  if (has(/yahoodns\.net$/)) return { provider: 'yahoo', server: MAIL_PROVIDERS.yahoo.server };
  if (has(/secureserver\.net$/)) return { provider: 'godaddy', server: MAIL_PROVIDERS.godaddy.server };
  if (has(/hostinger\.(com|in)$/)) return { provider: 'hostinger', server: MAIL_PROVIDERS.hostinger.server };
  return { provider: 'custom', server: null };
}

/**
 * The security that actually works for a port. Port 465 speaks TLS from the first byte (implicit TLS), so connecting
 * there with STARTTLS (or none) waits for a greeting that never comes ("Greeting never received"). Ports 587, 25 and
 * 2525 start in plain text and upgrade with STARTTLS, so "SSL/TLS" there fails with "wrong version number". Any other
 * port keeps what was chosen.
 */
export function effectiveSmtpSecurity(port: number, security: MailServer['security']): MailServer['security'] {
  if (port === 465) return 'tls';
  if ((port === 587 || port === 25 || port === 2525) && security === 'tls') return 'starttls';
  return security;
}

/** What went wrong, in words for a non-technical person, and what to do about it. */
export interface MailProblem { title: string; fix: string }

/**
 * Turns a mail server's answer into a plain sentence and a next step. The raw answer is kept next to it for IT.
 * Microsoft 365 is the usual case: password sign-in (Authenticated SMTP) is off by default for its mailboxes.
 */
export function explainMailError(raw: string, provider: MailProviderKey): MailProblem {
  const m = raw || '';
  if (/5\.7\.139|SmtpClientAuthentication is disabled|basic authentication is disabled|Authentication unsuccessful, the user credentials were incorrect.*disabled/i.test(m)) {
    return {
      title: 'Microsoft 365 has switched off password sign-in for this mailbox',
      fix: 'Ask your Microsoft 365 admin to switch on "Authenticated SMTP" for this person (Microsoft 365 admin center > Users > Active users > the person > Mail > Manage email apps), then press Check again.',
    };
  }
  if (/InvalidSecondFactor|Application-specific password required|534[- ]5\.7\.9|app password/i.test(m)) {
    return { title: 'This mailbox needs an app password', fix: `${MAIL_PROVIDERS[provider].passwordHint} Then type it here and press Connect.` };
  }
  if (/5\.7\.60|SendAsDenied|not authorized to send|not allowed to send as/i.test(m)) {
    return { title: 'The mailbox is not allowed to send from this address', fix: 'The sign-in name and the work email must be the same mailbox. Ask your email admin to allow it, or correct the work email in the employee record.' };
  }
  if (/\b535\b|5\.7\.8|5\.7\.3|Invalid login|Username and Password not accepted|authentication failed|EAUTH|Invalid credentials|incorrect password/i.test(m)) {
    return {
      title: 'The password was not accepted',
      fix: provider === 'google' || provider === 'yahoo'
        ? `${MAIL_PROVIDERS[provider].passwordHint} Type it again and press Connect.`
        : provider === 'microsoft365'
          ? 'Check the password. If it is right, the person may confirm sign-ins on their phone: make an app password, or ask your Microsoft 365 admin to switch on "Authenticated SMTP" for them.'
          : 'Check the password for this mailbox and type it again.',
    };
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(m)) return { title: 'SampCrew could not find the mail server', fix: 'Check the server name under "Mail server", or ask your IT team for the outgoing (SMTP) server of your email.' };
  if (/private network address/i.test(m)) return { title: 'This mail server is inside a private network', fix: 'SampCrew connects only to mail servers on the internet. Ask your IT team for the public outgoing (SMTP) server.' };
  if (/Greeting never received/i.test(m)) {
    return { title: 'The mail server did not say hello: the port and security do not match', fix: 'Port 465 needs "SSL/TLS"; ports 587 and 25 need "STARTTLS". Correct the security under the connection settings, press Save and then Test. If they already match, the server or a firewall is holding the connection: try the other port.' };
  }
  if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET|ESOCKET|Connection timeout|socket/i.test(m)) {
    return { title: 'The mail server did not answer', fix: 'Check the server name and port under "Mail server". If they are right, try again in a few minutes.' };
  }
  if (/certificate|self[- ]signed|CERT_|wrong version number|SSL routines/i.test(m)) {
    return { title: 'The secure connection to the mail server failed', fix: 'Check the port and security under "Mail server" (usually 587 with STARTTLS, or 465 with TLS).' };
  }
  return { title: 'The mail server refused the connection', fix: 'Check the password and try again. The server’s own message is below for your IT team.' };
}

// -------------------------------------------------------------------------------------------------------------
// API shapes
// -------------------------------------------------------------------------------------------------------------

export const EMAIL_CONNECTION_STATUSES = ['not_connected', 'connected', 'failed', 'no_email'] as const;
export type EmailConnectionStatus = (typeof EMAIL_CONNECTION_STATUSES)[number];

const host = z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, 'Enter a server name such as smtp.office365.com (no https:// or port)');

export const mailServerInput = z.object({
  host,
  port: z.number().int().min(1).max(65535),
  security: z.enum(SMTP_SECURITY),
}).strict();

export const emailConnectInput = z.object({
  /** The mailbox password or app password. Empty keeps the one already saved (to check again with a new server). */
  password: z.string().max(500).optional(),
  /** Only when SampCrew could not find the server, or IT gave a different one. */
  server: mailServerInput.optional(),
  /** The sign-in name, when it is not the work email itself (rare). */
  username: z.string().trim().max(200).optional(),
}).strict();
export type EmailConnectInput = z.infer<typeof emailConnectInput>;

export const emailConnectionTestInput = z.object({
  /** Where the test email goes. Empty: to the person's own work email. */
  sendTo: z.union([z.literal(''), z.email('Enter an email address').max(200)]).optional(),
}).strict();

export const emailConnectionsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(EMAIL_CONNECTION_STATUSES).optional(),
  hrWorkspaceId: z.string().max(64).optional(),
});

export const emailConnectionsAccessInput = z.object({
  /** An HR Workspace id, or "central" for the company-wide HR team. */
  groupId: z.string().min(1).max(64),
  allowed: z.boolean(),
}).strict();

export interface EmailConnectionRow {
  employeeId: string;
  membershipId: string | null;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  hrWorkspace: string | null;
  /** The work email from Add Employee (null: none yet, so it cannot be connected). */
  email: string | null;
  status: EmailConnectionStatus;
  provider: MailProviderKey | null;
  providerName: string | null;
  server: MailServer | null;
  username: string | null;
  passwordHint: string | null;
  /** The connection was made for another address: the work email changed since, so it must be connected again. */
  emailChanged: boolean;
  lastCheck: { at: string; ok: boolean; title: string | null; fix: string | null; raw: string | null } | null;
  connectedAt: string | null;
  connectedBy: string | null;
  lastSentAt: string | null;
}

export interface EmailConnectionsView {
  rows: EmailConnectionRow[];
  summary: { total: number; connected: number; failed: number; notConnected: number; noEmail: number };
  /** Super Workspace sees every HR Workspace and can allow or stop each of them here. */
  canAllowHr: boolean;
  hrAccess: { groupId: string; name: string; allowed: boolean }[];
  /** How the company's emails that are not from one person (notices, invitations) are sent. */
  companyRoute: 'company' | 'sampcrew' | 'none';
  hrWorkspaces: { id: string; name: string }[];
}

export interface EmailConnectionResult { row: EmailConnectionRow; ok: boolean; message: string }

/** The workspace permission switch that lets an HR Workspace connect its employees' work email. */
export const EMAIL_CONNECTIONS_SWITCH = 'employees.email_connections';
