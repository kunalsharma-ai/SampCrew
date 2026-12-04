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
