# PUR-T01b: The receiving screen: count goods, record discrepancies, confirm, against an in-memory API

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when PUR-T01 and PUR-T00b are merged. Q7 answers settle two rules the memory API follows.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: **receiving** is the clerk at the dock counting what arrived against a **purchase order (PO)** line, optionally seeded by the supplier's **expected receipt** (packing list, ASN). A **discrepancy** is a difference with a reason and a **disposition** (accept, return, claim, inspect). A line **beyond tolerance** needs a second person with the approve permission.

| Field | Value |
| --- | --- |
| Module | `core/purchasing/ui/` only (the module exists from PUR-T01). Allowed paths outside: the `purchasing.*` block in `en.ts`, `products/loomtiq/apps/web/src/modules/purchasing/receiving.spec.tsx` (new) |
| Goal | The clerk starts from an expected receipt, enters counted quantities, lot and target location, records discrepancies, saves the draft, and confirms. A second person approves a line beyond tolerance. Built on the contract and the memory API, so the screen is ready before the backend |
| Contract | PUR-T00 and PUR-T00b, merged: `ExpectedReceiptDetail`, `PurchaseOrderDetail`, `GoodsReceiptDetail`, `saveGoodsReceiptDraftSchema`, `confirmGoodsReceiptSchema`, `discardGoodsReceiptDraftSchema`, `goodsReceiptResultSchema`, `purchasingCommandErrors`. Don't change them |
| Generator | None |
| Copy this | PUR-T01's own files (port, memory API, sample, screen layout) and `core/inventory/ui/stock-detail.tsx` for a detail with sections. `core/org/ui/branch-form.tsx` for a small form |
| Depends on | PUR-T01, PUR-T00b (both on `main`) |
| Size | Medium to large: about 450 lines. **Stop rule: if it passes 500 lines, stop and tell the planner.** The natural split is the memory API's rule code versus the screen files; do not split without the planner |

## What the screen does

- **Props only:** `ReceivingScreen({ api, expectedReceiptId, defaultLocationId, locations, reasonOptions, canApprove, onConfirmed })`. `locations` is a list of `{ id, code }` and `reasonOptions` a list of `{ code, label }`, both given by the host (inventory and the pack own them); `defaultLocationId` comes from the branch setting `purchasing.receiving_location`.
- **Load:** the expected receipt and the PO detail of each line's PO (open quantity). Loading, failed and not-found states.
- **One row per line:** item, expected quantity (declared), open on the PO, counted quantity (an input), lot code, target location, difference, tolerance result chip (within, over, under) and "Needs approval" when the line says so. Declared units are listed under the line; a received unit can be matched to one.
- **Discrepancies:** per line, "Add discrepancy" opens a small form: kind, quantity, reason (from `reasonOptions`), disposition, note. The form refuses `accept` for `damaged` and `wrong_item` (the contract's rule).
- **Buttons:** Save draft (`saveGoodsReceiptDraft`), Confirm (`confirmGoodsReceipt`), Discard (`discardGoodsReceiptDraft`, asks first). One primary button per view (DESIGN).
- **Confirm results:** on success shows the receipt number and calls `onConfirmed`. On a structured error shows its message near the button and the line it names. `approval_required` and `same_person_approval` get their own text.
- **Quantities** are decimal strings with the unit, shown as received (`quantityText`). Never `Number()`. A quantity input is validated with the contract's schema at the edge (R11).

## The memory API (rules it applies, so the screen behaves like the real thing)

`MemoryPurchasingApi({ currentUserId, sample? })` extends PUR-T01's memory API with:
- `expectedReceipt(id)`, `purchaseOrder(id)`, `goodsReceipt(id)`, `saveGoodsReceiptDraft(cmd)`, `confirmGoodsReceipt(cmd)`, `discardGoodsReceiptDraft(cmd)`.
- **Tolerance:** a fixed sample rule: over 5 percent, under 5 percent, approval beyond. Computed with `@loomtiq/decimal` (`parseDecimal`, `compareDecimal`, `addDecimal`, `subtractDecimal`). Never JavaScript numbers.
- **Progress:** confirming adds each line's accepted quantity to that PO line's received quantity and recomputes open.
- **Approval (D31):** confirming a GRN with any `needsApproval` line fails with `approval_required` when the caller has no approve right, and with `same_person_approval` when `currentUserId` equals the person who counted (Q7: creator or last saver; the sample uses the creator until the planner decides).
- **Idempotency:** a replay of a confirm with the same `commandId` returns the stored result; the same id with a different body fails with `idempotency_conflict`.
- Damaged and wrong-item quantities are never added to `acceptedQuantity`.

## Files

Create under `core/purchasing/ui/`: `receiving-screen.tsx` (+ `receiving-line.tsx`, `discrepancy-form.tsx`, `receiving-actions.tsx` as needed), `memory-purchasing-api.ts`, `purchasing-receiving-sample.ts`. Change: `purchasing-read-api.ts` (the new port methods, split into a command port and a read port if one grows past ten methods), `index.ts`, `en.ts` (the same `purchasing.*` block), the module README (glossary additions). Test: `products/loomtiq/apps/web/src/modules/purchasing/receiving.spec.tsx`.

## Acceptance criteria and checks

Name tests `PUR-T01b TC<n>`.

- **AC1** Counting and confirming.
  - **TC1** (spec) Counted equals expected on every line; Confirm succeeds, shows the receipt number, calls `onConfirmed` once, and the PO line's open quantity falls by the counted amount.
  - **TC2** (spec) A short count (less than expected) shows the difference as a decimal string with its unit (for example `3.500 PCS`), not a JavaScript number.
- **AC2** Discrepancies.
  - **TC3** (spec) Adding a `short` discrepancy with reason and disposition `claim` appears on the line after Save draft and survives a reload of the draft.
  - **TC4** (spec) Choosing `accept` for kind `damaged` is refused on the form with the contract message, and no draft is saved.
- **AC3** Approval beyond tolerance.
  - **TC5** (spec) A count 10 percent over open shows "Over" and "Needs approval". Confirming as the person who counted shows the `same_person_approval` message and the receipt stays a draft.
  - **TC6** (spec) The same receipt confirmed by another user with `canApprove` succeeds. A user without `canApprove` gets the `approval_required` message.
- **AC4** Retry safety.
  - **TC7** (spec) Pressing Confirm twice with one `commandId` posts once (the PO line is reduced once).
- **AC5** Failures and states.
  - **TC8** (spec) An API whose `expectedReceipt()` throws shows the error state. A missing expected receipt shows not found.
  - **TC9** (spec) Discard asks first; confirming the question marks the draft discarded.
- **AC6** Accessible.
  - **TC10** (spec) `axe.run` finds no violations in the light and the dark scheme with a line expanded and the discrepancy form open.
- **AC7** Core stays neutral: the purchasing word check prints nothing.
- **AC8** Checks: as PUR-T01 AC8 with the spec file `receiving.spec.tsx`.

## Out of scope

Autosave and the offline queue (the handheld task). Printing tags. Scanning. The reversal. Resolving a claim. Gate entry. Put-away. The real location and reason lists (hosts pass them). The tolerance decision table. Any change to a contract or to PUR-T01's board.
