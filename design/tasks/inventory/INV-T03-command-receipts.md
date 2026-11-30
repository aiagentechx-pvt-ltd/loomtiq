# INV-T03: `executeCommand`: multi-line commands with permission, validation, audit and the ADR-0008 receipt

Drafted by the task-planner agent and reviewed by Claude Code (planner), 25 Nov 2026. **Ready: the CTO office accepted every recommended answer on 30 Nov 2026 (D25, § Open questions).**

**The README's INV-T03 is split:**

- **INV-T03p** (prep, small, runs alone): the build-layout move T03a needs (Q1, below).
- **INV-T03a** (this file): the receipts table, `executeCommand`, replay and conflict.
- **INV-T03b**: the per-device last sequence and `sequence_gap` (ADR-0008 §6). Waits for device enrolment in `platform/iam` (ADR-0023), in the floor lane.
- **INV-T03c**: retention, 90 days (ADR-0008 §4): one plain table and a scheduled delete of rows older than 90 days, run as the schema owner from `platform/jobs` (Q5 (a) and Q9, accepted).

| Field | Value |
| --- | --- |
| Module | `platform/write`. The only other files touched are the nine one-line path aliases in INV-T03p, not in this task |
| Goal | A command that writes many lines in one transaction (a receipt with up to 500 lines) runs through one function, `executeCommand`. It checks permission, validates the body, audits, and keeps a **receipt** keyed by `commandId`. A retry with the same `commandId` and content returns the first result without running again; the same `commandId` with different content fails with `idempotency_conflict` |
| Contract | None new. The first consumer is `core/contracts/src/inventory-commands.ts` (INV-T05): `commandId` (UUID v7), `movementResultSchema`, `inventoryCommandErrors.idempotencyConflict`. This task doesn't import it: `platform` never imports `core`. Rule 11; [ADR-0008](../../decisions/0008-idempotent-commands.md) §1–§3 |
| Generator | `pnpm exec nx run platform-write:db:generate` for the table migration (after INV-T03p adds the target), and one custom migration for row-level security: `drizzle-kit generate --custom --name row_level_security`. The module already exists |
| Copy this | `platform/settings/infra/` (`schema.ts`, `repository.ts`, `drizzle.config.ts`, `migration.json`, `0001_row_level_security.sql`) for how a platform module owns a table; `platform/audit/tests/integration/audit.integration.spec.ts` for the isolation and append-only tests; `platform/write/src/pipeline.ts` for the steps to share |
| Depends on | INV-T03p merged. The native database: `pnpm db:setup:native`, `pnpm db:migrate` |
| Size | Medium, tight: about 350 lines of source and tests, not counting generated migrations. If the diff passes 450 lines, stop and tell the planner |

## Design decisions

1. **The table:** Postgres schema `write`, table `write.command_receipt`, in `platform/write/infra/`. ADR-0008 says `platform/write` owns the receipt; rule 2 says only a module's `infra/` writes its tables. The module name `write` matches the folder, as `discoverModules` requires.
2. **Columns, exactly the ADR's:** `tenant_id`, `command_id` (uuid), `command_type` (text, `module.name`, for example `inventory.receipt`), `payload_hash` (64 characters), `result` (jsonb, not null), `created_at` (timestamptz, default now).
   - Primary key `(tenant_id, command_id)`: connector-derived ids (ADR-0008 §5) can repeat across tenants.
   - No `version`, `updated_*` or `created_by`: a receipt is never updated, as `audit.audit_entry` (Q2).
   - An index on `created_at` for INV-T03c.
