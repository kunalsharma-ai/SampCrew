# Issue #216: office attendance shown "Not verified" (31 December 2026)

## Root cause

The employee's browser sent **Lat 28.635955, Long 77.142426, accurate to about 15314 m**. A reading that vague is not
a position: it is the area of the internet provider, which a browser falls back to on a desktop on a cable connection,
or a laptop with Wi-Fi off or without Wi-Fi positioning. The server could not place it inside or outside the office, so
every punch stayed "Location too vague" and the day waited for HR ("Not verified 3h 27m"). This was correct behaviour
given the reading, but four things made it worse:

1. **The browser accepted cached and early readings.** `locateOnce` used `maximumAge: 30000` (and 120000 for the
   fallback) and stopped after 2.5 seconds with whatever it had, so a first internet-area reading was sent before Wi-Fi
   or GPS could sharpen it. The phone app could use a reading up to 5 minutes old.
2. **Two geofence rules.** Check-in and check-out used the strict rule; Update my location used the issue #183 rule (a
   reading centred inside the office counts, however vague). The same reading could be office on an update and not
   verified on a check-in.
3. **An internet-area guess could be called away.** A 15 km circle wholly outside every office (for example the guess
   lands in another city) was "verified away", i.e. Work From Home.
4. **"Use where I am now" on the Office locations page** accepted any reading, so an office could be pinned at an
   internet-area guess, after which real positions at the office never matched it.

The office radius was **not** widened.

## What changed

- `NETWORK_GUESS_ACCURACY_M = 5000` (contracts/work-mode.ts): a reading vaguer than 5 km decides nothing, office or
  away. It stays "Location too vague", and the office network check (PR #213) or HR settles the day.
- `resolveReading`: one rule for check-in, check-out and Update my location (issue #183 rule, minus internet guesses).
- Web `locateOnce`: `maximumAge: 0` everywhere; an internet-area guess does not end the wait early (full 8 s, 15 s on
  Update my location). Phone: GPS 6 s, then a fresh Wi-Fi / network reading 4 s; old readings only under a minute.
- Messages: the person is told the reading was only their internet connection's area, that it is not counted as office
  or home, and what to do (Wi-Fi on, phone app, Update my location, ask HR to add the office network). The location
  strip shows "only a rough internet-area guess". No "nearest office is N km away" sentence for a guess.
- HR day detail: accuracy (and distance for location updates) shown on every row, even where coordinates are hidden;
  HR corrects the day with the existing Verify / Correct button.
- Office pin from the browser refused when the reading is rougher than 500 m.

HR and Employee workspaces already read the same stored classification (`attendance_days.work_mode`); the API test
checks they match.

## Tests

- `packages/contracts/src/issue-216-location.spec.ts` (8 tests)
- `apps/web/lib/locate.spec.ts` (5 tests, fake geolocation)
- `apps/api/test/issue-216-location.spec.ts` (5 tests, MongoDB); `attendance-calendar.spec.ts` adjusted (its check-in
  relied on the old two-rule difference).

## Working end to end / not yet

- Working: rough readings never become Work From Home; one rule; fresh readings; office network settles laptops on
  the office LAN (needs PR #213's office network list filled in); HR sees accuracy and corrects.
- Not verifiable from here: real laptop (Wi-Fi/LAN) and phone (GPS) hardware tests from the issue's checklist. A
  desktop on a cable with no Wi-Fi will still get only an internet-area guess; for those, add the office network.
