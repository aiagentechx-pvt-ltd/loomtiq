# access

The host passes the product key its plans and seats are kept under as `productKey` in the `AccessModule.register` options. This module names no product. Users, roles, grants, and scope assignments stay here, not in IAM. Domain code does not import Nest. Import this module only through `index.ts`.

Session context and row-level security come from `@loomtiq/tenancy`. Do not copy the wrapper or the policy helper. `pendingOrgScopeResolver` remains only when a caller does not pass a resolver. The api passes `orgScopeResolver` from `@loomtiq/org`. Role grants, scope assignments, an explicit branch switch, and user or role administration go through `executeWrite` from `@loomtiq/write`. Do not insert those tables from application code. Identity changes go through `IdentityDirectory`; do not import `@loomtiq/iam` here.

Integration tests use `@loomtiq/testing`. Do not add a private test database or a local signing key.

Keys here are `access.users.{view,save,edit}`, `access.roles.{view,save,edit}` and `access.plan.view`. `save` creates, and `edit` changes, deactivates and reactivates. `access.plan.view` reads the plan and usage (`GET /v1/access/plan`); no key writes a plan, and none may be added. `access.policy.{view,edit}` read and change the sign-in and session policy (see below). The plan read takes today's business date from the `businessToday` port, which the api host builds from org; access does not import org. The last-administrator check (`assertManagerRemains`) needs one active user who holds both `access.users.save` and `access.users.edit`; never loosen it to one key. The role screen is a matrix over the catalogue (`ui/role-screen.tsx`). A role save is audited with the grant rows and a `permission_keys` field that holds the rights before and after. Migration `0002_permission_actions` rewrote the old `manage` and `move` grants; do not edit it.

## Workforce exit

Two things end an exited employee's access. Neither weakens the other.

- **Every request.** `establish` (session.ts) refuses a user whose employee code names an inactive Workforce employee, with the same `AUTH-010` as an administrator's deactivation, so it does not say who blocked. It reads `employeeAccessState` from `@loomtiq/workforce` (one lookup on the unique `lower(code)` index). A tenant with no employee rows at all is allowed: development users and users made before Workforce existed have nothing to check. A tenant that has employees refuses a code that is not one of them. Access may import `@loomtiq/workforce`'s `index.ts`; workforce must never import access.
- **The consumer.** `blockExitedUser` (admin.ts) is what the api host's exit consumer calls with a system caller holding the internal key `access.user-exit.edit`. It deactivates the user matched by employee code, deletes browser sessions, writes the "Employee exit restriction" audit row (employee code, Workforce status, blocking time), then disables the IAM login through `IdentityDirectory.disableLogin`, which also revokes its sessions. It does not apply the last-administrator rule: the person who left cannot sign in whatever it says, and refusing would leave their IAM login live. When the exit leaves no active corporate user holding both `access.users.save` and `access.users.edit`, it calls `report` so operations can restore one. A user already inactive still gets the audit row and the IAM disable, so a retry finishes a failed one. An employee with no ERP user returns `no-user`, after disabling any IAM login with that employee code (`findLoginUserId`). Re-enabling is never automatic: an administrator reactivates on the Users screen. `reactivateUser` is refused (`WRITE-001`, field `employee`) unless Workforce shows the employee as active (or the tenant has no employee master), and it calls `enableLogin`.
- **Onboarding.** Once a tenant has any employee, every ERP user must be an employee: a sign-in code Workforce does not know is refused. Create the administrators' employee records in Workforce before, or together with, the first other employees, or the administrators lock themselves out.

`onUserDeactivated(tx, userId)` (`UserDeactivatedHook`, default `noUserDeactivatedHook`) runs inside the deactivation transaction on both paths, so what it writes commits or rolls back with the deactivation. Seat release plugs in here, passed through `AccessModuleOptions.onUserDeactivated` and `AppModuleOptions.onUserDeactivated`.

