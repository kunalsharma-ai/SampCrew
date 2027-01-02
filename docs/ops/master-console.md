# Connection to the Master Samp Console

The Master Samp Console manages all Samp applications from one place. SampCrew answers it under `/api/v1/master/v1`. This
is an addition beside the Super Admin Console, whose pages, routes, accounts and sign-in are unchanged.

- **Off by default.** Until `MASTER_CONSOLE_KEYS` is set, every route answers 404.
- **Read-only.** There is no route that changes anything.
- **Signed.** Every request is signed by the Master Console for one route and one minute, and accepted once. SampCrew
  holds only the public key, which is not secret. Console and workspace sign-ins do not work here, and a signed request
  works nowhere else.

## Switch it on

1. In the Master Console, register an application with the key `sampcrew`, the environment this server runs in
   (`CREW_ENV`; `local` is Development) and the API address `https://<CREW_API_ADDRESS>/api/v1`.
2. Copy the line for `MASTER_CONSOLE_KEYS` from its Connection page into this server's `.env` and restart the API.
3. In the Master Console, test the connection, approve what it may read, and switch it on.

To replace the key, put both keys in the setting, separated by a comma, and remove the old one afterwards. To switch the
connection off from this side, empty the setting and restart the API. If the setting has a mistake, SampCrew starts
normally, the connection stays off, and the API log says why.

## What it can read

Each part is approved separately in the Master Console.

| Part | Same as in the Console | Left out |
| --- | --- | --- |
| Clients | Clients | Contact details, revenue and invoices |
| Users | Users, with email addresses | Employee records |
| Console admins | Console admins | |
| Plans | Plans and prices | |
| Features | Feature management | |
| Help queries | Queries sent to SampCrew Support | The conversation; queries a company handles itself |
| Website enquiries | Website & SEO > Enquiries, with contact details | Internal notes |
| Audit log | Console actions | Events inside a client's workspaces; before and after values |
| Counts | Dashboard | Demo and archived companies; "expired subscriptions" and "pending approval", which SampCrew does not have |

Code: `apps/api/src/modules/master`. Tests: `apps/api/test/master-console.spec.ts`. The one new table,
`master_request_ids`, remembers used requests for about a minute so that none is accepted twice.
