# INV-M2-T18: Stock reads show lot, handling unit and variant; the handling-unit view

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | The stock explorer and the floor app see each stock line's lot, handling unit (with current attributes) and variant, and can open a handling unit with its contents and nested units |
| Contract | `stockLineSchema` (existing `lot`, `handlingUnit`, `variant`); INV-M2-T04 `handlingUnitViewSchema`, `inventoryReadPaths.handlingUnit` |
| Generator | None |
| Copy this | `application/read-stock.ts` `linesForIds` and `toStockLine`; `infra/stock-queries.ts` `loadStockLines` |
| Depends on | INV-M2-T11, INV-M2-T04 |
| Size | Medium: about 300 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Stock lines.**
   - `loadStockLines` also returns lot id and code, handling-unit id, code and type, and variant id, code and label, in the same query (joins inside the schema).
   - Current attributes come from `currentAttributesOfLots` and `currentAttributesOfHandlingUnits`, one query each per page (R23).
   - `toStockLine` stops hard-coding `null` for all three.
2. **`readHandlingUnit(reader, ports, handlingUnitId)`** in a new `application/read-handling-unit.ts`:
   - the unit, its parent, its children (one query);
   - its contents: stock lines through `linesForIds`, reused;
   - its location from its contents (`null` when empty).
   - A unit of another tenant is "not found".
3. Attribute values are mapped to `stockAttributeSchema`: decimals as plain strings with their unit, dates as `YYYY-MM-DD`, booleans as `"true"`/`"false"`.

**Files:**
- Change `application/read-stock.ts`, `infra/stock-queries.ts`, `index.ts`, `README.md` and `AGENTS.md`.
- Create `application/read-handling-unit.ts`, `infra/handling-unit-queries.ts` (if the repository file would mix reads and writes) and `tests/integration/tracked-stock-read.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T18 TC<n>`, integration)
- **AC1** *Given* a key with a lot (supplier and measured values) and a unit, *when* the stock is read, *then* the line shows the lot with the measured value, and the unit with its type and attributes.
  - **TC1** (integration) As stated.
- **AC2** *Given* a key with a variant, *then* the line shows the variant's code and label.
  - **TC2** (integration) As stated.
- **AC3** *Given* a page of 50 tracked lines, *then* the read issues a fixed number of statements, not one per line.
  - **TC3** (integration) Count statements, as INV-T12b TC4.
- **AC4** *Given* a pallet with two drums, *when* the pallet is read, *then* it shows the two children and its own contents; an empty unit shows `location: null`.
  - **TC4** (integration) As stated.
- **AC5** *Given* another branch's stock in a unit, *then* those lines are not shown.
  - **TC5** (integration) As stated.
- **AC6** Checks
  - **TC6** (manual) M1 README §3 checks.

**Out of scope:** filtering stock by attribute (M3); HTTP (INV-M2-T21); screens.
