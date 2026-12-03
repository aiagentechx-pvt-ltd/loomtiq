# PACK-T02: Apparel pack: lot attributes and handling-unit types

| Field | Value |
| --- | --- |
| Module | `packs/industry/apparel` only (data, no code) |
| Goal | The apparel edition defines its lot attributes (dye-lot values) and handling-unit types (roll, cone, bale, bundle, carton, pallet), with their words |
| Contract | INV-M2-T05's `attribute-definitions` and `handling-unit-types` topics |
| Generator | None |
| Copy this | `packs/industry/apparel/inventory/stock-states.json`, `i18n/en.json`, `CHANGELOG.md` |
| Depends on | INV-M2-T05; **M2-Q3 answered (the lists and unit codes)** |
| Size | Small: data only, about 120 lines |

**Design decisions**
1. The contents are as M2-Q3 answers them. Draft:
   - lot attributes `shade` (text), `width` (decimal), `weight_per_area` (decimal), `shrinkage_percent` (decimal);
   - roll attributes `actual_length`, `actual_width` (decimal), `shade_band` (enumerated or text, owner to say) and `four_point_score` (decimal);
   - types `roll` (max 1 key, requires actual length), `cone` (1), `bale`, `bundle` (20), `carton` (50) and `pallet` (contains handling units).
   - **Unit codes: as the owner names them. Don't invent them.**
2. The supplier's dye-lot number is the lot's `supplierLotCode`, not an attribute (R1).
3. Words go in `i18n/en.json` under `pack.apparel.attribute.*` and `pack.apparel.handlingUnitType.*`.
4. Version 0.2.0 (adding is a minor version), with a CHANGELOG entry.

**Files:**
- Create `packs/industry/apparel/inventory/attribute-definitions.json` and `handling-unit-types.json`.
- Change `i18n/en.json`, `pack.json` and `CHANGELOG.md`.

**Acceptance criteria and tests**
- **AC1** *Given* the pack, *when* `node tools/packs/check-packs.mjs` runs, *then* it passes, and every message key has English words.
  - **TC1** (manual) As stated.
- **AC2** *Given* the pack, *when* one definition is removed on purpose, *then* the check fails naming it.
  - **TC2** (manual) Try it locally, then revert.
- **AC3** *Given* `checkTrackingPack`, *when* run on these files, *then* there are no problems.
  - **TC3** (manual) Run through `tools/packs/check-packs.test.mjs` if it covers cross-topic checks; otherwise note it for HOST-4's spec.

**Out of scope:** any code; paints (PACK-T03); allocation defaults (M3).
