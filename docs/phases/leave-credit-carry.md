# Leave credit, carry forward, HR leave type approval and unpaid leave (3 December 2026)

Kunal's list of 3 December 2026, items 8, 9, 10, 11 and 17. Migration `0540_leave_credit_carry`.

## Working end to end

- **Item 8, leave credit every month, quarter or year.** Leave types > Create/Edit has "Leave credit" (no automatic
  credit, every month, every quarter, every year) and the days each time. The hourly leave job credits everyone who can
  use the type once per period (ledger keys `MONTH2026-12`, `QTR2026-Q4`, `YEAR2026`). Someone who joins during a
  quarter or year gets the share of the months left, to the nearest half day. Credits start with the period they are
  switched on in (never back-dated). People on probation get nothing of a type the leave rules keep from probation.
  Monthly credits saved before (issue #83) keep working; the migration copies them to the new fields.
- **Item 9, HR leave types wait for the Super Workspace.** A type an HR Workspace creates is "Waiting for Super
  Workspace": nobody can apply for it and no days can be given. The Super Workspace is notified and sees "Leave types
  waiting for your approval" with Approve and Hold (a hold needs a reason, which HR sees). HR changing a held type sends
  it back. Every decision is in the type's history and the audit trail. `POST /leave/types/:id/decision`.
- **Item 10, Quantities read-only.** Each number is shown as information. Edit opens that person's row; Save stores
  only the changed numbers (each in the history, with an optional note); Cancel or Escape closes it.
- **Item 11, carry forward.** Leave management > Leave rules: per type, "Carry forward to next year", the percent of the
  days left, an optional cap ("at most N days") and "Not for people on probation" / "Include people on probation".
  Automatic on 1 January from the year after it is switched on. "Carry forward now" previews and runs it for last year
  (`POST /leave/carry-forward`, `dryRun`). Left = assigned minus approved paid leave of that year; the share is rounded
  down to a half day. Each person and type is carried once a year (key `CF2026`).
- **Item 17, unpaid leave.** Applying for a paid type while on probation (where the type is not given during probation)
  or with no quantity assigned is allowed and counts as unpaid leave: the preview warns, the request is marked unpaid,
  it never comes off a balance, salary and payroll deduct it as leave without pay, the attendance report shows LWP and the
  calendar "(unpaid)". Work from home and optional holidays are never unpaid.

## Not done / limits

- An HR change to an already approved type does not need approval again (only types on hold go back).
- Carry forward does not lapse the rest automatically: the new year's quantity is what was carried plus any credit.
- Leave applied before this change keeps how it was counted.
