# INV-T12: Schema: stock key

Drafted by the task-planner agent (30 Nov 2026). The first half of the earlier INV-T12; the balance is INV-T12b (split now, as decided).

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Stock is held "at" a stock key: one stored combination of item, variant, location, status, status reason, owner and the optional lot, serial, handling unit and segment. Each combination is stored once. Rows are isolated by branch and tenant in the database |
| Contract | None changed. `StockLine` in `core/contracts/src/inventory-read.ts` has `stockKeyId` (a UUID), `status` (`stockStatuses`), `statusReason` and `segment`. These columns feed them |
| Generator | `pnpm exec nx run core-inventory:db:generate -- --name stock_key`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file |
| Copy this | `platform/numbering/infra/schema.ts` for `NULLS NOT DISTINCT` on a unique key. `core/inventory/infra/schema.ts` and the repositories from INV-T11 and T11b for composite foreign keys and repository style. `platform/testing/tests/integration/isolation.integration.spec.ts` `lotSubject` for a branch-owned subject. `core/reference/infra/repository.ts` `insertUnit` for `stampInsert` |
| Depends on | INV-T11b merged (it needs `item_copy`, `item_variant_copy` and `location` with their unique keys) |
| Size | Medium: about 380 lines, not counting generated files. If the diff passes 450 lines, stop and tell the planner |

## The build plumbing this task adds

`internStockKey` takes a `WriteStamp` from `@loomtiq/write`, whose declaration files import `@loomtiq/audit`, `@loomtiq/auth` and `@loomtiq/tenancy`.

- `tsconfig.build.json`: add `@loomtiq/audit` to `platform/audit/dist/src/index.d.ts`, `@loomtiq/auth` to `platform/auth/dist/index.d.ts` and `@loomtiq/write` to `platform/write/dist/src/index.d.ts`. (`@loomtiq/tenancy` came with INV-T11b.) Copy from `core/finance-core/tsconfig.build.json`.
- `project.json`: add `platform-auth`, `platform-audit` and `platform-write` to the build `dependsOn` projects.
- Check the build from clean `dist` folders (TC1).

## Design decisions

