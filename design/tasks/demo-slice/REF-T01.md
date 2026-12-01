# REF-T01: `isActiveUnit` and `readUnitCodes`

| Field | Value |
| --- | --- |
| Module | `core/reference` only |
| Goal | The host can answer "is this unit active?" (master data needs it to create items) and turn unit ids into unit codes (inventory needs them to show and convert quantities) |
| Contract | None changed. `core/master-data`'s `MasterDataWriteDeps.isActiveUnit: (tx, unitId) => Promise<boolean>` is the shape |
| Generator | None. No table change |
| Copy this | `core/reference/infra/repository.ts` (`findUnit`) and `core/reference/application/units.ts` for style; `core/reference/tests/integration/` for the fixture |
| Depends on | Nothing |
| Size | Small: about 70 lines of source (stop at 150) |

**Design decisions**
1. `isActiveUnit(tx, unitId)`: true when the unit exists in the caller's tenant and is active. A unit of another tenant is false (the row-level policy hides it). It is an existence check, so no error.
2. `readUnitCodes(tx, unitIds)`: one query for all ids (R23). Returns `ReadonlyMap<string, string>` of id to unit code. An unknown id is absent. Inactive units are included (a stock key may hold a unit that was later retired).
3. Both take the caller's transaction and are exported from `index.ts` (that is their caller: the host wiring).

**Files:** Create `application/unit-lookup.ts`, `tests/integration/unit-lookup.integration.spec.ts`. Change `infra/repository.ts` (the two queries), `index.ts`, `README.md` (glossary line, one troubleshooting row: "a unit is missing from `readUnitCodes`" means it belongs to another tenant). Don't touch `infra/schema.ts` or any migration.

**Acceptance criteria and tests** (`REF-T01 TC<n>`)
- **AC1** *Given* units, *when* asked if active, *then* the answer follows the row.
  - **TC1** (integration) An active unit is true. A deactivated unit is false. A random UUID is false.
  - **TC2** (integration) A unit of the other tenant is false (use the two-tenant fixture).
- **AC2** *Given* several ids, *when* codes are read, *then* one map comes back.
  - **TC3** (integration) Three known ids and one unknown give three entries; the unknown is absent; an inactive unit is present.
  - **TC4** (integration) Ten ids are read with one statement (assert the statement count).
  - **TC5** (integration) An empty list returns an empty map and runs no query.
- **AC3** Checks.
  - **TC6** (manual) `pnpm exec nx run core-reference:lint`, `:typecheck`, `:test`; `pnpm db:setup:native`, then `pnpm exec nx run core-reference:integration-test --skip-nx-cache`; clean build; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Do:** 1. Failing TC1 to TC5. 2. Queries, functions, exports. 3. TC6, README.

**Out of scope:** Unit conversion reads. A unit-by-code lookup (the seed uses `listUnits`). Wiring (HOST-1).
