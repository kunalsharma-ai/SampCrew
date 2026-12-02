# Rich announcements (1 December 2026)

Kunal asked for announcements that read like a full, attractive post instead of a small card: a subject, a body that
keeps the look of a pasted template (for example a Diwali notice with several parts), pictures, attachments shown
nicely, and the option to send it as an email too, with full control for Super Workspace and HR Workspace.

## What changed

- **A post, not a card.** Every announcement has a subject, a short summary, and a cover: an uploaded picture, or a
  designed banner in one of nine themes (Plain, Diwali lights, Festive colours, Celebration, Holiday, Christmas and
  winter, Company news, Wellbeing, Safety and alerts). The feed shows posts with their banner, the newest large; the
  full post has a big banner with the subject, who posted it, the message, and attachments as tiles (pictures
  preview, other files show a coloured icon with Open and Download).
- **Rich message.** The editor has headings, bold, italic, underline, strikethrough, alignment, text colours,
  highlights, lists, quotes, divider lines, links, pictures (upload, paste or drag in) and undo. Pasting from Word,
  Outlook, Google Docs or a web page keeps headings, tables, colours and alignment.
- **Safe.** Pasted HTML is cleaned in the browser and again on the server (`apps/api/src/modules/helpdesk/post-html.ts`,
  rules in `packages/contracts/src/announcement-posts.ts`): scripts, event handlers, forms, frames, fonts and layout
  are dropped; pictures must be files uploaded to SampCrew (outside pictures could track readers); colours that would
  vanish in the light or dark theme (near black, near white) are dropped, highlights keep dark text, and the dark
  theme lifts mid-tone text colours.
- **Templates.** 16 ready templates (Diwali, Holi, Christmas, New Year, Eid, Independence Day, Republic Day, office
  holiday, birthdays and anniversaries, welcome, town hall, achievement, policy update, safety, IT maintenance,
  wellness). Super Workspace and HR Workspace (anyone with `announcements:manage`) save their own: from scratch on
  Manage announcements > Templates, or with "Save as template" while writing. Using a template copies it.
- **Email too.** "Also send it as an email" emails everyone in the audience their own copy when it is published (or
  when a scheduled one goes out): a designed email in the theme's colours, the cover and pictures inside the email
  (cid parts, nothing loaded from outside), attachments attached up to 15 MB in all (bigger ones are opened in
  SampCrew), and a button to open (and acknowledge) it. Delivery (on the way, sent, failed, email not set up) shows
  next to each name on the read receipts page; "Email anyone not emailed yet" sends the current version to people who
  have not had it. Urgent posts that are emailed do not also send the plain urgent-notice email.
- **Phone app.** The feed shows the same posts with their banner; the full post draws the message natively (headings,
  lists, quotes, tables, pictures, colours, links) in the light, dark and neon styles. Pictures come from short
  signed links in the API answer (`media`). Needs a new phone build.

## Data (migration 0310)

- `announcements`: `summary`, `cover_file_id`, `theme`, `image_ids` (pictures in the body, worked out on save),
  `send_email`, `emailed_at`, `emailed_version`. After publishing, a change to the summary, cover or pictures is a
  new version like any rewording (the row guard enforces it); the theme changes freely.
- `announcement_templates`: the workspace's own templates.
- `announcement_emails`: one row per person and version emailed, with its `email_messages` id for delivery status.
- Existing announcements get an empty summary, the plain banner, no pictures and no email.

## API

- `GET /announcements/templates`, `POST /announcements/templates`, `PUT /announcements/templates/:id`,
  `DELETE /announcements/templates/:id` (a delete-permission route, area Communication).
- `POST /announcements/:id/email`.
- Announcement input gains `summary`, `coverFileId`, `theme`, `sendEmail`; views gain `summary`, `theme`, `cover`,
  `media`, `sendEmail`, `emailedAt`, `emailedVersion`; the HR detail gains `emailCounts`, `canEmail` and each
  person's `email`.

## Tests

- `apps/api/test/rich-announcements.spec.ts`: cleaning pasted templates, every ready template survives cleaning
  unchanged, cover must be a picture, pictures reachable only by the audience, new versions for cover and summary,
  picture-only posts, email copies with cid pictures and attachments once per version, templates for HR only.
- `apps/mobile/src/lib/post-html.spec.ts`: the phone's reading of the message.
- `e2e/rich-announcements-flow.cjs` (`pnpm e2e:rich-announcements`, in CI after the issue 102 flow): Diwali template,
  cover, picture, Word paste, PDF, email, preview, publish; the employee's feed and post in light, dark and classic;
  delivery per person; save as template.

## Working end to end / not yet

Working: everything above, on the Web Portal and the phone app's browser build, with real data and the mail queue.
Not yet: emails only go out when email is set up for the workspace (Settings > Email setup) or in the Console; until
then each copy shows "Email not set up". The phone app needs a new build to show the new post design.
