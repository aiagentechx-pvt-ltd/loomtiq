# INV-T12b: Schema: balance

Drafted by the task-planner agent (30 Nov 2026). The second half of the earlier INV-T12.

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | The current quantity at each stock key is stored, in the item's base unit, with the hard-reserved part. Rows are isolated by branch and tenant in the database. Balances are a stored sum of the ledger, written only by the posting in the same transaction as the ledger lines |
| Contract | None changed. `StockLine.onHand` and `reserved` (`quantitySchema`: a decimal string and a unit) in `core/contracts/src/inventory-read.ts` are what this feeds. Rule 3: a quantity never leaves the repository without its unit |
| Generator | `pnpm exec nx run core-inventory:db:generate -- --name balance`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file |
| Copy this | `core/reference/infra/schema.ts` `unitConversion` for `quantityColumn` and a check on a decimal column. `core/inventory/infra/schema.ts` and `stock-key-repository.ts` (INV-T12) for keys and style. `platform/testing/tests/integration/isolation.integration.spec.ts` `lotSubject` for a branch-owned subject |
| Depends on | INV-T12 merged |
| Size | Small to medium: about 240 lines, not counting generated files. If the diff passes 450 lines, stop and tell the planner |

## The build plumbing this task adds

The schema imports `quantityColumn` from `@loomtiq/quantity/columns`.

- `tsconfig.build.json`: add `@loomtiq/quantity/columns` to `platform/quantity/dist/columns.d.ts` (copy `core/reference/tsconfig.build.json`).
- `project.json`: no change (`platform-quantity` is already in the build `dependsOn`).
- Check the build from clean `dist` folders (TC1).

## Design decisions

1. **`inventory.balance`, branch-owned** (`ownership: 'branch'`): `standardColumns()` (its `version` is the counter of design §6.13) and `branchScopeColumns()`, then:
   - `stock_key_id` (uuid, not null) and `stripe` (integer, not null, default 0, at least 0). Primary key `(tenant_id, stock_key_id, stripe)`. Design §9 has `(stock_key_id, stripe)`; `tenant_id` is added because the foreign key is composite (ADR-0016 §3), and this key then serves as its index. A stripe lets a busy key be split into several rows (design §6.13). The column ships now so the key doesn't change if INV-T04 says to stripe (the owner: T12 doesn't wait for INV-T04). Nothing writes a stripe other than 0 yet;
   - composite foreign key `(tenant_id, stock_key_id, branch_id)` to `stock_key (tenant_id, id, branch_id)`: the copy of the branch cannot disagree with the key's;
   - `qty_base` (`quantityColumn`, not null, default 0): the quantity in the item's **base unit**. There is **no unit column**: the unit is the item copy's `base_unit_id`, read through the stock key (the owner confirmed). The repository never returns the number without that unit id (rule 3);
   - `reserved_base` (`quantityColumn`, not null, default 0, CHECK at least 0): the hard-reserved part. Nothing writes it before milestone M3; it exists because INV-T14's decrement condition uses it (design §6.13);
   - **no check that `qty_base` is at least 0.** Design §6.13 allows negative stock for named location types (such as production). The guard is the conditional decrement in the posting (INV-T14), not a table constraint;
   - no `qty_secondary` (catch weight, a later milestone).
2. **How a balance relates to the ledger (rule 7, design §6.13).**
   - The ledger (INV-T13) is the truth. A balance is a stored sum, not a second truth: for every stock key, `qty_base` summed over its stripes equals the base quantity of all ledger lines into the key minus all lines out of it.
   - A balance is written only by the posting (INV-T14), in the **same transaction** as the ledger lines. Nothing else writes it.
   - A virtual location (`supplier`, `adjustment` and the rest of `virtualLocationTypes`) has **no balance row**. Only the conservation check reads those, from the ledger.
   - The reconciliation test, which sums the ledger and compares each balance, arrives with INV-T13 and T14. This task ships the table, not the check.
