# Help & Support knowledge centre (23 December 2026)

Kunal's master prompt for Help & Support, plus three extras: a walkthrough the first time someone opens a module, a
help button beside modules, and Known Issues & Maintenance notices published from the Console. It builds on the help
centre of PR #74 (help_categories, help_articles, help_activity, help_queries), the "i" icons, the public
/help-and-support page and Help requests (/helpdesk). Nothing there is duplicated.

Support conversations go through SampConnect only (PR #200 here, SampConnect PR #385 plus this thread's SampConnect
branch). SampCrew stores the question and its status; the conversation itself lives in SampConnect.

Migration 0690 (0680 is Email Studio, PR #201).

## What works end to end

Checked by `apps/api/test/help-knowledge-centre.spec.ts` (19 tests, with a fake SampConnect server), the older
`help-centre.spec.ts` (18), `sam-connect.spec.ts`, and the browser flow `pnpm e2e:help-knowledge` (in CI after
`e2e:help-centre`).

**Console articles.** Create, edit, delete (password), draft, publish, unpublish, schedule (publishes itself), archive,
duplicate, preview as readers see it, version history with restore (restored as a draft, a new version), internal
articles, targeting by level and by company, featured, pinned, priority, important notes, FAQs inside an article,
troubleshooting fields, keywords, related articles, video link, pictures uploaded into the text, change note, and
"notify readers" (in-app, following each person's notification settings). The editor has a toolbar (headings, bold,
lists, notes, links, tables, pictures, video) and a preview; the text format is the help centre's own simple marks,
not a word processor.

**Categories.** The 30 categories asked for, built in (some as subcategories: Work mode under Attendance, Evaluation
under Performance, Training under Learning), plus custom ones from the Console.

**Library honesty.** Built-in articles describe only what exists. Where a feature is partial, the article says so
(exit checklist, PIP status). Old built-in articles that no longer apply are archived by the sync unless the Console
changed them.

**Super Workspace company content.** Off by default. The Console switches it on per company (write with approval, or
publish directly) and chooses the levels. The Super Workspace writes at Help & Support > Company help content; its
articles are marked "Your company" and only that company sees them. It can never change or delete SampCrew's own
articles (API refuses, tested). Approval and "send back with a note" are in Console > Help content > Company content.

**Workspace help centres.** "How Can We Help You Today?" landing page with the eight cards, System status, Featured,
Quick start, Popular questions, Recently updated, Recently viewed, Browse by category with counts, Most read,
Interactive tutorials and "Need More Help?". Search with suggestions as you type, recent searches, filters (type,
category, module, level, with video) and a clear no-results message. Troubleshooting Centre: each record shows
symptoms, causes, steps and when to contact support, with Verified / Workaround / Not fixed yet kept apart. "Was this
helpful?" with "What was missing?" on No. Everything is filtered on the server by level, plan feature, permission,
company targeting and internal flag: search, suggestions, category pages and direct links all use the same check
(tested: a targeted or internal article never appears for others, by search or by its address).

**Module help.** A Help button beside every page title in the Web Portal opens the articles and FAQs written for that
page (same server filter), "Show me around this page" and Submit a Question with the page filled in.

**Walkthroughs.** Ten built in (Help & Support, Leave, Attendance, Requests, Learning, Payslips, Employees, Approvals,
Announcements, Profile). Shown once per person per version, after the first-login tour, and replayable from module
help or Help & Support > Interactive tutorials. The Console edits, switches off or adds them; changing the steps shows
them again.

**Known issues & maintenance.** Console > Help content > Known issues & maintenance: kind, status, severity, modules,
levels, companies, start/end, banner, notify, updates. Shown on System status, as a banner on every page while
current (closable until it changes), and on the public page when "Everyone" is chosen.

**Questions & Feedback in SampConnect.** Submit a Question (type, category, subject, description, page, attachments,
contact details). Statuses: Submitted, Under Review, In Progress, Waiting for Information, Resolved, Closed. When the
company's SampConnect is ready, SampCrew makes one SampConnect conversation per question with the asker and the people
who answer (HR Workspace, Super Workspace, or the guest "SampCrew Support" account for Console questions), posts the
description and every non-internal reply into it, and from then on replies happen there ("Open in SampConnect").
Internal notes stay in SampCrew and are never sent. If SampConnect is down or not set up, the question is saved and
queued; a worker retries (1 minute up to 1 hour, then marked failed after 5 tries) and posts each message once (same
message id never posted twice: tested with SampConnect switched off and on again). Companies stay apart; the Console
opens a conversation only through its own audited "SampCrew Support" account.

**Console tools.** Questions: the SampCrew Support queue and every company (read only, audited), assign, reply,
request information, internal notes, resolve, reopen, convert to a draft FAQ, guide or troubleshooting article with
names, emails and phone numbers removed. Feedback tab with the "No" comments. Analytics from the records only:
content counts, questions by status, category, module, level, company and type, average time to resolve, most viewed,
most "not helpful", searches and searches with no results, with date, company, level, module and status filters and a
CSV export (formula-safe).

**Audit.** Article, notice, walkthrough, company-content, approval, conversion and Console oversight actions are
written to the audit trail.

## What does not work yet

- **Phone app**: only the new status labels and "Submit a Question" wording. The new landing page, Troubleshooting
  Centre, walkthroughs, module help, notices and company content are Web Portal and Console only. On the phone, once a
  question's conversation is in SampConnect, a reply is refused with "continue in SampConnect" and there is no button
  to open it yet.
- **Real SampConnect run**: the queue and conversations are tested against a fake SampConnect server in the API tests
  and against the real SampConnect API in its own partner tests, but not in a two-app browser run in this thread. The CI
  browser flow runs with SampConnect not set up (questions stay in SampCrew).
- **Files**: attachments added when submitting stay in SampCrew (linked from the question). They are not copied into
  the SampConnect conversation; files after that are exchanged in SampConnect.
- **Videos**: links (YouTube, Vimeo or an https file). No video upload.
- **Walkthrough targets**: steps point at the page title, the module help button and the Help & Support search, cards
  and "Need more help". Individual buttons inside modules are not tagged yet, so those steps show as a card in the
  middle.
- **Module help** is on Web Portal pages only, not on Console pages.
- **Pictures in articles** are served by an unguessable address without sign-in (so they also work on the public page).
  A picture in an internal article can be opened by anyone who has its address.
- **Search suggestions** match titles and categories, not full text (full text is in the search results).

## QA list (Kunal's 20 points)

Covered by the API tests: content CRUD and statuses, versions and restore, scheduling, targeting and internal articles
not leaking (search, suggestions, direct address), Super Workspace blocked from global content, company content off /
approval / direct, notices, walkthroughs, feedback with comments, questions queued while SampConnect is down then sent
once with no internal notes, launch permissions, the support guest account, conversion with redaction, analytics and
CSV. Covered in the browser (`e2e:help-knowledge`): landing page, Troubleshooting Centre, "No" feedback, module help,
a walkthrough to the end, a notice banner and status page, company content approval, Console feedback, analytics and
CSV, version history. The older `e2e:help-centre` still covers raising, answering, rating and reopening questions at
every level, and runs in CI.
