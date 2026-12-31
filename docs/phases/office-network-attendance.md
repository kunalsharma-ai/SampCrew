# Office network check for attendance

Kunal, 29 December 2026: "yes" to deciding Work From Office / Work From Home from the company's network address as well
as from latitude and longitude. This builds on smart attendance ([work-mode-attendance.md](work-mode-attendance.md)).

## What it was before

- Office or home came **only from latitude and longitude**: inside an office's area is office, outside is home, and no
  reading or a vague one is "Pending verification" until HR checks it. Kiosk and device punches are office.
- Every web and phone punch already stored the address it came from (`attendance_events.remote_ip`), and the setup
  wizard saved office IPs (`work_mode_settings.office_ips`, issue #86). They were used only for the "Remark" column of
  the monthly Excel report (any other network was remarked Work From Home), never for the classification, the register
  or the badges. IPv6 ranges were not supported.

## How it works now

- **Where the addresses are kept**
  - Company-wide: Rules page (`/attendance/work-mode/settings`), card "Office networks" (`work_mode_settings.office_ips`).
  - Per office: Office locations page, office editor, "Office network addresses" (`locations.network_ips`). A punch from
    an office's own network names that office.
  - Both pages show the address you are connecting from, with a one-click "Add this address".
  - Anyone with `attendance:configure` (Super Workspace, and HR Workspace when it has that permission) can edit them.
    Every change is audited (`work_mode.settings_updated`, `work_mode.office_updated`).
- **Accepted entries** (`packages/contracts/src/office-network.ts`): IPv4 and IPv6 addresses and CIDR ranges of either
  (`203.0.113.0/24`, `2001:db8:42::/48`), at most 50 per list. Ranges wider than /16 (IPv4) or /32 (IPv6) are refused,
  because they would take in a whole internet provider. IPv4-mapped IPv6 (`::ffff:203.0.113.5`) is read as IPv4.
- **How the network combines with the location** (`combineWithNetwork` in `work-mode.ts`):
  - A verified location always wins. It is more exact, and a VPN can carry an office address home.
  - A location that is missing, refused, timed out or too vague becomes **office** when the address is an office
    network. Its verification is `network` ("Verified by office network").
  - Another network **never makes a punch home on its own**: phones on mobile data, guest Wi-Fi and home routers all
    use other addresses. The one exception is a company whose location tracking is "Off" (registration choice): then
    the network is the only sign, as that choice promises, and a punch with no location from another network is home.
  - A mock location stays unverified for HR, whatever the network.
  - An office's own network follows the "Other offices" rule: when only assigned offices count, another office's
    network counts as away.
- **Only live punches use it.** A phone punch queued offline, or sent more than 2 minutes after it was made, is sent
  from wherever the phone is later, so its address is ignored.
- **Update my location** with no location (permission refused, no fix) is now sent anyway: from an office network it
  settles the day as office, on the web and on the phone. From another network it is refused with the old message.
- **Monthly report Remark**: another network marks Work From Home only for companies with location tracking "Off".
  Otherwise the Remark follows the day's classification, which already includes the network.

## The sign used, on screen

`punchSignal` gives one of: Location, Location + office network, Office network, Kiosk or device, Not verified.

- Office and home register: a badge under each check-in and check-out.
- Day detail: a "Sign used" column for each punch and location update, plus "on an office network" / "not an office
  network" next to the check.
- Employee attendance (web): a badge under the status line, "office network" on today's punch chips, and a message
  when a check-in was confirmed by the network.
- Phone app: "Last reading decided by: ..." on the where-today-counts card, and the sign on each timeline punch.

## Proxies and addresses

- Caddy (`infra/stack/Caddyfile`) sets `X-Forwarded-For` and trusts only private ranges as proxies. The API trusts one
  hop (`trust proxy 1`), so `req.ip` is the address Caddy saw.
- Web Portal punches go browser > Caddy > web > API. The web server sends the right-most `X-Forwarded-For` entry (the
  one Caddy added) to the API (`apps/web/lib/api.ts` `clientIp`), so client-written entries are never used.
- If SampCrew runs inside the office network itself (on-premises), people reach it from private addresses: then list
  the private range (for example `192.168.1.0/24`).

## Data

- Migration `0710_office_network`: `locations.network_ips = []` and `work_mode_settings.office_ips = []` where missing.
- New fields on `attendance_events` and `attendance_locations`: `network_match` (`office` / `other`, null when nothing
  was compared) and `network_place_name`. Verification enum gains `network`. Old punches are untouched.
- API: `officeIps` on PUT `/attendance/work-mode/settings` (now IPv6 and range checks), `networks` on PUT/POST
  `/attendance/work-mode/offices`, `yourIp` on GET `/attendance/work-mode/settings` and `/places`, `checkInSignal` /
  `checkOutSignal` on register rows, `signal` on punches (today, day detail, punch results).

## Tests

- `packages/contracts/src/office-network.spec.ts` (13): parsing, ranges, IPv6, limits, combination rules, signals.
- `apps/api/test/office-network.spec.ts` (7): saving lists, office network check-in, IPv6 company list, another network
  stays pending, location beats network, Update my location without a location, register signals, tracking "Off".
- `e2e/work-mode-flow.cjs`: the Super Workspace adds its own address on the Rules page; a browser with the location
  refused presses Update my location and is confirmed by the office network.