3. **Append-only:** `command_receipt` is in `appendOnlyTables` in `infra/migration.json`, so the app role has only INSERT and SELECT.
4. **The payload hash:** SHA-256 in hex from `node:crypto` (no new dependency), over the **validated** command (zod output, defaults applied), as canonical JSON: keys sorted recursively, array order kept, `undefined` keys skipped, no spaces. A value that isn't plain JSON (`Date`, `bigint`, `NaN`, a function) throws naming its path. Decimal strings stay strings. The hash covers the whole command, including `commandId`, `device` and `note`, not the session branch (Q8). Reuse a canonicalise helper if one exists (R10); none was found.
5. **`result`** is the JSON the command returns (for inventory, `movementResultSchema`). The definition carries a `resultSchema`; on replay the stored value is parsed with it (no `as` casts, R14), and a mismatch is an `Error` naming the `commandId` and type.
6. **`executeCommand` is new, in `src/command.ts`; it doesn't wrap `executeWrite`,** which is built for one versioned record. To avoid duplicate code, **move** `assertAllowed`, the parse-or-`WRITE-001` step (with `stripClientScope`) and the audit-row loop out of `pipeline.ts` into small shared functions both use. `executeWrite` behaves exactly as before; its callers (`core/org`, `core/access`, `platform/settings`, `platform/files`, `platform/entitlements`) are the safety net.
7. **Order, in one scoped, audited transaction:** permission (`AUTH-005` even for a known `commandId`, so a replay never leaks a result) → validate (an invalid body gets `WRITE-001` and **no receipt**) → hash → look up `(tenant_id, command_id)`: same hash and type returns the stored result with nothing run or audited; different hash or type throws `idempotency_conflict` → otherwise run `handle` → audit its rows → insert the receipt → commit. A command that throws stores no receipt, so a corrected retry runs normally.
8. **Two requests with the same `commandId` at once:** both miss the lookup and run; the second fails on the primary key (or earlier, with a business error) and rolls back. After **any** error in the run, audit or insert step, look the receipt up once more in a new scoped transaction: if it exists, return its result (or `idempotency_conflict` if the hash differs); if not, rethrow. No lock, no raw SQL, read-committed assumed and proved by TC11–TC12.
9. **The error code:** `idempotencyConflict: 'idempotency_conflict'` in `WriteErrorCode` (`src/envelope.ts`), status 409, message "This command id was already used with different content." (as in `inventoryCommandErrors`) (Q3). `sequence_gap` belongs to INV-T03b.
10. **`device`** is only hashed content here: no sequence table, no "captured-by" check.
11. **No new raw SQL.** The row-level-security migration is exactly what `rowLevelSecuritySql({ schema: 'write', table: 'command_receipt', ownership: 'tenant' })` prints, as `platform/settings` migration 0001 does (Q10).
12. **No partitioning here:** a partitioned table's unique keys must include the partition key, which would drop `(tenant_id, command_id)` uniqueness across months; and Drizzle can't declare partitions. INV-T03c (Q5).

### The shapes (names, not code)

- `CommandDefinition<TInput, TResult>`: `module`, `name`; `permission` (`WritePermission`); `schema`; `commandId(input)`; `resultSchema`; `handle(session)` → `{ result, auditedRows }` (`AuditedRow`). The command decides how many audit rows it writes (Q6).
- `CommandSession<TInput>`: `tx`, `auth`, `scope`, `actor`, `input`, `stamp` (`WriteStamp`), `changeSetId`.
- `executeCommand(caller: WriteCaller, command, body): Promise<{ data: TResult }>`.
- Not in the definition (R9): version check, `load`, `rules`, `uniqueField`, where-used.

## Files

Create: `platform/write/infra/{schema.ts, receipt-repository.ts, migration.json, drizzle.config.ts}`, `infra/migrations/` (generated `0000_*.sql` and `meta/`, plus the custom `0001_row_level_security.sql`; never hand-edit generated files), `src/{command.ts, payload-hash.ts, guard.ts, audit-rows.ts}`, `vitest.integration.config.ts`, `tests/payload-hash.spec.ts`, `tests/integration/command-receipt.integration.spec.ts`.

Change: `src/pipeline.ts` (import the moved steps; no behaviour change), `src/envelope.ts`, `src/index.ts` (export `executeCommand`, `CommandDefinition`, `CommandSession`), `project.json` (`db:generate` and `integration-test` targets, `type:infra` tag, as `platform/settings`), `tsconfig.json` (include `infra/**/*.ts`), `vitest.config.ts` (exclude `tests/integration/**`), `README.md` (executeCommand, the receipt, replay and conflict; glossary; troubleshooting table). `AGENTS.md` only after Q4.

Don't touch: `tsconfig.build.json` files (INV-T03p), `tsconfig.base.json`, `pnpm-lock.yaml`, any merged migration, any other module.

## Acceptance criteria and checks

Name each test `INV-T03 TC<n>` plus the behaviour. Integration tests use a **fixture command defined in the test file** (a small zod schema with `commandId`, a defaulted field and a few lines; one audit row per call), `useTestDatabase` from `@loomtiq/testing` and the two-tenant fixture. No `core` module.

- **AC1** A new command is applied and receipted.
  - **TC1** Run the fixture command: the returned data, one handler call, the audit rows, and one receipt with tenant, id, `module.name`, a 64-character hash, the result and a time.
- **AC2** A replay returns the first result and does nothing else.
  - **TC2** Twice with an identical body: same data; handler count, audit and receipt counts unchanged.
  - **TC3** Keys in another order, and a defaulted field left out once and given at its default once: both replays.
  - **TC4** A stored result that no longer fits the `resultSchema` throws an `Error` naming the `commandId` and type.
- **AC3** The same id with different content is refused.
  - **TC5** A changed quantity: `idempotency_conflict` (409), nothing run or written.
  - **TC6** The same id under another command type: `idempotency_conflict`.
  - **TC7** (unit) The code is `idempotency_conflict`, status 409, and `toBody()` gives code and message.
- **AC4** Permission and validation come before the receipt.
  - **TC8** A caller without the permission, with a known `commandId`: `AUTH-005`, no result.
  - **TC9** An invalid body with a new `commandId`: `WRITE-001` with field names; no receipt, no audit row.
- **AC5** A failure leaves nothing; a retry can succeed.
  - **TC10** The first call throws: no receipt, no audit row. The retry with the same id succeeds.
