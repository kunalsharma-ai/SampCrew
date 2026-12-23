# Sam Connect in place of SampCrew Chat (23 December 2026)

Sam Connect (the SampConnect app, repository kunalsharma-ai/Sampledge-Connect) replaces SampCrew Chat. SampCrew does
not copy it: people use the real SampConnect app, signed in from SampCrew, inside a panel or in its own tab.
SampCrew is the source of who people are (name, email, level, whether they still work there). SampConnect owns every
message, call, meeting, file, post and the Network. SampCrew never reads a message.

Companion change in SampConnect: PR #385 (SampCrew partner key, bulk accounts, sign-out, linking existing
organizations and personal accounts, incoming-call signal). See its `docs/sampcrew-partner.md`.

## How it works

```
Console > Platform services > Sam Connect      address + pk_sampcrew_ key (DB, encrypted, tested)
        │
SampCrew API worker (every 5 s; all companies compared every 10 min)
        │  PUT /v1/partner/orgs/{companyId}            organization, Super Workspace as owner,
        │                                               launch key (sk_sampcrew_) returned once, kept encrypted
        │  PUT /v1/partner/orgs/{companyId}/people      every login, 100 per call, only changed ones
        ▼
SampConnect: organization + one account per login (an existing account with that email in the
             organization is linked, never duplicated; never linked across organizations by email)

Signed-in person clicks the Sam Connect icon
  Web Portal ──POST /sam-connect/launch──▶ SampCrew API ──POST /v1/integration/launch──▶ SampConnect
  ◀── https://connect…/launch#code=…  (one use, 60 s, in the fragment: never in a server log)
  iframe / new tab exchanges the code for a SampConnect session ("SampCrew (inside the app)")
```

- **Triggers**: tenant.created, membership.*, employee.*, hr_workspace.*, org.designation.changed,
  subscription.changed mark the company; the worker syncs it within seconds. Someone who opens Sam Connect before the
  worker reached them gets their account at that moment.
- **Levels**: Super Workspace = SampConnect organization admin (the earliest Super Workspace login is the owner);
  HR Workspace and Employee Workspace = members. Title shows the level and designation. No one is given more than that.
- **Suspended, left, company suspended or switched off**: accounts are deactivated, never deleted. Back again:
  reactivated.
- **Sign-out**: signing out of SampCrew ends the SampConnect sessions SampCrew opened for that person (not their
  phone app or their own sign-ins).
- **Failures**: kept per company (back-off 30 s up to 1 h) and per person (60 s up to 6 h), retried on their own,
  every call written to the history. A changed launch key (renewed in SampConnect) is asked for again automatically.
- **SampCrew Chat**: once a company's accounts are ready, the chat widget goes, the menu tab is called Communication,
  chat pages show "Chat has moved to Sam Connect" with Open Sam Connect, and the API refuses new conversations,
  messages, edits and reactions (`409 chat_moved`). Old conversations stay to read. Nothing is deleted. Emails from
  HR, groups and help requests are unchanged.

## Security

| Rule | How |
| --- | --- |
| No passwords between apps | Accounts are made without one; people sign in only through launch codes (or set their own in SampConnect). |
| No lasting credential in a URL or the browser | Launch code: one use, 60 s, in the URL fragment. Partner and launch keys stay in the SampCrew API, encrypted. |
| Secure embedding | SampConnect allows framing only by origins listed for the SampCrew link (frame-ancestors). SampCrew's CSP frame-src and Permissions-Policy allow only SampConnect's origin; camera/microphone/screen sharing only for it. Messages from the frame are read only from SampConnect's origin and only the unread count and "a call is ringing". |
| No auto-merge on email | Inside one organization an existing account with the same email is linked (same company, same person). Personal SampConnect accounts are linked only after the person signs in to them (Profile > Link existing personal account). |
| Console has no access to conversations | Console > Sam Connect shows counts, names, levels, errors and history only. The API has no route that returns messages. |
| Tenant isolation | Each company is its own SampConnect organization, keyed by the SampCrew company id; tests check another company's people never appear. |
| Rate limits, audit | Launch: 30 per minute per person. Console actions (sync, sync all, switch off/on) are audited. |

## API (SampCrew)

| Route | Who | What |
| --- | --- | --- |
| `GET /sam-connect/status` | anyone signed in | on, ready, SampConnect origin, reason, chatReadOnly |
| `POST /sam-connect/launch` `{view: embed\|tab}` | anyone signed in | one-use launch address |
| `GET /sam-connect/company`, `GET /sam-connect/company/people`, `POST /sam-connect/company/sync` | integrations:manage (Super Workspace) | own company only |
| `GET /public/sam-connect/origin` | public | SampConnect's origin for the Web Portal's CSP |
| `GET /platform/sam-connect`, `GET …/events` | Console tenants:read | health, totals, companies, history |
| `GET /platform/sam-connect/companies/:id/people` | Console users:read | accounts of one company |
| `POST …/companies/:id/sync`, `PUT …/companies/:id {disabled}`, `POST …/sync` | Console integrations:manage | sync now, switch off/on, sync all |