Regional scope. A scope assignment has level `branch`, `company`, `unit` or `corporate` (BR is branch or company, RO is unit, CO is corporate). A `unit` assignment carries `unit_id`, an `org.unit` that is a division, region zone, region or zone; `unit_id` has no foreign key because `access` migrates before `org` (migration `0004_regional_scope`). It resolves, through the `ScopeResolver` that `@loomtiq/org` supplies, to the active branches under the unit today and their companies. Row-level security still reads branch and company ids only. A user has one role per unit. Precedence when several assignments cover a branch is branch, unit, company, corporate. The user focus can be `unit` (`app_user.active_level`). The admin write checks a unit through the `UnitDirectory` port in `AdminDeps.units`, wired from `@loomtiq/org` in the api, and refuses a unit assignment when the port is absent: do not import `@loomtiq/org` here. Create checks every unit. Edit checks only units the user does not already hold, so a user whose region was made inactive later can still be edited. Reactivate checks every unit the user holds, as create does, so a user never comes back on an inactive region: take the region off first. A unit that resolves to no branch today (a new region) passes `assertAssignmentInScope` with an empty scope: the user signs in and gets a menu, and row-level security gives them no rows. Do not refuse it with AUTH-006, which would lock a new region's users out. `focusOf` in `domain/selection.ts` is the one place that turns a winning assignment into a focus. Never let a level fall through to corporate in a `switch`.

## Access from the employee record, seats and the plan

- **Fulfil** (`application/fulfil.ts`, `POST /v1/access/access-requests/:id/fulfil`). The request, and the employee it is for, are read from `@loomtiq/workforce` (`readAccessRequestView`, `listAccessRequestViews`); the employee's code, name and status are never typed again. `provisionUser` (admin.ts) is the one entry path for a new user, for this route and for `createUser`: reads and a `usage()` capacity check first, then IAM `createLogin` (temporary password, identity check), then one audited write that re-checks, takes the seat, and inserts the user, assignments and password issue. The seat subject is the IAM user id, which is also the `app_user` id, so IAM comes before the seat; the early capacity check keeps a refused plan from creating a login. Any failure in the write discards the new login.
- **The Workforce mark** is `AdminDeps.markAccessRequestFulfilled`, built by the api host with a system caller (`apps/api/src/system/access-request-marker.ts`). It runs after the commit and is retried three times. A failure leaves "user made, request open", never the reverse, and the route still answers 200 so the temporary password reaches the administrator. A later call on the same request finishes the mark. A request already fulfilled, or open with a user already made for that employee, returns the existing user with `issued: null`: a temporary password is shown once and never stored. Use reset-password for a new one.
- **Seats** (`application/seats.ts`). One `named-user` per person. `createUser`, fulfil and reactivation reserve (`takeSeat`); reactivation reserves before `enableLogin`. Release is the api host's `onUserDeactivated` hook (`releaseNamedUserSeat`), so an administrator's deactivation and a Workforce exit release in the deactivation's own transaction. `AdminDeps.businessToday` supplies the date a plan's end is judged on. Users made before seats existed hold no allocation: an operator backfills them, and `reserve` is idempotent per user. A user made just in time at first sign-in (`insertUser`) takes no seat.
- **User data** adds `userClass` (read from the assignments: corporate wins over unit wins over branch or company), `defaultBranchId`, `accessState`, `lastSignInAt`, `employee` and `userKind` (`staff` or `supplier`, from the user row; the badge and PIN panel shows a supplier user a note and no controls, and a missing value means staff). Workforce exit wins in `accessState`. `lastSignInAt` is the user's most recent successful sign-in, recorded at the OIDC callback; it does not bump `version`. `PATCH /v1/access/users/:id/default-branch` takes `branchId`, a client scope key the write pipeline would strip, so it is read before `executeWrite`. The branch must be one the user's assignments reach (`scope-branches.ts`). A user starts in their default branch when it is in scope (`selectActive`).
- **Plan features** (`application/module-plan.ts`). The module-to-feature map lives here: `access`, `master-data` and `workforce` are `core`; any module not named is `food-ops`. `AccessPrincipal.features` is read in `establish` on every request. The menu drops modules outside it, and the guard refuses their routes with 403 `ENT-003` before it checks the role. `access` is never hidden, so a plan problem can be fixed. A new module must be named in the map; `module-plan.spec.ts` fails until it is.
- Org reaches the site ledger only through the `SiteLedger` port the host wires (`sites` on `OrgModuleOptions`).

