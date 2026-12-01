# PUR-T04: Goods receipt note: save draft, confirm (posts stock and opens inspection requests in one transaction) and discard

| Field | Value |
| --- | --- |
| Module | `core/purchasing` only |
| Goal | The clerk's counts are saved as a draft. **Confirming** the GRN, in one transaction, checks the lines, issues the number, posts the receipt through the inventory port (stock lands on hold or available by policy), opens an inspection request for each line that landed on hold, and marks the GRN confirmed. If any step fails, nothing is stored |
| Contract | Merged: `saveGoodsReceiptDraftSchema`, `confirmGoodsReceiptSchema`, `discardGoodsReceiptDraftSchema`, `goodsReceiptResultSchema`, `purchasingCommandErrors`. DEMO-C1: `receiveCommandSchema` use, `receiveResultSchema`, `createInspectionRequestSchema` with `stockKeyId`. ADR-0025 decision 5 and 7; PUR-T00 Q7 |
| Generator | None. No table change |
| Copy this | `core/purchasing/application/purchase-order.ts` (PUR-T03: factory, options, repositories); `platform/write/tests/integration/command-nested.integration.spec.ts` (a fixture inner command to prove atomicity); `platform/write/src/pipeline.ts` `rejectConflict` for how a version conflict is built |
| Depends on | PUR-T03 merged, DEMO-C1, WRT-T04 |
| Size | Large: about 520 lines of source. **Stop rule: if it passes 580, stop and tell the planner.** The split point is the discard command and change-draft (they move to PUR-T04b) |

**Design decisions**
1. **Factories:** `saveGoodsReceiptDraftCommand`, `confirmGoodsReceiptCommand`, `discardGoodsReceiptDraftCommand`, each taking the same `PurchasingCommandOptions`.
2. **Save draft** (permission `purchasing.goods-receipt.save`):
   - New (null `goodsReceiptId`) or change (`expectedVersion` matches; else `WRITE-003` with a conflict body naming the last saver).
   - Checks: the supplier is active; each line's PO line belongs to a confirmed PO of that supplier and is open; the unit **equals the PO line's unit** (else `unitNotAllowed`, Q7); `units` (received units) empty and `photoFileIds` empty (`notSupportedYet`); the target location exists (port `lookupLocations`); every line's `lot` is accepted as text only (a lot code is kept on the line, not passed to inventory).
   - `expected_value` comes from the expected receipt line when `expectedReceiptId` is set, else the PO line's open quantity now (open = ordered minus confirmed accepted). `open_value` is that open quantity now.
   - A change replaces the draft's lines and discrepancies (children first, then parents) in the same transaction. Only drafts can be changed.
   - `last_saved_by` and `last_saved_by_name` are set from the actor on every save; `created_by_name` on the first.
