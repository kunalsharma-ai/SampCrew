# Speed, instant punches and the shift & breaks card (1 December 2026)

Kunal: "Check-in, check-out, break in and break out take too long ... sections take a lot of time to load." Also:
"show how many breaks I took and how long, and that I completed my 9/12-hour shift, in a bold way, on every dashboard."

## Measured (local, demo data, Employee Workspace, same machine before and after)

| What | Before | After |
| --- | --- | --- |
| Top bar Check in: new state on screen | about 4 s | under 40 ms (saved in about 0.2 s) |
| Top bar Break / End break / Check out | 0.6 to 1.2 s | about 5 ms (saved in about 0.2 s) |
| Server calls behind one punch | 22 to 41 API calls, up to 1,741 database commands | 2 API calls, about 156 commands |
| Clicking a menu item | page fetched twice (hover prefetch + click), 12 extra API calls each | fetched once |
| Opening Attendance / Leave / Requests | 0.6 to 2.5 s | 0.1 to 0.5 s |
| After signing in | welcome screen held the page for 3 s | 1.4 s (skippable as before) |

## What changed

**Web punches are optimistic** (`apps/web/lib/attendance-live.ts`). One shared reading of today's attendance feeds the
top bar, Home, My Day and Attendance. Pressing a button shows the new state at once; the location is read and the punch
saved in the background through a plain route (`app/attendance-punch/route.ts`), not a server action, so it never waits
behind a page load and never reloads the page. A refused punch puts the screen back and says why.

**The punch is dated at the button press.** The browser sends `waitedMs` (time spent reading the location); the API
takes it off, at most `PUNCH_MAX_WAIT_MS` (20 s), and never before the punch already saved, so a slow GPS reading never
makes anyone late. The phone does the same through the outbox (`add(draft, waitedMs)`). Location reading settles on the
best fix after 2.5 s instead of waiting for the full timeout; the phone uses its last known position when it is fresh.

**Less server work per punch.** Reads repeated inside one punch or "today" (employee, policy, calendar, shift plan,
work-mode settings, offices, level memberships) are remembered for that transaction only (`tx.rememberReads()` /
`tx.memo`). The person's own punch no longer builds a notice to themself. Four indexes were added (migration 0320).

**No more double page loads.** Next.js prefetched every menu link on hover and fetched it again on click; links now
go through `components/app-link.tsx` (no prefetch). Background notes (recently viewed, activity, chat delivered, live
counts, corner chat list) moved from server actions to `app/shell-signal/route.ts`, because server actions run one at a
time with navigations and held up the next click. The person's own notifications no longer refresh the whole page.

**Live updates work again.** The change stream listener threw on start (`tryNext` after `on('change')`), so every
server fell back to polling every 1.5 s. Fixed in `live.service.ts`.

**Timing is visible.** Every API answer carries `Server-Timing: app;dur=..., db;dur=..;desc="N tx M cmd"`. Requests
slower than `SLOW_REQUEST_MS` (default 1000) are logged; `REQUEST_LOG=all` logs every request with its database work.

## Shift & breaks card

`components/attendance/day-tracker.tsx`, shown on Home for Super, HR and Employee Workspace (`MyShiftStrip`), in the
Home check-in card and My Day, and on the phone's Attendance tab (`ShiftAndBreaks`):

- shift progress: "5h 10m worked of 9h 00m", a bar, and when done a green "9-hour shift completed" with a trophy;
- breaks: "3 breaks · 45m in total", "3 breaks, 15m each" (or "10m, 15m, 20m"), one chip per break with its times,
  pulsing while a break is running. The total is the sum of the breaks listed.
- The top bar shows a coffee chip with today's break count.

A break started on the web (note "Break") counts as a break on the phone too (`purpose: 'break'`), and the other way
round.

## Tests

- `apps/api/test/attendance.spec.ts`: punch dated at the press (capped, never before the last punch), web break seen
  as a break, Server-Timing header.
- `apps/mobile/src/lib/outbox.spec.ts`: outbox dates a punch at the press, at most 20 s back.
