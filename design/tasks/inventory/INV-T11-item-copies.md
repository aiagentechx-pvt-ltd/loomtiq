# INV-T11: Schema: item copy and item variant copy, the listener that fills them, and the backfill

Drafted by the task-planner agent (30 Nov 2026). Replaces the earlier INV-T11 (D33, [ADR-0027](../../decisions/0027-item-master-in-master-data.md)): items and variants are now owned by `core/master-data`. Inventory keeps **read-only copies** in its own schema.

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Inventory holds `item_copy` and `item_variant_copy`: the fields master-data owns, in inventory's own schema, so stock queries can join them. A listener that master-data calls inside its own write transaction keeps them current. A function fills them from master-data's feed when a tenant switches inventory on later. Only inventory's `infra/` writes them |
| Contract | MD-T00: `ItemChange`, `ItemData`, `ItemVariantData`, `ItemFeedQuery`, `ItemFeedPage`, `ItemVariantFeedPage`. Inventory imports only `@loomtiq/contracts`, never `@loomtiq/master-data` |
| Generator | `pnpm exec nx run core-inventory:db:generate -- --name item_copy`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file |
| Copy this | `core/master-data/infra/schema.ts` and `item-repository.ts` (MD-T01) for the table shapes. `core/reference/infra/schema.ts` for checks and composite foreign keys. `platform/settings/infra/migrations/0001_row_level_security.sql` for the migration shape. `core/org/tests/policies.spec.ts` for the migration-contains-the-helper-output test. `core/finance-core/tests/integration/isolation.integration.spec.ts` for isolation subjects (without `as never`). `core/reference/project.json`, `vitest.config.ts`, `vitest.integration.config.ts` for the plumbing |
| Depends on | MD-T00 merged and INV-T03p merged. **Not** MD-T01: inventory depends only on the contract, so this task and MD-T01 to MD-T01c may run in parallel (different modules). The cross-module proof (master-data write fills the copy) is the host wiring task, later. The native database |
| Size | Medium, tight: about 420 lines, not counting generated files. If the diff passes 450 lines, stop and tell the planner. **Agreed split point:** the backfill (AC5) moves to its own task, INV-T11c, because nothing else in the chain waits for it |

## Design decisions

