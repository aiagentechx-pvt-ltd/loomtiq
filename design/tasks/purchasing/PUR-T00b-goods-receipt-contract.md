# PUR-T00b: Contract: goods receipt note, discrepancies, confirm, and the "goods receipt confirmed" event

Drafted by the task-planner agent (30 Nov 2026). **Status: draft. The event part is blocked on Q6; the rest is ready.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: a **goods receipt note (GRN)** records what was counted at the dock against PO lines. It starts as a draft (saved many times), then **confirms** (one transaction with the stock posting, D32) or is **discarded**. A **discrepancy** is a difference between what was expected and what was counted. **Tolerance** is how far received may differ from open before a second person must approve.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The GRN, its lines, received units, discrepancies, the draft/confirm/discard commands, the GRN detail read the receiving screen needs, and the event purchasing publishes when a GRN confirms |
| Contract | The schemas below. Quantities as in PUR-T00 |
| Generator | None |
| Copy this | PUR-T00's `purchasing-read.ts` and `purchasing-commands.ts` (you add to both), and `inventory-commands.ts` `receiveLineSchema` for the lot and handling-unit shape |
| Depends on | PUR-T00 merged |
| Size | Medium: about 200 lines of contract plus about 170 of tests. **Stop rule: if the diff passes 450 lines, stop and tell the planner.** |

## The contract (draft)

Add to `core/contracts/src/purchasing-read.ts` (it already imports `z`, `code`, `positiveQuantity`, `reference`, `quantitySchema`, `stockAttributeSchema`; add `signed` nothing). Reuse the file's `id`, `person`, `namedRef`, `variantRef`, `documentPage` and `version`.

**Add to the constants PUR-T00 created:**

- in `purchasingLimits`: `photosPerDiscrepancyMax: 10` and `discrepanciesPerLineMax: 20`;
- in `purchasingMessages`:
  - `measuredValuesOnly: 'A received unit takes measured values only.'`
  - `unpostedCannotBeAccepted: 'Damaged or wrong goods are not posted, so they cannot be accepted.'`

Then add:

~~~ts
export const goodsReceiptStatuses = ['draft', 'confirmed', 'discarded'] as const;
export const discrepancyKinds = ['short', 'excess', 'damaged', 'wrong_item'] as const;
export const discrepancyDispositions = ['accept', 'return', 'claim', 'inspect'] as const;
export const toleranceResults = ['within', 'over', 'under'] as const;

/** Kinds that are never posted (owner's answer Q1): they cannot be accepted. */
export const unpostedDiscrepancyKinds = ['damaged', 'wrong_item'] as const;

const percent = quantitySchema.shape.value;

const measuredAttribute = stockAttributeSchema.refine((attribute) => attribute.source === 'measured', {
  message: purchasingMessages.measuredValuesOnly,
});

export const receivedUnitShape = {
  /** Null: the server numbers it. */
  code: reference.nullable(),
  typeKey: code,
  quantity: positiveQuantity,
  attributes: z.array(measuredAttribute),
  /** The declared unit this one matches, so one scan matches one declared unit. */
  matchesDeclaredUnitId: id.nullable(),
};

export const discrepancyShape = {
  kind: z.enum(discrepancyKinds),
  quantity: positiveQuantity,
  /** From the pack. */
  reasonCode: code,
  disposition: z.enum(discrepancyDispositions),
  note: z.string().max(500).nullable(),
  photoFileIds: z.array(id).max(purchasingLimits.photosPerDiscrepancyMax),
};

const toleranceCheckSchema = z.object({
  openQuantity: quantitySchema,
  overPercent: percent,
  underPercent: percent, // Q7: the design does not say what "under" does
  approvalBeyond: z.boolean(),
  result: z.enum(toleranceResults),
});

export const goodsReceiptLineSchema = z.object({
  lineId: id,
  lineNumber: z.number().int().min(1),
  purchaseOrder: z.object({ id, number: z.string().nullable() }),
  purchaseOrderLineId: id,
  item: namedRef,
  variant: variantRef.nullable(),
  /** What the expected receipt declared, else the PO line's open quantity when the line was added. Kept so history is stable. */
  expectedQuantity: quantitySchema,
  countedQuantity: quantitySchema,
  /** What is posted. */
  acceptedQuantity: quantitySchema,
  toLocation: z.object({ id, code: z.string() }),
  lot: z.object({ code: z.string(), attributes: z.array(stockAttributeSchema) }).nullable(),
  units: z.array(z.object({ unitId: id, ...receivedUnitShape })),
  discrepancies: z.array(z.object({ discrepancyId: id, ...discrepancyShape })),
  toleranceCheck: toleranceCheckSchema,
  /** True when the line is beyond tolerance and the tolerance rule asks for approval. */
  needsApproval: z.boolean(),
});

