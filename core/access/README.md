# access

Sign-in, browser sessions, and permission grants for loomtiq. Postgres schema `access`.

Tables: `app_user` (id is the IAM subject), `role`, `role_permission`, `scope_assignment`, `browser_session`, `password_issue`, `branch_access_request`, `user_preference`, `push_device`. They are tenant-owned. Each migration that adds a table appends `rowLevelSecuritySql({ ownership: 'tenant' })` from `@loomtiq/tenancy`. Add a new migration for later changes. Do not regenerate `0000` without putting that policy back.

Queries use `withScopedTransaction`. The client cannot set tenant, company, or branch. Before a grant is loaded, the server passes a corporate assignment so the wrapper can set `app.tenant_id`. Each stored assignment is resolved on its own, outside that read. The api passes `orgScopeResolver` from `@loomtiq/org`, which reads `org.branch.company_id`. `pendingOrgScopeResolver` remains the default only when a caller does not pass a resolver. It returns the branch id for a branch grant and does not expand company or corporate.

The development owner grant (role, permission grants, and corporate assignment) and an explicit branch switch go through `executeWrite` from `@loomtiq/write`, which audits them. Automatic re-derivation of the active branch is not an audit event. Record history stays deny-all because the audit authorizer cannot see the request.

The browser session cookie is a sealed `{ sessionId, tenantId, userId }`. Refresh and id tokens stay encrypted in `browser_session`. A refresh locks that row and rotates only when the locked expiry is still inside the lead. Sign-out is `POST /auth/logout`. Sign-out and expiry read the refresh token from the locked row and end it at IAM after the commit; a failure there is reported and never blocks the sign-out. Vite proxies `/auth` to the api so the cookie is on the web origin.

A settled cookie request from a staff user with one assignment (bootstrap off, no token refresh, no branch change) calls the scope resolver five times (PERF-T05): four scoped transactions (the session with its user, the user with the Workforce check, the assignments, and the role, its permission keys and the plan features together) and one resolve per assignment. Each further assignment adds one resolve; a branch change, the bootstrap top-up and a supplier user each add their own read. The users are counted, in a sixth, only when `bootstrapOwner` is on and the user has no assignment. `tests/integration/session-path-count.integration.spec.ts` pins the count; if it rises, a read was added in its own transaction.

`NODE_ENV=development` grants the first user in a tenant the corporate role `owner` and the catalogue as it was at that moment. Later users are not granted it. Production does not.

`grantedKeysOf(tx, userId)` and `bootstrapOwnersOf(tx)` are small host-facing readers (HOST-2): the demo seed builds its write context from the signed-in owner's real grants, and finds that owner after the first development sign-in.

