# My Learning redesign (simple LMS)

Builds on the Learning & Development LMS (PR #66). Migration `0360_learning_studio`.

## Learner (Employee Workspace)
- **My Learning dashboard**: a greeting, an overall progress ring, an "Up next" card, KPI tiles and tabs for My learning, Assigned, In progress, Completed, Pending assessments, Upcoming, Certificates, History and Library.
- **Course cards**: a subject, a cover, the content types, the creator and their level, duration, a stage badge, progress, due date, pass/fail and a certificate download.
- **Stages** (`learningStage` in contracts): Not started, In progress, Learning completed, Assessment pending, Submitted, Passed, Failed, Completed and Overdue. My Tasks and My Goals use the same stages.
- **Player**: a sidebar of steps and a course header with objectives.
  - Uploaded and direct videos are tracked by the HTML player: resume, chapters, and seek-back on skipping ahead.
  - YouTube and Vimeo are tracked through their player postMessage APIs. No external script is loaded and the CSP is unchanged.
  - Any other link says plainly that it can't be tracked, and the learner confirms it themselves.
- **Assessment lock**: the assessment stays locked until the learning before it is done. This is a per-course switch, on by default for new courses.
- **Attempt screen**:
  - One question at a time, with a navigator and "mark to check".
  - Answers autosave every 12 s, and there is also a Save button.
  - A timer, a review step and a confirmation before submitting.
  - A result with total, correct, incorrect, unanswered, % and pass/fail.
- **Certificates**:
  - A PDF in the company's own design: name, logo, colours, signatory, signature, three layouts, and a QR code.
  - A public verification page at `/certificates/<code>`.
  - A Certificates tab for learners.

## Admin (Super Workspace and HR Workspaces with the right Learning permissions)
- **Course builder**:
  - An "add anything" box that takes a URL or a file and detects its type: YouTube, Vimeo, video, PDF, Word, Excel, PowerPoint, image, audio, ZIP or link.
  - Chapters, which can be pasted as timestamps.
  - Objectives, source, priority and the assessment lock.
- **Questions**:
  - Paste text, or upload Word, PDF, Excel or CSV. A template .xlsx is provided.
  - The original wording, order and marks are kept.
  - A preview step before the questions are added.
  - Optional AI drafting (AI feature `learning_assist`). The author reviews the questions first.
- **Assessment settings**: pass %, attempts, timer, shuffle, negative marking, and results either shown at once or released by HR.
- **Reviews**: written answers can get optional AI mark suggestions, but the reviewer gives the marks. Results waiting for release can be selected and released.
- **Certificates list**: download, verify, and (Super Workspace only) withdraw or restore. Every change is audited.
- **Reports**: new stage, result and creator filters. The Excel export adds the stage and creator columns.
- **Learning settings** (Super Workspace):
  - Defaults for new courses, allowed file types and size, reminders and creator notices.
  - Switches for the AI helpers.
  - Certificate design with a PDF preview.

## Tests
- API: `test/learning-studio.spec.ts`, which covers settings, import, AI with a fake provider, the lock and the tasks/goals sync, negative marking, held results, certificates with verify/revoke, and the report filters. `learning-lms.spec.ts` was updated.
- e2e: `pnpm e2e:learning` now also covers the certificate design preview, the lock, the attempt screen with review and confirm, the certificate PDF and public verification, withdrawing a certificate, and the stage filter.

## Full programme (migration `0361_learning_programme`)
Closes the gaps against the full Learning & Development spec.
- **Items**: each video or document can carry a subject, key notes, learning instructions, comments and a reference. Learners see them beside the item.
- **Modules**: training instructions and an expiry date. An expired module can't be assigned and stops auto-enrolling.
- **Links**: a YouTube link must point at one video and a Vimeo link must have a video number before the module saves.
- **Pass mark in marks**: e.g. 40 of 50. When set it decides pass or fail, so odd totals are exact.
- **Assigning**: to reporting managers' teams, or to people found by name, code, department, designation, reporting manager and workspace. Each assignment can set a start date, mandatory or optional, priority, reminders on or off with days before, the attempts allowed and instructions for the learners.
- **Marking**: a remark per question. The learner sees the marks, the feedback and the remarks once the result is out. Learners can't change marks: marks are only set by the server or a reviewer.
- **Learner**: a Failed / reattempt tab. Passing the course in the player shows a celebration with marks, score and the certificate.
- **Certificates**: the subject and the marks obtained out of the total. The text can use `{marks}` and `{subject}`.
- **Reports and dashboard**: a reporting manager filter. The Excel export keeps every filter on screen. The dashboard adds Assessment pending, Passed, Failed and Certificates tiles.
- **Tests**: the API test "runs the full programme" in `learning-studio.spec.ts`. `pnpm e2e:learning` step 7 covers the people filter assign, the reattempt tab and the celebration.