export const goodsReceiptDetailSchema = z.object({
  id,
  /** Null while a draft (Q3). */
  number: z.string().nullable(),
  version,
  status: z.enum(goodsReceiptStatuses),
  /** A plain business date at the branch. */
  businessDate: z.iso.date(),
  supplier: namedRef,
  expectedReceiptId: id.nullable(),
  deliveryNoteRef: z.string().nullable(),
  vehicleRef: z.string().nullable(),
  startedAt: z.iso.datetime(),
  confirmedAt: z.iso.datetime().nullable(),
  /** Who counted. Both are given until the planner settles which one the separate-person rule uses (Q7). */
  createdBy: person,
  lastSavedBy: person,
  needsApproval: z.boolean(),
  movementId: id.nullable(),
  lines: z.array(goodsReceiptLineSchema),
});

export type GoodsReceiptLine = z.infer<typeof goodsReceiptLineSchema>;
export type GoodsReceiptDetail = z.infer<typeof goodsReceiptDetailSchema>;
~~~

(Add `goodsReceipt: '/v1/purchasing/goods-receipts/{goodsReceiptId}'` to `purchasingReadPaths`.)

Add to `core/contracts/src/purchasing-commands.ts` (also import `commandEnvelope`, `discrepancyShape`, `receivedUnitShape`, `unpostedDiscrepancyKinds`, `goodsReceiptStatuses`):

~~~ts
purchasingCommandErrors.overReceiptNotApproved = {
  code: 'over_receipt_not_approved',
  message: 'The quantity is beyond tolerance and nobody has approved it.',
};

/** What the error carries, so the screen can name the line. */
export const overReceiptDetailSchema = z.object({
  lineId: id,
  openQuantity: quantitySchema,
  countedQuantity: quantitySchema,
  overPercent: quantitySchema.shape.value,
});

const discrepancyInput = z.object(discrepancyShape).refine(
  (discrepancy) => !(discrepancy.disposition === 'accept' && unpostedDiscrepancyKinds.some((kind) => kind === discrepancy.kind)),
  { message: purchasingMessages.unpostedCannotBeAccepted, path: ['disposition'] },
);

const goodsReceiptLine = z.object({
  lineId: id.nullable(),
  purchaseOrderLineId: id,
  /** May be zero: nothing of this line arrived. */
  countedQuantity: quantitySchema,
  toLocationId: id,
  lot: z.object({ code: reference, attributes: z.array(stockAttributeSchema) }).nullable(),
  units: z.array(z.object(receivedUnitShape)),
  discrepancies: z.array(discrepancyInput).max(purchasingLimits.discrepanciesPerLineMax),
});

/** `businessDate` is the day it was received; `device` and `sequence` serve the offline queue. */
const goodsReceiptHeader = {
  ...commandEnvelope,
  supplierId: id,
  expectedReceiptId: id.nullable(),
  deliveryNoteRef: reference.nullable(),
  vehicleRef: reference.nullable(),
};

export const saveGoodsReceiptDraftSchema = z
  .object({
    ...goodsReceiptHeader,
    goodsReceiptId: id.nullable(),
    expectedVersion: nullableVersion,
    lines: linesOf(goodsReceiptLine),
  })
  .refine((command) => isNewOrChange({ documentId: command.goodsReceiptId, expectedVersion: command.expectedVersion }), {
    message: purchasingMessages.newOrChange,
    path: ['expectedVersion'],
  })
  .refine((command) => hasUniqueLineIds(command.lines), { message: purchasingMessages.duplicateLine, path: ['lines'] });

export const confirmGoodsReceiptSchema = z.object({ ...commandEnvelope, goodsReceiptId: id, expectedVersion: version });
export const discardGoodsReceiptDraftSchema = z.object({ ...commandEnvelope, goodsReceiptId: id, expectedVersion: version, reason });

/** Confirming returns the stock movement. A replay returns the same result (ADR-0008). */
export const goodsReceiptResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  version,
  status: z.enum(goodsReceiptStatuses),
  movementId: id.nullable(),
});
~~~

New file `core/contracts/src/purchasing-events.ts` (the event; UNSURE parts marked):

~~~ts
import { z } from 'zod';
import { quantitySchema } from './inventory-read';

