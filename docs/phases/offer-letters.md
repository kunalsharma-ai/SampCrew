# Offer letters and "Add new assets" for HR Workspace (3 December 2026)

Items 13 and 14 of Kunal's 3 December list.

## Offer letters (item 13)

"Need option to edit, draft or download the company offer letter from a given template at the time of adding a new
single employee, where I can update basic information of the employee with date of joining, salary CTC and current date."

- **Add employee, Review step**: an *Offer letter* panel. *Create offer letter* fills a letter from the default template
  with the details of the form: name, first name, address, designation, department, location, employment type, joining
  date, annual CTC (from the salary breakup, or the payroll CTC), probation, reporting manager, today's date as the letter
  date, an acceptance date a week out, and the company (legal entity) name. Every detail can be changed; the wording of
  this one letter can be changed too (*Edit wording*), and the preview shows the letter exactly as it prints.
- **Save draft** keeps the letter with the hire draft, so a hire finished later finds it again. **PDF** and **Word**
  download it (a draft is marked DRAFT). **Make final** locks it (all required details filled); **Reopen as draft**
  unlocks it. When the hire completes, the letter is linked to the new employee.
- **Employees > Offer letters** (`/employees/offer-letters`): every letter with its employee and status, search and
  status filter, the same editor; and **Templates**: add, edit, make default, archive. A template is plain text with
  `{{placeholders}}`; unknown placeholders are refused. Letters keep their own copy of the wording, so changing a
  template never changes a letter already made.
- Who: whoever may add employees (`employees:create`): the Super Workspace, and HR Workspaces while their *Create
  employees* switch is on.
- API: `apps/api/src/modules/offer-letters` (`/offer-letters`, `/offer-letters/templates`, `/offer-letters/:id/file/:format`).
  Every change, finalise, reopen and download is audited (`offer_letter.*`, `offer_template.*`).
- Data: `offer_letter_templates`, `offer_letters` (migration `0560_offer_letters`, schema only). The standard template is
  added the first time someone opens offer letters.

## Add new assets (item 14)

"Need HR side permission to add new asset."

HR Workspace people whose own access covers other areas only (recruiters, payroll, attendance people migrated from the
old roles) could not register assets, and the Super Workspace had no way to allow it. Settings > Workspace Permissions now
has an **Asset Management** category for HR Workspace with **Add new assets** (on by default):

- On: every person of that HR Workspace (or company-wide HR, "central") may register assets and hand them over, also on
  Add employee, and sees the asset inventory, even when their own access covers other areas only. View-only HR people
  (an auditor) are never given it.
- Off: nobody on the HR side adds assets; the Super Workspace always can.
- It reads a value saved before under the old switch `perm.assets:create`, so nothing changes for a company that had
  already switched that off.

## Tests

- `apps/api/test/offer-letters.spec.ts` (10 tests): templates, placeholders, draft, values, wording, PDF and Word,
  final and reopen, linking, access; the switch on and off for a recruiter and HR admin, the Super Workspace, Employee
  Workspace, and the old saved key.
- `e2e/offer-letters-flow.cjs` (`pnpm e2e:offer-letters`, its own CI step).

## On the company letterhead, sent with the welcome email (4 December 2026)

Kunal: the offer letter must look exactly like the company's own (same header, footer and content, only the employee's
details change), be filled in automatically from Add employee, stay editable with a preview, and go to the employee as a
PDF attached to the welcome email that also covers the sign-in, password setup and the documents to share.

- **Letterhead** (Offer letters > Templates > a template > Letterhead): a one-page **letterhead PDF** printed under every
  page, or a **header picture** and **footer picture** (PNG/JPEG; height in mm, full width / left / centre / right), a
  **footer line**, the space kept at the top and bottom, and whether the company name prints at the top.
- **Use my Word letter**: upload the company's `.docx`. Its text comes across with bold, headings and page breaks; the
  picture and text of its header and footer are kept at Word's size and position; a salary table becomes
  `{{salary_table}}`; Word mail-merge fields become «Name». The **blank spaces are found and linked** to the employee's
  details (`detectOfferPlaceholders`, contracts): `[Candidate Name]`, `<<Designation>>`, `«DOJ»`, `{Name}`,
  `{{joining_date}}`, "Date of Joining: ______", "Reporting to ......", "Dear XXXX,". Signature lines and everything
  after the acceptance heading keep their blanks (the employee fills them in). "Find blank spaces" does the same for a
  pasted letter, and "Insert a detail" puts a placeholder at the cursor.
- **Salary breakdown** (`{{salary_table}}`): filled from the Compensation step; printed as a table with monthly and
  annual amounts, gross, CTC and take-home. Without `{{salary_table}}` in the wording it goes on its own page at the
  end (Annexure A). The CTC comes from the breakdown when none is typed.
- **Clauses** (`{{clauses}}`): kept on the template (ticked = in new letters), ticked, changed or added per letter;
  numbered after the letter's last numbered heading; without `{{clauses}}` they go before the sign-off.
- **Preview**: the letter editor shows a live page preview and **Preview PDF** (the real PDF on the letterhead); the
  template shows the same with sample details (marked SAMPLE).
- **Sending**: on Add employee's Review step, with *Send an invitation*, **Attach offer letter** sends one welcome email
  with the PDF attached; a letter missing a required detail stops the hire with the reason. From Offer letters,
  **Send to employee** (work, personal or both; with a new temporary password, or the sign-in name only for someone who
  already signs in; an optional note from HR). Sending makes a draft final. Each send is kept on the letter with its
  delivery status. The email (contracts `welcomeEmailHtml`) gains an "offer letter attached" card, chips for what the
  email holds, "Read and accept your offer letter" as the first onboarding step and the company logo (Email
  signatures settings) in the header. Offer-only emails use template `employee.offer_letter`.
- API: `POST /offer-letters/templates/import`, `PATCH /offer-letters/templates/:id/design`,
  `POST|DELETE /offer-letters/templates/:id/design/:part` (letterhead, header, footer),
  `GET /offer-letters/templates/:id/preview`, `POST /offer-letters/:id/send`, `GET /offer-letters/:id/file/pdf?inline=1`;
  `POST /employees` takes `invitation.offerLetterId`.
- Data (migration `0600_offer_letter_send`): `offer_letter_templates.clauses`, `.design`; `offer_letters.salary`,
  `.clauses`, `.sends`; `employee_invitations.offer_letter_id`. The standard template still holding the 0560 wording gets
  the new standard wording and clauses; a template the company changed is left as it is.
- Tests: `apps/api/test/offer-letter-send.spec.ts`, `packages/contracts/src/offer-letter-detect.spec.ts`, and
  `e2e/offer-letters-flow.cjs` (clauses, send, footer line, Word import).
