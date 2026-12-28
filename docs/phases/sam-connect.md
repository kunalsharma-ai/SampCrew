# SampConnect in place of SampCrew Chat (23 December 2026)

SampConnect (the SampConnect app, repository kunalsharma-ai/Sampledge-Connect) replaces SampCrew Chat. SampCrew does
not copy it: people use the real SampConnect app, signed in from SampCrew, inside a panel or in its own tab.
SampCrew is the source of who people are (name, email, level, whether they still work there). SampConnect owns every
message, call, meeting, file, post and the Network. SampCrew never reads a message.

Companion change in SampConnect: PR #385 (SampCrew partner key, bulk accounts, sign-out, linking existing
organizations and personal accounts, incoming-call signal). See its `docs/sampcrew-partner.md`.

## Version 2 (28 December 2026): Kunal's master prompt v2.0, "follow v2 fully"

This section wins wherever the older sections below differ (workplace mode, SampCrew's own notices and polling, the
per-level feature switches and the Super Workspace notice rules are gone). SampConnect side: SampConnect PR #464.

- **One connection code.** Console > SampConnect: paste the `scc1_…` code from SampConnect Console > Connected apps.
  SampCrew decodes it (API address + `pk_` key), seals the key, checks `GET /v1/partner/me` (product must be
  `sampcrew`) and registers the Web Portal origin with `PUT /v1/partner/me/origins`. Advanced details stay in Platform
  services. Test connection, Paste a new connection code and a global switch sit on the same card. A new code (or the
  switch turned on) retries failed companies at once, except organizations SampConnect closed.
- **Accounts.** Super Workspace = admin, HR and Employee Workspace = member, Console admins = guests marked
  "SampCrew Console" (they can chat with the Super Workspace; `dmWith`). `emailProved` comes from
  `users.email_verified_at` (invitation accepted or single sign-on). Phone in E.164 when known. The plan is sent with
  `PUT orgs/{id}/plan`. A failing company backs off 1, 2, 4 … 60 minutes; a company closed in SampConnect waits for Sync.
- **Launch.** Panel = `view: embed` with `mode: communication` (retried without mode on an older SampConnect); "Open
  full SampConnect" = `view: tab` on the same chat; "Chat" on a person = `withUser`. A launch key SampConnect no longer
  accepts is renewed at once (`issueModuleKey`) and the launch tried again. Errors have codes (SAMPCONNECT_OFF,
  _NOT_GIVEN, _OFF_FOR_YOU, _PERSON_UNAVAILABLE, _NOT_READY, _ACCOUNT_FAILED, _UNREACHABLE).