export const purchasingEventNames = {
  goodsReceiptConfirmed: 'purchasing.goods_receipt_confirmed.v1',
} as const;

const id = z.uuid();

/**
 * Published in the confirm transaction, from the outbox, at least once. Consumers deduplicate on `eventId`.
 * Carries only what purchasing knows: codes, not inventory ids (Q6).
 */
export const goodsReceiptConfirmedEventSchema = z.object({
  eventId: id,
  occurredAt: z.iso.datetime(),
  goodsReceiptId: id,
  number: z.string(),
  branchId: id,
  supplierId: id,
  businessDate: z.iso.date(),
  /** The one inventory movement the confirm posted. */
  movementId: id,
  lines: z.array(
    z.object({
      lineId: id,
      /** Each line names its own purchase order line: one receipt may span several orders. */
      purchaseOrderLineId: id,
      itemId: id,
      variantId: id.nullable(),
      acceptedQuantity: quantitySchema,
      toLocationId: id,
      lot: z.object({ code: z.string() }).nullable(),
      /** UNSURE (Q6): the code is null here when inventory numbers the unit and does not return the code. */
      handlingUnits: z.array(z.object({ code: z.string().nullable(), typeKey: z.string() })),
      inspectionRequired: z.boolean(),
    }),
  ),
});

export type GoodsReceiptConfirmedEvent = z.infer<typeof goodsReceiptConfirmedEventSchema>;
~~~

Q6 recommendation: the shape above. Quality's wishes (`statusAfter`, `lotId`, handling-unit ids) need `movementResultSchema` to return them; that is an inventory contract change for the inventory planner, not this task.

Add the new names to `index.ts`. Fix the two stray lines in the first code fence above before copying: it is a reminder, not code (add `photosPerDiscrepancyMax: 10` to `purchasingLimits` and delete that fence).

## Files

Create: `core/contracts/src/purchasing-events.ts`, `core/contracts/tests/purchasing-goods-receipt.spec.ts`.
Change: `purchasing-read.ts`, `purchasing-commands.ts`, `index.ts`.

## Acceptance criteria and checks

Name each test `PUR-T00b TC<n>`.

- **AC1** *Given* a draft save, *when* parsed, *then* counts, units and discrepancies are checked.
  - **TC1** (unit) A good draft passes. A counted quantity of `"0"` passes. A line with no `toLocationId`, a received unit with a `supplier` attribute, 21 discrepancies on one line and 0 lines are each rejected.
  - **TC2** (unit) A new draft with a version, and a change with none, are rejected. A repeated `lineId` is rejected.
- **AC2** *Given* a discrepancy, *when* parsed, *then* goods that are not posted cannot be accepted.
  - **TC3** (unit) `damaged` with `accept` and `wrong_item` with `accept` are rejected naming `disposition`. `damaged` with `return`, `claim` or `inspect`, and `short` with `accept`, pass.
- **AC3** *Given* confirm and discard, *when* parsed, *then* the version and (for discard) a reason are required.
  - **TC4** (unit) Confirm without `expectedVersion` is rejected. Discard needs a non-blank reason. Both need a version 7 `commandId`.
- **AC4** *Given* the detail read, *when* parsed, *then* each line carries its tolerance result and the people.
  - **TC5** (unit) A detail with a line whose `toleranceCheck.result` is `over` and `needsApproval: true` passes; an unknown result is rejected. `createdBy` and `lastSavedBy` are both required. A confirmed detail has a `movementId`, a draft has null (no rule enforced here; the test only parses both).
- **AC5** *Given* the event, *when* parsed, *then* it carries the lines, the movement and the PO line.
  - **TC6** (unit) A good event passes. An event line with no `purchaseOrderLineId`, or with a quantity as a JavaScript number, is rejected. The event name equals `purchasing.goods_receipt_confirmed.v1`.
- **AC6** *Given* the new error, *then* it joins the list.
  - **TC7** (unit) `over_receipt_not_approved` is unique among the codes. `overReceiptDetailSchema` rejects a missing `lineId`.
- **AC7** Checks: as PUR-T00 AC7 (lint, typecheck, test, clean-dist build, `core-inventory:typecheck` not needed, both readability checks, the word check on the three purchasing files). The stop rule for unused exports applies.

## Out of scope

Reversing a receipt, resolving a discrepancy, importing POs (PUR-T00c). Inventory ids in the event (Q6). A `kind: receipt | reversal` field. A GRN list read. The tolerance decision table (backend). The `inspect` disposition's stock status (Q7). Endpoint paths for commands.

=====
