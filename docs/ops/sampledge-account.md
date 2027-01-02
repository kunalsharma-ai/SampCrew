# One Sampledge account for every application

People can sign in to SampCrew with the same account as on the Sampledge website and in the other applications. Signing in
with the SampCrew password stays as it is, at the same address, and so do company single sign-on and the Console's sign-in.

- **Off by default.** Until the Master Console connects SampCrew to the identity server, the sign-in page looks as before.
- **Two ways in.** At SampCrew's own sign-in page with "Continue with Sampledge", or from the Sampledge website, which opens
  `https://<WEB_PUBLIC_URL>/sso/sampledge`. Somebody already signed in there is not asked again.

## Switch it on

1. At the identity server, create a client for SampCrew with the redirect address `https://<WEB_PUBLIC_URL>/sso/sampledge/callback`
   and the back-channel logout address `https://<CREW_API_ADDRESS>/api/v1/auth/sampledge/backchannel-logout`. The Master Console shows both.
2. In the Master Console, open SampCrew's sign-in settings, enter the server address, client ID and client secret, test, and
   switch it on. The secret is stored encrypted and never sent back.
3. `SAMPLEDGE_REGISTER_URL` is where "Create a Sampledge account" leads.

## Who gets in

SampCrew remembers the account by the identity server's own ID for the person, never by email address alone.

| The person | What happens |
|---|---|
| Is connected already | Signed in, with the two-step code if SampCrew asks for one |
| Has a SampCrew account with the same email, confirmed in both places | Connected and signed in, with a notice by email |
| The same, but the email was never confirmed in SampCrew | Enters the SampCrew password once, then both are connected |
| Has an invitation | Accepts it with the Sampledge account, without a new password |
| Has no SampCrew account | Is told so, with the link to register. No account is made |

In Settings > Security, a person can connect or disconnect the account. Nobody is left without a way to sign in. A company that
requires its own single sign-on still decides.

## Suspend and sign out

Suspending a person in the Master Console ends their SampCrew sessions and refuses new ones, with every way of signing in.
Activating them again restores access as it was. Nothing is deleted. Signing out at the identity server ends the sessions that
were started with that account.

## In the code

`apps/api/src/modules/identity/sampledge.service.ts` and `apps/web/lib/sampledge.ts`. Tests: `apps/api/test/sampledge-account.spec.ts`,
with a small identity server in `oidc-server.ts`. New tables: `sampledge_links`, `sampledge_people` (suspended or active),
`sampledge_sessions` and `sampledge_logins` (sign-ins under way, a few minutes).
