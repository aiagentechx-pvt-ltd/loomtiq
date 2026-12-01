# INV-T15: `ChangeStatus`, the tracking policy command and the location command

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Stock can move between statuses in place (quality hold to available, or to blocked) with a conditional decrement that never takes reserved or missing stock. Leaving `awaiting_qc` needs a disposition id. An administrator can set an item's inspection flag and create locations, all through commands |
| Contract | DEMO-C1: `changeStatusCommandSchema` (with `dispositionId`), `setInspectionRequiredSchema`, `trackingPolicyResultSchema`, `createLocationSchema`, `locationResultSchema`, `inventoryCommandErrors`. Design 6.9, 6.13 |
| Generator | None. No table change |
| Copy this | INV-T14's own files (`post-receipt.ts`, `receive-stock.ts`, `posting.sql-escape.ts`); `core/inventory/domain/location-path.ts` (`locationPath`); `core/inventory/infra/location-repository.ts` (`insertLocation`) |
| Depends on | INV-T14 merged |
| Size | Medium to large: about 480 lines of source. **Stop rule: if it passes 560, stop and tell the planner.** The split point is the location command (it moves to its own task) |

**Design decisions**
1. **`changeStatusCommand({ branchId, ports })`** (module `inventory`, name `change_status`, key `inventory.status-change.save`). For each line:
   1. Load the stock key (`findStockKey`): same branch, else refuse with the id. Load its item copy and the key's location.
   2. `toStatus` must differ from the key's status or the line fails with `status_must_change`. `checkMovementLine(statusChangeType, …)` with from and to in the same location, `reasonCode` from the command, no source document.
   3. If the key's `statusReason` is `awaiting_qc` and the command has no `dispositionId`: refuse with `dispositionRequired`.
   4. The base quantity as in INV-T14. The to end is the same dimensions with the new status and `toStatusReason`; `internStockKey` it.
   5. Sort the affected key ids. Decrement the from key with `decreaseBalanceUnreserved` (statement 2 in section 4); no row updated means `insufficientStock`, naming the key and the unreserved quantity (read with `readBalances`). Increase the to key with `increaseBalance`.
   6. Insert the movement (`disposition_id` stored) and its lines. The result is `movementResultSchema`.
2. **Negative stock is refused** for every physical location in this slice (there is no rule to allow it).
3. **`setInspectionRequiredCommand`** (name `set_inspection_required`, key `inventory.tracking-policy.save`): the item copy must exist; upsert the policy row (`upsertInspectionRequired` in `infra/tracking-policy-repository.ts`, version-bumped on update). Result `trackingPolicyResultSchema`. It affects only receipts after it.
4. **`createLocationCommand({ branchId })`** (name `create_location`, key `inventory.location.save`): physical types only; `parentId` must be a location of the same branch; the code is unique within its path (the existing unique index gives `23505`, mapped to `invalid` on `code`); `path` from `locationPath`. Uses `insertLocation`.
5. **Permissions.** Add to `domain/permissions.ts`: `statusChangeSave`, `locationSave`, `trackingPolicySave` (group `transaction`), and `stockView`, `ledgerView` (group `report`; menus `stock`, `ledger`). Add them all to `permissions` now, so INV-T16 and T17 only use them. (A report group allows only view, print, export.)
6. The same `InventoryPorts` as INV-T14.

**Files:** Create `application/post-status-change.ts`, `application/change-status.ts`, `application/set-inspection-required.ts`, `application/create-location.ts`, `tests/integration/change-status.integration.spec.ts`, `tests/integration/policy-and-location.integration.spec.ts`. Change `infra/posting.sql-escape.ts`, `infra/tracking-policy-repository.ts`, `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md` (glossary: status change, disposition id, tracking policy, conditional decrement; troubleshooting rows "insufficient_stock when stock exists" (it is reserved or on another key) and "disposition_required"), `AGENTS.md`. Don't touch the schema or any migration.

**Acceptance criteria and tests** (`INV-T15 TC<n>`)
- **AC1** *Given* stock on hold, *when* it is released with a disposition id, *then* it becomes available.
  - **TC1** (integration) 10 on hold, release 10 to `available` (reason null): the hold key's balance is 0, the available key's is 10, one movement of type `status_change` with the disposition id and reason code, one line from the hold key to the available key.
  - **TC2** (integration) A partial release of 4: hold key 6, available key 4. A second release of 6 empties the hold key.
- **AC2** *Given* a reject, *when* it runs, *then* the stock is blocked with a reason.
  - **TC3** (integration) Hold to `blocked` with `toStatusReason` `rejected` and a disposition id works; the new key has that status and reason.
- **AC3** *Given* bad input, *when* a status change runs, *then* nothing is stored.
  - **TC4** (integration) No disposition id on a key in `awaiting_qc` is refused with `disposition_required`. The same status as before is refused (`status_must_change`). A stock key of another branch is refused.
  - **TC5** (integration) A quantity above the balance is refused with `insufficient_stock`, naming the key and the unreserved quantity; balances unchanged.
  - **TC6** (integration) Stock whose `reserved_base` is 3 of 10 cannot lose more than 7 (insert the reservation with the query builder).
- **AC4** *Given* two changes at once, *when* both want the same stock, *then* only one wins.
  - **TC7** (integration) Two simultaneous releases of 6 from a key with 10: one succeeds, the other gets `insufficient_stock`, the balance is 4. If the fixture cannot run two transactions at once, mark this manual and say so in the report.
- **AC5** *Given* history, *when* balances and the ledger are compared, *then* they agree.
  - **TC8** (integration) After receipts and status changes, for every stock key the ledger quantity in minus out equals the balance; for each item the sum over all keys including the supplier key is zero.
- **AC6** *Given* the tracking policy command, *when* it runs, *then* later receipts follow it.
  - **TC9** (integration) Set true: the next receipt lands on hold. Set false again: the next lands available. The earlier stock is unchanged. A replay returns the same result; an unknown item is refused.
- **AC7** *Given* the location command, *when* it runs, *then* a location exists with its path.
  - **TC10** (integration) A `receiving` location `RCV-01` is created with path `RCV-01`; a child `BIN-1` under a `storage` parent has path `STO/BIN-1`; a duplicate code under one parent is refused on `code`; a `supplier` type is refused by the contract; a parent of another branch is refused.
- **AC8** *Given* the permissions, *when* they are listed, *then* the movement type keys match.
  - **TC11** (unit) `statusChangeSave`'s key equals the `status_change` type's `permissionKey`; every definition is registered once; `stockView` and `ledgerView` are in group `report`.
  - **TC12** (integration) A caller without `inventory.status-change.save` gets `AUTH-005` and nothing is stored (also for the other two commands with their keys).
- **AC9** *Given* the raw-SQL file, *when* the CTO office reviews it, *then* it holds exactly the two statements in section 4.
  - **TC13** (manual) Both statements are present, every value is a bound parameter, and the file's comment says why each is raw.
- **AC10** Checks.
  - **TC14** (manual) The same commands as INV-T14 TC14 for `core-inventory`.

**Do (in order):** 1. Confirm INV-T14 is merged. 2. Failing TC11, then TC1 to TC10 and TC12. 3. Permissions, the decrement statement, `post-status-change.ts`, the three commands. 4. TC13, TC14, README, AGENTS.

**Out of scope:** Reads, HTTP, wiring. Hold with a release-after time, rework, concession. Reservations (nothing writes `reserved_base`). Reversals. Put-away and transfer. Disposition existence check (quality is a peer module; inventory only requires the id to be present: the slice accepts any UUID, and the planner decides later whether inventory checks it through a port).
