# INV-T06: Movement-type rules and base-unit conversion

| Field | Value |
| --- | --- |
| Area | `core/inventory/domain/` (new `location-type.ts`, `movement-type.ts`, `base-quantity.ts`; `stock-state.ts` imports the moved location list), the domain and module barrels, `core/inventory/tests/` (new specs) |
| Goal | Two pure building blocks the posting engine (INV-T14, INV-T15) calls: the rules each movement type allows ([inventory design §6.11](../../inventory-design.md#611-movement-types)), and converting an entered quantity to the item's base unit with the tier and factor recorded ([§6.4](../../inventory-design.md#64-quantities-and-units), tiers 1 and 2) |
| Contract | None changed. Uses `stockStatuses` (`core/contracts`), `Quantity`, `convertQuantity`, `convertByFactor`, `unitInfo` (`@loomtiq/quantity`) and `RoundMode` (`@loomtiq/decimal`) |
| Generator | None |
| Copy this | `core/inventory/domain/stock-state.ts` and `tests/stock-state.spec.ts`: zod schemas with named limits and messages, a pure function, specs named after the cases |
| Depends on | INV-T01, INV-T07 (both on `main`) |
| Size | Medium. About 400 lines including tests |

## Do

1. **Location types, one list (R10).** Move the list in `stock-state.ts` to `domain/location-type.ts` as the exported `locationTypes` (with `LocationType`), and add two named subsets from §6.8: `physicalLocationTypes` (`storage`, `receiving`, `staging`, `production`, `quality`, `subcontractor`, `in_transit`) and the virtual rest. `stock-state.ts` imports it; its behaviour and tests don't change.
2. **The movement-type shape,** `movementTypeSchema` (zod), one per §6.11 bullet:
   - `key`: a code (lowercase letters, digits and `_`, 1–40);
   - `routes`: a non-empty list of `{ from: LocationType[], to: LocationType[] }` (each non-empty). A line is allowed if one route lists its source type in `from` and its target type in `to`. Routes let one type go both ways (an adjustment is into or out of `adjustment`);
   - `statuses`: the non-empty list of `stockStatuses` the line may have at the source;
   - `status`: `'kept'` or `'changed'` (a status change must change it; every other core type must keep it);
   - `location`: `'kept'` or `'changed'` (a status change stays in its location; the others move);
   - `reason` and `sourceDocument`: each `'required'`, `'optional'` or `'none'`;
   - `affectsValuation` and `reversible`: booleans (data, not parameters);
   - `permissionKey`: `<module>.<menu>.<action>`, the shape `core/access/domain/permissions.ts` uses.

   `movementTypesSchema`: a non-empty list with unique keys; reject a duplicate, naming it.
3. **The five types T05's commands post,** `coreMovementTypes`, validated by the schema in a test:

   | Key | Routes (from → to) | Statuses at source | Status | Location | Reason | Source document | Valuation | Reversible |
   | --- | --- | --- | --- | --- | --- | --- | --- | --- |
   | `receipt` | `supplier` → `receiving`, `storage`, `quality` | `available`, `quality_hold` | kept | changed | none | optional | yes | yes |
   | `put_away` | `receiving`, `quality`, `staging` → `storage`, `staging` | all four | kept | changed | none | none | no | yes |
   | `transfer` | `storage`, `staging`, `receiving`, `quality`, `production` → the same five | all four | kept | changed | none | none | no | yes |
   | `adjustment` | `adjustment` → `storage`, `quality`, `staging`; and those three → `adjustment` | all four | kept | changed | required | none | yes | yes |
   | `status_change` | `storage`, `receiving`, `staging`, `quality`, `production` → the same | all four | changed | kept | required | none | no | yes |

   Permission keys: `inventory.<key>.post` if `@loomtiq/auth`'s `PermissionDefinition` allows the action `post`; otherwise the closest action it allows, and say which in the Done note. Only the key string is held here; registering the permissions is INV-T20.
4. **`checkMovementLine(movementType, line)`**, pure, returning the list of problems (empty when allowed). `line`: `{ from: { locationId, locationType, status }, to: { locationId, locationType, status }, reasonCode, sourceDocumentType }` (the last two `string | null`). Problems are named constants, each with the value that failed: `route_not_allowed`, `status_not_allowed`, `status_must_change`, `status_must_stay`, `location_must_change`, `location_must_stay`, `reason_required`, `reason_not_allowed`, `source_document_required`, `source_document_not_allowed`.
5. **`toBaseQuantity(entered, itemUnits)`**, pure. `itemUnits`: `{ baseUnit, conversions: { unit, factor }[], roundMode }`. Returns `{ baseQuantity, tier, factor }` with `tier` one of `same`, `standard`, `item` and `factor` a decimal string (base units per one entered unit):
   - the same unit: `same`, factor `"1"`;
   - a fixed relation in the unit table (same dimension, both factors known): `standard`, through `convertQuantity`;
   - otherwise the item's own conversion for the entered unit: `item`, through `convertByFactor`;
   - none: throw an error naming the entered unit and the base unit (R16).

   Rounding is the base unit's decimals with `roundMode`, which `@loomtiq/quantity` already applies. Never a JavaScript number (rule 3).

## Acceptance criteria and checks

Name each test after its case (`INV-T06 TC1`) and the behaviour, in domain words.

- **AC1** The core types say what §6.11 and the table above say.
  - **TC1** `coreMovementTypes` passes `movementTypesSchema`; a duplicate key, an empty route, an unknown location type and an unknown status are each rejected, naming the field.
- **AC2** A line is checked against its type.
  - **TC2** A receipt from `supplier` to `receiving` as `available` is allowed; from `storage` it is `route_not_allowed`.
  - **TC3** An adjustment into `storage` from `adjustment`, and out of `storage` to `adjustment`, are allowed; `storage` → `storage` is `route_not_allowed`; without a reason it is `reason_required`.
  - **TC4** A status change that keeps the status is `status_must_change`; one that moves to another location is `location_must_stay`; a transfer to the same location is `location_must_change`; a transfer that changes status is `status_must_stay`.
  - **TC5** A put-away with a reason code is `reason_not_allowed`; several problems on one line are all returned.
- **AC3** Base quantities are exact and say how they were made.
  - **TC6** `2.5 KGM` with base `KGM` is `same`, factor `1`; `1500 GRM` with base `KGM` is `1.5 KGM`, `standard`, factor `0.001`.
  - **TC7** `3` cartons with an item conversion of `12` pieces per carton is `36` pieces, `item`, factor `12`; an item conversion given for a unit pair with a fixed relation is not used (standard wins).
  - **TC8** A unit with neither relation throws, naming both units.
  - **TC9** Rounding follows the base unit's decimals and the round mode (`half-up` and `half-even` differ on a tie).
- **AC4** Pure and neutral.
  - **TC10** The new files import only `zod`, `@loomtiq/contracts`, `@loomtiq/quantity`, `@loomtiq/decimal` and `core/inventory/domain`; `git grep -n -i -w -E "apparel|fabric|roll|shade|dye|garment|paint" -- core/inventory/domain` prints nothing.
- **AC5** `core-inventory` lint, typecheck and test pass (the INV-T07 and INV-T08 specs unchanged); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` (export only what INV-T14 will call: the schemas, `coreMovementTypes`, `checkMovementLine`, `toBaseQuantity`, `locationTypes` and their types).

## Out of scope

Tiers 3 and 4 (lot factors, catch weight); an item's own base-unit precision and rounding rule (the item table, INV-T11: until then the unit's decimals and the given mode); pack sub-types that narrow a type (§6.11's last paragraph); the other §6.11 types; store-class checks (ADR-0011); registering permissions; anything that reads the database.
