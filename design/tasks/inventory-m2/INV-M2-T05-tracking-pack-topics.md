# INV-M2-T05: Pack topics: attribute definitions and handling-unit types

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (`domain/`, `index.ts`) |
| Goal | A pack can define the attributes of lots and handling units and the handling-unit types, and inventory can check an attribute value against its definition, with no industry word in core code |
| Contract | None in `core/contracts`. The topic schemas are inventory's own (ADR-0024 point 2). Uses `stockAttributeSchema` and `stockAttributeSources` as they are |
| Generator | None. No schema change |
| Copy this | `domain/stock-states-pack.ts` (topic schema, `superRefine` for duplicates, `messageKey` pattern) and `tests/stock-state.spec.ts` |
| Depends on | INV-M2-T01 accepted |
| Size | Medium: about 250 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions** (ADR-0028 D1)
1. **Topic `attribute-definitions`**, in `domain/tracking-pack.ts`. Each definition has:
   - `code` (lowercase, digits and `_`) and `messageKey`;
   - `appliesTo`: one or both of `lot` and `handling_unit`;
   - `valueType`: `text`, `decimal`, `date`, `boolean` or `enumerated`;
   - `unitCode`: required for `decimal`, absent otherwise;
   - `allowedValues`: `{ value, messageKey }[]`, required for `enumerated`;
   - `sources`: a subset of `stockAttributeSources`;
   - `requiredAtReceipt` (lots, M2-Q9);
   - `isAllocationKey` and `isConversionFactor`. Both are stored for M3 and M4; nothing reads them in M2.

   A duplicate code is refused, naming it.
2. **Topic `handling-unit-types`.** Each type has:
   - `key` and `messageKey`;
   - `maxContentKeys` (integer, at least 1);
   - `mayContainHandlingUnits` (boolean);
   - `requiredAttributes`: attribute codes that must exist with `appliesTo` containing `handling_unit`. Checked across topics in one exported function, `checkTrackingPack(definitions, types)`, because a topic schema sees only its own file.
3. **Value check:** `checkAttributeValues(definitions, { target, values })` returns a list of problems, each with the index, the code and the problem:
   - `attribute_not_defined`, `attribute_value_invalid`, or an unknown source;
   - a decimal must match the contract's decimal pattern and carry the definition's unit;
   - a date must be `YYYY-MM-DD`;
   - a boolean must be `"true"` or `"false"`;
   - an enumerated value must be listed.

   It is a pure function (R5); the posting turns problems into refusals.
4. Add both topics to `inventoryPackTopics`, so `tools/packs/check-packs.mjs` validates them with no change to the tool.
5. **No port member here.** HOST-4 adds it with the host wiring (M2-Q5).

**Files:**
- Create `domain/tracking-pack.ts` and `tests/tracking-pack.spec.ts`.
- Change `domain/index.ts` (if it re-exports), `index.ts`, `README.md` (glossary: attribute definition, handling-unit type, attribute source) and `AGENTS.md` (attribute codes and types come only from the pack).

**Acceptance criteria and tests** (`INV-M2-T05 TC<n>`, unit; neutral codes such as `attr_a`, `type_box`)
- **AC1** *Given* a topic file, *when* it is valid, *then* it parses; *when* a code repeats, a decimal has no unit, or an enumerated attribute has no values, *then* it is refused, naming the path.
  - **TC1** (unit) As stated, for both topics.
- **AC2** *Given* a handling-unit type that requires an attribute not defined for handling units, *when* `checkTrackingPack` runs, *then* it names the type and the code.
  - **TC2** (unit) As stated.
- **AC3** *Given* definitions and values, *when* values are checked, *then* every problem is named, and good values give no problems.
  - **TC3** (unit) Cases: an unknown code; `"12.5"` with the wrong unit; `"1e3"` as a decimal; `"2026-02-30"`; `"yes"` as a boolean; an enumerated value not listed; a source not allowed; a lot-only attribute on a handling unit.
- **AC4** *Given* the packs in the repository, *when* `node tools/packs/check-packs.mjs` runs, *then* it still passes (no tracking files exist yet).
  - **TC4** (manual) As stated.
- **AC5** Checks
  - **TC5** (manual) M1 README §3 checks.

**Out of scope:** pack data (PACK-T02, PACK-T03); the port and the host (HOST-4); posting.