### Seats cannot be bypassed

Every way a user comes to hold access takes the seat, and the seat is idempotent per user: creating (`createUser`, fulfil), reactivating, an edit of an active user (`updateUser` takes the seat a pre-plan user never had), a replay of a fulfilled request (`ensureSeat`), and the first sign-in of a person with no user row (`readOrCreateUser`). That last path makes the user inactive and refuses the sign-in with AUTH-010 when the plan has no seat, so nobody gets a working login past the limit; an administrator reactivating them takes a seat then. A replay for an inactive user is refused (WRITE-001 on `request`, "Reactivate the user instead") and does not mark the Workforce request. Inside the fulfil write the request state is read again, so a request Workforce cancelled in the meantime is refused and rolled back.

## Security audit log

`GET /v1/audit/security-events` (`application/security-events.ts`, key `audit.security-events.view`, module `audit`, named in `CORE_MODULES`) reads the audit rows that make up the ten activities, as events. It needs a corporate scope as well as the key, like the other administration reads. It writes nothing.

- `domain/security-events.ts` is the vocabulary: `securityEventRules` says which stored rows (module, entity, action, fields, and whose event it is) are which activity, and `pendingWriters` names the task that will write each activity nothing writes yet. A writer of a new event adds its rule here and removes the activity from `pendingWriters`. Rules must not match the same row; `tests/security-events.spec.ts` checks it. Fields the write pipeline adds itself (`write_outcome`) are excluded.
- The filter, the total and the page count events in the database through `listAuditEvents` from `@loomtiq/audit`, not stored rows. A user's profile edit, a default-branch change and a stale save are not events.
- `detail` text is `domain/security-event-text.ts`. `@loomtiq/ui` is a web runtime and the server cannot import it, so the keys live here until the server has a message layer.
- Do not put a branch name in `detail`: access must not import org. Ids stay in `changes`, as the id, until a name can be read without importing org.

### Plan backfill (deploy step)

Users and branches that existed before plans hold no ledger row. Run the api's backfill command before applying any plan with limits, once per environment:

```bash
pnpm nx run loomtiq-api:backfill-plan-allocations -- --tenant <tenant uuid> --yes   # one tenant
pnpm nx run loomtiq-api:backfill-plan-allocations -- --all --yes                    # every IAM organisation
```

It prints the target database and, per tenant, how many active users and branches it will count, and asks (or takes `--yes`, which is required without a terminal). It reserves a `named-user` for every active `app_user` and a `site` for every active branch in one audited write under the system actor `plan backfill` (internal key `access.allocation-backfill.edit`). It is safe to run again: a second run reserves 0. A plan that cannot hold what exists refuses the whole run (ENT-001) and writes nothing.

`GET /v1/master-data/organisation/label` and `/branch-labels` are `@Authenticated` shell reads. They are exempt from the plan check, which the guard makes only on permissioned routes, so the shell still draws when a plan has no `core`.

## Sign-in and session policy