- **AC6** Two at once give one effect.
  - **TC11** Two calls held by a barrier until both started: one receipt, one set of audit rows, equal data.
  - **TC12** As TC11, the second handler throws a business error after the first commits: the second returns the first's result.
- **AC7** Receipts are separate per tenant.
  - **TC13** Two tenants, the same `commandId`: each gets its own result and receipt.
- **AC8** Tenant isolation by the database (rule 1). The shared `defineTenantIsolation` suite updates a row, so it can't run on an append-only table (Q2); prove the same in the audit spec's style:
  - **TC14** Tenant B reads none of A's receipts; a session with no tenant reads none.
  - **TC15** An insert claiming the other tenant's id fails the RLS check (`expectCheckViolation`).
  - **TC16** Update and delete from the app role fail with SQLSTATE `42501` (`postgresCode`).
- **AC9** The hash is exact and stable.
  - **TC17** (unit) Key order doesn't change the hash; array order does; a fixed object gives a fixed expected SHA-256 hex.
  - **TC18** (unit) `Date`, `bigint`, `NaN` and a function each throw naming the path; an `undefined` key equals a missing key.
- **AC10** Nothing else changed.
  - **TC19** `core-org`, `core-access` and `platform-settings` integration tests pass unchanged, one project at a time.
  - **TC20** `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check` (`write.command_receipt` listed as forced and tenant-restricted), `pnpm exec nx run platform-write:integration-test --skip-nx-cache`, lint, typecheck and unit tests of `platform-write` and its callers, `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd`.

## Do (in order)

1. Confirm INV-T03p is merged and `platform-write:build` passes.
2. Failing unit tests TC7, TC17, TC18; then `payload-hash.ts` and the error code.
3. `infra/` files and project targets; `db:generate`, then the custom RLS migration; `tests/architecture.spec.ts` (`findForeignTableWrites`) still passes.
4. Move the shared steps out of `pipeline.ts`; unit tests and typecheck pass before adding anything.
5. Failing integration tests TC1–TC16; then `receipt-repository.ts` and `command.ts`.
6. TC19 and TC20.
7. `README.md`.

## Out of scope

INV-T03b (device sequence, `sequence_gap`, revoked devices) and the captured-by checks (`platform/iam`). INV-T03c (retention). Any change to `executeWrite`'s behaviour, `WriteCommand` or the `WRITE-001`…`WRITE-004` codes. The movement handlers, posting and endpoints (INV-T14, T15, T20). An `Idempotency-Key` header, outbox events, OpenAPI. A "replayed" flag. Connector id derivation. Extending `defineTenantIsolation` for append-only tables (a small `platform/testing` task, Q2).

## INV-T03p (prep): `platform/write` to the infra build layout

`rootDir` becomes `.` and `include` adds `infra/**`, so the output moves from `dist/index.d.ts` to `dist/src/index.d.ts`. In the same change, the nine `"@loomtiq/write"` aliases in the `tsconfig.build.json` of `core/access`, `core/finance-core`, `core/workforce`, `core/org`, `core/reference`, `core/support`, `platform/entitlements`, `platform/files` and `platform/settings` change with it. Every project build passes. Size S. Runs alone.

## Open questions

**Settled by the planner (25 Nov):**

- **Q1** INV-T03p is a mechanical exception to "one module per task": ten build files that must change together. `tsconfig.build.json` files are hand-maintained after generation. Approved.
- **Q6** The command decides its audit rows. INV-T14 writes one audit row per movement document, with the line count, not one per line (R23).
- **Q7** No "replayed" flag: the contract has none, and nothing needs it.
- **Q8** The branch isn't hashed: it isn't content the client sent. Accepted.

**For the CTO office (the owner).** All accepted as recommended, 30 Nov 2026 (D25): Q2 yes, Q3 `idempotency_conflict`, Q4 yes, Q5 option (a), Q9 yes, Q10 not raw SQL.

- **Q2 (blocks T03a)** Approve the deviation from rule 1's wording: an append-only table without `version` and `updated_*`, proved isolated by TC14–TC16 instead of the shared suite (as `audit.audit_entry`).
- **Q3 (blocks T03a)** Confirm the code `idempotency_conflict`, not `WRITE-005` (rule 11 and the merged contract already use it).
- **Q4 (blocks only the AGENTS.md edit)** `platform/write/AGENTS.md`: add that a command with a `commandId` uses `executeCommand` and its receipt (ADR-0008), and fix the stale sentence that a module opens `withAuditedTransaction` itself. "No Idempotency-Key header" stays.
- **Q5 (blocks T03c)** Retention: (a) one plain table and a scheduled delete of rows older than 90 days, run as the schema owner (recommended); (b) partitions by the UUID v7's time; (c) accept duplicates across a month boundary.
- **Q9 (T03c)** The 90-day delete runs as the schema owner, from the job runner (`platform/jobs`).
- **Q10 (blocks T03a)** Confirm the RLS migration printed by `rowLevelSecuritySql` is not "raw SQL" under rule 5, as for `platform/settings`.

