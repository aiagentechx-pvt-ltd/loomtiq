# PUR-T02: `core/purchasing` plumbing, schema and pure receiving rules

| Field | Value |
| --- | --- |
| Module | `core/purchasing` only |
| Goal | The module builds and tests like the other core modules, and stores purchase orders, expected receipts and goods receipt notes (with their lines and discrepancies) in a `purchasing` schema isolated by tenant and branch. The tolerance and accepted-quantity rules exist as pure functions |
| Contract | `purchasing-read.ts` and `purchasing-commands.ts` are merged: quantities are `{ value, unit }` with the unit as a code, so the tables keep a code. The tables hold what `PurchaseOrderDetail`, `ExpectedReceiptDetail` and `GoodsReceiptDetail` read |
| Generator | `pnpm exec nx run core-purchasing:db:generate -- --name purchasing_tables`, then `pnpm exec nx run core-purchasing:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file. drizzle-kit gives the numbers |
| Copy this | `core/master-data/project.json`, `tsconfig.build.json`, `vitest.config.ts`, `vitest.integration.config.ts` for the plumbing (MD-T01's task file describes it); `core/inventory/infra/schema.ts` (`balance`, `stockKey`, `checkInList`) for quantity columns and branch ownership; `core/purchasing/infra/drizzle.config.ts` (exists); `core/finance-core/tsconfig.build.json` for the `@loomtiq/numbering` alias |
| Depends on | Nothing |
| Size | Medium: about 400 lines of source (stop at 520) |

**The plumbing (what `core/purchasing` has and lacks).** Today it has `db:generate`, a build that depends only on `platform-db`, a `tsconfig.build.json` with one path, and a `name.spec.ts`. It has no integration target, no `vitest.integration.config.ts`, and its `vitest.config.ts` has no exclusion for integration specs.
- `project.json`: add the `integration-test` target (cwd `core/purchasing`); add `platform-decimal`, `platform-quantity`, `platform-tenancy`, `platform-auth`, `platform-audit`, `platform-write`, `platform-numbering` and `core-contracts` to the build `dependsOn`.
- `tsconfig.build.json`: add the dist layout aliases for `@loomtiq/decimal`, `@loomtiq/quantity` and `@loomtiq/quantity/columns`, `@loomtiq/tenancy`, `@loomtiq/auth`, `@loomtiq/audit`, `@loomtiq/write`, `@loomtiq/numbering` and `@loomtiq/contracts` (copy `core/inventory/tsconfig.build.json` and `core/finance-core/tsconfig.build.json`).
- `vitest.config.ts`: exclude `tests/integration/**`. New `vitest.integration.config.ts`.
- No change to `tsconfig.base.json` or `pnpm-lock.yaml`.

**Design decisions**
1. **Seven tables in schema `purchasing`,** all branch-owned (`standardColumns()`, `branchScopeColumns()`); child tables repeat `branch_id` with a composite foreign key `(tenant_id, branch_id, parent_id)` so a line cannot disagree with its header. Checked ids (a doc comment on each names the owner): `supplier_id` (`master_data.party`), `item_id` (`master_data.item`), `to_location_id` (`inventory.location`), `movement_id` (`inventory.movement`).
2. **`purchase_order`:** `number` (null while draft; unique per tenant where not null), `revision` (int, default 1), `supplier_id`, `order_date` (date), `status` (CHECK `purchaseOrderStatuses`), `currency` (null), `note`, `source_system_key` (default `loomtiq`) and `source_external_id` (null; unique per tenant with the key where not null).
3. **`purchase_order_line`:** `line_number` (unique per PO), `item_id`, `variant_id` (null, always null in the slice), `ordered_value` (`quantityColumn`, more than 0) and `ordered_unit` (code), `expected_date` (null), `unit_price_amount` (null, numeric(20,6)) and `unit_price_currency` (null), `note`, `status` (CHECK `purchaseOrderLineStatuses`).
4. **`expected_receipt`:** `number` (null while draft), `status` (CHECK `expectedReceiptStatuses`), `submitted_by` (CHECK `submitterKinds`), `supplier_id`, `expected_arrival_date`, `supplier_document_ref`, `vehicle_ref`, `replaces` (null). **`expected_receipt_line`:** `purchase_order_line_id`, `quantity_value` and `quantity_unit`, `supplier_lot_code` (null).
5. **`goods_receipt`:** `number` (null while draft; unique per tenant where not null), `status` (CHECK `goodsReceiptStatuses`), `business_date`, `supplier_id`, `expected_receipt_id` (null), `delivery_note_ref`, `vehicle_ref`, `started_at`, `confirmed_at` (null), `created_by_name` and `last_saved_by_name` (text snapshots, as `person.name` needs them), `movement_id` (null), plus `last_saved_by` (uuid).
6. **`goods_receipt_line`:** `line_number`, `purchase_order_line_id`, `expected_value`, `open_value` (the PO line's open quantity when last saved, so the tolerance check reads the same later), `counted_value`, `accepted_value`, `unit` (the PO line's unit), `to_location_id`, `lot_code` (null). **`goods_receipt_discrepancy`:** `kind`, `quantity_value`, `reason_code`, `disposition`, `note` (null), each CHECKed from the contract lists.
7. **Not stored in the slice:** received units, declared units, photos, PO events and a progress projection (read time sums the confirmed lines instead). Q7 records this.
8. **Domain, pure** (`domain/`): `receipt-tolerance.ts` (constant `overPercent` `5`, `underPercent` `5`, `approvalBeyond` true; `checkTolerance(open, counted)` returning `{ result: 'within' | 'over' | 'under', overPercent, underPercent, needsApproval }` using `@loomtiq/decimal`, exact); `accepted-quantity.ts` (`acceptedQuantity(counted, discrepancies)`: counted minus the quantity of discrepancies whose kind is `damaged` or `wrong_item`, or whose disposition is `return` or `claim`, never below zero); `line-difference.ts` (`differenceNeedsDiscrepancy(expected, counted, discrepancies)`: Q7, a difference between counted and expected needs a discrepancy; below the under-tolerance it must be `short`). Export them from `domain/index.ts` and `index.ts`.
9. **No repository here;** tests insert rows with the query builder.
10. **Row-level security:** the exact `rowLevelSecuritySql` output for all seven tables, ownership `branch`, printed by a throwaway script you don't commit.

**Files:** Create `vitest.integration.config.ts`, `domain/receipt-tolerance.ts`, `domain/accepted-quantity.ts`, `domain/line-difference.ts`, `tests/receipt-rules.spec.ts`, `tests/policies.spec.ts`, `tests/integration/purchasing-tables.integration.spec.ts`, generated `infra/migrations/*.sql` and `meta/`. Change `infra/schema.ts` (keep `purchasing`), `project.json`, `tsconfig.build.json`, `vitest.config.ts`, `domain/index.ts`, `index.ts`, `README.md` (glossary: PO, expected receipt, GRN, tolerance, accepted quantity), `AGENTS.md` (only `infra/` writes the tables; ids of other modules are checked, not foreign keys). Don't touch `core/contracts`, `platform/*`, any other module.

**Acceptance criteria and tests** (`PUR-T02 TC<n>`; neutral sample values)
- **AC1** *Given* clean `dist` folders, *when* `core-purchasing` builds, *then* it passes.
  - **TC1** (manual) Delete the dist folders of `core-purchasing` and every project in its build `dependsOn`, then `pnpm exec nx run core-purchasing:build --skip-nx-cache`. A missing alias shows as "Cannot find module".
- **AC2** *Given* tolerance, *when* a count is checked, *then* the result is exact.
  - **TC2** (unit) Counted equals open is `within`. Over by exactly 5 percent is `within`; over by 5.000001 percent is `over` with `needsApproval`; under likewise. `0.1` plus `0.2` style quantities are compared as exact decimals.
- **AC3** *Given* discrepancies, *when* accepted quantity is worked out, *then* unposted ones are removed.
  - **TC3** (unit) 10 counted with a `damaged` 2 gives 8; a `claim` or `return` of 3 gives 7; `short` and `excess` with `accept` remove nothing; the result never goes below zero.
  - **TC4** (unit) A difference with no discrepancy is flagged; a count under the under-tolerance with a non-`short` discrepancy is flagged; a `short` discrepancy satisfies it.
- **AC4** *Given* documents, *when* they are stored, *then* the database guards them.
  - **TC5** (integration) A PO with two lines stores exact quantities (`0.1`) and units; a second line number 1 is refused (`23505`); a status `done`, a zero quantity and a blank unit are refused (`23514`); a duplicate `number` in the tenant is refused; the same number in another tenant is allowed.
  - **TC6** (integration) A line naming a PO of another branch is refused (`23503`); deleting a PO that has lines fails with `23001`.
  - **TC7** (integration) A GRN line with a discrepancy of kind `lost` is refused (`23514`); a GRN with a confirmed status and no number is allowed only if the test says so (a draft has a null number).
- **AC5** *Given* two tenants and two branches, *when* one reads or writes the other's rows, *then* the database stops it (rule 1).
  - **TC8** (integration) `defineTenantIsolation` for each of the seven tables (ownership `branch`). The subject inserts its own parents first; each helper stays under 10 lines so jscpd does not flag clones.
- **AC6** *Given* the migrations, *when* the database is built, *then* all seven tables have forced row-level security.
  - **TC9** (unit) `tests/policies.spec.ts` finds all seven blocks with ownership `branch` (copy `core/inventory/tests/policies.spec.ts`).
  - **TC10** (manual) The schema check from the common block lists the seven tables as forced and restricted by tenant and branch.
- **AC7** Checks.
  - **TC11** (manual) `pnpm exec nx run core-purchasing:lint`, `:typecheck`, `:test`; `pnpm exec nx run core-purchasing:integration-test --skip-nx-cache`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`; the purchasing word check (`-- core/purchasing`). The existing `name.spec.ts` is unchanged.

**Do (in order):** 1. Plumbing; run TC1. 2. Failing TC2 to TC4, TC9, then TC5 to TC8. 3. `schema.ts`, generator, the custom migration. 4. Domain functions. 5. TC10, TC11, README, AGENTS.

**Out of scope:** Commands, repositories, permissions, reads, the module's HTTP (PUR-T03 to T05). Received units, declared units, photos, PO events, a progress projection, amendments and cancel/close, gate, tolerance by decision table.
