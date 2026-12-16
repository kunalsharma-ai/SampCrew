# Communication Settings: central SMTP and IMAP management

> **Replaced on 16 December 2026 by [Mail setup](mail-setup.md)** (SMTP only, Super Workspace only, no mailboxes).
> This page describes what existed from 3 to 16 December 2026.

Kunal's 3 December 2026 specification ("Centralized SMTP & IMAP Management System"). One section, **Communication
Settings** (`/communication-settings`), replaces Settings > Email setup and Email connections. It is separate from
API & Integrations. Their records move across in migration `0500_communication_settings`, and the old addresses redirect.

## Who controls what

- **Super Workspace** is the central authority. It sees every connection and account, and hands each HR Workspace
  one switch at a time under *Email Permissions & Access Control*:

  | Switch | What the HR Workspace may then do |
  | --- | --- |
  | `manageSmtp` | Add, edit, test and switch its own SMTP connections |
  | `manageImap` | The same for IMAP connections |
  | `connectOwn` | Connect accounts with the 8-step wizard |
  | `assignEmployees` | Give its people access to its accounts |
  | `changeEmployeePermissions` | Change what those people may do |
  | `viewActivity` | Read health and the activity log of its accounts |

- An **HR Workspace never sees another HR Workspace's** connections, accounts or activity. The API filters every list
  and refuses every id outside its scope with 404.
- **Employees** use accounts on the **Email** page (`/mail`). Each account carries its own permissions per person:
  View Inbox, Read, Send, Reply, Reply All, Forward, Compose, Edit Drafts, Delete, Download Attachments, Manage
  Folders, View Sent, View Tracking, Manage SMTP and Manage IMAP. Presets: Read-Only, Read & reply, Read, compose &
  send, Read, reply & forward, Monitor, Full, Full + manage.
- **Read-Only Email Access** is enforced in the API (`CommMailService.need`): only viewing, reading, Sent items,
  tracking and attachment downloads pass, whatever else is ticked. The rest returns 403 `mail_permission`.
- One account can be shared with many people. Credentials stay on the account and are never copied.

## The tabs

Overview (stats, 14-day traffic chart, by provider, by workspace, needs attention), SMTP, IMAP, Accounts,
Allocation, Permissions, Health, Activity and OAuth apps. Each tab shows only when the person's level or hand-over
allows it.

## The 8-step wizard (`/communication-settings/connect`)

1. Provider
2. Sign in (Google or Microsoft OAuth, or a password or app password)
3. SMTP
4. IMAP
5. Live test of both
6. Workspaces (owner plus extra allocation)
7. People and permissions
8. Activate

Nothing is saved until both tests pass. You can also save an account switched off.

## Sending

`MailerService.sendBatch` picks the sending account in this order:

1. A message tied to an account goes only from that account. If the account cannot be used, the message fails with
   the reason; a rate limit puts it back in the queue for 15 minutes.
2. The sender's own default account, where they hold Send or Compose and are not Read-Only.
3. The company default SMTP.
4. The SampCrew platform mail.
5. Otherwise the message is not sent.

Replies carry `In-Reply-To` and `References`. Every send is logged in the activity log.

## Receiving

`CommSyncService` runs on a schedule, every N minutes per connection (default 15). It fetches Inbox and the
server's Sent folder with imapflow, builds threads from Message-ID, In-Reply-To and References, and mirrors flags.
After a failure it marks the connection failed with a plain reason and waits longer before the next try (doubling,
at most 6 hours). **Sync now** runs one at once.

## Security

- Passwords, OAuth client secrets and refresh tokens are stored with `encryptField` and covered by field-key rotation.
  They are never returned by the API.
- OAuth app keys live in the database (*OAuth apps* tab), never in `.env`.
- Every change is audited (`comms.*`), and the activity log records connections, tests, syncs, sends, failures and
  permission changes.
- Deleting a connection or account asks for the password, like every other delete.

## Not supported (shown plainly in the app)

- Instant push (IMAP IDLE): scheduled sync plus **Sync now** instead.
- Read receipts, open or click tracking, and campaign analytics: none, by design. *View Tracking* shows delivery to
  the mail server only.
- Forwarding does not attach the original attachments.
- **OAuth sign-in has only been tested against a local stand-in token endpoint, never against real Google or Microsoft
  servers.** Register the redirect URI shown on the OAuth apps tab and test with a real account before relying on it.
- New companies start with nothing handed to HR Workspaces. Existing companies get `manageSmtp` and `viewActivity`
  for the company HR team, matching what they had before.

## Tests

- API: `cd apps/api && npx vitest run test/communication-settings.spec.ts` (13 scenarios). It uses a real IMAP test
  server (hoodiecrow), a real SMTP server (smtp-server, with PLAIN, LOGIN and XOAUTH2) and a stand-in OAuth token
  endpoint. It covers:
  - wrong passwords;
  - the wizard and sync;
  - delegation scoping;
  - Read-Only enforcement;
  - the permission matrix;
  - threaded replies;
  - the default sender;
  - revoke and reallocation;
  - disabled accounts;
  - backoff;
  - OAuth;
  - running the migration twice.
- Browser: `pnpm e2e:communication-settings` (CI step "Communication Settings end-to-end flow"). It covers:
  - the wizard with a wrong and then the right password;
  - Read-Only on the Email page, and a 403 from the API;
  - a threaded reply that reaches the SMTP server from the shared account;
  - a permission change and a revoke;
  - hand-over to the company HR team, and taking it back;
  - phone width.
