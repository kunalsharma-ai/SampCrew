# Delete anything, with your password (2026-11-28)

Builds on [delete-permissions.md](delete-permissions.md) (PR #81). No migration. Tests:
`apps/api/test/record-deletes.spec.ts` (every kind), `apps/api/test/delete-permissions.spec.ts` (registry) and
`e2e/delete-everything-flow.cjs` (`pnpm e2e:delete-everything`).

## What changed

Many records had no delete at all: leave requests and adjustments, attendance days and punches, payroll runs,
expense claims, job postings, applications, offers, appraisals, chats, notifications, employees and more. They now
share one delete:

```
DELETE /api/v1/records/:kind/:id        GET /api/v1/records/kinds
```

The kinds are listed in `RECORD_DELETE_KINDS` (`packages/contracts/src/delete-permissions.ts`), 56 of them. Each kind
belongs to one of the existing 13 delete areas, so the same switches control it:

- **Super Workspace** deletes any record in every HR Workspace, with its password (if the Console allows the area).
- **HR Workspace** deletes a record only when the Super Workspace switched that area on for the record's own HR
  Workspace (Settings > Workspace Permissions > Delete permissions), and it still types its password each time.
  Records of another HR Workspace's people are not found (404).
- **Employee Workspace** deletes only its own notifications, and only when the Super Workspace gave it the
  "Own saved items" area. Anything else also needs its area to be given to it.
- The person also needs the module's own permission (for example `leave:approve` for a leave request,
  `employees:lifecycle` for an employee).

Workspace Permissions now lists, under each delete switch, the single records it covers.

## What a delete removes

Each kind removes the record and what only exists because of it, in one transaction, then writes `record.deleted`
to the audit trail with what was removed:

- **Employee**: their leave, attendance, documents, payslips of draft runs, tasks, reviews, chats and so on. Their
  manager links on other people are cleared, their sign-in is suspended and unlinked, and their files are removed.
- **Leave request**: its ledger entries (the balance gets the days back), late penalties it caused, its approval,
  and the attendance days are recalculated.
- **Attendance day** (`<employeeId>_<YYYY-MM-DD>`): that day's punches, corrections, overtime and work-mode changes.
- **Payroll run** (draft or computed): its items; expense claims paid in it go back to approved.
- **Requisition, application, candidate**: interviews, feedback, offers and their approvals.
- **Chat**: messages, members and files. **Workflow**: runs and versions. **Asset assignment**: the asset is freed.

## Never deleted, on purpose

- The audit trail (it is hash-chained and append-only).
- Finalised payroll runs and their payslips, and anything paid in them (an employee in a finalised run, an expense
  claim paid in one, an attendance lock of a finalised period). Statutory records must stay.
- Issued invoices and AI interaction logs.
- A record something else still depends on is refused with a message naming it (for example a leave request
  replaced by a later change, or a requisition someone was hired through).

## How it works

- `packages/db/src/mongo/table.ts`: `RECORD_DELETE_FLAG` lets the record delete purge rows of append-only tables
  (ledgers, punches) and skip row guards, except the kept ones (`payroll_frozen`, `ai_interactions_guard`). The
  audit trail can never be purged.
- `apps/api/src/modules/record-deletes/record-deletes.service.ts`: one spec per kind (table, permission, how to find
  the employee or HR Workspace, blockers, what else to remove, files to delete after commit).
- Web: `components/delete-record-button.tsx`, on about 45 pages. Mobile: `src/ui/delete-record.tsx` on Approvals,
  and a delete icon on each notification. Both go through the password prompt.

## Merge order

Merge after #94, #95 and #96. Their new records (requests, career enquiry applications, custom fields) get their
kinds in a short follow-up on this branch once they are on main.
