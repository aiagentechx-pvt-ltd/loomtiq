# MD-T01: Schema: item and item variant (and the build and test plumbing for `core/master-data`)

Drafted by the task-planner agent (30 Nov 2026). Supersedes the item part of the earlier INV-T11 (D33, ADR-0027).

**The write path for these tables is split over three tasks, because the whole would be about 700 lines:**

- **MD-T01** (this file): the plumbing, the two tables, their repository and the isolation proofs.
- **MD-T01b**: the create and update commands for items, the permissions and the "item changed" listener port.
- **MD-T01c**: the create and update commands for variants, and the paged feed a module reads to fill its copy.

| Field | Value |
| --- | --- |
| Module | `core/master-data` only |
| Goal | Items and their variants are stored in the `master_data` Postgres schema. Rows are isolated by tenant in the database and never deleted. Each item holds its base unit (a checked id), its decimal places and its rounding rule |
| Contract | MD-T00: `itemMasterLimits`, `itemRoundModes`, `ItemData`, `ItemVariantData`. This task stores what those describe |
| Generator | `pnpm exec nx run core-master-data:db:generate -- --name item_and_variant`, then `pnpm exec nx run core-master-data:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file. drizzle-kit gives the numbers (the next ones are `0001` and `0002`, after the existing `0000_schema_comment`) |
| Copy this | `core/reference/infra/schema.ts` (`unitOfMeasure`, `unitConversion`: standard columns, the `(tenant_id, id)` unique key, a case-insensitive code index, checks, a composite foreign key) and `core/reference/infra/repository.ts` (`insertUnit`, `findUnit`, `updateUnit`). `platform/settings/infra/migrations/0001_row_level_security.sql` for the migration shape. `core/org/tests/policies.spec.ts` for the migration-contains-the-helper-output test. `core/finance-core/tests/integration/isolation.integration.spec.ts` for isolation subjects, but not its `as never` (R14). `core/reference/project.json`, `tsconfig.build.json`, `vitest.config.ts`, `vitest.integration.config.ts` for the plumbing |
| Depends on | MD-T00 merged. INV-T03p merged, for the `@loomtiq/write` alias layout. The native database |
| Size | Medium, tight: about 400 lines, not counting generated migrations. If the diff passes 450 lines, stop and tell the planner |

## Design decisions

1. **Two tables in the `master_data` schema,** both tenant-owned (`ownership: 'tenant'`). An item is shared by every branch.
2. **`master_data.item`.** `uuidV7PrimaryKey`, `standardColumns()`, then:
   - `code` (text, unique per tenant ignoring case, 1 to 40 characters);
   - `name` (text, 1 to 200 characters after trimming);
   - `base_unit_id` (uuid, not null): a **checked id** to `reference.unit_of_measure` (ADR-0016 as amended, D30). A doc comment on the column names the owner, as on `core/workforce/infra/schema.ts` `employee`. The write path (MD-T01b) checks it;
   - `base_decimals` (integer, not null, 0 up to `itemMasterLimits.baseDecimalsMax`);
   - `round_mode` (text, not null, default `half-up`, CHECK from `itemRoundModes`);
   - `active` (boolean, not null, default true). Items are deactivated, never deleted (rule 7);
   - unique key `(tenant_id, id)`.
3. **`master_data.item_variant`.** `uuidV7PrimaryKey`, `standardColumns()`, then:
   - `item_id` (uuid, not null) with the composite foreign key `(tenant_id, item_id)` to `item (tenant_id, id)`, `on delete restrict`;
   - `code` (unique per item ignoring case), `label` (1 to 200 characters), `sku` (null, at most 40, indexed, not unique), `gtin` (null, 8 or 12 to 14 digits, unique per tenant where not null), `active`;
   - unique keys `(tenant_id, id)` and `(tenant_id, item_id, id)`. The second helps modules that copy variants keep the item and variant together;
   - the unique index on `(tenant_id, item_id, lower(code))` also serves as the foreign key's index.
4. **Enumerated columns are text with a CHECK built from the list** (`platform/db/AGENTS.md`). No helper exists. Write one small local helper in `infra/schema.ts`. If drizzle-kit renders bind parameters in the check, build the literal list text from the constant (our own values, never user input). If the `no-raw-sql` lint rule rejects that, stop and tell the planner.
5. **Repository, `infra/item-repository.ts`:** `insertItem`, `findItem`, `updateItem` (the version-guarded update, as `updateUnit`), `insertVariant`, `findVariant`, `updateVariant`. Each takes the scoped transaction and a `WriteStamp`. No delete function (rule 7). Not exported from `index.ts` (rule 2).
6. **Not in this task:** variant axes (deferred), item class and tracking policy (ADR-0027 §2: tracking policy is inventory data keyed by the item id).
7. **Row-level security:** the exact output of `rowLevelSecuritySql({ schema: 'master_data', table, ownership: 'tenant' })` for both tables, printed by a throwaway script you don't commit.

## The build and test plumbing (what `core/master-data` has and lacks)

Today it has `db:generate`, a `tsconfig.build.json` that excludes `infra/drizzle.config.ts`, and the paths and `dependsOn` for `platform-db`, `platform-tenancy` and `platform-auth`. It has no `integration-test` target, no `vitest.integration.config.ts`, and a `vitest.config.ts` with no exclusion for integration specs.

- `project.json`: add the `integration-test` target (copy `core/reference/project.json`, `cwd` `core/master-data`). Add `platform-audit`, `platform-write` and `core-contracts` to the build `dependsOn`.
- `tsconfig.build.json`: add `@loomtiq/audit` to `platform/audit/dist/src/index.d.ts`, `@loomtiq/write` to `platform/write/dist/src/index.d.ts` (the layout INV-T03p leaves; check `core/finance-core/tsconfig.build.json`) and `@loomtiq/contracts` to `core/contracts/dist/index.d.ts`. (`write`'s declaration files import `audit`, `auth` and `tenancy`: the last two are already mapped.)
- `vitest.config.ts`: copy `core/reference/vitest.config.ts` (excludes `tests/integration/**`). New `vitest.integration.config.ts`: copy `core/reference/vitest.integration.config.ts`.
- No change to `tsconfig.base.json` or `pnpm-lock.yaml`. No new dependency.

## Files

Create: `infra/item-repository.ts`, `vitest.integration.config.ts`, `tests/policies.spec.ts`, `tests/integration/item.integration.spec.ts`; generated `infra/migrations/0001_item_and_variant.sql`, `0002_row_level_security.sql` (custom) and `meta/` (never hand-edit).
Change: `infra/schema.ts` (keep `masterData`; add the two tables), `project.json`, `tsconfig.build.json`, `vitest.config.ts`, `tests/schema.spec.ts` (the new table names), `README.md` (glossary: item, variant, base unit, checked id; troubleshooting row for "migration fails on a foreign key to another module's schema"), `AGENTS.md` (only `infra/` writes the tables; ids of other modules are checked, not foreign keys).
Don't touch: `core/contracts`, `core/reference`, any `platform/*`, any merged migration, the existing permissions.

## Acceptance criteria and checks

Name each test `MD-T01 TC<n>` plus the behaviour. Integration tests use `useTestDatabase`, the two-tenant fixture, `asUser`, `postgresCode` and `expectCheckViolation` from `@loomtiq/testing`. Use neutral sample items (a "bolt", a "label"): no industry words (rule 8).

- **AC1** *Given* clean `dist` folders, *when* `core-master-data` builds, *then* it passes.
  - **TC1** (manual) Delete the `dist` folders of `core-master-data`, `platform-db`, `platform-tenancy`, `platform-auth`, `platform-audit`, `platform-write` and `core-contracts`. Run `pnpm exec nx run core-master-data:build --skip-nx-cache`. It builds all of them and passes. A missing alias or `dependsOn` entry shows as "Cannot find module".
- **AC2** *Given* an item, *when* it is stored and read back, *then* values come back exact and an invalid or duplicate item is refused by the database.
  - **TC2** (integration) Insert and read an item. Values, `version` 1 and the standard columns come back.
  - **TC3** (integration) A second item whose code differs only in letter case is refused (`23505`). The same code in the other tenant is allowed.
  - **TC4** (integration) `base_decimals` of 7, a `round_mode` of `floor`, a blank code, a 41-character code and a blank name are each refused (`23514`).
  - **TC5** (unit) The CHECK lists and limits equal the contract's: `itemRoundModes` and `itemMasterLimits.baseDecimalsMax` are what the schema file uses (read the table config with `getTableConfig`).
- **AC3** *Given* variants, *when* they are stored, *then* each belongs to one item of the same tenant.
  - **TC6** (integration) A variant naming a missing item, or an item of the other tenant, is refused (`23503`).
  - **TC7** (integration) The same variant code twice under one item is refused (case-insensitive). The same code under another item is allowed.
  - **TC8** (integration) Two variants with no GTIN are allowed. A repeated GTIN in one tenant is refused. A 9-digit GTIN is refused (`23514`). The same SKU on two variants is allowed.
- **AC4** *Given* two tenants, *when* one reads or writes the other's rows, *then* the database stops it (rule 1).
  - **TC9** (integration) `defineTenantIsolation` for `master_data.item`.
  - **TC10** (integration) `defineTenantIsolation` for `master_data.item_variant`. The subject inserts its own item first. Each subject's update is a typed update of `name` or `label` with `returning`. Keep each helper under 10 lines so jscpd doesn't flag clones.
- **AC5** *Given* the migrations, *when* the database is built, *then* both tables have forced row-level security.
  - **TC11** (unit) The `.sql` files in `infra/migrations` contain `rowLevelSecuritySql` output for both tables, ownership `tenant` (copy `core/org/tests/policies.spec.ts`).
  - **TC12** (manual) `pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`. Both tables are listed as forced and tenant-restricted. A second `db:migrate` applies nothing.
- **AC6** *Given* an item with a variant, *when* someone tries to delete the item, *then* it is refused (rule 7).
  - **TC13** (integration) Deleting an item that has a variant fails with `23001` (`restrict_violation`: the key is `ON DELETE RESTRICT`). The repository has no delete function (check in review).
- **AC7** Checks
  - **TC14** `pnpm exec nx run core-master-data:integration-test --skip-nx-cache`, and lint, typecheck and unit tests of `core-master-data`, pass. The existing `name.spec.ts` and `schema.spec.ts` cases are unchanged.
  - **TC15** `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` pass. **Knip note:** the repository's first callers are MD-T01b and MD-T01c. If knip reports the repository or table exports as unused here, stop and tell the planner. The fallback is to land MD-T01 and MD-T01b in one pull request, as two commits. Don't add a baseline or a `knip.json` entry.

## Do (in order)

1. Confirm INV-T03p and MD-T00 are merged and `core-master-data:build` passes.
2. The plumbing; run TC1 first.
3. Failing unit tests TC5, TC11; then failing integration tests TC2 to TC10 and TC13; then `schema.ts`, `db:generate`, the custom migration, then `item-repository.ts`.
4. TC1, TC12, TC14, TC15.
5. `README.md` and `AGENTS.md`.

## Out of scope

Commands, permissions and the listener (MD-T01b); variant commands and the feed (MD-T01c); screens, lookups, lists and import (a later MD-T02); variant axes; item class; tracking policy; where-used blocks on deactivating an item (providers come from the modules that use items); the rule that the base unit can't change once stock exists (a later write-path rule, owner's answer Q1); a follow-up outside this chain: `core/reference`'s `unit_conversion.item_id` has no check that the item exists. That check needs master-data's read through its `index.ts` and is a separate task in `core/reference`.