`GET /auth/context` also answers `businessDate`: the active branch's date from the `businessToday` port, `null` when the request has no branch (ACC-FA01). A client shows it and never works it out from an instant. It answers `timeZone` too, the active branch's IANA zone, `null` when the branch has none or the request has no branch: a client shows instants in it, and dates a new document by it (#1042).

Integration tests use `@loomtiq/testing` and `createTestIssuer()`. Tokens are checked with `createLocalJWKSet(issuer.jwks())`.

## Supplier users

A supplier user (`user_kind` `supplier`) signs in like staff, through the same IAM login, but is judged on its supplier and not on Workforce.

- `establish` and the locked-session path of `unlock` call `SupplierDirectory.supplierOf` on every request. They refuse with `AUTH-010` unless the supplier is found and active and the tenant's plan holds the `portals` feature.
- The host passes the port as `suppliers` and the key lists as `supplierPortal` (`routeKeys`, `roleKeys`) in `AccessModule.register`. Both are optional. Without `suppliers` every supplier user is refused; staff are not affected.
- `AccessPrincipal.party` and `MenuResponse.user.party` hold the supplier's id, code and name (null for staff).
- `toMenu` keeps, for a user with a party, only the menus that hold a key in `supplierPortal.routeKeys`.
- A first sign-in whose login ID starts with a supplier's code (`<code>.<name>`, code matched ignoring case) is refused with `AUTH-010` and creates no user: the invitation makes supplier users.
- **The guard** (`api/access.guard.ts`) refuses a supplier user on a permissioned route whose key is not in `supplierPortal.routeKeys` (none passed means none allowed) and on an `@Authenticated` route without `@PartyAllowed()` (`api/party-allowed.ts`). It then limits the user: 120 requests, 20 writes (not GET or HEAD) a minute, and 600 a minute per `request.ip` (`domain/party-request-limits.ts`, `application/party-rate-limit.ts`, fixed windows in memory, at most 10 000 keys, clock `AccessDeps.now`). A limit is a 429 `rate_limited` with `Retry-After`. Staff are never limited.
- Reactivating a supplier user skips the Workforce check; staff reactivation is unchanged.
- `blockExitedUser` skips a supplier user and does not disable its IAM login, because a supplier login may equal an employee code. It answers `no-user`.

### Inviting a supplier user

`POST /v1/access/supplier-users` (`supplierUserPaths.invite`, `api/supplier-users.controller.ts`, `application/supplier-users.ts`). The key is `access.supplier-users.save` ("Invite supplier users"). Unlike the user keys it needs no corporate assignment: a buyer at one branch may invite, for branches in that buyer's scope. Do not add the corporate `guard` to it.

- The body carries a `commandId`. It is one `executeCommand` whose receipt holds `{ commandId, userId, loginId }` and never the password. The receipt is read before the IAM login is made: a repeat of the same body returns the same user with `issued: null` and makes no second login, and the same `commandId` with another body is `idempotency_conflict`. A new password for the person is `reset-password`.
- Every access controller binds its own `WriteErrorFilter`, so the module answers its refusals the same way whichever modules the host loads. The module itself registers only the auth and entitlement filters as `APP_FILTER`.
- Refusals, in order: the supplier is found, active, and the plan holds `portals` (`party_not_active_supplier`); the login ID starts with the supplier's code and a dot, ignoring case (`login_id_needs_supplier_code`); Workforce does not know the login ID as an employee code (`login_id_is_employee_code`); the role is active and holds only `supplierPortal.roleKeys` (`supplier_role_too_wide`, naming the first extra key); every branch is in the buyer's scope (`AUTH-006`); the login ID is free; a named-user seat is free (`ENT-001`). Each coded refusal answers `WRITE-001` status 400 with the contract's code and message and the field and value in `fields`.
- The seat, the user (`user_kind` `supplier`, `party_id`), one branch assignment per branch, the first password issue and the audit rows are one transaction with the receipt. A failure after IAM made the login removes it. The `user-created` audit row carries `user_kind` and `party_id`.

## Device push tokens

`POST /v1/access/push-devices` (register) and `POST /v1/access/push-devices/unregister` (`pushDevicePaths`, `api/push-device.controller.ts`, `application/push-device.ts`). Signed in with no key, not `@PartyAllowed()`, so a supplier user is refused. Both take a `commandId`.

- **Whose token.** Always the session's user id. A `userId` in the body is stripped by the write pipeline and never read.
- **Register** is an upsert on `(tenant_id, device_install_id)`: the same install id again replaces the token, app version and platform, and moves the device to the caller if another person held it. A replay with the same `commandId` returns the stored result and writes nothing.
- **Unregister** deletes the caller's row (a token is not a master or a posted document). A device that now belongs to someone else, or has no row, is left alone and answers `removed: false`; the command still audits one `delete` row, with `removed` false.
- **Audit** lists the person, device install id, platform and app version. The token is a credential and is never audited.
- **`pushTokensForUsers(tx, userIds)`** (`infra/push-device-repository.ts`, exported from `index.ts`) reads the tokens of several people in one query, for the host that sends the notification.

## Branch names

`GET /auth/branches` reads names through the `branchNameList` option of `AccessModule.register` (`BranchNameListReader`, exported from `index.ts`): one call per distinct winning assignment, so a company-level assignment reaching five branches is one read. A branch reached by a branch-level and a company-level assignment is read under the branch-level one. Without the option nothing is listed. The `branchNames` option is read only for the branch label.

| Symptom                                                         | Cause                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| `GET /auth/branches` fails with "gave no answer for branch ..." | The list reader left a requested id out of its answer |

## Glossary

| Term             | Meaning                                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| preferences      | The signed-in user's My Home arrangement, Quick access, pinned modules and start page (`GET`/`PATCH /auth/preferences`). One `user_preference` row per user; `shellLayout` is refused until ADR-0015 |
| push device      | One install of the field app that a person signed in on: `push_device`, keyed by `device_install_id`, holding the person's push token                                                                |
| supplier user    | A user whose `user_kind` is `supplier`: a person at a supplier who acts only for that supplier, named by `party_id` (ADR-0031 D1)                                                                    |
| user kind        | `app_user.user_kind`, `staff` (the default) or `supplier`. A supplier row must carry a `party_id` and a staff row must not (`app_user_party_chk`)                                                    |
| session supplier | The supplier the signed-in user acts for, read by `access.session_party_id()` from `app.tenant_id` and `app.user_id`. Null for staff and for a user id with no row (ADR-0031 D4)                     |

## Troubleshooting

| Symptom                                                           | Likely cause                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400 `party_not_active_supplier` on an invitation                  | The party is unknown, not a supplier, or inactive, or the tenant's plan lacks `portals`, or the host did not pass `suppliers`                                                                                                              |
| 400 `login_id_needs_supplier_code`                                | The login ID is not `<supplier code>.<name>` (for example `SUP-0001.asha`), or the name after the dot is empty                                                                                                                             |
| 400 `login_id_is_employee_code`                                   | Workforce has an employee with this code, active or not. Choose another login                                                                                                                                                              |
| 400 `supplier_role_too_wide`                                      | The role holds a key outside `supplierPortal.roleKeys`; the field names the first one. Without `supplierPortal` a supplier role may hold no key                                                                                            |
| 403 `AUTH-006` on an invitation                                   | A branch is outside the buyer's scope                                                                                                                                                                                                      |
| 400 on `employeeCode` or `loginId` on an invitation               | The login ID is already in IAM or on another user                                                                                                                                                                                          |
| 409 `ENT-001` on an invitation                                    | No named-user seat is left in the plan                                                                                                                                                                                                     |
| My Home layout not saved                                          | `PATCH /auth/preferences` failed (network or WRITE-001), or the API was still answering 404 before this table existed                                                                                                                      |
| Push token not stored after sign-in                               | `POST /v1/access/push-devices` was refused (400 on `token` over 4096 characters, `deviceInstallId` not a UUID or `commandId` not a UUIDv7), or the user is a supplier user (403)                                                           |
| Another person's token replaced mine                              | The same install id was registered by them: one row per install, and the last sign-in on the device owns it                                                                                                                                |
| 403 for a supplier user on a staff route                          | The key is not in `supplierPortal.routeKeys`, or an `@Authenticated` route lacks `@PartyAllowed()`. The guard refuses it with a missing-permission error naming the key. Staff are not affected                                            |
| 429 `rate_limited` for a supplier user                            | More than 120 requests or 20 writes a minute for the user, or 600 a minute from one address (`request.ip`), counted per process. `Retry-After` gives the seconds left. Wait, then retry                                                    |
| Role list shows an old name or user count after a permission save | The save swaps the saved role into the list without reading it again; the list keeps that row's user count, since the save response has none. Create, deactivate and reactivate read the lists again, so reload the page for other changes |
| User list shows an old email after a save                         | The save swaps the saved user into the list without reading it again. A change to the sorted column (name), a search, a filter, a create or a status change reads the list again. Reload the page for other changes                        |

## Floor devices

A corporate administrator lists, enrols and revokes floor devices (`access.devices.view`, `.save`, `.edit`). The devices are kept by IAM; the host passes the port as `floor` in `AccessModule.register`. It is optional. Without it every device route fails closed with `WRITE-002`, whatever the caller holds.

- Enrolment answers the device credential once. A repeat with the same `commandId` returns the stored device with `deviceCredential: null` and makes no second device; the same id with other content is `idempotency_conflict`. Revoke with a stale `version` is `WRITE-003`.
- The audit entity is `floor_device`. The row names the branch and label, never the credential.

| Symptom                                                                | Cause                                                                                                                                                             |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 404 `WRITE-002` on every `/access/devices` route                       | The host did not pass `floor`                                                                                                                                     |
| 403 `AUTH-006` on enrolment                                            | The branch is outside the caller's scope                                                                                                                          |
| An enrolment answered `deviceCredential: null`                         | That `commandId` was used before; the credential is shown once. Revoke the device and enrol again                                                                 |
| The Devices screen says a device "was added earlier" and shows no code | The screen sent the same enrolment again after a lost answer and got `deviceCredential: null`. The code cannot be shown again: revoke the device and add it again |
| A revoke says someone else changed the device                          | `WRITE-003`. The screen takes the device from `conflict.server` into the list. If it is still active, revoke again; if it is revoked, there is nothing left to do |

## Floor badges

A corporate administrator issues and revokes a person's floor badge (`access.badges.save`, `.edit`; `.view` is for the list screen). `POST /v1/access/badges` issues, or replaces, and `POST /v1/access/badges/revoke` revokes; both take a `commandId` and the person's `userId`, who must be an active staff user of the caller's tenant for an issue (an inactive person, or a supplier user, is refused with `WRITE-001` on `user`); a revoke is allowed for an inactive person, so a held badge can always be ended. Without the `floor` port both fail closed with `WRITE-002`.

- The QR text is in the issue answer once. A repeat of the same `commandId` returns the same badge with `qrPayload: null` and makes no second badge. The receipt and the audit row never hold it.
- The audit entity is `badge`, keyed by the person. An issue is an `insert` row (person, issue time, expiry). A second issue, when IAM says the person holds a badge (`readBadge`), first writes an `update` row that revokes the old badge. IAM keeps one badge per person.
- A revoke of a person who holds no badge is `WRITE-002`.

| Symptom                                | Cause                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 404 `WRITE-002` on issue               | The host did not pass `floor`, or the person is not a user of this customer                        |
| 400 `WRITE-001` on issue, field `user` | The person is inactive (reactivate the user first) or a supplier user (floor badges are for staff) |
| 404 `WRITE-002` on revoke              | The person holds no badge: none was issued, or it is already revoked                               |
| An issue answered `qrPayload: null`    | That `commandId` was used before; the QR text is shown once. Issue a new badge                     |

## Temporary PINs

A corporate administrator issues a temporary floor PIN for a person (`access.pins.save`, corporate assignment only). `POST /v1/access/pins/issue` takes a `commandId`, the person's `userId` and an `identityCheck` with the check `method`. The person must be an active staff user of the caller's tenant. Without the `floor` port, or for a person of another tenant or an unknown one, it answers `WRITE-002`.

- The PIN is in the answer once. A repeat of the same `commandId` returns the same record with `temporaryPin: null` and makes no second PIN. The receipt and the audit row never hold it.
- The audit entity is `pin_issue`, keyed by the person: who checked, the check method, the time and the expiry. It is the password-change activity in the security audit log.
- A new issue for the same person replaces the earlier PIN: the last one works.

| Symptom                                | Cause                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 404 `WRITE-002` on issue               | The host did not pass `floor`, or the person is not a user of this customer                                       |
| 400 `WRITE-001` on field `user`        | The person is inactive (reactivate them first) or is a supplier user                                              |
| An issue answered `temporaryPin: null` | That `commandId` was used before, or another call with it committed first; the PIN is shown once. Issue a new PIN |

## A person's floor state

`GET /v1/access/people/:userId/floor` answers `{ badge, pin }` for one person: the badge they hold now (`userId`, `issuedAt`, `expiresAt`) or `null`, and the PIN state, `none`, `must-change` (a temporary PIN waiting for the person to change it) or `set`. A corporate administrator with `access.badges.save` or `access.pins.save` may read it. The answer never holds the QR text or the PIN.

| Symptom         | Cause                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------- |
| 404 `WRITE-002` | The host did not pass `floor`, the id is not a UUID, or the person is not a user of this customer |
| 403 `AUTH-005`  | The caller holds neither floor key, or is not at corporate scope                                  |
