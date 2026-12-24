# Open issues, 24 December 2026 (#196, #197, #198, #199)

One branch (`claude/project-thread-i5lz4d`) from main 519c02f. It also carries PR #195 (Console setup page in
production) and PR #202 (Help & Support knowledge centre), and fixes main's red checks after #200 and #201 merged.

## Working end to end

- **Main repaired.** The Console icon map had `lock`, `settings` and `grid` twice (Console type check failed on main),
  and the feature part `helpdesk.communication` was listed twice, so `pnpm db:reset` stopped at the seed with a
  duplicate `platform_feature_states` key. Migrations 0680 (Email Studio) and 0690 (Help knowledge centre) both run.
- **#196 Setup > Locations.** Every location tag has Edit (rename in place, Enter saves, Escape cancels) and ✕ (asks
  for the password like every delete, then archives it; it stays gone after a reload). A location that people still
  work at is refused with "Move them to another location first" (`location_in_use`). API test in
  `organization.spec.ts`, browser flow `pnpm e2e:open-issues`.
- **#197 Weekly off tab.** Cause: for someone with no employee record (the Super Workspace owner of a new company)
  `GET /attendance/weekly-off/mine` answers null with an empty body; the Web Portal read the empty body as `{}` and drew
  "Your weekly off" without data, which crashed in the browser. A GET with an empty body is now `null`, and the page
  only draws the card for a real person. The error page always shows a reference: Next.js's digest for server errors,
  else a `WEB-…` code that is also written to the Web Portal's log with the page and the error.
- **#198 Approved-request email.** The card follows the email: **Sending…** (both buttons off, the card refreshes every
  8 s and shows the mail server's reason in plain words), **Email sent** (the email does not open again), **Failed**
  (Retry on the card next to "Email approved request", with the reason). The dialog's Send email is off while an email
  is sending or sent. The API refuses a second send (`email_in_progress`, `already_emailed`) and a retry while another
  email for the request is sending or sent. The mailer already ends a message as failed after 5 attempts; the card
  then shows Failed.
- **#199 Email templates without HTML.** Email Studio (#201) already had the block editor, 12 designs, logo upload with
  size and position, fonts, preview text, desktop and phone preview, test send, one template per email with a default,
  and the HTML option. Added: the colour of each part (header, background, content box, headings, body text, buttons,
  links, footer, with readable text picked automatically and "Reset to the design's colours"), a disclaimer under the
  footer, an eye button that hides a section without deleting it (hidden sections are left out of the HTML and the
  plain-text copy), and a **Card layout** design. The old Settings > Email templates page (HTML import) now says it is
  the advanced option and links to Email Studio.

## Not done / for Kunal

- #198's root cause on the server ("The secure connection to the mail server failed") is the SMTP connection itself:
  check Super Workspace > Mail setup, press Test, and use port 465 with SSL or 587 with STARTTLS (see the SMTP guide).
  Code cannot fix the server settings.
- #199: the requested "Classic Corporate / Minimal Clean / Modern Gradient Header / Dark Header" are the existing
  Corporate professional, Minimal, Modern gradient and Dark premium designs (names not changed). Rendering in real
  Gmail and Outlook was not tested from here (no mail accounts); the designs are table-based with inline styles.
- The phone app is unchanged.
