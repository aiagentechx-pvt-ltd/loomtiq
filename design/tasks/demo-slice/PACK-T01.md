# PACK-T01: Apparel pack, stock-state rule order (needs the owner's nod, Q3)

| Field | Value |
| --- | --- |
| Module | `packs/industry/apparel` only. **Stated exception:** two expectations in `core/inventory/tests/apparel-stock-states.spec.ts` change (test only) |
| Goal | A `quality_hold` / `awaiting_qc` line in a receiving location shows "QC pending", and a rejected one shows "Rejected". The stock explorer then tells the demo story. Available stock in a receiving location still reads "Received" (D8: Received is a receipt into a receiving location) |
| Contract | None. Pack data only |
| Generator | None |
| Copy this | `packs/industry/apparel/inventory/stock-states.json`; the pack's `CHANGELOG.md` entries |
| Depends on | Owner's approval of the D8 reorder (Q3) |
| Size | Tiny: about 20 lines |

**Design decisions**
1. New rule order (first match wins): `qc_pending`, `qc_hold`, `rejected` (damaged), `rejected` (blocked with reason `rejected`), `received` (receiving), `quarantine` (quality location), `quarantine` (blocked), `available`.
2. No label changes. Bump the pack version and add a CHANGELOG line, as `tools/packs/check-packs.mjs` requires.

**Files:** Change `inventory/stock-states.json`, `CHANGELOG.md`, `pack.json` (version). Change (test only) `core/inventory/tests/apparel-stock-states.spec.ts`.

**Acceptance criteria and tests** (`PACK-T01 TC<n>`)
- **AC1** *Given* a hold in a receiving location, *when* it is classified, *then* it is QC pending.
  - **TC1** (unit) `receiving` + `quality_hold` + `awaiting_qc` gives `qc_pending`. `receiving` + `blocked` + `rejected` gives `rejected`.
  - **TC2** (unit) `receiving` + `available` still gives `received`. `storage` + `available` gives `available`. All earlier INV-T08 cases still pass.
- **AC2** Checks.
  - **TC3** (manual) `pnpm packs:check`, `pnpm packs:test`, `pnpm exec nx run core-inventory:test`, `pnpm exec nx run pack-apparel:lint` (if it has the target).

**Do:** 1. Failing TC1. 2. Reorder, CHANGELOG, version. 3. TC3.

**Out of scope:** New states, new labels, other packs.
