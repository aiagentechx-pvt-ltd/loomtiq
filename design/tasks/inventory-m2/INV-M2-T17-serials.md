# INV-M2-T17: Serials

**Needs M2-Q6.** If the owner moves serials after the exit, this task waits, and INV-M2-T02b's serial refusal stays.

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A serial-tracked item is received one unit per serial. Each serial's key holds 0 or 1, and `serial` always names its current key, kept up to date in the posting transaction (design §6.6) |
| Contract | INV-M2-T02 `serialNumber` on inbound lines, `serialRequired` |
| Generator | **Yes:** `pnpm exec nx run core-inventory:db:generate -- --name serial`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name serial_row_level_security` |
| Copy this | INV-M2-T10 (table, foreign key from `stock_key`, tests); `application/move-stock.ts` `storeMoveLedger` and `create-stock.ts` `storeInboundLedger` (the shared ledger writers every path uses) |
| Depends on | INV-M2-T16 |
| Size | Medium to large: about 420 lines. **Stop rule: past 560, stop and tell the planner** (likely split: table plus inbound, then the current-key upkeep) |

**Design decisions** (ADR-0028 D10)
1. **`inventory.serial`, tenant-owned:**
   - `item_id`, `serial_number`, `current_stock_key_id` (nullable);
   - unique `(tenant_id, item_id, serial_number)`;
   - foreign keys to `item_copy` and to `stock_key (tenant_id, id)`;
   - the stock key gets `(tenant_id, item_id, serial_id)` → `serial`.
   - Not append-only: the current key changes.
2. **Inbound** (receipt, opening, output):
   - with `serialTracked`, a line must have a `serialNumber` and a base quantity of exactly 1, else `serialRequired`;
   - without it, a serial number is `lotNotTracked`-style refused (add no new code; reuse `serialRequired`'s field with `not_supported_yet` only if the owner prefers. **Tech lead to choose**);
   - a serial number already in stock is refused.
3. **Upkeep.**
   - In the two shared ledger writers, after the lines are inserted, one update sets `current_stock_key_id` to each line's to key, for lines whose keys carry a serial. A virtual to key (shipped, consumed) is still stored, so the trace and the scan can say where it went.
   - After balances, a serial key above 1 is refused, naming the line.

**Files:**
- Change `infra/schema.ts`, `tests/policies.spec.ts`, `application/create-stock.ts`, `application/move-stock.ts` and the INV-M2-T09 inbound step; add the generated migrations and `meta/`.
- Create `infra/serial-repository.ts` and `tests/integration/serial.integration.spec.ts`.
- Change `README.md` (glossary: serial) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T17 TC<n>`)
- **AC1** *Given* a serial-tracked item, *when* two lines receive serials `S1` and `S2`, *then* two serials and two keys, each holding 1.
  - **TC1** (integration) As stated.
- **AC2** *Given* quantity 2 on one serial line, or no serial, *then* `serial_required`.
  - **TC2** (integration) As stated.
- **AC3** *Given* `S1` in storage, *when* it is transferred and then shipped, *then* `current_stock_key_id` follows each move.
  - **TC3** (integration) As stated; a reversal of the ship moves it back.
- **AC4** *Given* two tenants, *then* serials are isolated.
  - **TC4** (integration) `defineTenantIsolation`.
  - **TC5** (unit) `policies.spec.ts` block.
- **AC5** Branch test and replay test.
  - **TC6** (integration) As stated.
- **AC6** Checks
  - **TC7** (manual) As INV-M2-T08 TC8.

**Out of scope:** serial ranges; serial lookup screens; warranty.
