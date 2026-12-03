# PACK-T03: Paints pack, tracking topics only

| Field | Value |
| --- | --- |
| Module | `packs/industry/paints` (new folder, data only) |
| Goal | The paint-drum scenario has its lot attributes and handling-unit types as data, with no core change |
| Contract | INV-M2-T05's topics |
| Generator | None (there is no pack generator; `tools/workspace-plugin/generators.json` has only `@loomtiq/module`) |
| Copy this | `packs/industry/apparel/project.json`, `pack.json`, `CHANGELOG.md` and `i18n/en.json` |
| Depends on | INV-M2-T05; **M2-Q2 and M2-Q3 answered** |
| Size | Small: data only, about 100 lines |

**Design decisions**
1. `project.json`: name `pack-paints`, tags `tier:pack`, `runtime:universal`. `pack.json`: id `paints`, version `0.1.0`.
2. Draft contents:
   - lot attributes `viscosity`, `density`, `colour_difference`, `solids_percent`, `voc` (decimal, units as the owner names them);
   - types `can`, `drum` (max 1 key), `ibc` (1), `pallet` (contains handling units).
3. **No `stock-states` topic.** The host keeps the apparel stock states (M5 adds paints'). The acceptance spec loads only the tracking topics from this pack (HOST-4's loader takes a pack root).

**Files:** create `packs/industry/paints/project.json`, `pack.json`, `CHANGELOG.md`, `i18n/en.json`, `inventory/attribute-definitions.json` and `inventory/handling-unit-types.json`.

**Acceptance criteria and tests**
- **AC1** *Given* both packs, *when* `node tools/packs/check-packs.mjs` runs, *then* it passes.
  - **TC1** (manual) As stated.
- **AC2** *Given* the new project, *when* `pnpm exec nx show projects` runs, *then* `pack-paints` is listed with tag `tier:pack`.
  - **TC2** (manual) As stated.

**Out of scope:** paints stock states, formulas, tinting, FEFO (M3, M5).
