# Super Admin Console admins

Who can sign in to the SAMPLEDGE Super Admin Console, how the first Super admin is created, how to add and remove
colleagues, and what to do when nobody can sign in.

## Roles

| Role | Can |
| --- | --- |
| `super_admin` | Everything, including Console admins, Integrations and workspace access switches |
| `support` | See workspaces, request customer-approved support access, System health, Platform audit |
| `billing_ops` | Plans and prices, subscriptions, Billing & revenue |
| `viewer` | Read-only: workspaces, billing, health |

The full list is `PLATFORM_ROLE_CAPABILITIES` in `packages/contracts/src/roles.ts`. Console admins are a separate
realm from workspace users: their own collection (`platform_admins`), signing key (created by the API and kept in the database, `instance_secrets`) and
sessions. Two-step sign-in (an authenticator app code after the password) is optional since 21 December 2026: it is
off for everyone until each admin turns it on for themselves in **Console > Settings > Two-step sign-in** (and off
again with their password).

## 1. The first Super admin

Nothing goes in `.env` for it. A new installation has no console admin, so the API keeps a one-time **setup code** in
the database and prints it in its log on every start:

```sh
docker compose logs api | grep "not set up"      # locally: the API's terminal output
# SampCrew is not set up yet. Open the Super Admin Console and create the first Super admin with this one-time setup code: ABCDE-FGH23-JKLMN
```

1. Open the Console (`https://console.<your domain>`, from a network allowed by `CONSOLE_ALLOWED_IPS`). Instead of
   sign-in it shows **Set up SampCrew**.
2. Enter the setup code, your name, **your own email** and a password (12+ characters, three of lowercase, uppercase,
   numbers, symbols). Upper or lower case and the dashes in the code do not matter. "Remember me" keeps you signed in
   for the day.
3. **Create Super admin and sign in** opens the Console straight away. No authenticator is needed. To add two-step
   sign-in later, open Console > Settings and switch it on (scan the QR code, enter one 6-digit code).

The code is deleted the moment the first Super admin exists, and the setup page is gone for good (it is also refused
by the API: `409 already_set_up`). The code is 15 random characters and the API allows five tries a minute. Creating
the admin is written to the platform audit log as `platform.first_admin_created`.

Unattended installs and tests can still create the first admin from settings: with `CREW_BOOTSTRAP_ADMIN_EMAIL` and
`CREW_BOOTSTRAP_ADMIN_PASSWORD` set, the `migrate` job (`pnpm db:seed` locally) creates that account when there is no
console admin at all (in production it refuses a password shorter than 14 characters or one containing `changeme`,
`example` or `password`). Change that password at the first sign-in and delete both lines afterwards.

## 2. Adding colleagues

Console > **Console admins** > **Add admin**: name, email, role and a temporary password (12+ characters, three of
lowercase, uppercase, numbers, symbols). Send the password through a secure channel, never in the same email as the
console address.

At their first sign-in the new admin must choose their own password before any
console page opens. Add at least **two** Super admins, so one can always help the other.

## 3. Day-to-day changes (Console > Console admins > Manage)

| Situation | Action | Effect |
| --- | --- | --- |
| New responsibilities | Change the role | Signed out at once, so the new role applies immediately |
| Forgot their password | Set temporary password | Lockout cleared, signed out, must choose a new password at next sign-in |
| Lost or replaced phone | Reset two-step verification | Signed out; signs in with email and password, can switch two-step on again in Settings |
| Five wrong attempts (15-minute lock) | Unlock now | Can sign in straight away |
| Leaves SAMPLEDGE | Disable access | Signed out everywhere, cannot sign in; history is kept. Re-enable restores it |

Rules the API enforces: nobody changes their own role or status or resets their own password or two-step
verification from this page, and the last active Super admin cannot be demoted or disabled (two Super admins
demoting each other at the same moment cannot both succeed). Everyone changes their own password from the key button.
Every change is in **Platform audit** (`platform.admin_*`, `platform.password_changed`).

## 4. Recovery command: when nobody can sign in

For when the only Super admin lost their phone, forgot their password, is locked out or has left. It works directly on
the database, so it needs shell access to the server. Every change signs the admin out everywhere and goes to the
platform audit trail as "recovery command (user@host)".

Docker deployment (from `infra/deploy`, the `migrate` service already has the admin database connection):

```sh
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh list
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh reset-mfa      --email you@sampledge.com
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh reset-password --email you@sampledge.com
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh unlock         --email you@sampledge.com
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh create  --email new@sampledge.com --name "New Person"
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh set-role --email someone@sampledge.com --role support
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh disable  --email leaver@sampledge.com
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh enable   --email someone@sampledge.com
```

Developer machine or any host with the source: `set -a; . ./.env; set +a`, then `pnpm db:admin <command> ...` with
the same arguments.

- `create` makes a Super admin unless `--role` says otherwise. `create` and `reset-password` print a random
  temporary password once; to choose it yourself, pass `-e CREW_ADMIN_PASSWORD=...` to `docker compose run`
  (or set `CREW_ADMIN_PASSWORD` locally). Either way the admin must replace it at the next sign-in.
- `disable` and `set-role` refuse to remove the last active Super admin: `create` or promote another first.
- Exit code 0 on success, 2 for a usage problem (unknown email, bad role, weak password), 1 for a database error.

### One admin only (`only`)

To make one address the only console admin who can sign in (for example a shared `hr@` address used as the
username), run it once without `--yes` to see what would change, then again with `--yes`:

```sh
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh only --email hr@example.com --name "HR Admin"
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh only --email hr@example.com --name "HR Admin" --yes
```

- The address becomes an active Super admin (created if it does not exist) with a random temporary password, printed
  once. At the first sign-in it must choose its own password before any console page opens (two-step sign-in, if it
  was on, is kept).
- Every other active console admin is disabled and signed out (`platform.admin_disabled` in Platform audit). Their
  history is kept; `enable --email <address>` brings one back.
- Running it again later issues a fresh temporary password and disables anyone added since.

### Completely fresh start (`fresh-start`)

To wipe every Console login and start again from the setup page (Kunal, 21 December 2026: no Console sign-in through
the old `hr@` address, only his own email), run it once without `--yes` to see what would be removed, then with `--yes`:

```sh
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh fresh-start          # preview, changes nothing
docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh fresh-start --yes    # do it
docker compose logs api | grep "not set up"                                             # the new setup code
```

- Removed for good: every console admin (any role, active or disabled), all console sessions (everyone is signed out
  at once), console password-reset links, unread marks and the old setup code.
- Kept: every company and workspace with their people and data, Console settings and Integrations keys, plans, and
  the whole audit trail (the wipe itself is recorded as `platform.admins_fresh_start`).
- Then open the Console: it shows **Set up SampCrew**. The API makes a new setup code and prints it in its log the
  first time the page is opened (no restart needed). Create your own Super admin there (section 1).
- `fresh-start --email you@example.com --name "Your Name" --yes` does the same and creates that address at once as the
  only Super admin with a temporary password (printed once, replaced at the first sign-in), skipping the setup page.
- If you lose access again: `create --email ... --name ...` or `reset-password --email ...` above.

## 5. Checks

- `GET /api/v1/platform/admins` (Super admins) lists everyone with role, status, two-step state, lockout and whether
  they still have a temporary password.
- Tests: `apps/api/test/console-admins.spec.ts` (API rules and the recovery command),
  `apps/api/test/console-fresh-start.spec.ts` (fresh start, setup page, optional two-step at every level), the "Console admins" part of
  `e2e/console-smoke.cjs` (browser).
