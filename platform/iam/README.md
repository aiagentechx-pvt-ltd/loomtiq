# IAM

Identity service for loomtiq. Better Auth issues standard OIDC tokens. Products do not use a Better Auth client.

```bash
cp .env.example .env
pnpm db:up
pnpm serve:iam
```

`pnpm db:up` starts PostgreSQL only. The first time, or after an older volume, recreate it so the `iam` role exists. This deletes the local databases; to keep data from an older volume, see [First run](../../README.md#first-run) first:

```bash
docker compose down -v
pnpm db:up
```

The local database password `iam` matches `.env.example`. It is a development default, not a production secret. `init-iam.sh` reads it from `IAM_DB_PASSWORD` (local default `iam` in `compose.yaml`), stops if it is empty, and runs only on a fresh data volume.

IAM keeps its own database and Drizzle migrator. It is not an `infra/migration.json` module, so `pnpm db:migrate` does not apply these tables to the `loomtiq` database or the `master_data` schema.

Docker Compose can also build the app: `docker compose up -d --wait iam`. Inside Compose, the database host is `postgres` and `IAM_BASE_URL` stays `http://localhost:3100` so a browser on the host uses the published issuer.

Issuer: `${IAM_BASE_URL}/api/auth`. Discovery: `{issuer}/.well-known/openid-configuration`.

The web client id (`IAM_WEB_CLIENT_ID`) and the product name on the sign-in page (`IAM_DISPLAY_NAME`) are required settings. Local defaults in `.env.example` are `loomtiq-web` and `loomtiq`. Optional `IAM_SIGN_IN_BRAND` is JSON for the brand panel (tag line, headline, steps, chips); unset shows the product name only. Industry, country and ERP words belong in that setting, never in this package. The client is public (PKCE S256, no secret). Scopes: `openid offline_access`. There is no `email` scope: Better Auth's email is a placeholder and never leaves IAM. Send `resource` = `IAM_API_AUDIENCE` on authorize and token so the access token is a JWT. `tenant_id` is the organisation id. Tokens do not carry application permissions.

Optional `IAM_NATIVE_CLIENT_ID` registers a second public client for a native app: custom-scheme redirect, PKCE S256, no secret, and refresh tokens rotate (see [Refresh token reuse](#refresh-token-reuse)). Leave it unset and no native client is registered. Clearing the id, or changing it, disables the native client that was registered before, so that client can no longer start an authorization. When it is set, `IAM_NATIVE_REDIRECT_URIS` is required: a comma-separated list of custom-scheme URIs such as `com.loomtiq.field:/oauth/callback` or `loomtiq://field/oauth/callback`. `http`, `https`, `javascript` and `data` are refused, and the error names the value. Send `resource` = `IAM_API_AUDIENCE` on authorize and token, the same as the web client. The id must differ from `IAM_WEB_CLIENT_ID`.

Development only: `IAM_SEED_LOGIN_ID` (an employee code), `IAM_SEED_PASSWORD`, `IAM_SEED_ORG_SLUG`, and optional `IAM_SEED_ORG_NAME` and `IAM_SEED_HOSTS` (default `localhost,127.0.0.1`) create one customer, its host names, and one login. The seeded password is a normal one, not a temporary password. Changing it does not update a user that already exists. There is no provisioning API.

Database pool settings. All three are optional whole numbers; a bad value stops IAM at start and the error names the setting and the value. Only the IAM service and `provision-first-owner` read them; the API's in-process IAM pool uses the defaults.

| Setting                        | Default | Range          | Meaning                                                                                                                       |
| ------------------------------ | ------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `IAM_DB_POOL_MAX`              | 10      | 1 to 100       | Most connections the pool opens.                                                                                              |
| `IAM_DB_CONNECTION_TIMEOUT_MS` | 10000   | 100 to 120000  | How long a request waits for a free connection, and for opening a new one (connect and sign-in to Postgres), before it fails. |
| `IAM_DB_IDLE_TIMEOUT_MS`       | 10000   | 100 to 3600000 | How long an idle connection stays open.                                                                                       |

## First install

On a new production database, create the first customer and login once, then let that person become the Access owner at first sign-in:

1. Set `IAM_FIRST_OWNER_LOGIN_ID`, `IAM_FIRST_OWNER_PASSWORD`, `IAM_FIRST_OWNER_ORG_SLUG`, and optional `IAM_FIRST_OWNER_ORG_NAME` / `IAM_FIRST_OWNER_HOSTS`, then run `node platform/iam/dist/provision-first-owner.js` (after `pnpm exec nx run iam:build`). The password is temporary (`mustChange`, 72 hours). The command prints the organisation slug and login id only; a second run refuses if that organisation already has any login.
2. On the API, set `ACCESS_BOOTSTRAP_OWNER=true` for the first sign-in only (see the API README).
3. Sign in as that login, set a new password, then remove `ACCESS_BOOTSTRAP_OWNER` and the first-owner settings.

A development IAM database made before sign-in by employee code has users with no `iam.login` row. Token issuance fails for them with a message that names the user. There is no backfill: drop the IAM database (or its `iam` schema) and start IAM again, so the seed re-creates the login.

## Sign-in by employee code

The login ID is the employee code. It is unique within a customer (an IAM organisation), ignoring case, and not across customers: the same code on two customers is two users.

- **Host per customer.** `iam.organization_host` stores each customer's host names. IAM reads the request `Host` header (port ignored) to find the customer before it shows the sign-in page or checks a password. An unknown host gets `404 not_found` on `/sign-in` and the same generic failure as a wrong password on the sign-in call. The proxy in front of IAM must pass the original `Host`. DNS and certificates are deployment work. Cookies stay host-only.
- **Better Auth.** The `employee-code-login` plugin adds `POST /api/auth/sign-in/employee-code` and `POST /api/auth/sign-in/change-password`. They finish with Better Auth's `setSessionCookie`, so its hashing, sessions and OIDC provider run unchanged. `/sign-in/email` is disabled, because it would skip the host scoping and the forced change. `iam.user.email` holds a placeholder `<uuid>@login.invalid`, which Better Auth needs. It is never a login and never in a token. Access tokens carry `login_id` instead.
- **Temporary password.** `createLogin` and `issueTemporaryPassword` (the reset) return a random password once. IAM stores only its hash, the expiry (`PASSWORD_POLICY.temporaryPasswordTtlMs`, 24 hours) and the must-change flag. It works for one sign-in: the sign-in marks it used and returns a short-lived change ticket, with no session. The user then sets a new password at `/sign-in/change-password`, which refuses the temporary password and anything the `checkNewPassword` function refuses. Only then does the session start and the OIDC flow finish. Both calls require an identity check (who, how, when); the access module records it and audits the issue. A reset also ends the user's sessions and tokens.

Sign-out calls the end-session endpoint with `id_token_hint`. That ends the browser session and deletes the tokens issued from it, so the next refresh is refused; the person's other sessions go on (see [Sessions and refresh tokens](#sessions-and-refresh-tokens)). `revokeUser` is an internal function, not an HTTP route. It deletes sessions, stored tokens and any pending password-change or floor PIN change ticket. An access token that was already issued stays valid until it expires (15 minutes). `disableLogin` marks the login disabled (`login.disabled_at`) and then calls `revokeUser`; sign-in refuses a disabled login with 403 `ACCESS_NOT_ACTIVE`, but only after the password is verified, so a wrong password stays the generic 401. The password sign-in and the forced change read the login again once their session is stored, and end that session when the login was disabled meanwhile (`endSessionIfDisabled`). `enableLogin` clears the mark. `findLoginUserId` finds a login's user by organisation and login ID, ignoring case.

```bash
pnpm exec nx integration-test iam
```

CI runs this target when the project is affected (`nx affected -t integration-test`). On CI the test uses the Postgres service and creates a separate `iam` database. Set `IAM_TEST_DATABASE_NAME` to use another name, so parallel worktrees on one server do not share a database. Without `IAM_TEST_DATABASE_URL` or `MIGRATION_DATABASE_URL`, it starts a Testcontainers Postgres 16 container.

## Sessions and refresh tokens

The library never checks the session at a refresh, and it keeps `offline_access` refresh tokens on purpose when their session goes. So IAM deletes them itself.

- **A session is ended** (web sign-out, or Better Auth's own sign-out and revoke routes): the `databaseHooks.session.delete.before` hook in `auth.ts` deletes the refresh and access tokens of that session, for the web and the field app. `revokeUser`, `revokeOtherSessions` and `endSessionsOnDevice` delete them themselves. Better Auth's own `/revoke-other-sessions`, which the product does not call, skips sessions that have already expired. At web sign-out and expiry `core/access` also ends the token itself through `endSignIns`, so it does not depend on the browser reaching the end-session endpoint.
- **A refresh in flight.** The library stores the new token in a statement of its own, which takes a key-share lock on the session row. `endSessions` (`revoke-user.ts`) locks the session rows `FOR UPDATE` before it reads their tokens, and deletes both in one transaction. A token stored earlier is found and deleted; a later one waits and is then refused by the foreign key. The app gets a 500 with no tokens, and `invalid_grant` on its next try. Lock order: the sessions by id, then their tokens. Both revokes lock the person's `login` row before that, so two of them run one after the other. An expired session is not cleared away while one of its refresh tokens has not expired, so `revokeUser` and `revokeOtherSessions` have a session to lock for it too. A sign-in whose expired session was cleared before this rule came (#976) has none, and keeps the small gap until its refresh token ends. `endSignIns` ends no session, so a refresh of a named token in flight can leave its new token.
- **A session only expires** (after 7 days, Better Auth's default): the refresh token stays. It has its own lifetime, 30 days from the last refresh, so the field app stays signed in; the web app ends its own session after at most 24 hours (`absoluteHours`). The library deletes an expired session through the same hook when it comes across one; `endsItsTokens` in `session-end.ts` tells the two apart. The hook then keeps the row while a refresh token of it has not expired (`hasUnexpiredRefreshToken`). The browser's cookie is cleared all the same, so the library rarely meets the row again. No job removes it: it stays until the person's sessions are ended, or the library meets it after its refresh tokens have expired. A kept row signs nobody in. Token introspection and userinfo answer as for an ended session. A person who signs out after the expiry still ends the tokens. A floor device's session is shorter and is checked at every refresh: see [Floor session limits](#floor-session-limits).
- **The field app signs out** at `/oauth2/revoke`: its refresh token is revoked, and its browser session works until it expires, and its row can stay longer.

An access token that was already issued stays valid until it expires (15 minutes).

`endSignIns` ends every refresh token of the named token's sign-in (its authorization code), so it also ends a new token whose answer was lost.

## Refresh token reuse

A refresh token works once. For the native client only, a rotated token sent again within `NATIVE_REFRESH_REUSE_SECONDS` (60) gets the same tokens again, so an answer lost on the way does not sign the person out (ADR-0023 A2, accepted by the owner on 21 Dec 2026). After that, and for every other client at once, the old token is refused and all of the person's tokens for that client are deleted.

- **Two providers.** The library has one interval for all clients. `createAuth` returns the strict provider (interval 0), which gets every request. Its before hook (`refresh-grace.ts`) hands a token request to a second provider (interval 60) only when it is a refresh, its content type is exactly a form, the body names the native client, there is no `Authorization` header and no client assertion, and the refresh token's own row belongs to the native client. The exact content type matters: the library reads the body twice, and a type that passes as both JSON and a form could name two clients in one request. Both use the same database, secret and settings; the second has no rate limiter, because the first has already counted the request. The second one is made at the first such request; without a native client it is never made.
- **Sign-out.** Before `/oauth2/revoke` revokes a token, the hook clears `rotation_replay_expires_at` and `rotation_replay_response` on every token of that sign-in (same `authorization_code_id`, else same `session_id`). If that fails, the request fails and the token is not revoked. The person's other devices keep their window.
- **Signing out before a retry.** When the app lost a refresh answer and the person signs out before the app tries again, the app sends the old token. The library takes a used token at sign-out as theft and deletes all of the person's tokens for the app, so the person's other field devices are signed out too. That was so before the window as well.
- **What is stored.** The library keeps the answer in `rotation_replay_response`, encrypted with the key from `BETTER_AUTH_SECRET` (`encryptRefreshTokenRotationReplay`). The field app's encrypted answer stays in its row after the window; it can no longer be used.
- **Accepted risk.** Inside 60 seconds of a refresh, a stolen old token returns the current tokens, and this does not end the family.

## Floor devices

`floor-device.ts`, table `iam.floor_device` (migration 0007): one row per floor device, enrolled to a customer and a branch (`branch_id` has no foreign key: the product owns branches). `enrolDevice` returns the credential once, as base64url text of 24 random bytes (192 bits), and stores only its SHA-256 hash. A fast hash is enough because a random secret of at least 128 bits cannot be guessed, and the check runs on every floor request. `listDevices` (active, revoked or all), `readDevice` and `revokeDevice` filter on the organisation. `revokeDevice` sets `revoked_at` in the same statement as the version check, returns `'conflict'` for a stale version, and otherwise returns `{ status, device }`: `'revoked'` when this call did the revoke, `'already-revoked'` (the device unchanged, whatever version was sent) when another call did, so the loser of two concurrent revokes is told it lost. `findDeviceByCredential` hashes the credential and reads by the unique hash, and gives null for an unknown or a revoked one. Nothing is deleted. There is no HTTP route: the calls are in-process.

Device sessions (`device-sessions.ts`, migration 0010). `session.device_id` (uuid, null, indexed) is set only on the server: the Better Auth field has `input: false`, so a request body naming it is refused. `endSessionsOnDevice(db, { organizationId, deviceId, exceptSessionId? })` ends the sessions of a device found in `floor_device` for that organisation, with their refresh and access tokens. Tokens go before the session, because deleting a session only clears the link from its tokens. `revokeDevice` runs the revoke and the ending in one transaction, so a failure leaves the device active and a retry works; a repeat revoke of a revoked device (`already-revoked`) still ends sessions. When Better Auth deletes a device session itself (sign-out, end-session, revoke, expiry), the hook in [Sessions and refresh tokens](#sessions-and-refresh-tokens) deletes its tokens first.

## Floor badges

`badge.ts`, table `iam.badge` (migration 0008): one badge per person. `issueBadge` returns the QR text once, as `lq1.` plus base64url text of 24 random bytes (192 bits), and stores only the SHA-256 of the whole text; the text holds nothing about the person (never the employee code). In one transaction it locks the person's login row, revokes the person's unrevoked badge and inserts the new one with `expires_at` from the policy value `badge.lifetimeDays`, so two issues at once run one after the other and the partial unique index (one row per person where `revoked_at is null`) backs that up. It returns `badgeId`, `userId`, `issuedAt`, `expiresAt` and `qrPayload`, the shape `core/access` expects (`IssuedFloorBadge`). `readBadge` answers the live badge (`badgeId`, `issuedAt`, `expiresAt`) or null. `revokeBadge` is compare-and-revoke by `badgeId`: `'revoked'` only if that badge is still live, `'not-live'` when it was revoked, expired, replaced or is another organisation's. `findBadgeUser` takes the scanned text as `token` and returns `{ userId, badgeId }` for a live badge of that organisation whose login is not disabled, and null otherwise; every miss does one hash and one read by the unique hash. A badge is never deleted. There is no HTTP route: the calls are in-process.

## Floor PINs

`pin.ts`, table `iam.pin_credential` (migration 0009): one row per person, replaced on every issue. `issuePin(db, { organizationId, userId, issuedBy })` draws `pin.length` random digits (read at the `mobile` level of the policy), hashes them with `hashPassword` (the `scrypt$` scheme of passwords) and returns `{ temporaryPin, expiresAt }` once; only the hash is stored. In one transaction it locks the person's login row, replaces any earlier PIN, sets `must_change` and sets `expires_at` from `password.temporaryHours`, so the old PIN stops working at once. A person outside the organisation gets `PinError('person-missing')`. The identity check and the audit belong to the caller (`core/access`), and sessions are not ended here: the caller does that with `revokeUser`. `readPinState(db, { organizationId, userId })` answers `none`, `must-change` or `set`. `verifyPinHash` is `checkCredential` with a PIN, and the throttle is IAM-F01's. `assertPinLength` refuses a PIN that is not exactly `pin.length` digits, for the first-time set (IAM-F03). There is no HTTP route: the calls are in-process.

## Recent people on a device

`floor-recent.ts`, table `iam.floor_recent` (migration 0011): one row per device and person, primary key `(device_id, user_id)`, with `last_signed_in_at`. It stores no role and no credential, and it is not the session table (sessions are deleted at sign-out). `noteRecent(db, { organizationId, deviceId, userId })` upserts the row with the time now and answers `true`; it answers `false` and writes nothing when the device is revoked or of another organisation, or the person has no login in the device's organisation. `listRecent(db, { organizationId, deviceId, limit })` returns `{ userId, displayName, initials }` only (`displayName` is `user.name`; `initials` are the first letters of its first two words), newest first, for people whose login is active; a revoked device or one of another organisation reads nothing. The caller passes `limit` (the policy value `floor.recentCount`). `isRecentOnDevice` is what `checkFloorCredential` asks for a user id: a row on that device with fewer than `window` active other people signed in more recently (`checkFloorCredential` passes twice `floor.recentCount`, so a newer sign-in pushing someone off a tile they are about to tap does not refuse them). The asking person's own login may be disabled, so a disabled person's right PIN still says `access-not-active`; a disabled newer person does not count against the window. It is internal to IAM and not exported. Who calls `noteRecent` (the floor sign-in endpoint, #638) and the HTTP read of the list (IAM-F04) are out of scope here. There is no HTTP route: the calls are in-process.

## Floor credential check

`floor-check.ts`: `checkFloorCredential(iam, { deviceCredential, person, pin, client })` answers who is at an enrolled device. `person` is one of `{ badgeToken }`, `{ employeeCode }` or `{ userId }` (a tile from the recent list). The result is `{ status: 'ok', userId, mustChangePin }`, or `{ status: 'wrong' }`, `{ status: 'access-not-active' }` or `{ status: 'busy' }`. `wrong` is the one answer for an unknown or revoked device, an unknown badge, code or person, a wrong or expired PIN, a way in the customer switched off and a throttled attempt. `access-not-active` is only given after the PIN is right, as the password sign-in does. `busy` means the hash pool was full: nothing was checked and the attempt is dropped.

Order, as in `unlock.ts`: find the device; refuse a way in that is switched off (`floor.codePinAllowed` false for a code, `floor.recentShown` false for a user id); refuse a user id that is not on that device's recent list; find the person; `beginAttempt`; check the PIN (not at all when throttled); settle on every exit. Floor values are read at the `mobile` level, the throttle at the customer level, as for passwords.

Keys. A known person is counted under their login key, so badge, code and tile attempts and password attempts share one counter. An unknown code uses its login key, an unknown badge `badge:` plus the hash of the token, and so each does the same reads and writes as a known one. A user id that is not on the device's recent list never reaches the person step: it is counted under the device, like a switched-off way in. An unknown device is counted with no customer under `device:` plus the hash of its credential; a revoked one is counted under its customer and `device:` plus the device id, as `unknown-device`, so the customer's security log shows it; a switched-off way in is counted under `device:` plus the device id, not against the person.

Categories kept for the audit log: `unknown-device`, `unknown-badge`, `unknown-code`, `wrong-pin`, `temporary-expired` (a right temporary PIN that has run out), `code-pin-not-allowed`, `recent-not-allowed` (a tile the customer switched off, or a user id that is not on that device's recent list, with no PIN check), `access-not-active` and `throttled`.

A badge of a disabled login is not found (`findBadgeUser` hides it), so on the badge path the answer is `wrong` even with the right PIN; `access-not-active` appears for the code and user-id paths. A right PIN is settled as a success that is already delivered (`settleUnlock`): it clears the earlier wrong guesses but writes no login event, because the endpoint (IAM-F02) records the floor login when the session exists.

## Floor sign-in endpoint

`floor-sign-in.ts`, the `floor-sign-in` plugin: `POST /api/auth/sign-in/floor` (ADR-0023 A1.2). It is registered only when `IAM_NATIVE_CLIENT_ID` is set; without a native client the route does not exist and answers 404.

- **Body.** JSON: `deviceCredential`, exactly one of `badgeToken` (the `lq1.` QR text of `issueBadge`), `employeeCode` (typed, or read from a badge that carries the code, ADR-0023 A1.6, so `floor.codePinAllowed` governs it too) or `userId` (a tile of the recent list), `pin`, and `oauth_query`, the signed query of the native client's authorisation request (see the spike below).
- **Answers before the handler.** Two refusals come from Better Auth before the endpoint runs, so they carry no `Cache-Control: no-store`: a body that is not a JSON object gets `400` (validation error), and a changed or expired `oauth_query` gets the provider's `400 {"error":"invalid_signature"}`.
- **Answers of the handler.** Everything the handler judges carries `Cache-Control: no-store`. A missing field, a missing or empty `oauth_query`, two ways at once, the signed query of another client (the web client included), an unknown or revoked device, a wrong PIN and a throttled attempt all get the same `401 INVALID_LOGIN`, and none of these before the device check hashes a PIN.
- **Check.** `checkFloorCredential` (below) does the device, the policy, the throttle and the PIN. `wrong` is the generic 401, `access-not-active` is 403 `ACCESS_NOT_ACTIVE` (after the PIN), `busy` is 503 `SERVER_BUSY`.
- **Temporary PIN.** A right temporary PIN answers `200 { mustChangePin: true, changeTicket }`, with no session, and the person on the device stays signed in. The ticket is a `verification` row keyed `floor-pin-change:` plus the SHA-256 of the ticket, valid `PASSWORD_POLICY.changeTicketTtlMs`; its value is the user id, the device id and the PIN's `issued_at`, so a reissued or changed PIN voids every older ticket. `readPinChangeTicket(db, organizationId, ticket)` answers `{ userId, deviceId, pinIssuedAt }` only for a stored, unexpired ticket of the PIN the person holds now in that organisation. `revokeUser` (so `disableLogin` and a reset) deletes the person's tickets with the password-change ones. The temporary PIN is used up when the ticket is issued: one transaction sets the verified row's `expires_at` to the fixed past instant `USED_UP` (matching its `issued_at` and `expires_at`, so only that row) and inserts the ticket. The password change cannot redeem the ticket; `POST /sign-in/floor/set-pin` does.
- **Session.** One transaction share-locks the person's active login (a login disabled since the PIN check is the generic 401, no session and no code; a disable that comes later waits and then ends the new session), locks the device row and stamps `last_seen_at` (a device revoked since the check is the generic 401), ends every session on the device with their tokens (`endSessionsOnDevice`), and inserts the new session with `device_id` and the end that `absoluteHours` gives. Better Auth's `createSession` writes outside that transaction, so the row is inserted here with the fields it would set. Two sign-ins on one device run one after the other. Then `recordSuccess` (the floor login for the audit log, with the device id), `noteRecent`, and `setSessionCookie`, so the provider answers `200 { redirect: true, url }` with the custom-scheme redirect and its code.
- **Client address.** As for passwords (`clientAddress`). With none (the server always sets the peer), the attempt is counted under `unknown:` plus the device's customer, so one customer's clients never share a bucket with another's.
- **Never.** The device credential is not a client secret and is not read by the token endpoint (A1.3). The PIN, badge, code and credential are never logged or echoed. `Cache-Control: no-store` on every answer of the handler.

| Symptom                 | Cause                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 404 on `/sign-in/floor` | `IAM_NATIVE_CLIENT_ID` is not set.                                                                                                   |
| 400 `invalid_signature` | The signed query was changed, or it expired (its lifetime is the provider's `codeExpiresIn`): start the authorisation request again. |
| 401 with the right PIN  | The device is revoked, the way in is switched off by policy, or the person is throttled (`iam.sign_in_attempt`, category).           |

## Floor session limits

`floor-session-limits.ts` (IAM-E01, #641), a plugin of both providers. It applies only to a session with a `device_id`; web and password sessions are left as they are. The values are `absoluteHours` and `idleMinutes` of the policy, read at the `mobile` level; neither can be set there, so the customer's value applies.

- **Absolute.** `finishSignIn` sets the session's `expires_at` to the sign-in plus `absoluteHours`. Nothing moves it: a refresh does not touch the session, and the cookie rule below stops Better Auth from extending it. A policy change applies from the next sign-in.
- **Idle.** A refresh is refused when the session's last refresh is older than the access token's lifetime (15 minutes) plus `idleMinutes`. IAM sees only refreshes, and the app refreshes only when its access token has under 2 minutes left, so `idleMinutes` alone (default 5) would sign out people who are working. The app's own timer normally signs out sooner (it reads the same policy); this one ends a session whose app was closed, lost or changed. It can end a session only after more than `idleMinutes` plus 2 minutes without any server request. The last refresh is the newest refresh token of the session, so a retry of a lost answer is not taken as idle.
- **The answer.** Past a limit, the hook ends the session with its tokens (`endSessions`) before the provider runs. The provider then does not find the token and answers `400 invalid_grant`, which the field app reads as signed out. An access token that was already issued stays valid until it expires (15 minutes), so work can go on for that long after the absolute limit.
- **The cookie starts nothing.** The floor sign-in must set a session cookie, because the provider's hook finishes the authorisation request from it. After that, the cookie of a floor session is dropped from every request except the sign-out routes (`SIGN_OUT_PATHS`: `/sign-out`, `/oauth2/end-session` and `/oauth2/end-session/confirm`). A rule on `/oauth2/authorize` alone would not hold: any route that sets the session cookie again, such as `/update-user`, finishes an `oauth_query` in its body and would give a code without a PIN; and any read of the session, such as `/get-session`, would move `expires_at` to 7 days ahead.

| Symptom                                               | Cause                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| The app signs out with `invalid_grant` during a shift | The session is older than `absoluteHours`, or nothing was refreshed for 15 minutes plus `idleMinutes`.             |
| `/get-session` answers `null` with a floor cookie     | By design: a floor session's cookie only signs out.                                                                |
| A changed `absoluteHours` has no effect yet           | The end is set at sign-in; it applies from the person's next sign-in. `idleMinutes` applies from the next refresh. |

## Floor device read

`floor-set-pin.ts`: `POST /api/auth/sign-in/floor/set-pin` (IAM-F03), the third endpoint of the `floor-sign-in` plugin. A person who signed in with a temporary PIN sends the ticket, the device credential, the new PIN and the native client's `oauth_query`, and gets a session and the custom-scheme redirect, as the floor sign-in does.

- **Answers.** `401 CHANGE_EXPIRED` for everything wrong with the request before the PIN is judged (bad body, unknown or revoked device, bad, expired, reused or other-device ticket, used-up PIN, throttled attempt). `400 PIN_WRONG_LENGTH`, `PIN_SAME_AS_TEMPORARY` or `PIN_TOO_SIMPLE` (one repeated digit or a plain run such as 1234) for a refused new PIN: the ticket stays valid; a wrong length or a weak PIN is not counted by the throttle, and `PIN_SAME_AS_TEMPORARY` (which costs a hash check) is counted as a `same-as-temporary-pin` failure. `403 ACCESS_NOT_ACTIVE` only for a login disabled in the short window after the ticket was read: `disableLogin` deletes the person's floor tickets, so an earlier disable gives `401 CHANGE_EXPIRED`. `429 RATE_LIMITED` past 60 requests a minute from one address, before any database work. `503 SERVER_BUSY` when the hash pool is full. Every answer says `Cache-Control: no-store`.
- **Throttle.** Each request is a sign-in attempt under the person's key (the device's when no ticket names one); a bad ticket counts as a `temporary-expired` failure. An unknown or revoked device is an `unknown-device` refusal.
- **Policy.** The PIN length is `pin.length` at the mobile level. The weak-PIN rule is a default of the code; the policy has none.

| Symptom                                  | Cause                                                                                                                                                                                                           |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 `CHANGE_EXPIRED` with a fresh ticket | The ticket is older than `PASSWORD_POLICY.changeTicketTtlMs`, was used, belongs to another device, or the PIN was reissued; the device may be revoked; or the attempt was throttled. Issue a new temporary PIN. |
| 400 `PIN_TOO_SIMPLE`                     | The PIN is one repeated digit or a plain run up or down.                                                                                                                                                        |
| 403 `ACCESS_NOT_ACTIVE`                  | The login was disabled in the instant between reading the ticket and setting the PIN; a longer-disabled login gets 401 because its tickets are gone.                                                            |

`floor-device-read.ts`: `POST /api/auth/floor/device`, the second endpoint of the `floor-sign-in` plugin, so it exists only when `IAM_NATIVE_CLIENT_ID` is set (404 otherwise). An enrolled device reads it before anyone signs in (ADR-0023 decisions 8 and 9).

- **Body.** JSON `{ deviceCredential }`, in the body so the credential never sits in a URL or an access log. A body that is not a JSON object gets Better Auth's `400`; every other answer carries `Cache-Control: no-store`.
- **Limit first.** The per-address limit (`createRequestLimiter`, 60 a minute per process, keyed by `throttleAddress`) runs before any database work; past it the answer is `429 RATE_LIMITED` with `Retry-After: 60`. With no address (the server always sets the peer) every such read shares one fixed key, so changing the credential cannot dodge the limit; the bucket only limits the rate and records nothing.
- **Generic refusal.** A missing or bad `deviceCredential`, an unknown device and a revoked one all get the same `401 INVALID_DEVICE`. Probes are not written to `iam.sign_in_attempt`: the limit is the only throttle.
- **Answer.** `{ locationLabel, branchId, pinLength, codePinAllowed, idleMinutes, absoluteHours, warnSeconds, recent }`, from the device row and `resolvePolicy(db, organizationId, 'mobile')` (`idleMinutes`, `absoluteHours` and `warnSeconds` are customer-level values the mobile level falls through to). `recent` is `listRecent` with `floor.recentCount`, or `[]` without a read when `floor.recentShown` is off. `toFloorDeviceAnswer` picks every field by name, recent entries included: never spread a row, and never add a role, a code, a credential, a hash or a token.
- **No writes.** The read does not stamp `last_seen_at` and records no attempt.

| Symptom                  | Cause                                                                                               |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| 404 on `/floor/device`   | `IAM_NATIVE_CLIENT_ID` is not set.                                                                  |
| 401 `INVALID_DEVICE`     | The credential is unknown or the device is revoked (`iam.floor_device.revoked_at`): enrol it again. |
| 429 `RATE_LIMITED`       | More than 60 reads a minute from one address; with a proxy, check `IAM_TRUSTED_PROXY_HOPS`.         |
| `recent` is always empty | `floor.recentShown` is off at the mobile level, or nobody with an active login signed in there yet. |

## Floor sign-in spike

**A1 confirmed** (ADR-0023 A1.4). `floor-flow-spike.integration.spec.ts` shows that the installed better-auth OAuth provider lets an app finish an authorisation request without a browser. The spike used the native client `loomtiq-field` and the existing employee-code endpoint in place of the floor endpoint.

- **Start.** A plain `GET` of the authorize URL (PKCE, `redirect: 'manual'`, no cookies, no `Accept: text/html`) answers `200` with JSON `{ "redirect": true, "url": "/sign-in?...&sig=..." }`. There is no `Location` header and no `Set-Cookie`. The `url` holds the request's signed query: the original `state`, `exp` and `sig`. The app keeps that query and does not open the page. With an HTML `Accept` header the same request is a browser redirect, which is why the app must not send one.
- **Finish.** `POST /api/auth/sign-in/employee-code` with the signed query as `oauth_query` in the JSON body and no cookies answers `200` with JSON `{ "redirect": true, "url": "com.loomtiq.field:/oauth/callback?code=...&state=<original state>&iss=..." }`. The code redirect is in the body, so a non-browser caller reads it directly. The answer also sets the session cookie, but the flow did not need one from the start request.
- **Tokens.** The code, with the right verifier at `/api/auth/oauth2/token`, returns access and refresh tokens. A wrong verifier is refused, and a reused code is refused.
- **Tampering.** A changed `state` in `oauth_query` breaks the signature: `400 {"error":"invalid_signature"}`.

Not proven here: the behaviour of React Native `fetch` (Android may follow redirects despite `manual`; the authorize answer is JSON, so there is nothing to follow, but KIT-02 must check it on the emulator). The floor endpoint must send `oauth_query` the same way, and must end in the same session-setting call as the employee-code endpoint.

Device id on attempts (migration 0012). `iam.sign_in_attempt.device_id` (uuid, null) is set from `AttemptSource.deviceId` by `beginAttempt` and `recordSuccess`, and `takeSignInEvents` returns it as `PendingSignInEvent.deviceId` (null for a browser sign-in). No throttle count reads it. `checkFloorCredential` passes it on every attempt for a known device, revoked ones included (`findDeviceByCredentialIncludingRevoked`: one read, no password hashing, same as for an unknown credential).

Troubleshooting, revoked device. Its attempts count under its customer (per device, per address and per customer limits), so a revoked device used on a shared network spends part of that address's budget. The device id reaches the product's security log only after ACC-S01 (#637).