`GET` and `PATCH /v1/access/policy` and `GET /v1/access/applications` (`api/policy.controller.ts`, `application/policy.ts`). The values live in IAM (`iam.policy`, one row of overrides per organisation and application); access reaches them only through `IdentityDirectory.readPolicy` and `savePolicy`, with the organisation taken from the signed-in tenant, never from the body. Both policy keys, like the other administration keys, need a corporate assignment (`guard`). `PATCH` is one `executeWrite`: IAM checks the version and writes as one step (a stale version, or a first save another caller made first, returns `conflict`, so `WRITE-003`), and the audit row lists each changed override before and after, under snake-case names (`idle_minutes`, `password_min_length`). The IAM write commits on its own connection, so a failure after it and before the audit commit would leave a change without its audit row. Only the customer level reads the password, throttle, session and two-step values; the Mobile app level also reads the floor values (`pin.length`, `floor.*`, `badge.lifetimeDays`) and `password.temporaryHours` (the expiry of a temporary PIN); nothing is read at the Web app level yet. `policyFieldApplications` in `@loomtiq/contracts` lists the application levels that read each value: the screen (`ui/policy-groups.ts`) shows a value only where it is read, and IAM refuses to save one elsewhere (`PolicyError` `value-not-read`, shown as `WRITE-001` with the value's name as the field). Removing an override (`null`) is allowed at any level. The applications list is a constant in `@loomtiq/contracts`; `apps/api/src/identity/policy-parity.spec.ts` keeps it, and the ranges, equal to IAM's.

## Sessions

A cookie session is `active`, `locked` or `expired`, judged from the clock and the customer-level policy on every request, never by a timer (`domain/session-state.ts`, `application/session-lifecycle.ts`).

- **State lives on `browser_session`:** `channel`, `keep_signed_in`, `last_activity_at`, `locked_at`, `ended_at`, `ended_reason`. An ended session keeps its row with empty sealed tokens, so its next call can say why (`AUTH-012` replaced, `AUTH-007` otherwise). An ended row is never treated as live: `findSession` callers check `endedAt`. Ended rows are removed when a later sign-in finds them older than the cookie.
- **Only the heartbeat is activity.** `touchSession` ignores a locked or ended session. `GET /auth/session` and `POST /auth/session/unlock` are `@Public()` in the guard and read the cookie themselves, because they must answer on a locked or expired session. Every other route goes through `authenticate`, which refuses a locked session (`AUTH-011`) before it reads anything else or refreshes a token.
- **Every change of state is a conditional update** (`... where locked_at is null returning`) inside the audited write, so parallel requests record a lock, an end or an unlock once.
- **One per channel.** `startSession` locks the user's row, ends the live sessions of the channel as `replaced`, and inserts the new one in one write. Do not add a unique index: `singleSessionPerChannel` can be off.
- **Unlock security.** `IdentityDirectory.checkUnlockPassword` (IAM `checkUnlockPassword`) is a sign-in check: the attempt row is written before the password is checked and settled on every exit, `checkCredential` costs the same on every path, a throttled attempt is not checked, and the bounded hash pool answers busy (503). A right password is recorded as a success that is already delivered (it resets the wrong-guess count, and the drain never writes it as a `login`). The address is `request.ip`; never read `X-Forwarded-For` directly.
- **Policy reads** are reused for 30 seconds per tenant (`SessionPolicyReader`), and the last value read is used when IAM cannot be reached. A policy change takes up to 30 seconds to reach a running session.
- **Audit rows** (`session_logout`, `session_termination`, `session_lock`, `session_unlock`) are written through `executeWrite` in the same transaction as the state change. `session_start` is also written and has no rule: it is the `login` event IAM already records.
- `AccessDeps.now` is the clock. Tests set it; do not use fake timers with the database.

## Working context

- The branch of a request comes from `X-Loomtiq-Branch` (`BRANCH_HEADER`, `@loomtiq/contracts`). `authenticate` reads it and passes it to `establish`, which uses `selectRequested` (domain/selection.ts): the winning assignment for that branch, never the stored focus. A value outside the user's branches, including another tenant's, is `AUTH-006`. The principal is built per request, so two tabs do not share state.
- The last branch used is stored with `saveLastBranch`, which does not bump `version` (two tabs would otherwise make an administrator's edit of the user conflict). The no-header path keeps `selectActive` and `saveActive`: last used, then `default_branch_id`, then the next authorised branch.
- `GET /auth/context` takes company, division, branch and the financial year from the `branchContext` port (`BranchContextReader`) that the api host builds from org and periods (`apps/api/src/branch-context.ts`). Access imports neither. `lastSignInAt` there is `previous_sign_in_at`, which `recordSignIn` fills from the sign-in it replaces (migration `0006_working_context`).
- `POST /auth/active-branch` is deprecated and kept until the web shell sends the header. Remove it, `switchBranch` and its tests then.

## Sign-in notices

`GET`, `POST` and `PATCH /v1/access/notices` (`api/notice.controller.ts`, `application/notices.ts`). Keys: `access.notices.{view,save,edit}`, each needing a corporate assignment (`guard`). Notices live in IAM (`iam.notice`); access reaches them only through `IdentityDirectory.listNotices`, `readNotice`, `createNotice` and `saveNotice`, with the organisation taken from the signed-in tenant, never from the body or the path. A notice is never deleted: ending one sets `validTo` (exclusive). Both writes are one `executeWrite` each, audited under entity `notice` with snake-case fields (`valid_from`, `valid_to`); a stale `version` is `WRITE-003`, and an id that is not a UUID or belongs to another customer is `WRITE-002`. The IAM write commits on its own connection, so a failure between it and the audit commit would leave a change without its audit row (as for policy). The public read before sign-in is IAM's `GET /api/public/sign-in-info`, using `currentNotices` from `@loomtiq/iam`.

## Change password, password rules and sign-in events

- `GET /auth/password-rules` and `POST /auth/change-password` (`application/password.ts`). The change is one `executeWrite` (entity `password_change`, permission `authenticated`): the user's other browser sessions are deleted, then `IdentityDirectory.changePassword` checks the current password, the rules and the history, and ends the other IAM sessions except the one holding the request's refresh token. IAM is last, so a refusal rolls the rest back and writes no audit row. `AccessPrincipal.sessionId` is the browser session of a cookie request; a bearer request has none, and every session ends.
- `login` and `failed-login` come from IAM's outbox. IAM and the product have separate databases, so the api host's `SignInEventDrain` (`apps/api/src/system/sign-in-events.ts`, system actor, internal key `access.sign-in-event.edit`) reads `IdentityDirectory.takeSignInEvents`, writes each with `recordSignInEvent` (entities `sign_in` and `failed_sign_in`, keyed on the IAM event id, so a second delivery writes nothing), then acknowledges. IAM claims each batch (`FOR UPDATE SKIP LOCKED`, one-minute lease), so replicas do not write the same event, and the drain takes only the events of this host's tenants: the IAM organisations that have at least one loomtiq user (`system/product-tenants.ts`, read tenant by tenant under row-level security), because IAM serves other products too and its organisation list is all of them. A tenant with no user yet waits, up to 30 days at IAM. An event that cannot be written is offered again when its claim ends, ten times at most. The audit row's time is the time of the write, up to one poll interval after the attempt. An event from a floor device also carries `device_id` (IAM-D07, ACC-S01); other events are unchanged.
- Push devices: `removeDeadPushTokens(caller, tokens)` (`application/push-device-removal.ts`) deletes the devices that hold tokens the push service refused. It is a system write under the internal key `access.push-device.edit`, audits one `push_device` delete row per device (person and install id, never the token) and writes nothing when no device holds the token. The api host's `deadPushTokenRemover` calls it from the FCM sender's `onDeadToken` hook.
- The client address of a password change is `request.ip`: the socket's address, or the one `TRUSTED_PROXY_HOPS` proxies reported (Express `trust proxy`, set in `main.ts`; default 0). The api never reads `X-Forwarded-For` itself. `TRUSTED_PROXY_HOPS` must be set in production (0 is allowed, on purpose); the api refuses to start without it.

## My profile, default branch and other sessions

`GET /auth/profile`, `PATCH /auth/default-branch` and `POST /auth/sessions/end-others` are signed in with no key (`application/profile.ts`, `AccessService`).

- **Default branch.** The same `default_branch_id` the administrator sets. The id must be one `GET /auth/branches` lists (active and in scope); anything else is `WRITE-001` on `branchId`. Parsed before `executeWrite`, because the pipeline strips `branchId`; audited as an `app_user` update of `default_branch_id`, which is not a security event.
- **Other sessions.** `liveOtherSessions` (domain/session-state.ts) decides which other browser sessions count: active or locked, never one time has already ended. `otherSessionsOf` feeds both the profile count and the end, so `otherSessions` is what `ended` reports. IAM counts and ends the other refresh tokens (`IdentityDirectory.countOtherSessions`, `endOtherSessions`) and leaves out those the product's browser sessions hold, so one sign-in counts once. Ending removes the browser rows, as a password change does (their next call is `AUTH-007`), and audits each as `session_termination` with reason `ended-by-user`. IAM is last in the write; it commits on its own connection, as for policy.

## User preferences

`GET` and `PATCH /auth/preferences` (`application/preferences.ts`, `AccessService`) are signed in with no key. The row is `access.user_preference` (one per user), not a column on `app_user`.

- **Whose row.** Always the session's user id. No user id in the path or body.
- **Read.** No row, or a key that no longer parses, reads as `null` for that key; other keys still load. Unknown stored keys are dropped.
- **Write.** Through `executeWrite`, permission `authenticated`, as `setOwnDefaultBranch`. `shellLayout` is refused (`WRITE-001`). A key in the body replaces the stored one; `null` clears it. The row is locked with `for('update')` after an insert-on-conflict-do-nothing, so two tabs patching different keys do not lose one. Audited as `user_preference` with the snake-case **names** of the changed keys only (`home`, `quick_access`, …), not their values.
- **Idempotency.** Like `default-branch`, this is a set-to-value write with no `commandId`: a replay sets the same values.

## Branch access for a user with no branch

`GET /auth/branch-access` and `POST /auth/branch-access/requests` (`application/branch-access.ts`). Both are signed in with no key: a user with no branch holds no grant. The write follows the session-event precedent: the server writes for the person, on their own row, with an `internal` permission and a corporate assignment that only opens the tenant's access tables. It grants nothing.

- **Last branch.** `app_user.last_branch_id`, `last_branch_code`, `last_branch_name` and `last_branch_at` are set whenever a request moves the user's focus into a branch (`lastBranchOf` in `infra/repository.ts`), and never cleared. `active_branch_id` cannot hold it: its check constraint ties it to the focus, which empties when the branch goes. The code and name are read with the user's own assignment while they can still reach the branch, so the no-branch screen can name it without a system read. A failed read keeps the id and time and leaves the name out (or keeps the name it had for the same branch); it never fails the request, and the user then reads as `withdrawn` with no `lostBranch`. On a first sign-in the default rule's own pick (a request with no header) is not recorded; a branch the tab names is. Users from before these columns have no last branch and read as `never-assigned`.
- **Which request counts** is `decideBranchAccess` in `domain/branch-access.ts`: the newest request when it is waiting (only one may wait, so hiding it would leave the user unable to ask), when it was sent after the user last moved into a branch, or when it is approved and its branch is still in the user's list. Keep that rule there, with its unit tests.
- **One waiting request** is held by the partial unique index `branch_access_request_waiting_uidx`, so two sends at once give one row and one `alreadyWaiting`. Asking again after a decline is a new row; rows are never deleted.
- The support desk's side (list and answer) is not built.

## Supplier users

- A supplier user (`userKind` `supplier`) skips `employeeAccessState`. Instead `establish` and the locked-session path of `unlock` call `SupplierDirectory.supplierOf` and the `portals` plan check (`activeSupplier`, `application/suppliers.ts`), and refuse with `AUTH-010` unless both pass. Never loosen either check, and never loosen the Workforce check for staff.
- The check fails closed: no `suppliers` port means every supplier user is refused. Do not add a fallback that treats a supplier user as staff.
- `readOrCreateUser` never makes a user for a login ID that starts with a supplier's code (`supplierByCode`); only the invitation does.
- Access names no purchasing key: the host passes `supplierPortal.routeKeys`. `toMenu` shows a supplier user only menus holding one of them.

## Supplier users on the guard

Mark a route `@PartyAllowed()` only when a supplier user needs it (the shell's self-service routes), never an administration route. Other modules' `@Authenticated` routes stay refused for suppliers.

## Floor devices

`GET` and `POST /v1/access/devices` and `POST /v1/access/devices/:id/revoke` (`api/device.controller.ts`, `application/devices.ts`, keys `access.devices.{view,save,edit}`, entity `floor_device`). Floor devices live in IAM and are reached only through `FloorDirectory` (`application/identity.ts`), passed as `floor` in `AccessModule.register` and in `AdminDeps`. It is a separate optional port: `IdentityDirectory` gains no method. It also names the badge and PIN methods that later tasks call.

- **No port, no route.** Without `floor` every device route answers `WRITE-002` after the key and corporate checks. Never fall back to a default.
- Enrol and revoke are commands (`executeCommand`), each with a `commandId`. The organisation is the signed-in tenant. A branch must be in the caller's scope (`AUTH-006` otherwise).
- **The credential is shown once.** The receipt and the audit row hold the device without it. A repeat of an enrolment returns the same device with `deviceCredential: null`. A device IAM made that the transaction did not keep is revoked again.
- `branchId` is a client scope key that the write pipeline strips, so inside the pipeline the enrolment carries it as `deviceBranchId` (`domain/devices.ts`).

## Floor badges

`POST /v1/access/badges` and `POST /v1/access/badges/revoke` (`api/badge.controller.ts`, `application/badges.ts`, keys `access.badges.{view,save,edit}`, entity `badge`). Badges live in IAM behind the same optional `FloorDirectory` port as devices; without it both routes answer `WRITE-002`.

- Issue and revoke are commands (`executeCommand`) with a `commandId`. `userId` is a client scope key that the pipeline strips, so inside it the person travels as `personId` (`domain/badges.ts`). The person is read with row-level security on, so another tenant's user is not found.
- **The QR text is shown once.** The receipt and audit rows hold the badge without it. A badge IAM made that the transaction did not keep is revoked again by its `badgeId`, compare-and-revoke, so a later badge is never touched. A failed revoke, and a revoke that leaves the person with no badge because the failed issue had replaced the one they held, go to `report` (never with the QR text).
- An issue needs an active staff person: `requireStaffPerson` (`application/floor-person.ts`, shared with the PIN issue) refuses an inactive person or a supplier user with `fieldError('user', ...)`. A revoke only needs the person to exist, so an inactive person's badge can still be ended.
- Whether a person holds a badge is IAM's state, read with `FloorDirectory.readBadge` (never from the audit history, which is a record, not state). A second issue of a held badge writes the old badge's revoke row before the new issue row; a revoke of no badge is `WRITE-002`.

## Temporary PINs

`POST /v1/access/pins/issue` (`api/pin.controller.ts`, `application/pins.ts`, key `access.pins.save`, corporate assignment only, entity `pin_issue`). The PIN lives in IAM behind the optional `FloorDirectory` port; without it, or for an unknown person or another tenant's, the route answers `WRITE-002`.

- A command (`executeCommand`) with a `commandId`; `userId` travels as `personId` inside the pipeline. The person must be active (`fieldError('user', ...)` otherwise) and not a supplier user: floor PINs are for staff.
- **The PIN is shown once.** The receipt and the audit row hold who, the check method, the time and the expiry, never the PIN. A replay answers `temporaryPin: null`. A PIN made by a call that did not commit (it lost a race on the command id) is answered null and reported.
- **Accepted risk.** IAM commits on its own connection and the port cannot revoke a PIN. If the audit transaction fails after IAM issued it, the person holds a PIN that was never shown and has no audit row; `report` names the person and the reason (never the PIN), and the person must change it at first use. Issue a new PIN.
- The rule `pin-issue` puts the audit row in the `password-change` activity.

## A person's floor state

`GET /v1/access/people/:userId/floor` (`api/floor-state.controller.ts`, `application/floor-state.ts`) answers `{ badge, pin }`: the badge the person holds now (`readBadge`) or null, and the PIN state (`readPinState`: `none`, `must-change` or `set`). It is a read, so there is no `executeCommand` and no audit row.

- The key is `access.badges.save` **or** `access.pins.save`, with a corporate assignment; there is no separate view key. The route is `@Authenticated()` because `@RequirePermission` takes one key; `readPersonFloorState` makes the key check, so never drop it. Skipping the guard's plan check is safe only because `access` is always reachable (`ALWAYS_REACHABLE` in `module-plan.ts`); revisit this route if that changes.
- Fails closed: without `floor` it answers `WRITE-002`, and so for another tenant's person (found with `findUser` under row-level security, before IAM is asked).
- The answer never holds the QR text or the PIN, and is `Cache-Control: no-store`.
