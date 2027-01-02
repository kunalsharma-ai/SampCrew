# Connection to the Master Samp Console

The Master Samp Console manages all Samp applications from one place. SampCrew answers it under `/api/v1/master/v1`. This
is an addition beside the Super Admin Console, whose pages, routes, accounts and sign-in are unchanged.

- **Off by default.** Until `MASTER_CONSOLE_KEYS` is set, every route answers 404.
- **Its rules stay SampCrew's.** Every list and change goes through the same service as the page or button of the Super
  Admin Console, with only the Console permissions that part needs. The Master Console never touches the database.
- **Signed.** Every request is signed by the Master Console for one route and one minute, and accepted once. SampCrew
  holds only the public key, which is not secret. Console and workspace sign-ins do not work here, and a signed request
  works nowhere else.

## Switch it on

1. In the Master Console, register an application with the key `sampcrew`, the environment this server runs in
   (`CREW_ENV`; `local` is Development) and the API address `https://<CREW_API_ADDRESS>/api/v1`.
2. Copy the line for `MASTER_CONSOLE_KEYS` from its Connection page into this server's `.env` and restart the API.
3. In the Master Console, test the connection, approve what it may see, and switch it on. Changes, email
   settings, opening the console and free trials are approved after that, each by itself.

To replace the key, put both keys in the setting, separated by a comma, and remove the old one afterwards. To switch the
connection off from this side, empty the setting and restart the API. If the setting has a mistake, SampCrew starts
normally, the connection stays off, and the API log says why.

## Sections and changes

The manifest (`GET /master/v1/manifest`) lists them: about 50 lists in the groups of the Super Admin Console, and about
130 changes. `lists.ts` and `commands.ts` are tables, one entry for each. To add one, name the Console route it uses.

- **Look before you change.** A preview runs the real change and undoes it before it is saved, so SampCrew's own rules
  answer. Changes that ask another system, such as a payment provider, cannot be tried out first and say so.
- **Once.** The result of a change is saved with the change. The same command sent again gets that result.
- **Record of changes.** The audit log shows "Master Console: <name>". No SampCrew admin is named, because none did it.

Only in the Super Admin Console: keys and other secrets, temporary passwords, deletes that ask for a password, file
uploads and downloads, and the support view of a client's workspace, which the client has to approve.

## Email

The section Email shows and saves the same settings as Console > Integrations > Email. The password is never sent back,
and is asked for again when the server or account changes. Each new client's admin gets one invitation with the link to
choose a password. It can be switched off there. Clients that exist already never get it.

## Open the console without a second sign-in

A Master Owner links each person to one existing admin account of SampCrew. "Open SampCrew console" then opens the
Console as that account, with its own role. The code in the address works once, for 60 seconds, and stands after `#`, so
no server logs it. Nothing opens for a disabled account. Signing in at the Console directly works as before.
`CONSOLE_PUBLIC_URL` must be the Console's real address.

## Free trials from the website

The Master Console starts a trial for a visitor who confirmed their email address. It is created by the same code as a
client added in the Console, and the visitor gets the invitation. Days, plan, modules and limits are set in the Master
Console and hold for trials started after that (`subscriptions.trial_contents`). Once the client pays, only the plan
counts. SampCrew's own sign-up and the trials of its plans are unchanged. No trial starts while email is not set up or the
invitation is switched off.

## In the code

`apps/api/src/modules/master`, and `apps/console/app/from-master`. Tests: `master-console.spec.ts`,
`master-commands.spec.ts` and `master-setup.spec.ts` in `apps/api/test`. New tables: `master_request_ids` (used requests,
about a minute), `master_command_results` (results of changes) and `master_launch_codes` (codes, about a minute).