1. **Two tables in `inventory`,** both tenant-owned (`ownership: 'tenant'`): the items are shared by every branch.
2. **`inventory.item_copy`.** `uuidV7PrimaryKey` (the id is **master-data's item id**, passed in, not minted here), `standardColumns()`, then `code`, `name`, `base_unit_id` (a checked id to `reference.unit_of_measure`; doc comment as in MD-T01), `base_decimals` (0 up to `itemMasterLimits.baseDecimalsMax`, CHECK), `round_mode` (CHECK from `itemRoundModes`), `active`. Unique key `(tenant_id, id)`.
3. **`inventory.item_variant_copy`.** The same, with `item_id` (composite foreign key `(tenant_id, item_id)` to `item_copy (tenant_id, id)`, `restrict`), `code`, `label`, `sku`, `gtin`, `active`. Unique keys `(tenant_id, id)` and `(tenant_id, item_id, id)`: INV-T12's stock key points at the second.
4. **How the standard columns apply to a copy.** A copy has no history of its own.
   - `created_by`, `created_at`, `updated_by`, `updated_at` and `version` are **the master's values**, copied as given (the contract carries them).
   - `version` is also what decides whether a change applies: an incoming change is applied only if its `version` is **greater than** the stored one. A replayed or out-of-order change is ignored. Equal versions mean nothing changed.
   - Nothing sets them from a `WriteStamp`. No `@loomtiq/write` import in this task.
   - No unique index on `code` in the copy: master-data owns uniqueness. Don't add indexes nothing reads yet (R9); INV-T16 adds the ones the stock explorer needs.
5. **Row-level security:** the exact `rowLevelSecuritySql` output for both tables, ownership `tenant`, in the custom migration.
6. **Repository, `infra/item-copy-repository.ts`.** `upsertItemCopies(tx, tenantId, items)` and `upsertItemVariantCopies(tx, tenantId, variants)`: one multi-row insert each, `onConflictDoUpdate` on the primary key, updating every master-owned column and the audit columns, with `setWhere` that the stored `version` is lower than the incoming one (written with Drizzle's builder, no raw SQL). An empty list does nothing. `findItemCopy(tx, id)` and `findItemVariantCopy(tx, id)` for tests and the later read API. Timestamps from the contract's ISO strings become dates. Rule 2: only `infra/` writes; not exported from `index.ts`.
7. **The listener, `application/apply-item-change.ts`:** `applyItemChange({ tx, tenantId, change })`. It upserts the change's `item` first, then its `variant` if there is one (a variant change carries its item, so a missing parent can't happen). It uses the transaction it is given: master-data's write transaction, with the tenant already set. Same shape as master-data's `ItemChangeListener` (checked structurally by the host's compile). It never opens a transaction and never catches an error: a failed copy rolls the master write back (ADR-0027 §4). Exported from `index.ts` for the host to register.
8. **The backfill, `application/backfill-item-copies.ts`:** `backfillItemCopies({ source, tenantId, inTransaction })` returns `{ items, variants }` (rows read).
   - `source` has `itemPage(query)` and `variantPage(query)` returning the contract's feed pages (the host wires them to master-data's `readItemFeed` and `readItemVariantFeed`, MD-T01c). `inTransaction(work)` runs `work(tx)` in one scoped transaction (the host's choice).
   - It reads **all item pages first, then all variant pages**, following `nextAfterId`. Each page is written in its own transaction through the upserts above, so a long backfill holds no long transaction and can be run again from the start (the version rule makes a re-run harmless).
   - Only the function. The job and when it runs (when a tenant gains inventory) are later work.
9. **Exports from `index.ts`:** `applyItemChange`, `backfillItemCopies` and the types `ItemFeedSource`, `ApplyItemChangeInput`.
10. **No domain file.** The round-mode list and decimal limit come from `@loomtiq/contracts` (MD-T00). INV-T06's `toBaseQuantity` is not changed here; INV-T14 reads the copy.

## The build and test plumbing

`core/inventory` has `db:generate`, but no `integration-test` target, and its `vitest.config.ts` includes `**/*.spec.ts` (integration specs would run as unit tests). `tsconfig.build.json` doesn't exclude `infra/drizzle.config.ts`.

- `project.json`: add the `integration-test` target (copy `core/reference/project.json`, `cwd` `core/inventory`). The build `dependsOn` already has `platform-db`, `platform-decimal`, `platform-quantity` and `core-contracts`; **no new entry**, because this task imports only `@loomtiq/db`, `@loomtiq/contracts` and `drizzle-orm`.
- `tsconfig.build.json`: no new path. Add `infra/drizzle.config.ts` to `exclude`, as `core/reference` does.
- `vitest.config.ts`: copy `core/reference/vitest.config.ts` (excludes `tests/integration/**`). New `vitest.integration.config.ts`: copy `core/reference/vitest.integration.config.ts`.
- No change to `tsconfig.base.json` or `pnpm-lock.yaml`.

## Files

Create: `infra/item-copy-repository.ts`, `application/apply-item-change.ts`, `application/backfill-item-copies.ts`, `vitest.integration.config.ts`, `tests/policies.spec.ts`, `tests/integration/item-copy.integration.spec.ts`, `tests/integration/item-copy-fixtures.ts` (builders for `ItemData` and `ItemVariantData` with neutral sample values); generated `infra/migrations/0000_item_copy.sql`, `0001_row_level_security.sql` (custom) and `meta/`.
Change: `infra/schema.ts`, `index.ts`, `project.json`, `tsconfig.build.json`, `vitest.config.ts`, `README.md` (glossary: item copy, listener, backfill, checked id; troubleshooting row: "an item is missing in inventory: run the backfill"), `AGENTS.md` (copies are written only by the listener and the backfill, never by hand; the master is in `core/master-data`).
Don't touch: `core/contracts`, `core/master-data`, `core/reference`, any `platform/*`, `tsconfig.base.json`, any merged migration, INV-T06 and INV-T07 files and specs.

## Acceptance criteria and checks

Name each test `INV-T11 TC<n>` plus the behaviour. Integration tests use `useTestDatabase`, the two-tenant fixture, `asUser`, `postgresCode` and `expectCheckViolation` from `@loomtiq/testing`. Neutral sample items only (rule 8).

- **AC1** *Given* clean `dist` folders, *when* `core-inventory` builds, *then* it passes.
  - **TC1** (manual) Delete the `dist` folders of `core-inventory`, `platform-db`, `platform-decimal`, `platform-quantity` and `core-contracts`. Run `pnpm exec nx run core-inventory:build --skip-nx-cache`. It builds all of them.
- **AC2** *Given* a change from master-data, *when* the listener applies it, *then* the copy holds what master-data sent.
  - **TC2** (integration) `applyItemChange` with `{ item, variant }` stores both. Every field, including `version`, `created_by` and `updated_at`, equals the master's. The variant's item is the stored item copy.
  - **TC3** (integration) Applying a change with a higher `version` updates the row. The same version again changes nothing. A lower version (an old message) is ignored. A variant change with a new item `version` updates the item copy too.
  - **TC4** (integration) A variant change whose item has no copy yet creates the item copy and the variant copy (no foreign-key error).
  - **TC5** (integration) An error from the database (for example a `round_mode` of `floor`, written by building a bad change by hand) surfaces. Nothing is caught.
- **AC3** *Given* copy tables, *when* values break a rule, *then* the database refuses.
  - **TC6** (integration) Direct inserts: `round_mode` `floor` and `base_decimals` 7 are refused (`23514`); a variant copy naming a missing item copy is refused (`23503`); deleting an item copy that has a variant copy is refused with `23001` (`restrict_violation`).
- **AC4** *Given* two tenants, *when* one reads or writes the other's copies, *then* the database stops it (rule 1).
  - **TC7** (integration) `defineTenantIsolation` for `inventory.item_copy`; **TC8** the same for `inventory.item_variant_copy` (its subject inserts its own item copy first; each update is a typed update of `name` or `label` with `returning`; keep helpers under 10 lines, jscpd).
  - **TC9** (integration) `applyItemChange` called with the other tenant's `tenantId` inside a session of tenant A is refused (`expectCheckViolation`).
- **AC5** *Given* a master-data feed, *when* the backfill runs, *then* every item and variant is copied once, in bounded pages. (Moves to INV-T11c if the size rule trips.)
  - **TC10** (integration) A fake source with 5 items and 7 variants (one inactive each), page size 2: the function returns `{ items: 5, variants: 7 }`, all rows exist with the master's values, and the source was asked for items only until it ran out, then for variants.
  - **TC11** (integration) Running it twice gives the same rows and no changed `updated_at`.
  - **TC12** (integration) The source fails on its third page: the error surfaces, the rows of the earlier pages stay, and a second run completes the job.
  - **TC13** (unit) With a source that returns no rows, nothing is written and `{ items: 0, variants: 0 }` comes back.
- **AC6** *Given* the migrations, *when* the database is built, *then* both tables have forced row-level security.
  - **TC14** (unit) The `.sql` files in `infra/migrations` contain `rowLevelSecuritySql` output for both tables, ownership `tenant`.
  - **TC15** (manual) `pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`. Both tables are listed as forced and tenant-restricted. A second `db:migrate` applies nothing.
- **AC7** *Given* the module boundary, *then* inventory never imports master-data, and no other module writes these tables.
  - **TC16** (unit or lint) `git grep -n "@loomtiq/master-data" -- core/inventory` prints nothing. `pnpm exec nx run platform-write:test` (the architecture spec) passes.
- **AC8** Checks
  - **TC17** `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`, and lint, typecheck and unit tests of `core-inventory` pass. The INV-T06 and INV-T07 specs are unchanged.
  - **TC18** `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` pass. Every export is used by the listener or the backfill, or re-exported from `index.ts`. If knip reports one as unused, stop and ask.

## Do (in order)

1. Confirm MD-T00 and INV-T03p are merged and `core-inventory:build` passes.
2. The plumbing; run TC1 first.
3. Failing unit tests TC13, TC14; then failing integration tests TC2 to TC12; then `schema.ts`, `db:generate`, the custom migration, the repository, the listener, the backfill.
4. TC1, TC15, TC17, TC18.
5. `README.md` and `AGENTS.md`.

## Out of scope

The job that runs the backfill and the entitlement trigger; the host wiring of the listener and the feed (a later host task; the host should register the listener only for tenants that have inventory, a remaining question, Q-C); a cross-module test (master-data write fills the copy: the host task); variant axes; item class and tracking policy (inventory data keyed by the item id, a later task); the item-level negative-stock rule; wiring `base_decimals` and `round_mode` into `toBaseQuantity` (INV-T14); any read API or screen; indexes for search and sort (INV-T16); an audit row for a copy write (the master write's audit covers the change).
