# INV-T31: The outbox table

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (infra schema, migrations, tests) |
| Goal | Inventory has an append-only, branch-owned outbox table where the posting stores its events in the same transaction (design §8 step 8), isolated by tenant and branch in the database |
| Contract | INV-T29 merged: `inventoryEventNames`. CO-Q1, CO-Q2 |
| Generator | **Yes, three runs; never hand-write or edit a generated file:** (1) `pnpm exec nx run core-inventory:db:generate -- --name outbox_event`; (2) `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`; (3) `pnpm exec nx run core-inventory:db:generate -- --custom --name outbox_append_only`. drizzle-kit gives the numbers (expected `0013`, `0014`, `0015`) |
| Copy this | `infra/schema.ts` `movement_line` (branch scope, composite foreign key to `movement`, `checkInList`); `infra/migrations/0009_row_level_security.sql` (RLS shape); `infra/migrations/0010_append_only_guard.sql` (triggers); `core/workforce/infra/schema.ts` `employmentEvent` (an outbox row: the row id is the event id, `created_at` is the instant) |
| Depends on | INV-T29 and TST-T02 merged; CO-Q1 and CO-Q2 answered |
| Size | Small–medium: about 90 lines of source, not counting generated files. **Stop rule: past 260, stop and tell the planner** |

**Design decisions**
1. **`inventory.outbox_event`**, branch-owned: `uuidV7PrimaryKey()` (this is the `eventId`), `standardColumns()`, `branchScopeColumns()`, then:
   - `event_name` (text, not null; CHECK `outbox_event_name_chk` from `Object.values(inventoryEventNames)` with `checkInList`);
   - `movement_id` (uuid, not null), with composite foreign key `(tenant_id, branch_id, movement_id)` to `movement`, `on delete restrict`;
   - `ordering_key` (uuid, not null): `reversal_of` when set, else the movement id (ADR-0012 §3);
   - `payload` (jsonb, not null): the event, already parsed by its contract schema.
2. **Keys:** a unique key `(tenant_id, movement_id, event_name)` (at most one event of each name per movement, which backs I6); an index `(tenant_id, created_at, id)` for a later oldest-first reader.
3. **Append-only (CO-Q2 default):**
   - `outbox_event` goes into `infra/migration.json` `appendOnlyTables`;
   - the third migration adds `before update or delete` and `before truncate` triggers that call the **existing** `inventory.reject_ledger_mutation()`;
   - no new SQL function, and no `published_at`: a future relay keeps its own delivery state.
4. **Row-level security:** the exact `rowLevelSecuritySql({ schema: 'inventory', table: 'outbox_event', ownership: 'branch' })` output, printed by a throwaway script you don't commit.
5. **No writer here.** Its first caller is INV-T32. Tests insert rows with the query builder, as INV-T13 did.
6. **The test-only mutation helper:** add `outbox_event` to `tryLedgerMutation` in `tests/integration/ledger-append-only.sql-escape.ts`. That is raw SQL in a `.sql-escape.ts` file: CTO-office review.

**Files:**
- Change `infra/schema.ts`, `infra/migration.json`, `tests/policies.spec.ts`, `tests/integration/ledger-append-only.sql-escape.ts`, `README.md` (glossary: outbox event, ordering key; troubleshooting: "an update on the outbox is refused": append-only) and `AGENTS.md` (only the posting writes `outbox_event`; it is append-only).
- Create `tests/integration/outbox-event.integration.spec.ts` and the generated `infra/migrations/0013_*.sql`, `0014_row_level_security.sql`, `0015_outbox_append_only.sql` and `meta/`.
- Don't touch any merged migration, `application/` or `project.json`.

**Acceptance criteria and tests** (`INV-T31 TC<n>`, integration unless marked)
- **AC1** *Given* an event row, *when* it is stored and read back, *then* it is exact.
  - **TC1** An `inventory.stock_moved.v1` row for a stored movement reads back with its `payload` equal, `version` 1 and the standard columns.
- **AC2** *Given* wrong rows, *when* stored, *then* the database refuses.
  - **TC2** Each is refused:
    - an `event_name` of `inventory.unknown.v1` (`23514`);
    - a missing movement, or one on another branch (`23503`);
    - a second `stock_moved` for the same movement (`23505`).
- **AC3** *Given* a stored event, *when* the application tries to change it, *then* it cannot.
  - **TC3** As the application role, an update and a delete fail with `42501`; as the admin connection, the trigger rejects both with `55000`.
- **AC4** *Given* two tenants, *when* one reads or writes the other's events, *then* the database stops it (rule 1).
  - **TC4** `defineAppendOnlyTenantIsolation` (TST-T02) for `inventory.outbox_event`, ownership `branch`.
  - **TC5** A branch user of `branches[0]` can't read or insert an event of `branches[1]`.
- **AC5** *Given* the migrations, *when* the database is built, *then* the table is forced RLS and append-only.
  - **TC6** (unit) `tests/policies.spec.ts` finds the `outbox_event` block, ownership `branch`.
  - **TC7** (manual) `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`, plus the checks in README §3.

**Out of scope:** writing events (INV-T32); a relay, publisher or delivery state; partitioning; registering `movement` and `movement_line` in the suite (INV-T34).
