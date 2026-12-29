# Unpaid leave (loss of pay): the common leave template

Kunal, 29 December 2026: "add this unpaid leave condition without asking for leave quota, it's common leave template
which only enable from HR manager side or console main user".

## What it does

- One leave type per company, **Unpaid Leave (Loss of Pay)**, code `LOP` (`leave_types.system_key = 'lop'`). It is
  made the first time someone switches it on; until then it does not exist and nobody sees it.
- **No quota.** People it is switched on for apply for it from Leave or Requests on the web and the phone app without
  any quantity being assigned. Their balance card says "No quota needed · loss of pay" instead of "Not Assigned".
- **Every day is unpaid.** The request is saved with `unpaid: true, unpaid_reason: 'lop'`, so it posts no ledger line
  (no balance changes) and the existing unpaid plumbing reads it: salary statement (unpaid leave days), payroll loss of
  pay (`lossOfPay` counts `unpaid: true` and `paid: false` types), attendance report (LWP) and the attendance calendar
  ("(unpaid)"). Open on probation too.
- **Who switches it.** Only the HR manager (an HR Workspace role) or the SAMPLEDGE Console:
  - an HR manager of the whole company (no HR Workspace limit): the whole company or any HR Workspace;
  - an HR manager of one or more HR Workspaces: only those HR Workspaces' people;
  - Console (`access:manage`): the whole company or any HR Workspace, on Workspaces > Features & permissions > Modules;
  - the Super Workspace sees where it is on, read-only (`lop_hr_only` if it tries).
  The people it starts or stops reaching get a notification (`leave.lop_switched`). Applications already made stay.
- **Nothing else changes it.** Edit, visibility, turn off, delete, quantities, adjustments, opening balances, status
  rules (probation, confirmation, carry forward) and credits are refused or skipped for it (`lop_template`,
  `quota_free`). It has no column on the Quantities tab or the balance overview.

## API

- `GET /leave/lop-template`, `PUT /leave/lop-template` `{ enabled, hrWorkspaceId? }` (HR manager; Super reads).
- `GET /platform/tenants/:id/leave/lop-template`, `PUT /platform/tenants/:id/leave/lop-template` (Console). Written to
  the company's audit trail (`leave_type.lop_switched`) and the Console's (`platform.leave_lop_switched`).

## Data

`leave_types`: `system_key`, `lop_enabled_all`, `lop_hr_workspace_ids`, `lop_changed_by_name/level/at`.
`leave_requests.unpaid_reason` gains `lop`. No data migration: the schema validator is synced on deploy and the type is
created when first switched on.

## Tests

`apps/api/test/unpaid-leave-template.spec.ts` (switch rules, apply without quota, approval with no ledger line,
refusals, Console on/off, salary + attendance calendar).