3. **Confirm** (permission `purchasing.goods-receipt.save`; **beyond tolerance also needs `purchasing.goods-receipt.approve`**):
   1. Load the draft; version guard; draft only.
   2. For each line: the PO is still confirmed and the line open (`purchaseOrderLineClosed`); `differenceNeedsDiscrepancy` (the contract's `unpostedCannotBeAccepted` is already in the schema); `checkTolerance(open_value, counted)`.
   3. A line with `needsApproval` needs `options.granted` to hold `purchasing.goods-receipt.approve` (else `approvalRequired`) and `session.actor.id` to differ from `last_saved_by` (else `samePersonApproval`, D31). Neither is tested on the happy path.
   4. `acceptedQuantity` per line; store it.
   5. Allocate the number (`goods_receipt`, `companyId`) now, after validation and **before** the nested calls, so the lot code and the source document code can use it.
   6. If at least one line has accepted above zero, call `ports.receiveStock({ executeNested, branchId, command })` with `commandId: deriveCommandId(input.commandId, 'receive-stock')`, the GRN's `businessDate`, `sourceDocument { type: 'goods_receipt', id, code: number }` and one line per accepted line (item, null variant, accepted quantity in the PO unit, target location, no lot). Remember each sent line's GRN line index (zero-accepted lines are not sent). Map the result's `lines[i]` back to GRN lines **by that index**.
   7. For each result line whose `status` is `quality_hold` and `statusReason` is `awaiting_qc`, call `ports.createInspectionRequest({ executeNested, branchId, command })` with: `commandId: deriveCommandId(input.commandId, 'inspection-request:' + lineId)`, `kind` `incoming`, `source` `goods_receipt`, `sourceDocument { module: 'purchasing', type: 'goods_receipt', id: grnId, lineId }`, `itemId`, `variantId` null, `supplierId`, `stockKeyId: toStockKeyId`, `lot { lotCode: lot text, or '<number>-<line number>', quantity: accepted quantity, units: [] }`, `dueDate` null, `priority` `normal`, `previousRequestId` null.
   8. Set `confirmed`, `confirmed_at`, `movement_id` (null when nothing was posted), bump the version; audited rows. Result `{ commandId, goodsReceiptId, version, status: 'confirmed', movementId }`.
4. **Discard** (permission `purchasing.goods-receipt.cancel`): draft to `discarded` with the reason; version guard.
5. **Atomic.** Everything runs in the one transaction `executeCommand` opened; a failure in either port rolls back the number, the nested receipt and every row.
6. Permissions added to `domain/permissions.ts`: `goodsReceiptSave`, `goodsReceiptApprove`, `goodsReceiptCancel` (group `transaction`).

**Files:** Create `application/goods-receipt-draft.ts`, `application/goods-receipt-confirm.ts`, `application/goods-receipt-discard.ts`, `application/accepted-lines.ts`, `infra/goods-receipt-repository.ts`, `tests/integration/goods-receipt-draft.integration.spec.ts`, `tests/integration/goods-receipt-confirm.integration.spec.ts`. Change `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md` (glossary: draft, confirm, accepted quantity, derived id; troubleshooting rows "confirm refused: approval_required" and "GRN stays draft after an inventory error"), `AGENTS.md`. Don't touch the schema.

**Acceptance criteria and tests** (`PUR-T04 TC<n>`; the ports are fakes that call a fixture inner command with `executeNested` so they are really nested)
- **AC1** *Given* counts, *when* the draft is saved, *then* it is stored and can be changed.
  - **TC1** (integration) A new draft with two lines stores exact quantities, units equal to the PO's, expected and open values, `last_saved_by`; a null number.
  - **TC2** (integration) Changing it with the right version replaces lines and discrepancies; a stale version is `WRITE-003` naming the last saver; a confirmed GRN cannot be changed.
  - **TC3** (integration) Each is refused with its field and value: a unit other than the PO line's; a line of a draft PO or another supplier's PO; received units present; a photo present; a missing location.
- **AC2** *Given* a clean count, *when* it is confirmed, *then* stock posts and the GRN is numbered.
  - **TC4** (integration) Confirm calls the receive port once with one line per accepted line, the derived command id, the business date and the GRN as source document; the GRN is `confirmed` with number `GRN-00001`, `confirmed_at`, the movement id from the port.
  - **TC5** (integration) A damaged discrepancy of 2 on a count of 10 sends 8; a line with accepted 0 is not sent, and the result line for the next sent line maps back to the right GRN line (**by index**). If nothing is accepted, the port is not called and `movementId` is null.
- **AC3** *Given* an item that landed on hold, *when* the GRN is confirmed, *then* an inspection request is opened.
  - **TC6** (integration) The fake receive port returns `quality_hold` / `awaiting_qc` for line 1 and `available` for line 2: exactly one create-request call, with the stock key, the lot code (derived `GRN-00001-1` when no lot text), supplier, accepted quantity, source `goods_receipt` and a derived command id; a line with a lot text uses it.
- **AC4** *Given* a failure, *when* it happens in a port, *then* nothing is stored.
  - **TC7** (integration) The receive port throws: the GRN stays `draft`, no number is consumed (the next confirm gets the same number), no receipt, no audit rows.
  - **TC8** (integration) The create-request port throws after the receive port wrote its fixture row: the fixture row, the number and the GRN change are all rolled back.
- **AC5** *Given* a retry, *when* the same command runs, *then* it confirms once.
  - **TC9** (integration) Same id and body returns the same result and calls each port once; a changed body is `idempotency_conflict`.
  - **TC10** (unit) The command ids the ports receive are valid UUIDv7 and stable across two runs of the same command.
- **AC6** *Given* a count beyond tolerance, *when* it is confirmed, *then* the approval rules apply.
  - **TC11** (integration) Over 5 percent with no `granted` approve key: `approval_required`. With the key but `actor.id` equal to the last saver: `same_person_approval`. With the key and another actor: confirms.
  - **TC12** (integration) A difference with no discrepancy blocks confirm; a count under tolerance with a non-`short` discrepancy blocks; a closed PO line (`purchase_order_line_closed`) blocks.
- **AC7** *Given* a draft, *when* it is discarded, *then* it is kept as discarded.
  - **TC13** (integration) Discard with a reason sets `discarded`; a confirmed GRN cannot be discarded; permission `purchasing.goods-receipt.cancel` is checked.
- **AC8** Checks.
  - **TC14** (manual) The same commands as PUR-T02 TC11 for `core-purchasing`, plus the clean build.

**Do (in order):** 1. Confirm PUR-T03, DEMO-C1 and WRT-T04 are merged. 2. Failing TC10, then TC1 to TC9, TC11 to TC13. 3. Repository, accepted-lines helper, draft, confirm, discard. 4. TC14, README, AGENTS.

**Out of scope:** Reversal, put-away, gate, received units, photos, a tolerance decision table, multiple currencies, HTTP and reads (PUR-T05), screens (PUR-T01b and PUR-T06). The host adapters for the two ports (HOST-1).
