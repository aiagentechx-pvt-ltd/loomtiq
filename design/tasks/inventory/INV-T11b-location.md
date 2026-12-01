# INV-T11b: Schema: location

Drafted by the task-planner agent (30 Nov 2026). The location half of the earlier INV-T11. Locations stay in inventory (ADR-0027 consequences).

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | The tree of places where stock sits is stored per branch, with the fixed core location type on every row. Rows are isolated by branch and tenant in the database and are never deleted |
| Contract | None changed. `StockLine.location {id, code, type, path}` in `core/contracts/src/inventory-read.ts`: `code`, `location_type` and `path` below feed it. Types are those in `domain/location-type.ts` (`locationTypes`, `physicalLocationTypes`, `virtualLocationTypes`): reuse them (R10) |
| Generator | `pnpm exec nx run core-inventory:db:generate -- --name location`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file |
| Copy this | `core/inventory/infra/schema.ts` (INV-T11: tenant columns, checks, composite foreign keys). `core/finance-core/infra/schema.ts` `accountGroup` for a self-referencing tree. `platform/testing/tests/integration/isolation.integration.spec.ts` `lotSubject` for a branch-owned isolation subject. `core/inventory/tests/policies.spec.ts` (INV-T11) |
| Depends on | INV-T11 merged |
| Size | Small to medium: about 270 lines, not counting generated files. If the diff passes 450 lines, stop and tell the planner |

## The build plumbing this task adds

`branchScopeColumns()` is imported from `@loomtiq/tenancy`, which `core-inventory` doesn't build against yet.

- `tsconfig.build.json`: add `@loomtiq/tenancy` to `platform/tenancy/dist/index.d.ts`.
- `project.json`: add `platform-tenancy` to the build `dependsOn` projects.
- Check `core-inventory:build` from clean `dist` folders (TC12).

## Design decisions

1. **`inventory.location`, branch-owned** (`ownership: 'branch'`): `uuidV7PrimaryKey`, `standardColumns()` and `branchScopeColumns()`. No company column (the tenancy README, design note 2).
2. **Columns:**
   - `branch_id`: a **checked id** to `org.branch` (ADR-0016 as amended). A doc comment names the owner, as `core/workforce/infra/schema.ts` does. The write path will check it through `@loomtiq/org`;
   - `parent_id` (uuid, null for a root);
   - `location_type` (text, not null, CHECK from `locationTypes`);
   - `code`: 1 to 40 characters, starts with a letter or digit, then letters, digits, `.`, `_` or `-`. No `/`, because the path uses it. A database CHECK enforces it (the owner accepted the rule);
   - `name` (1 to 200 characters);
   - `path` (text, not null, at most 400 characters): the codes from the root to this location joined by `/`, for subtree queries (design §9). A root's path is its code. It comes from the pure function in point 5, never typed by hand;
   - `active` (boolean, not null, default true).
3. **Keys and indexes:**
   - unique `(tenant_id, id)` and unique `(tenant_id, branch_id, id)`: INV-T12's stock key points at the second one, so its location is always in its own branch;
   - the parent foreign key is `(tenant_id, branch_id, parent_id)` to `(tenant_id, branch_id, id)`, `restrict`: a parent is always in the same branch;
   - unique `(tenant_id, branch_id, lower(path))`: one code per parent, ignoring case;
   - index `(tenant_id, branch_id, parent_id)` for reading one level of the tree;
   - a **partial unique index** on `(tenant_id, branch_id, location_type)` where the type is one of `virtualLocationTypes` or `in_transit`: at most one of each per branch. Build the list from the constants, not copied literals. Other types (a branch has many `storage` locations) have no such limit.
