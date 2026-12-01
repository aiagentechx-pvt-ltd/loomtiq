# INV-T13: Schema: movement, movement line (append-only ledger) and tracking policy

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Every stock change is stored as a movement with lines (from key, to key, quantity as entered, base quantity, conversion), in tables the application can only insert into. A per-item tracking policy (version 0: the inspection flag) is stored. Rows are isolated by tenant and branch in the database |
| Contract | `movementResultSchema`, `stockStatuses`, `ReceiveResult` (DEMO-C1) are what these feed. Rule 3: a quantity is a decimal string with its unit |
| Generator | `pnpm exec nx run core-inventory:db:generate -- --name ledger_and_policy`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name append_only_guard`. Never hand-edit a generated file. drizzle-kit gives the numbers (`0008`, `0009`, `0010`) |
| Copy this | `core/inventory/infra/schema.ts` (`balance`, `stockKey`, `checkInList`); `core/inventory/infra/migrations/0007_row_level_security.sql` for the RLS shape; `platform/audit/infra/migrations/0001_append_only_rls.sql` and `platform/audit/infra/migration.json` for the append-only guard; `core/inventory/tests/integration/balance.integration.spec.ts` and `stock-seed.ts` |
| Depends on | INV-T12b merged (it is). The native database |
| Size | Small: about 150 lines of source, not counting generated files (stop at 260) |

**Design decisions**
1. **`inventory.movement`, branch-owned.** `uuidV7PrimaryKey`, `standardColumns()`, `branchScopeColumns()`, then:
   - `movement_type` (text, CHECK from `coreMovementTypes` keys);
   - `command_id` (uuid, not null; unique per tenant);
   - `business_date` (date, not null) and `posted_at` (timestamptz, not null) (rule 4: two separate values);
   - `source_document_type`, `source_document_id` (uuid), `source_document_code` (text, all nullable);
   - `reason_code` (text, null) and `note` (text, null);
   - `disposition_id` (uuid, null): a checked id to quality's disposition (doc comment names the owner);
   - `posted_by_name` (text, not null): the actor's label at posting, so the ledger read needs no user lookup;
   - `reversal_of` (uuid, null) with a composite foreign key `(tenant_id, branch_id, reversal_of)` to `movement (tenant_id, branch_id, id)`. Nothing writes it yet;
   - unique keys `(tenant_id, id)`, `(tenant_id, branch_id, id)`, `(tenant_id, command_id)`; an index `(tenant_id, branch_id, posted_at)`.
2. **`inventory.movement_line`, branch-owned.** `uuidV7PrimaryKey`, `standardColumns()`, `branchScopeColumns()`, then:
   - `movement_id` with composite foreign key `(tenant_id, branch_id, movement_id)` to `movement`;
   - `line_number` (int, at least 1; unique per movement);
   - `from_stock_key_id` and `to_stock_key_id`, each with a composite foreign key `(tenant_id, id, branch_id)` to `stock_key`, `on delete restrict`; a CHECK that the two differ;
   - `quantity_value` (`quantityColumn`, more than 0) and `quantity_unit` (text, the code as entered);
   - `base_quantity` (`quantityColumn`, more than 0) (the unit is the item copy's base unit, as for balances);
   - `conversion_tier` (text, CHECK `same`, `standard`, `item`) and `conversion_factor` (numeric(28,12), more than 0, returned as a string). If `@loomtiq/quantity/columns` has a factor column helper, use it. Otherwise write one small local helper with a doc comment;
   - indexes `(tenant_id, to_stock_key_id)` and `(tenant_id, from_stock_key_id)` for the ledger read.
3. **Direction.** A line's quantity is always positive. Stock moves from the from key to the to key. A virtual location (`supplier`) holds a stock key but never a balance row.
4. **Append-only (design 8 and 9).** `movement` and `movement_line` go in `infra/migration.json` as `"appendOnlyTables"` (the audit pattern: the runner revokes update, delete and truncate from the application role). The third generated migration adds the reject trigger, copied from audit's.
5. **`inventory.tracking_policy`, tenant-owned (an item is shared by all branches).** `uuidV7PrimaryKey`, `standardColumns()`, then `item_id` (composite foreign key `(tenant_id, item_id)` to `item_copy`) and `inspection_required` (boolean, not null, default false). Unique `(tenant_id, item_id)`. A doc comment: "Tracking policy, version 0 (inventory design 6.1): only the inspection flag. The standard `version` is the row version". The row version, not a policy version, is all that exists now.
6. **No repository and no write function here.** Their first callers are INV-T14 and T15 (the unused-code check). Tests insert rows with the query builder, as INV-T12b did.
7. **Not partitioned** (INV-T04 is outside the slice). Q5 records that month partitioning is a costly retrofit and must be settled before production.
8. **Row-level security:** the exact `rowLevelSecuritySql` output for `movement` and `movement_line` (ownership `branch`) and `tracking_policy` (ownership `tenant`), printed by a throwaway script you don't commit. `tests/policies.spec.ts` gets the three blocks.

**Files:** Change `infra/schema.ts`, `infra/migration.json`, `tests/policies.spec.ts`, `README.md` (glossary: movement, movement line, ledger, tracking policy; troubleshooting rows "an update on the ledger is refused" and "a balance differs from the ledger"), `AGENTS.md` (only the posting writes movements and lines; they are append-only). Create `tests/integration/ledger.integration.spec.ts`, generated `infra/migrations/0008_*.sql`, `0009_row_level_security.sql`, `0010_append_only_guard.sql` and `meta/`. Don't touch `project.json`, any other module, any merged migration.

**Acceptance criteria and tests** (`INV-T13 TC<n>`; neutral sample values, no `as never`)
- **AC1** *Given* a movement with lines, *when* it is stored and read back, *then* values are exact.
  - **TC1** (integration) A movement and two lines come back with `version` 1, the standard columns, `quantity_value` `0.1` and `0.2` unchanged, `conversion_factor` as a string.
  - **TC2** (integration) A second movement with the same `command_id` in the same tenant is refused (`23505`); the other tenant may reuse it.
- **AC2** *Given* wrong values, *when* they are stored, *then* the database refuses.
  - **TC3** (integration) Each is refused (`23514`): a movement type `loan`, a zero or negative quantity, a conversion tier `other`, a factor of 0, equal from and to keys, `line_number` 0.
  - **TC4** (integration) A line naming a stock key of another branch, or a missing movement or key, is refused (`23503`). A second line number 1 on one movement is refused (`23505`).
  - **TC5** (integration) A tracking policy for an item with no copy is refused (`23503`). Two policies for one item are refused (`23505`). `inspection_required` defaults to false.
- **AC3** *Given* posted history, *when* the application tries to change it, *then* it cannot.
  - **TC6** (integration) As the application role, an update and a delete on `movement` and on `movement_line` each fail with `42501`. As the admin connection, the trigger also rejects them.
  - **TC7** (integration) Deleting a stock key that has a movement line fails with `23001` (`restrict_violation`).
- **AC4** *Given* two tenants and two branches, *when* one reads or writes the other's rows, *then* the database stops it (rule 1).
  - **TC8** (integration) `defineTenantIsolation` for `inventory.movement` and for `inventory.movement_line` (ownership `branch`), each subject inserting its own item copy, locations, stock keys, movement; update `note` (movement) and `quantity_unit` is not updatable (use a refused-update subject as the audit spec does).
  - **TC9** (integration) `defineTenantIsolation` for `inventory.tracking_policy` (ownership `tenant`); the update is a typed update of `inspection_required`. The branch user of `branches[0]` cannot read or insert a movement of `branches[1]`.
- **AC5** *Given* the migrations, *when* the database is built, *then* the three tables have forced row-level security.
  - **TC10** (unit) `tests/policies.spec.ts` finds the three blocks with their ownership.
  - **TC11** (manual) The schema check from the common block. The three tables are listed as forced and restricted; the two ledger tables are listed append-only.
- **AC6** Checks.
  - **TC12** (manual) `pnpm exec nx run core-inventory:lint`, `:typecheck`, `:test`; `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`; clean build of `core-inventory` (delete its `dist` and the dist of `platform-db`, `platform-decimal`, `platform-quantity`, `platform-tenancy`, `platform-auth`, `platform-audit`, `platform-write`, `core-contracts`); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`; the inventory word check. All earlier INV-T11 to T12b specs are unchanged.

**Do (in order):** 1. Confirm INV-T12b is merged and its specs pass. 2. Failing TC10, then TC1 to TC9. 3. `schema.ts`, `migration.json`, the three generator runs. 4. TC11, TC12, then README and AGENTS.

**Out of scope:** Every write to these tables (INV-T14, T15). Partitioning. Reversals. Lots, handling units, serials. The ledger read (INV-T16). A policy version history. The tracking policy command (INV-T15).
