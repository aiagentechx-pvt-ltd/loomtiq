# INV-M2-ACPT: M2 acceptance scenarios: apparel roll and bundle, paint drum

| Field | Value |
| --- | --- |
| Module | `products/loomtiq/apps/api` only (an integration spec). Run alone |
| Goal | The M2 exit criterion passes in CI: apparel roll and bundle scenarios and the paint-drum scenario, on the packs' own data, with no industry word in core |
| Contract | Every M2 path (INV-M2-T02 to INV-M2-T04) |
| Generator | None |
| Copy this | `products/loomtiq/apps/api/src/integration/demo-flow.integration.spec.ts`; HOST-4's `loadTrackingDefinitions(packRoot)` for the paints pack |
| Depends on | INV-M2-T21, PACK-T02, PACK-T03; **M2-Q8 and M2-Q12 answered** |
| Size | Medium: about 400 lines of test, no source |

**Scenarios** (each through HTTP, as the demo flow does):
1. **Roll.**
   - Receive two fabric rolls of dye lot D1, with supplier width and length, into receiving.
   - Record a measured shade band on roll 1.
   - Put both away by moving the units.
   - Issue roll 1 to the cutting floor (move unit, `issue_production`).
   - A transfer of roll 2's key alone is `handling_unit_move_required`.
2. **Bundle.**
   - A production report consumes part of roll 1 and produces three bundle units of cut panels (`madeFrom` roll 1).
   - Return roll 1's remnant (move unit, `return_production`).
   - Transfer the bundles to sewing.
   - A second report consumes the bundles and produces garments.
   - Trace forward from D1 reaches the garments; trace backward from a bundle reaches roll 1, not roll 2.
3. **Drum.**
   - Receive resin lot R1 (viscosity).
   - Set the paint item to lot-tracked with expiry.
   - Report production: consume R1, produce batch B1 (density, colour difference, expiry) in two drum units.
   - Nest both drums on a pallet; transfer the pallet (one movement, both drums).
   - Fill cans: consume from drum 1, produce cans of lot B1.
   - Trace backward from the cans reaches drum 1 and R1.
   - Quantities are entered in the base unit (M2-Q8).
4. **Scan:** a GS1 string with the paint variant's GTIN and batch B1 resolves to the variant and lot B1.

**Files:** create `products/loomtiq/apps/api/src/integration/inventory-tracking-scenarios.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-ACPT TC<n>`)
- **AC1** *Given* the apparel pack, *when* scenarios 1 and 2 run, *then* every step succeeds or refuses as stated, and the per-item ledger sum is zero (I1) and balances match the ledger (I2).
  - **TC1** (integration) Scenario 1.
  - **TC2** (integration) Scenario 2.
- **AC2** *Given* the paints tracking topics, *when* scenarios 3 and 4 run, *then* the same holds.
  - **TC3** (integration) Scenario 3.
  - **TC4** (integration) Scenario 4.
- **AC3** Checks
  - **TC5** (manual) `pnpm exec nx run <api project>:integration-test --skip-nx-cache` alone on the machine; `grep` shows no pack word (roll, bundle, drum, shade) in `core/inventory` source files.

**Out of scope:** the floor app; the import toolkit's golden datasets (M2-Q12); conversions by density (M2-Q8).
