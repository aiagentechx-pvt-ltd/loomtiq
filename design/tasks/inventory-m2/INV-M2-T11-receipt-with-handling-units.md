# INV-M2-T11: Receipt and opening balance with handling units; placement refuses handling-unit stock

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A receipt or opening-balance line puts stock into a new handling unit (a roll with its measured length). From then on a placement can't split a handling unit across places |
| Contract | INV-M2-T02 `handlingUnitInputSchema`, errors `handlingUnitRequired`, `handlingUnitNotTracked`; INV-M2-T03 `handlingUnitMoveRequired` |
| Generator | None |
| Copy this | INV-M2-T09's inbound lot step; `application/post-placement.ts` for where a line's key is loaded |
| Depends on | INV-M2-T10; **M2-Q7 answered** |
| Size | Medium: about 300 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Remove the handling-unit refusal** from `post-receipt.ts` and `post-opening.ts`.
2. **The inbound handling-unit step, per line:**
   1. Policy `handlingUnitTracked` decides required or refused.
   2. The type key must be in the port's types, else `attributeNotDefined` on `typeKey`.
   3. Check the values with `checkAttributeValues` (target `handling_unit`), plus the type's `requiredAttributes`.
   4. A **null code** is refused with `not_supported_yet` (M2-Q7 default).
   5. A code that already exists is refused, naming `lines.<n>.handlingUnit.code`. A receipt never adds to an existing unit; use pack (INV-M2-T13).
   6. Create the unit, append the values, and put its id on the key.
3. **Several lines may name the same new code** in one receipt (two items into one carton). The first creates the unit; the others reuse it within the command. The type's `maxContentKeys` is enforced on the keys in the unit.
4. **Placement rule (ADR-0028 D5).** In `post-placement.ts`, a line whose from key has a handling unit is refused with `handlingUnitMoveRequired`, naming `lines.<n>.stockKeyId`. Sinks and status change are unchanged.

**Files:**
- Change `application/create-stock.ts` (or the INV-M2-T09 `inbound-lot.ts`, renamed `inbound-tracking.ts` if both steps fit there), `post-receipt.ts`, `post-opening.ts`, `post-placement.ts`, `README.md` (troubleshooting: `handling_unit_move_required`) and `AGENTS.md`.
- Create `tests/integration/receipt-handling-units.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T11 TC<n>`, integration)
- **AC1** *Given* a handling-unit-tracked item, *when* two lines each name a new unit (`HU-1` with a length value, `HU-2`), *then* two units, their values and two keys are stored.
  - **TC1** (integration) As stated; a key can hold both a lot and a unit.
- **AC2** *Given* an existing code, a null code, an unknown type, or a missing required attribute, *then* each is refused, naming the field, and nothing is stored.
  - **TC2** (integration) The four cases.
- **AC3** *Given* stock in a handling unit, *when* a put-away, transfer or issue to production names its key, *then* `handling_unit_move_required`.
  - **TC3** (integration) As stated; a scrap of part of it posts.
- **AC4** *Given* a type with `maxContentKeys` 1, *when* two lines put two items into the same new unit, *then* the second is refused.
  - **TC4** (integration) As stated.
- **AC5** Branch test and replay test.
  - **TC5** (integration) As in M1 README §3.
- **AC6** Checks
  - **TC6** (manual) M1 README §3 checks.

**Out of scope:** moving units (INV-M2-T14); pack and unpack (INV-M2-T13); server numbering and leased ranges (M2-Q7).
