# Mail setup: SMTP only (16 December 2026)

Kunal, 16 December 2026: "no need for individual mailbox for any individual SampCrew, only SMTP setup required for
sending notification, newsletter or any type of mail category. There should be a mail setup page under the super
admin page to set up SMTP mail sending and category-wise selection."

**Mail setup** (`/mail-setup`, Settings menu, Super Workspace only) replaces Communication Settings
(`/communication-settings`, 3 December 2026) and the Email page (`/mail`). SampCrew now only sends mail.

## What the page has

- **SMTP connections.** Add, edit, test, send a test email, switch on or off, make the company connection, delete.
  Typing the sender email fills in its provider's server (domain, then MX records). Passwords are encrypted with the
  field key and never shown again. The first connection becomes the **company connection**. Each row says what it
  sends: everything without its own connection (company connection), the mail categories picked for it, the
  activity log email. Integrations hub mail tiles open the Add form with the provider filled in (`?preset=office365`).
- **Mail categories & activity log.** Every email SampCrew sends falls in one category (acknowledgements,
  announcements & newsletters, employee notifications, payroll & payslips, recruitment, accounts & sign-in,
  everything else). Each category goes out through its own SMTP connection or the company connection. The activity
  log email (10 December 2026) is unchanged.
- **Delivery log.** The latest emails of the outgoing queue with their category and the connection they went out
  through, and every connection change, test, send and failure.

## How an email goes out (mailer)

1. An email that names its SMTP connection (the activity log email) goes through that connection only.
2. An email whose category has an active connection of its own goes through it.
3. Otherwise the company connection, else SAMPLEDGE's server (Console > Integrations > Email), else it is marked
   *skipped* with the reason. Password resets keep going through the Console server (they have no company).

There are no personal sending accounts any more: an employee's approved-request email to their manager goes out from
the company connection (or its category's connection), with the employee as reply-to as before.

## What was removed

IMAP connections and syncing, email accounts (mailboxes), workspace allocation, per-person email access and
Read-Only, HR Workspace delegation, the 8-step wizard, Google / Microsoft sign-in apps, and the Email page with its
API (`/mail/*`). The "send every email from the company connection" switch is gone: it is always so. Only the Super
Workspace sets up mail (`comms:admin` stays on HR roles so older role records load, but every call checks the
Super Workspace).

SMTP connections signed in with Google or Microsoft before this change keep sending (their refresh token is still
refreshed with the saved OAuth keys); typing a password in Edit moves one to a password.

## Data (migration `0640_smtp_only`)

Nothing is deleted. IMAP connections, personal (private) email accounts and their SMTP connections are switched off
(unless that connection is the company connection or picked for a category or the activity log); access grants are
revoked; every SMTP connection belongs to the Super Workspace. A company with no company connection and exactly one
active SMTP connection left gets that one as its company connection.

## Tests

- `apps/api/test/mail-setup.spec.ts`: Super Workspace only, removed routes 404, add/test/edit (password never shown),
  first connection is the company connection, category routing, fallback when switched off or deleted, delivery
  log, an old Google-signed-in connection still sends, migration 0640.
- `apps/api/test/activity-log-email.spec.ts`: a person's own email goes out from the company connection.
- `pnpm e2e:mail-setup` (CI step, stand-in SMTP server on 127.0.0.1).