- **Web Portal.** A pill launcher (round on narrow screens) with bursts only when the unread count goes up; the frame
  signs in 3 s after the page loads when the company is READY; notices arrive from the frame (`sampconnect:notify`) as
  cards while the panel is closed. SampCrew plays no sound, sends no browser notification and puts nothing in its bell.
  Frame messages are accepted only from SampConnect's origin and the frame's own window. The frame-src origin comes from
  `GET /api/v1/public/sampconnect-frame` (SampConnect's `webUrl`, cached 5 minutes, fails closed).
- **Super Workspace** > API & Integrations > SampConnect: account counts and SampConnect off/on per person or team
  (switched off = account deactivated and kept). No connection settings there.
- **Phone app**: "Open SampConnect" opens it in the phone's browser (`view: tab`); no counts or notices of SampCrew's own.
- **SampCrew Support chat removed** (Kunal, 28 December 2026: "chat only done by SampConnect"): the Super Workspace
  page, the Console Support inbox, its API, notifications, search and counts. Console admins now chat with a company
  from Console > SampConnect > Chat. Stored `support_*` conversations are kept in the database (no screen reads them);
  Help & Support queries and HR case replies are not chat and stay.
- Migration 0700 adds the new fields (nothing deleted). Tests: `apps/api/test/sam-connect.spec.ts` (30) and
  `pnpm e2e:sam-connect-v2` against `e2e/sampconnect-stub.cjs`.

**Setting it up (v2):** deploy SampConnect #464 and this change; in SampConnect Console > Connected apps > SampCrew
press Connect and copy the code; paste it in SampCrew Console > SampConnect. That is the whole setup.

## How it works

```
Console > Platform services > SampConnect      address + pk_sampcrew_ key (DB, encrypted, tested)
        │
SampCrew API worker (every 5 s; all companies compared every 10 min)
        │  PUT /v1/partner/orgs/{companyId}            organization, Super Workspace as owner,
        │                                               launch key (sk_sampcrew_) returned once, kept encrypted
        │  PUT /v1/partner/orgs/{companyId}/people      every login, 100 per call, only changed ones
        ▼
SampConnect: organization + one account per login (an existing account with that email in the
             organization is linked, never duplicated; never linked across organizations by email)

Signed-in person clicks the SampConnect button (bottom right of every page)
  Web Portal ──POST /sam-connect/launch──▶ SampCrew API ──POST /v1/integration/launch──▶ SampConnect
  ◀── https://connect…/launch#code=…  (one use, 60 s, in the fragment: never in a server log)
  iframe / new tab exchanges the code for a SampConnect session ("SampCrew (inside the app)")
```

- **Triggers**: tenant.created, membership.*, employee.*, hr_workspace.*, org.designation.changed,
  subscription.changed mark the company; the worker syncs it within seconds. Someone who opens SampConnect before the
  worker reached them gets their account at that moment.
- **Levels**: Super Workspace = SampConnect organization admin (the earliest Super Workspace login is the owner);
  HR Workspace and Employee Workspace = members. Title shows the level and designation. No one is given more than that.
- **Suspended, left, company suspended or switched off**: accounts are deactivated, never deleted. Back again:
  reactivated.
- **Sign-out**: signing out of SampCrew ends the SampConnect sessions SampCrew opened for that person (not their
  phone app or their own sign-ins).
- **Failures**: kept per company (back-off 30 s up to 1 h) and per person (60 s up to 6 h), retried on their own,
  every call written to the history. A changed launch key (renewed in SampConnect) is asked for again automatically.
- **SampCrew's own Communication section is removed** (Kunal, 23 December 2026: "communication should be done via
  SampConnect only"). See the next section.

## Communication section removed (23 December 2026)

Removed everywhere (Web Portal at every level, phone app, API):

- SampCrew Chat (conversations, the corner chat, unread counts, delivered/read, files in chat, search, presence).
- HR emails (compose, drafts, inbox, sent, delivery), the Communication overview and each employee's communication
  record. The phone app's Chat and Email screens and their Home widget, search results and badges.
- Menu: "SampCrew Chat" is gone; **Help requests** (Ask HR cases, the HR queue) has its own menu item.

Kept, because other pages use them: audience groups and the people lookup (Announcements audiences, now under
Announcements > Audience groups), SampCrew Support (the Super Workspace's chat with the Console Admin team, not
company communication), Mail setup and SampCrew's own notifications, and signed downloads of files attached to leave,
requests and help queries. Old addresses (`/communication/*`, `/mail`) lead to the home page with SampConnect open.
The phone app module list has **SampConnect** (bottom bar by default) in place of Chat and Email; old saved phone
configurations drop Chat and Email automatically.

**Old data is kept, untouched**: `chat_conversations`, `chat_members`, `chat_messages`, `comm_emails`,
`comm_email_recipients`, `comm_files`, `comm_groups` (groups still used). Privacy export and erasure still cover them.
Nothing reads them in the app any more. To export: `mongoexport --uri "$MONGODB_URL" --collection chat_messages
--out chat_messages.json` (same for each collection), or `mongodump --uri "$MONGODB_URL" --collection …`. Deleting
them is a separate decision (drop each collection after the export); nothing in SampCrew does it.

## The SampConnect button and notifications

- A floating button at the bottom right of every Web Portal page at every level: a colour orb with a turning ring,
  breathing halo and a light shine, with the name "SampConnect · Chat · Calls · Meet" beside it from tablet width up
  (fixed width, one line, never cut). Motion stops for people who ask for reduced motion. The page keeps room for it
  at the bottom and beside sticky save bars; the open panel sits above it, never over it; on a phone the panel takes
  the screen and the button steps aside. The "still there?" notice hides it for its moment.
- Phone app: the same orb at the bottom right of every screen, above the bottom bar, plus the SampConnect tab.
- **Superseded the same day by workplace mode (below)**: only workplace notices from colleagues show in SampCrew.
  The workplace view is still not loaded until the person opens it; **Minimise** keeps it running (calls go on),
  **Close** shuts it. SampCrew's bell never gets SampConnect notices: they show on the button and above it.
- Checked at 1440×900, 1024×768, 768×1024 and 390×844: nothing fixed or sticky meets the button, scrolled to the
  bottom nothing sits under it, the open panel does not cover it. Like any floating button it passes over content
  while a page scrolls.

## Workplace mode: one account, two views (Kunal, 23 December 2026)

One SampConnect identity and one SampConnect backend (no second account, chat database, call or meeting system), with
two application contexts:

| | SampCrew workplace view (the button) | Full SampConnect ("Open full SampConnect") |
| --- | --- | --- |
| Workplace chats, calls, meetings, files | Yes | Yes |
| Personal chats, friends, Network, connection requests, communities, posts, games, streaks | No: SampConnect's server refuses them for this session | Yes |
| Notices in SampCrew | Workplace only, from colleagues | None in SampCrew; SampConnect's own settings apply there |

- **Server-side context.** The launch code carries the mode; a workplace code makes a SampConnect session marked
  `workplace` on its device row, and SampConnect's guard refuses Network, games, Brain Arena, streaks, rewards, social
  publishing and social profile routes for it (SampConnect PR #385, `network-gate.ts`). The workplace session lives in
  its own sign-in store and device id in the browser, so it never signs the full app out. The phone opens the
  workplace view in its browser; "Open full SampConnect" is a second button.
- **Two-way, one history.** Both views read and write the same SampConnect conversations; reading in one clears unread
  in the other. Personal conversations live in SampConnect Network, a separate tenant the workplace view cannot reach.
- **Which notices reach SampCrew** (`GET /sam-connect/activity`, polled by the button every 10 s while the page is in
  front, every minute behind it; the phone tab every 30 s):
  1. SampConnect answers only with activity from people SampCrew itself linked, still active, not guests:
     unread messages per chat, calls ringing now, meeting invitations, changes and meetings in the next 24 hours.
     It never reads the person's Network, so friends, personal chats, games and posts cannot appear.
  2. SampCrew checks every sender again against its own live records (an active login of this company) and labels them:
     reporting manager (employee record), HR (HR Workspace or the person's HR manager), Super Workspace, colleague.
     Anyone else is dropped. Never by name or email.
  3. The company's rules and the person's choices apply (below). Muted chats in SampConnect stay quiet.
  Nothing of it is stored in SampCrew (no notification rows, no message text); it is shown and forgotten.
- **How it shows**: the button's count (colleagues' unread), a short notice above the button for each new message,
  call or meeting (a call stays with "Answer in SampConnect" while it rings), a soft chime, and a browser notice when
  SampCrew is in the background. First load after sign-in sets the count without a notice per old message.
- **Controls**
  - Console > SampConnect > a company > **Features**: what the company may use (workplace chat, voice calls, video
    calls, meetings, Open full SampConnect).
  - Super Workspace > API & Integrations > **SampConnect**: within that, what the whole company, HR Workspace and
    Employee Workspace may use; and for each notice (direct, group, manager, HR, Super Workspace, voice calls, video
    calls, meetings, desktop, sound, preview): each person decides, always on, or off.
  - Each person: Notification settings > **SampConnect notices** (locks show what the company decided).
  - chat, calls and meetings become SampConnect feature rules for the organization and each person, so SampConnect
    itself enforces them in every app; Open full SampConnect off makes SampConnect refuse a full launch.
- **Account linking**: a SampCrew login's SampConnect account is made or linked inside the company's own SampConnect
  organization (same email there means the same account, never a second one). A personal SampConnect account is joined
  only when the person proves it with its own sign-in, never because an email matches.

## Security

| Rule | How |
| --- | --- |
| No passwords between apps | Accounts are made without one; people sign in only through launch codes (or set their own in SampConnect). |
| No lasting credential in a URL or the browser | Launch code: one use, 60 s, in the URL fragment. Partner and launch keys stay in the SampCrew API, encrypted. |
| Secure embedding | SampConnect allows framing only by origins listed for the SampCrew link (frame-ancestors). SampCrew's CSP frame-src and Permissions-Policy allow only SampConnect's origin; camera/microphone/screen sharing only for it. Messages from the frame are read only from SampConnect's origin and only the unread count and "a call is ringing". |
| No auto-merge on email | Inside one organization an existing account with the same email is linked (same company, same person). Personal SampConnect accounts are linked only after the person signs in to them (Profile > Link existing personal account). |
| Console has no access to conversations | Console > SampConnect shows counts, names, levels, errors and history only. The API has no route that returns messages. |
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
  first open, sign-out on logout, SampCrew Chat routes gone with old records untouched, suspension, level change, failure and
  back-off and recovery, a failed person not stopping others, Console overview/history/permissions, switch off/on.
- `communication` (rewritten: chat, emails, dashboard and record gone, old records kept; people, groups, audience
  preview), `mobile-app`, `support-chat`, `feedback-86`, `home-dashboards`, `enterprise` (privacy export/erasure of old
  chat) specs pass; contracts `mobile-app.spec` (SampConnect replaces Chat and Email; old saved choices dropped);
  Web Portal and phone unit tests; typecheck of every app.
- e2e flows updated: `communication-flow` (nothing old reachable; audience groups under Announcements),
  `requests-flow`, `helpdesk-flow`, `support-chat-flow`, `mail-setup-flow`, `mobile-app-flow` (Tasks instead of
  Email for the hide/show test; SampConnect tab), `mobile-layout-audit`. They run in CI.
- **Bottom-right button, real apps** (local, 23 December, after the removal): no SampConnect frame loads before it is
  opened; open/minimise/close at desktop and phone; old `/communication/chat` link opens home with SampConnect.
- SampConnect: `sampcrew-partner.test.ts` (8) plus partner, network and discovery tests.
- **End to end, real apps** (local, 23 December): SampConnect API + web from PR #385, SampCrew API + Web Portal +
  Console from this branch, demo company. All 15 demo logins got accounts on the first pass (Super 1, HR 9, Employee 5);
  an Employee Workspace login opened SampConnect inside SampCrew already signed in; an HR Workspace login saw chat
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
| Notifications | SampConnect's own, only once SampConnect is opened | Deliberately kept out of SampCrew (Kunal) |
| Admin (organization settings, members) | Super Workspace is organization admin | Not individually checked |
| Phone app / desktop app | People can sign in with their own SampConnect password after setting one | Not part of this change |

## Not done (honestly)

- **Calendar sync between SampCrew and SampConnect** (leave, holidays, interviews into SampConnect's calendar). The
  SampForce calendar contract in SampConnect is SampForce-specific; SampCrew needs its own event feed. Not started.
- **Moving old SampCrew Chat history into SampConnect.** SampConnect has no import API for messages, and copying
  private conversations needs a decision on consent. The old records stay in the database (not shown in the app);
  nothing was deleted, so no backup was needed.
- **SampConnect button on the phone** was type-checked and unit-tested, not tried on a real phone in this change.
- **External organization policies** live in SampConnect Network; SampCrew adds no extra rules.
- Per-module functional tests of SampConnect through SampCrew (above) and a real call through the panel.
- **Workplace notices on the phone as push notifications** (when the SampCrew app is closed). The phone shows them in the
  SampConnect tab's count and its "Waiting for you" list while the app is open. Push would need SampConnect to call
  SampCrew on each workplace message (a webhook); not built.
- **Notice speed**: SampCrew asks every 10 seconds while the page is in front, so a call notice can take up to that
  long. Inside the open workplace view SampConnect rings at once as before.
- **Plan-level SampConnect switches**: Console sets them per company, not per subscription plan yet.
- **Mentions and replies are counted as unread messages**, not as separate notices; HR announcements made in SampCrew
  stay in SampCrew's own Announcements and bell.

## Setting it up (production)

1. Merge and deploy SampConnect PR #385.
2. SampConnect Console > Partner links > SampCrew link: **Make the SampCrew key** (pk_sampcrew_…, shown once) and add
   the SampCrew Web Portal address (for example https://crew.yourcompany.com) under SampCrew addresses.
3. Merge and deploy this SampCrew change (migration 0670 runs on start).
4. SampCrew Console > Platform services > SampConnect: SampConnect's https address and the key, Test connection,
   switch on, Save. Console > SampConnect then shows every company being set up within a minute or two.

No environment variable is added: everything is in the database (Console), as with every other key.
