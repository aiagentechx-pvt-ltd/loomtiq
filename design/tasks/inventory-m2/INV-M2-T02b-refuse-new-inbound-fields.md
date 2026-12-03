# INV-M2-T02b: Refuse the new inbound fields until they are built

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | After INV-M2-T02, an opening balance, a production report or a receipt that names a lot, a handling unit, a serial or `madeFrom` is refused, never posted without them (rule 10) |
| Contract | INV-M2-T02 merged |
| Generator | None |
| Copy this | The `not_supported_yet` refusal in `application/post-receipt.ts` `prepareLine` |
| Depends on | INV-M2-T02. **Merge it right after INV-M2-T02** |
| Size | Extra small: about 40 lines. **Stop rule: past 120, stop and tell the planner** |

**Design decisions**
1. Refuse with `inventoryCommandErrors.notSupportedYet.message`, naming the field: `lines.<n>.lot`, `lines.<n>.handlingUnit`, `lines.<n>.serialNumber`, `produced.<n>.lot`, `produced.<n>.madeFrom`, and so on.
2. **Files that refuse:**
   - `post-receipt.ts` (add the serial number; its lot and handling-unit refusal stays);
   - `post-opening.ts` (lot, handling unit, serial);
   - `post-production.ts` (lot, handling unit, serial, `madeFrom`).
   Use one shared helper in `line-support.ts` (R10).
3. Each later task removes the refusal it replaces.

**Files:** change `application/line-support.ts`, `post-receipt.ts`, `post-opening.ts`, `post-production.ts`; add cases to `tests/integration/receive-stock.integration.spec.ts`, `opening-balance.integration.spec.ts` and `production-report.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T02b TC<n>`)
- **AC1** *Given* an opening balance line with a lot, *when* it is posted, *then* it is refused at `lines.0.lot` and nothing is stored.
  - **TC1** (integration) As stated; the same for a handling unit and a serial number.
- **AC2** *Given* a production report whose produced line has a lot or `madeFrom`, *when* it is posted, *then* it is refused naming `produced.0.lot` or `produced.0.madeFrom`.
  - **TC2** (integration) As stated; the consumption is not posted either.
- **AC3** *Given* a receipt line with a serial number, *when* it is posted, *then* it is refused at `lines.0.serialNumber`.
  - **TC3** (integration) As stated.
- **AC4** Checks
  - **TC4** (manual) M1 README §3 checks.

**Out of scope:** building lots, handling units or serials.
