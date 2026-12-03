# INV-M2-T09: Receipt and opening balance with lots

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A receipt or opening-balance line names a lot with its dates and attribute values. The stock key carries the lot, and the item's policy and the pack's definitions are enforced |
| Contract | INV-M2-T02: `lotInputSchema`; errors `lotRequired`, `lotNotTracked`, `expiryRequired`, `attributeNotDefined`, `attributeValueInvalid`, `attributeRequired` |
| Generator | None. No schema change |
| Copy this | `application/create-stock.ts` `prepareInboundLineBody` and `inboundOwnDimensions` (one shared path for receipt and opening); `application/post-receipt.ts` `prepareLine` |
| Depends on | INV-M2-T08, HOST-4 |
| Size | Medium: about 320 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Remove the lot refusal** in `post-receipt.ts` and the lot refusal from INV-M2-T02b in `post-opening.ts`. The handling-unit and serial refusals stay until INV-M2-T11 and INV-M2-T17.
2. **One shared step** in `create-stock.ts` (or a new `application/inbound-lot.ts` if `create-stock.ts` passes about 400 lines), run per line before the key is interned:
   1. read `findTrackingDimensions`;
   2. if the line has no lot and `lotTracked` → `lotRequired`; if it has a lot and not `lotTracked` → `lotNotTracked`; if `expiryRequired` and no expiry → `expiryRequired`;
   3. check the values with `checkAttributeValues` (target `lot`) and the port's definitions, and check every lot attribute with `requiredAtReceipt`;
   4. `findOrCreateLot`;
   5. `appendAttributeValues`;
   6. the lot id goes into the key's dimensions.

   Each refusal names the field (`lines.<n>.lot.attributes.<i>.value`).
3. **Production output keeps its INV-M2-T02b refusal** until INV-M2-T16. Opening shares this code, so the field names stay `lines.<n>…`.
4. **A lot that already exists** with different dates is refused with `attributeValueInvalid` on the date field. Dates are lot facts, not history. Values are appended as given.
5. Reads over keys are unchanged; INV-M2-T18 shows the lot.

**Files:**
- Change `application/create-stock.ts`, `post-receipt.ts`, `post-opening.ts`, `README.md` (troubleshooting: `lot_required`, `attribute_not_defined`) and `AGENTS.md`.
- Create `tests/integration/receipt-lots.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T09 TC<n>`, integration; port definitions faked with neutral codes)
- **AC1** *Given* a lot-tracked item, *when* a receipt line names lot `L1` with two values, *then* one lot, two attribute values and a key with that lot are stored.
  - **TC1** (integration) As stated; a second receipt of `L1` reuses the lot and key.
- **AC2** *Given* a lot-tracked item, *when* a line has no lot, *then* `lot_required` at `lines.0.lot`; *given* an untracked item with a lot, *then* `lot_not_tracked`.
  - **TC2** (integration) As stated; nothing stored.
- **AC3** *Given* a policy that requires expiry, *when* the lot has no expiry, *then* `expiry_required`.
  - **TC3** (integration) As stated.
- **AC4** *Given* definitions, *when* a value is undefined, of the wrong type or missing while required, *then* it is refused, naming `lines.<n>.lot.attributes.<i>`.
  - **TC4** (integration) The three cases.
- **AC5** *Given* opening balance, *when* a line has a lot, *then* it posts like a receipt from `opening`.
  - **TC5** (integration) As stated.
- **AC6** *Given* a lot key, *when* it is put away and scrapped (M1 commands), *then* the lot stays on the moved key.
  - **TC6** (integration) As stated.
- **AC7** Branch test and replay test (the replay returns the same key and creates no second lot or values).
  - **TC7** (integration) As in M1 README §3.
- **AC8** Checks
  - **TC8** (manual) M1 README §3 checks.

**Out of scope:** handling units (INV-M2-T11); production output lots (INV-M2-T16); measured values later (INV-M2-T12); FEFO (M3).