Data: `sam_connect_orgs`, `sam_connect_people`, `sam_connect_events` (migration 0670, schema only).

## Tests

- `apps/api/test/sam-connect.spec.ts` (15 tests) against a local stand-in with SampConnect's partner API rules:
  setup and key check, organization and accounts for every level, 105 new logins in calls of 100 then 5 and nothing
  sent again, linking an existing same-company account, launch for every level, Console token refused, account made at
  first open, sign-out on logout, chat read-only with old messages readable, suspension, level change, failure and
  back-off and recovery, a failed person not stopping others, Console overview/history/permissions, switch off/on.
- `communication`, `platform-integrations`, `integration-hub`, `auth`, `support-chat` specs still pass (66 tests).
- SampConnect: `sampcrew-partner.test.ts` (8) plus partner, network and discovery tests.
- **End to end, real apps** (local, 23 December): SampConnect API + web from PR #385, SampCrew API + Web Portal +
  Console from this branch, demo company. All 15 demo logins got accounts on the first pass (Super 1, HR 9, Employee 5);
  an Employee Workspace login opened Sam Connect inside SampCrew already signed in; an HR Workspace login saw chat
  read-only, opened the panel from the banner and the full app in a new tab (opener cut off); a launch code worked once
  and was refused the second time; signing out of SampCrew ended the SampConnect session within a second; the Console
  page showed health, totals, history and people.

## Feature inventory: SampConnect inside SampCrew

The whole SampConnect web app opens inside SampCrew, so every module the person's SampConnect role and plan allow is
there: nothing is rebuilt in SampCrew. Status per module:

| SampConnect module (its docs/) | In SampCrew | Checked |
| --- | --- | --- |
| Messaging, groups, chat spaces, read/unread, forwarding, editing, temporary messages, file sharing | Yes, in the panel and full tab | Opened, conversation list shown; sending not driven by test |
| Calls, meetings, recordings, minutes, call history (LiveKit/Jitsi) | Yes; frame allowed camera, microphone, screen sharing | Not run (needs LiveKit/Jitsi servers) |
| Incoming calls | Panel opens and the icon rings when SampConnect signals a call | Signal written and type-checked; not run with a real call |
| Unread badge | Count from SampConnect's own origin | Wired; demo had no unread messages |
| Calendar, My Calendy | Yes, as SampConnect's own calendar | Not synced with SampCrew leave/holidays (see Not done) |
| Contacts, directory, presence, profiles, team status | Yes | Not individually checked |
| Network (cross-company networking), discovery, posts, broadcasts | Yes; personal accounts link by sign-in only | Link-existing flow tested in SampConnect |
| Knowledge Hub, notes, vault, documents, search, translation, AI | Yes, as SampConnect allows by plan | Not individually checked |
| Games, celebrations, greetings, streaks, appearance, themes | Yes | Not individually checked |
| Notifications | SampConnect's own inside the app | Not merged into SampCrew's bell |
| Admin (organization settings, members) | Super Workspace is organization admin | Not individually checked |
| Phone app / desktop app | People can sign in with their own SampConnect password after setting one | Not part of this change |

## Not done (honestly)

- **Calendar sync between SampCrew and SampConnect** (leave, holidays, interviews into SampConnect's calendar). The
  SampForce calendar contract in SampConnect is SampForce-specific; SampCrew needs its own event feed. Not started.
- **Moving old SampCrew Chat history into SampConnect.** SampConnect has no import API for messages, and copying
  private conversations needs a decision on consent. History is kept read-only in SampCrew instead; nothing was
  deleted, so no backup was needed.
- **SampCrew phone app**: still shows SampCrew Chat (the API makes it read-only for companies that moved). A Sam
  Connect button that opens the launch address is the next step.
- **SampCrew notifications bell** does not show SampConnect notifications (only the unread badge on the icon).
- **External organization policies** live in SampConnect Network; SampCrew adds no extra rules.
- Per-module functional tests of SampConnect through SampCrew (above) and a real call through the panel.

## Setting it up (production)

1. Merge and deploy SampConnect PR #385.
2. SampConnect Console > Partner links > SampCrew link: **Make the SampCrew key** (pk_sampcrew_…, shown once) and add
   the SampCrew Web Portal address (for example https://crew.yourcompany.com) under SampCrew addresses.
3. Merge and deploy this SampCrew change (migration 0670 runs on start).
4. SampCrew Console > Platform services > Sam Connect: SampConnect's https address and the key, Test connection,
   switch on, Save. Console > Sam Connect then shows every company being set up within a minute or two.

No environment variable is added: everything is in the database (Console), as with every other key.