3. **No balance write function in this task** (the owner confirmed). The increase (an upsert) and the conditional decrement belong to the posting, in the reviewed `posting.sql-escape.ts` (design §8), written and tested with it. Shipping them now would add functions with no caller (R9). The tests in this task put balance rows in with the query builder.
4. **Repository, `infra/balance-repository.ts`:** `readBalances(tx, stockKeyIds)`, one query for all ids (R23), joining the stock key and the item copy in the same schema (ADR-0027: joins stay inside the module). It returns, in stock-key-id order, `{ stockKeyId, baseUnitId, onHand, reserved }`: the stripes summed, exact decimal strings, with the unit id beside them. A key with no balance row is absent (the caller reads absent as zero). The unit id is turned into a code by the read API (INV-T16) through `@loomtiq/reference`.
5. **Row-level security:** the exact `rowLevelSecuritySql` output for `balance`, ownership `branch`; `tests/policies.spec.ts` gets the block.
6. **Not append-only**, as `stock_key`.

## Files

Create: `infra/balance-repository.ts`, `tests/integration/balance.integration.spec.ts`; generated `infra/migrations/0006_balance.sql`, `0007_row_level_security.sql` (custom) and `meta/`.
Change: `infra/schema.ts`, `tests/policies.spec.ts`, `tsconfig.build.json`, `README.md` (glossary: balance, stripe, base unit, the ledger-versus-balance rule; troubleshooting row for "balance differs from the ledger"), `AGENTS.md` (only the posting writes balances).
Don't touch: `project.json`, `vitest*.config.ts`, `core/contracts`, any other module, any merged migration.

## Acceptance criteria and checks

Name each test `INV-T12b TC<n>` plus the behaviour. Neutral sample values (rule 8). No `as never` (R14).

- **AC1** *Given* clean `dist` folders, *when* `core-inventory` builds, *then* it passes.
  - **TC1** (manual) The same clean-build command as INV-T12 TC1.
- **AC2** *Given* balance rows, *when* they are read, *then* sums are exact and carry their unit.
  - **TC2** (integration) Two stripes of one key with `0.1` and `0.2` give `onHand` `0.3`, as a string, with the item copy's `baseUnitId`. A key with no balance row is absent from the result. Results come back in stock-key-id order.
  - **TC3** (integration) A negative `qty_base` is stored (negative stock is allowed). A negative `reserved_base` is refused (`23514`).
  - **TC4** (integration) Ten stock keys are read with one database query (assert the repository issues one statement).
- **AC3** *Given* a balance, *when* it names things that do not fit together, *then* the database refuses.
  - **TC5** (integration) A balance whose `branch_id` differs from its stock key's, and a balance for a stock key that does not exist, are each refused (`23503`). A negative `stripe` is refused (`23514`). A second row with the same key and stripe is refused (`23505`).
- **AC4** *Given* two tenants and two branches, *when* one reads or writes the other's balances, *then* the database stops it (rule 1).
  - **TC6** (integration) `defineTenantIsolation` for `inventory.balance`, ownership `branch`. The subject inserts its own item copy, location, stock key and balance first; its update is a typed update of `reserved_base` with `returning`.
  - **TC7** (integration) The branch user of `branches[0]` cannot read, and cannot insert, a balance of `branches[1]` of the same tenant.
- **AC5** *Given* the migrations, *when* the database is built, *then* the table has forced row-level security.
  - **TC8** (unit) `tests/policies.spec.ts` finds the `balance` block with ownership `branch`.
  - **TC9** (manual) `pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`. `inventory.balance` is listed as forced and restricted by tenant and branch. A second `db:migrate` applies nothing.
- **AC6** *Given* history, *when* someone tries to delete a stock key that has a balance, *then* it is refused (rule 7).
  - **TC10** (integration) Deleting a stock key that has a balance fails with `23001` (`restrict_violation`).
- **AC7** Checks
  - **TC11** `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`, lint, typecheck and unit tests of `core-inventory`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`. All earlier INV-T11 to T12 specs are unchanged. If knip reports `readBalances` as unused (its first caller is INV-T16), stop and ask.

## Do (in order)

1. Confirm INV-T12 is merged and its tests pass.
2. The plumbing; run TC1.
3. Failing unit test TC8; failing integration tests TC2 to TC7 and TC10; then `schema.ts`, `db:generate`, the custom migration, `balance-repository.ts`.
4. TC1, TC9, TC11, then `README.md` and `AGENTS.md`.

## Out of scope

Every write to a balance (the increase and the conditional decrement: INV-T14, `posting.sql-escape.ts`); the ledger and movement tables (INV-T13); the reconciliation test (T13 and T14); striping logic and the stripe choice (INV-T04 and later); `qty_secondary`; balance snapshots; reservations; negative-stock rules per location type (tracking policy); read queries for the stock explorer (INV-T16).
