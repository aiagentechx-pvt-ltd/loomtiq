# SHELL-T01: Store the signed-in user's preferences (`/auth/preferences`)

Written by Claude Code (planner), 3 Dec 2026.

| Field | Value |
| --- | --- |
| Module | `core/access` only (`api/`, `application/`, `infra/`) |
| Goal | My Home arrangement, Quick access, pinned modules and the start page survive a reload. The web app already calls `GET` and `PATCH /auth/preferences` (`products/loomtiq/apps/web/src/session/preferences.ts`); the API answers 404 today, so nothing is saved |
| Contract | Merged: `userPreferencesSchema`, `updatePreferencesSchema`, `preferenceLimits` in `core/contracts/src/preferences.ts`. No contract change |
| Generator | **Yes:** a migration for the new table. Change `core/access/infra/schema.ts`, run `pnpm exec nx run core-access:db:generate`, rename the file to say what it does (`00NN_user_preference`) with the journal tag to match. Never hand-write SQL |
| Copy this | `PATCH /auth/default-branch`: the route in `api/access.controller.ts`, `setOwnDefaultBranch` in `application/profile.ts` (a signed-in user's own write through `executeWrite`, permission `authenticated`, audited). The table shape and RLS of `branchAccessRequest` in `infra/schema.ts` |
| Depends on | Nothing |
| Size | Small to medium: about 250 lines of source. **Stop rule: past 400, stop and tell the planner** |

**Design decisions**
1. **Own table, not a column on `app_user`.** `access.user_preference`: `tenant_id`, `user_id` (unique per tenant, foreign key to `app_user`), `preferences` (jsonb), and the standard columns from `@loomtiq/db`. Forced row-level security from `@loomtiq/tenancy` (rule 1). A column on `app_user` would bump the user's version on every widget move and make an administrator's edit fail with `WRITE-003`.
2. **Whose row.** Always the session's user id. No user id in the path or the body.
3. **`GET /auth/preferences`** → `200 { data: UserPreferences }`.
   - No row: every key `null`.
   - Each stored key is parsed on its own with its schema from `userPreferencesSchema`. A key that no longer parses (a limit changed since it was saved) reads as `null`; the other keys still load. Unknown stored keys are dropped.
4. **`PATCH /auth/preferences`** → `200 { data: UserPreferences }` (the whole object after the write).
   - The body is parsed with `updatePreferencesSchema`. A bad value or an unknown key is `WRITE-001` naming the key.
   - **`shellLayout` is refused** with `WRITE-001` on `shellLayout`, as the contract says (ADR-0015: the server does not store layouts yet).
   - A key in the body replaces the stored one; `null` clears it; a key not in the body is unchanged.
   - Through `executeWrite` (rule 2), permission `authenticated`, as `setOwnDefaultBranch`. Audited as `user_preference`, with the **names** of the changed keys as fields (not their values: a layout is noise in the audit trail).
   - **Two tabs at once:** load the row with `for('update')` inside the write, creating it first if missing (insert, do nothing on conflict, then select for update), so two PATCHes of different keys never lose one. No raw SQL (rule 5).
5. **Idempotency:** like `default-branch`, this is a set-to-value write with no `commandId` in the contract. A replay sets the same values. Say so in the README; don't change the contract.
6. **Web app: no change.** If a web spec fails because it expected the 404, stop and tell the planner.

**Files:** change `core/access/infra/schema.ts` (+ the generated migration), `infra/repository.ts` (read, and the locked upsert), create `application/preferences.ts`, change `api/access.controller.ts` (two routes) and whatever service the controller uses, `README.md` (glossary: preferences; troubleshooting: "My Home layout not saved") and `AGENTS.md` if it lists the module's tables. Tests: `tests/integration/preferences.integration.spec.ts` (check the folder the module's other integration specs use).

**Acceptance criteria and tests** (`SHELL-T01 TC<n>`)
- **TC1** (integration) A user with nothing stored reads every key as `null`.
- **TC2** (integration) PATCH `home` then GET returns it, with the other keys unchanged. PATCH `{ home: null }` clears it. PATCH `quickAccess` leaves `home` as it was.
- **TC3** (integration) An unknown key, a `shellLayout` write, and `home.widgets` over 24 entries are each `WRITE-001` naming the key; nothing is stored.
- **TC4** (integration) Two users of one tenant each read only their own. The table passes the two-tenant isolation suite from `@loomtiq/testing`.
- **TC5** (integration) Each PATCH writes one audit row naming the changed keys, without their values.
- **TC6** (integration) A stored `home` that no longer parses (insert one in the test with a widget span of 9) reads as `null`, and `quickAccess` stored beside it still reads.
- **TC7** (integration) Two concurrent PATCHes of different keys on separate connections both land.
- **TC8** (manual) `core-access` lint, typecheck, test and `integration-test --skip-nx-cache`; `loomtiq-api` lint, typecheck and test; `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`; `pnpm readability:knip-jscpd`; `node tools/readability/check-baselines.mjs`; web tests with `npx vitest run --maxWorkers=2` in `products/loomtiq/apps/web`.

**Out of scope:** storing `shellLayout` (ADR-0015), an administrator editing someone else's preferences, a preferences screen, notifications and document search.