1. **`inventory.stock_key`, branch-owned** (`ownership: 'branch'`): `uuidV7PrimaryKey` (code wins over design §6.3's integer: the contract's `stockKeyId` is a UUID), `standardColumns()` and `branchScopeColumns()`. No company column (the tenancy README, design note 2: a branch-owned row stores no company). Dimension columns:
   - `item_id` (not null): composite foreign key `(tenant_id, item_id)` to `item_copy (tenant_id, id)` (same schema, ADR-0027);
   - `variant_id` (null = the item's implicit variant): composite foreign key `(tenant_id, item_id, variant_id)` to `item_variant_copy (tenant_id, item_id, id)`, so the variant belongs to the item;
   - `location_id` (not null): composite foreign key `(tenant_id, branch_id, location_id)` to `location (tenant_id, branch_id, id)`, so the location is in the key's own branch;
   - `lot_id`, `serial_id`, `handling_unit_id`, `segment_id` (uuid, null): **no foreign key yet.** Their tables arrive later (lots, serials and handling units: milestone M2; the segment: a later task). They are in the key now so the unique key never has to be rebuilt, and each column has a doc comment saying its foreign key comes with its table. Nothing in slice 1 stores a non-null value; INV-T14 rejects one (the owner accepted nullable columns now);
   - `status` (text, not null, CHECK from `stockStatuses` in `@loomtiq/contracts`);
   - `status_reason` (text, null, CHECK: 1 to 40 lowercase letters, digits or `_`, the shape the command contract already uses). It is part of the key (ADR-0011 §2, D13), so "waiting for check" and "held after check" are different keys;
   - `owner_kind` (text, not null, default `own`, CHECK from a new list `ownerKinds` in `domain/stock-key.ts`: `own`, `vendor_consigned`, `customer_supplied`) and `owner_party_id` (uuid, null; a checked id to the party in `core/master-data`, ADR-0025). A CHECK says a party is present exactly when the kind is not `own`.
2. **Stock key identity.** A unique constraint with `NULLS NOT DISTINCT` on `(tenant_id, branch_id, item_id, variant_id, location_id, lot_id, serial_id, handling_unit_id, status, status_reason, owner_kind, owner_party_id, segment_id)`, so a missing lot is one value (design §6.3). Also unique `(tenant_id, id)` and `(tenant_id, id, branch_id)` (INV-T12b's balance points at the last one). Indexes for the foreign keys: `(tenant_id, item_id, variant_id)` and `(tenant_id, location_id)`.
3. **Repository, `infra/stock-key-repository.ts`:**
   - `internStockKey(tx, stamp, dimensions)` returns `{ id, created }`. It reads the key; if missing it inserts with `onConflictDoNothing` and reads again. That is safe at READ COMMITTED when two transactions race (the second insert waits for the first to commit, then does nothing). No raw SQL;
   - `findStockKey(tx, id)`.
   - A key for an item that has no copy yet fails on the foreign key (`23503`). INV-T14 turns that into a business error.
   - A batch version for a 500-line command is INV-T14's concern, after INV-T04's numbers (the owner's answer, Q10). Don't add it here.
4. **Domain, `domain/stock-key.ts`:** `ownerKinds` (with a zod enum and its type) and the `StockKeyDimensions` type that `internStockKey` takes. Added to `domain/index.ts`.
5. **Row-level security:** the exact `rowLevelSecuritySql` output for `stock_key`, ownership `branch`, in the custom migration; `tests/policies.spec.ts` gets the block.
6. **Not append-only:** `stock_key` is not in `appendOnlyTables`. The shared isolation suite updates the caller's own row, and the posting needs to add keys, not change them; a key's values never change in practice, but that is a write-path rule.

## Files

Create: `domain/stock-key.ts`, `infra/stock-key-repository.ts`, `tests/stock-key.spec.ts` (domain), `tests/integration/stock-key.integration.spec.ts`; generated `infra/migrations/0004_stock_key.sql`, `0005_row_level_security.sql` (custom) and `meta/`.
Change: `infra/schema.ts`, `domain/index.ts`, `tests/policies.spec.ts`, `project.json`, `tsconfig.build.json`, `README.md` (glossary: stock key, status reason, owner, interning; troubleshooting row for "two stock keys for the same stock" and "stock key refused: item not in inventory yet"), `AGENTS.md` (only the posting creates stock keys; ids of other modules are checked ids).
Don't touch: `vitest*.config.ts`, `core/contracts`, any other module, any merged migration.

## Acceptance criteria and checks

Name each test `INV-T12 TC<n>` plus the behaviour. Use neutral sample reasons (`awaiting_check`, `held_after_check`): no industry words (rule 8). No `as never` and no `as` (R14). Each test makes its own item copies and locations through the repositories from INV-T11 and INV-T11b. The fixture has two branches per tenant, with a branch user for each (see INV-T11b).

- **AC1** *Given* clean `dist` folders, *when* `core-inventory` builds, *then* it passes.
  - **TC1** (manual) Delete the `dist` folders of `core-inventory`, `platform-db`, `platform-decimal`, `platform-quantity`, `platform-tenancy`, `platform-auth`, `platform-audit`, `platform-write` and `core-contracts`. Run `pnpm exec nx run core-inventory:build --skip-nx-cache`.
- **AC2** *Given* the same dimension values, *when* a key is interned twice, *then* there is one key.
  - **TC2** (integration) Intern a key with a null variant, lot, serial, handling unit and segment twice. The same id comes back, `created` is true then false, and one row exists.
  - **TC3** (integration) A direct second insert of the same values, bypassing the repository, is refused (`23505`): this proves `NULLS NOT DISTINCT`.
  - **TC4** (integration) Keys that differ only in status reason (`awaiting_check` versus `held_after_check`), only in status, only in location, only in owner, or only in segment (null versus an id) are separate keys.
  - **TC5** (integration) Two transactions intern the same key at the same time (`Promise.all`): one row exists and both got its id.
- **AC3** *Given* a key, *when* it names things that do not fit together, *then* the database refuses.
  - **TC6** (integration) A variant copy of another item, an item copy of the other tenant, and a location in another branch than the key's are each refused (`23503`). A key for an item with no copy is refused (`23503`).
  - **TC7** (integration) A `status` of `sold`, a `status_reason` of `Bad Reason`, `owner_kind` `own` with a party, and `vendor_consigned` without a party are each refused (`23514`).
- **AC4** *Given* two tenants and two branches, *when* one reads or writes the other's keys, *then* the database stops it (rule 1).
  - **TC8** (integration) `defineTenantIsolation` for `inventory.stock_key`, ownership `branch`. The subject inserts its own item copy and location first; its update is a typed update of `status_reason` with `returning`.
  - **TC9** (integration) The branch user of `branches[0]` cannot read, and cannot insert, a stock key of `branches[1]` of the same tenant.
- **AC5** *Given* the migrations, *when* the database is built, *then* the table has forced row-level security.
  - **TC10** (unit) `tests/policies.spec.ts` finds the `stock_key` block with ownership `branch`.
  - **TC11** (manual) `pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`. `inventory.stock_key` is listed as forced and restricted by tenant and branch. A second `db:migrate` applies nothing.
- **AC6** *Given* history, *when* someone tries to delete a record a key uses, *then* it is refused (rule 7).
  - **TC12** (integration) Deleting an item copy, a variant copy or a location that a stock key uses fails with `23001` (`restrict_violation`).
- **AC7** *Given* the domain, *then* owner kinds are exact.
  - **TC13** (unit) `ownerKinds` lists exactly the three kinds; the zod enum rejects any other.
- **AC8** Checks
  - **TC14** `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`, lint, typecheck and unit tests of `core-inventory`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`. The INV-T06, T07, T11 and T11b specs are unchanged. Keep per-table test helpers under 10 lines (jscpd).

## Do (in order)

1. Confirm INV-T11b is merged, its tests pass and `core-inventory:build` passes.
2. The plumbing; run TC1 once the schema compiles.
3. Failing unit tests TC10, TC13; then `domain/stock-key.ts`.
4. Failing integration tests TC2 to TC9 and TC12; then `schema.ts`, `db:generate`, the custom migration, `stock-key-repository.ts`.
5. TC1, TC11, TC14, then `README.md` and `AGENTS.md`.

## Out of scope

The balance (INV-T12b); the ledger tables (INV-T13); batch interning (INV-T14, after INV-T04); the lot, serial, handling unit and segment tables and their foreign keys; a rule that a key's values never change (write path); read queries for the stock explorer (INV-T16); `internStockKey` refusing a non-null lot or segment in slice 1 (INV-T14); tracking policy keyed by the item id (a later task).
