# TST-T02: The two-tenant suite for append-only tables

| Field | Value |
| --- | --- |
| Module | `platform/testing` only |
| Goal | A table the application may only insert into (ledger, outbox, audit) can join the two-tenant isolation suite, so "the two-tenant suite passes" covers every table (invariant I7) |
| Contract | `TenantIsolationSubject` in `src/isolation.ts` (unchanged); this adds a sibling. CO-Q4 |
| Generator | None |
| Copy this | `src/isolation.ts` (`exerciseTenantIsolation`, `defineTenantIsolation`); `src/scope.ts` (`expectHidden`, `expectCheckViolation`); `tests/integration/isolation.integration.spec.ts` and `tests/probes.sql-escape.ts` for the probe table |
| Depends on | CO-Q4 answered "extend" |
| Size | Small: about 70 lines of source. **Stop rule: past 150, stop and tell the planner** |

**Design decisions**
1. A new function, not a flag (R6): `defineAppendOnlyTenantIsolation(subject)` and `exerciseAppendOnlyTenantIsolation(database, subject)`. The subject has the same fields as `TenantIsolationSubject`, except that `updateById` becomes `attemptUpdateById(tx, id): Promise<unknown>`.
2. **What it proves**, with tenant A's corporate user as actor and tenant B's as owner:
   - B's row is hidden (`expectHidden`);
   - an insert claiming B fails with `42501`;
   - A's own row is visible;
   - updating **A's own row** fails with `42501` (no `UPDATE` grant);
   - updating **B's row** fails with `42501`, and B's row reads the same afterwards.
3. Raw SQL stays in `*.sql-escape.ts`. The append-only probe table (insert and select granted to the app role, update and delete not) goes in `tests/probes.sql-escape.ts`. **That is new raw SQL: CTO-office review (rule 5).**
4. Errors name the subject and the SQLSTATE seen (R16), using `TenantIsolationError`.

**Files:**
- Change `src/isolation.ts`, `src/index.ts` (exports), `tests/probes.sql-escape.ts`, `tests/integration/isolation.integration.spec.ts`, `README.md` (glossary: append-only subject; one line on when to use it) and `AGENTS.md` (one line: append-only tables use `defineAppendOnlyTenantIsolation`).
- Don't touch `src/seed.ts`, `src/database.ts` or any module.

**Acceptance criteria and tests** (`TST-T02 TC<n>`)
- **AC1** *Given* an append-only table with forced RLS, *when* the suite runs, *then* it passes.
  - **TC1** (integration) `defineAppendOnlyTenantIsolation` on the append-only probe passes.
- **AC2** *Given* a table that is **not** append-only, *when* the append-only suite runs, *then* it fails.
  - **TC2** (integration) Running `exerciseAppendOnlyTenantIsolation` on the existing updatable `lot` probe throws `TenantIsolationError` naming the subject (copy the "leaking read" test shape).
- **AC3** *Given* the existing suite, *when* it runs, *then* nothing changed.
  - **TC3** (integration) The three existing probe registrations still pass.
- **AC4** Checks.
  - **TC4** (manual) `pnpm exec nx run platform-testing:lint`, `:typecheck`, `:test`, and its integration test `--skip-nx-cache`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Out of scope:** registering inventory tables (INV-T31, INV-T34); a drift job comparing registrations to `pg_class`; changing `defineTenantIsolation`.