4. **Creating the virtual and `in_transit` locations is not in this task.** The posting (INV-T14) creates them lazily, when it first needs one (the owner's answer, Q7). The index only guarantees "at most one", so two postings racing can't make two.
5. **Domain, `domain/location-path.ts`:** `locationPath(parentPath, code)`, pure, returns the path or throws an error naming the code (R16) when the code has a `/` or is blank. The code rule is one named constant (R8) shared with the CHECK. Exported through the barrels: INV-T14 calls it.
6. **Repository, `infra/location-repository.ts`:** `insertLocation` and `findLocation`, same limits as the other repositories (no delete, no update, not exported from `index.ts`). Nothing in the chain calls them yet except tests and INV-T12's tests; if knip reports them as unused, stop and ask.
7. **Row-level security:** the exact `rowLevelSecuritySql({ schema: 'inventory', table: 'location', ownership: 'branch' })` output, printed by a throwaway script. `tests/policies.spec.ts` (INV-T11) gets the location block.

## Files

Create: `domain/location-path.ts`, `infra/location-repository.ts`, `tests/location-path.spec.ts`, `tests/integration/location.integration.spec.ts`; generated `infra/migrations/0002_location.sql`, `0003_row_level_security.sql` (custom) and `meta/`.
Change: `infra/schema.ts`, `domain/index.ts` and `index.ts` (export `locationPath`), `tests/policies.spec.ts`, `project.json`, `tsconfig.build.json`, `README.md` (glossary: location, location type, path; the one-virtual-location-per-branch rule), `AGENTS.md` only if a rule changed.
Don't touch: `vitest*.config.ts`, `core/contracts`, any other module, any merged migration.

## Acceptance criteria and checks

Name each test `INV-T11b TC<n>` plus the behaviour. Use neutral sample places (`main`, `rack_a`, `bin_01`): no industry words (rule 8). **The fixture, checked in code:** `twoTenantFixture` gives each tenant two branches (`tenant.branches[0]` and `[1]`) and a branch-assigned user for each (`tenant.users.branch[0]` belongs to `branches[0]`, `[1]` to `branches[1]`). The scope resolver is the in-memory `fixtureScopeResolver`, so the two-branch tests need no extra setup.

- **AC1** *Given* a parent location, *when* a child is stored, *then* the child's path is the parent's path, `/`, and its own code.
  - **TC1** (unit) `locationPath(null, 'main')` is `main`. `locationPath('main/rack_a', 'bin_01')` is `main/rack_a/bin_01`. A code with `/`, an empty code and a code with a space each throw, naming the code.
  - **TC2** (integration) A root, a child and a grandchild are stored with `locationPath` and read back with those paths. Every value in `locationTypes` is accepted.
- **AC2** *Given* locations, *when* a rule is broken, *then* the database refuses.
  - **TC3** (integration) The same path twice in one branch is refused (`23505`, case-insensitive). The same path in another branch is allowed.
  - **TC4** (integration) A child whose parent is in another branch is refused (`23503`). So is a parent that does not exist.
  - **TC5** (integration) A `location_type` of `shelf`, a code with `/` and a 41-character code are each refused (`23514`).
  - **TC6** (integration) A second `supplier` location in one branch is refused (`23505`), likewise `in_transit`. A `supplier` in another branch is allowed. Two `storage` locations in one branch are allowed.
- **AC3** *Given* two tenants and two branches, *when* one reads or writes another's rows, *then* the database stops it (rule 1).
  - **TC7** (integration) `defineTenantIsolation` for `inventory.location`, ownership `branch` (copy `lotSubject`; the foreign insert claims the other tenant).
  - **TC8** (integration) The branch user of `branches[0]` cannot read, and cannot insert, a location of `branches[1]` of the same tenant (`expectHidden`, `expectCheckViolation`). The corporate user sees both.
- **AC4** *Given* the migrations, *when* the database is built, *then* the table has forced row-level security.
  - **TC9** (unit) `tests/policies.spec.ts` finds the location block with ownership `branch`.
  - **TC10** (manual) `pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`. `inventory.location` is listed as forced and restricted by tenant and branch. A second `db:migrate` applies nothing.
- **AC5** *Given* a location with a child, *when* someone tries to delete it, *then* it is refused (rule 7).
  - **TC11** (integration) Deleting a parent that has a child fails with `23001` (`restrict_violation`).
- **AC6** Checks
  - **TC12** `core-inventory:build` from clean `dist` folders (the list in INV-T11 TC1 plus `platform-tenancy`); `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`; lint, typecheck and unit tests; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`. The INV-T11 specs are unchanged.

## Do (in order)

1. Confirm INV-T11 is merged and its tests pass.
2. The plumbing (tenancy path and `dependsOn`).
3. Failing unit tests TC1, TC9; then `domain/location-path.ts`.
4. Failing integration tests TC2 to TC8 and TC11; then `schema.ts`, `db:generate`, the custom migration, `location-repository.ts`.
5. TC10, TC12, then `README.md`.

## Out of scope

Creating the virtual and `in_transit` locations (INV-T14, lazily); a `subcontractor` location per vendor; store class and the item classes a store may hold (ADR-0011 §5, pack data); capacity (design §6.8); level names from settings; renaming or moving a location (it would rewrite every path below it: its own task); the check that `branch_id` is a real branch (the write path); any command, endpoint or screen.
