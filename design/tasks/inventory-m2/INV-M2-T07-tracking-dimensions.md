# INV-M2-T07: Tracking dimensions on the policy

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | An item's policy says whether it is tracked by lot (and needs expiry), by handling unit and by serial. A change that would strand existing stock is refused (design §6.1) |
| Contract | INV-M2-T02: `setTrackingDimensionsSchema`, `trackingDimensionsResultSchema`, `inventoryCommandErrors.trackingChangeStrandsStock`, `inventoryCommandPaths.trackingDimensions` |
| Generator | **Yes:** change `infra/schema.ts`, then `pnpm exec nx run core-inventory:db:generate -- --name tracking_dimensions`. No new table, so no row-level security migration |
| Copy this | `application/set-inspection-required.ts` and `infra/tracking-policy-repository.ts` `upsertInspectionRequired` |
| Depends on | INV-M2-T02b |
| Size | Medium: about 260 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions** (ADR-0028 D9)
1. **Columns on `tracking_policy`:** `lot_tracked`, `expiry_required`, `handling_unit_tracked`, `serial_tracked` (boolean, not null, default false). A check that `expiry_required` implies `lot_tracked`.
2. **`setTrackingDimensionsCommand`** in `application/set-tracking-dimensions.ts`:
   - permission `trackingPolicySave`; widen its `label` to "Set the tracking policy of an item";
   - an upsert that bumps the version;
   - one audited row listing the changed fields.
3. **Strand check.** One query, in `infra/tracking-policy-repository.ts`, before the write: does the item have stock keys with on-hand other than zero, on physical locations, that the new rule would leave behind? Turning lot tracking on strands keys with no lot; turning it off strands keys with a lot. The same for handling unit and serial. If any exist, refuse with `trackingChangeStrandsStock`, naming the flag's field.
4. **`findTrackingDimensions(tx, itemId)`** returns all four flags, all false when there is no row. INV-M2-T09 onward use it.

**Files:**
- Change `infra/schema.ts` and add the generated migration and `meta/`.
- Change `infra/tracking-policy-repository.ts`, `domain/permissions.ts`, `index.ts`, `README.md` (glossary: tracking dimensions, stranded stock; troubleshooting: "tracking change refused") and `AGENTS.md`.
- Create `application/set-tracking-dimensions.ts` and `tests/integration/tracking-dimensions.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T07 TC<n>`, integration unless marked)
- **AC1** *Given* an item with no policy, *when* lot tracking with expiry is set, *then* the row stores both and the result echoes them.
  - **TC1** (integration) As stated; a second call bumps `version`.
- **AC2** *Given* untracked on-hand stock of the item, *when* lot tracking is turned on, *then* it is refused (`tracking_change_strands_stock` on `lotTracked`) and nothing is stored.
  - **TC2** (integration) As stated; with the stock at zero, the same call succeeds.
- **AC3** *Given* the database, *when* `expiry_required` is true without `lot_tracked`, *then* the check refuses it (`23514`).
  - **TC3** (integration) Through the query builder.
- **AC4** *Given* `setInspectionRequiredCommand`, *when* it runs after this change, *then* the tracking flags are untouched.
  - **TC4** (integration) As stated.
- **AC5** The replay test, and the tenant test (another tenant's item is "not found").
  - **TC5** (integration) As in M1 README §3.
- **AC6** Checks
  - **TC6** (manual) M1 README §3 checks plus `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`.

**Out of scope:** effective-dated versions; pack templates; HTTP (INV-M2-T21); using the flags in posting (INV-M2-T09, INV-M2-T11, INV-M2-T17).
