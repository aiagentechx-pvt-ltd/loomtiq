# PUR-T00: Contract: purchase order and expected receipt (commands, reads, control tower rows)

Drafted by the task-planner agent (30 Nov 2026). **Ready:** Claude Code (planner) settled Q1 (money) and the other questions on 30 Nov. See "Money (Q1, decided)" and "Planner's answers" below.

Plain words used here:
- A **purchase order (PO)** is what we ordered from one supplier, with lines.
- An **expected receipt** (also called a packing list or advance shipping notice, ASN) is what the supplier says it is sending against PO lines. It may list **declared handling units** (a pallet, a box, a drum). It is optional.
- A **goods receipt note (GRN)** is the record of what was counted at the dock. It comes in PUR-T00b.

Source: [ADR-0025](../../decisions/0025-purchasing-and-goods-receipt.md) (its "Owner's answers" win) and [purchasing-design.md](../../purchasing-design.md) §5.2, §5.3, §7.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | One place for the PO and expected-receipt shapes that purchasing writes and returns, the read shapes the inbound screens need, and the command error codes. Screens and the backend both import it |
| Contract | The schemas below, drafted by the planner. Quantities use `quantitySchema` and `positiveQuantity`. Money uses the new `core/contracts/src/money.ts` ("Money (Q1, decided)") |
| Generator | None |
| Copy this | `core/contracts/src/inventory-commands.ts` (the command envelope, `linesOf`, `code`, `reference`, the `{ code, message }` error constants) and `core/contracts/src/inventory-read.ts` (`quantitySchema`, `stockAttributeSchema`, cursor paging). Spec style: `core/contracts/tests/inventory-commands.spec.ts` |
| Depends on | Nothing hard. Merge MD-T00 first if it is still open (the two-open limit on `core/contracts`).  |
| Size | Medium: about 230 lines of contract plus about 200 of tests. **Stop rule: if the diff passes 450 lines, stop and tell the planner.** |

## Money (Q1, decided)

`core/contracts` may not import `platform/money`, so this task adds `core/contracts/src/money.ts` with the same shapes. A spec proves they agree with the platform; a spec may import platform, `src` may not (as MD-T00 TC7).

- `currencyCode`: three capital letters (`/^[A-Z]{3}$/`).
- `moneySchema`: `{ amount, currency }`. `amount` is a decimal string with at most 4 decimal places (`AMOUNT_SCALE` in `@loomtiq/money`).
- `unitPriceSchema`: `{ amount, currency, unit }`. `amount` has at most 6 decimal places, and `unit` is a unit code. This is `UnitPrice` in `platform/money/src/unit-price.ts`; read it and copy its scale.
- Export only what this task uses: `currencyCode` and `unitPriceSchema`. Add `moneySchema` when a task needs it (R9).

**How a purchase order uses it (v1):**

- The header has `currency: currencyCode.nullable()`, which is null when no line has a price.
- Each line has `unitPrice: unitPriceSchema.nullable().default(null)` in the commands, and `unitPrice: unitPriceSchema.nullable()` in the read. They are in the draft below.
- Two rules, as `superRefine` on the create and amend commands, each naming the line:
  - a line price's `currency` equals the header `currency`, and the header `currency` is present when any line has a price (`purchasingMessages.priceCurrency`);
  - a line price's `unit` equals the line's ordered unit (`purchasingMessages.priceUnit`).
- No taxes, discounts or totals (ADR-0025 Q3).
- **Tests:** add TC cases for both rules and for a price with seven decimal places.

## Planner's answers (30 Nov 2026), binding for every PUR and QA task

| Q | Answer |
| --- | --- |
| Q2 | Add `export` to the eight names, as drafted. A neutral `command-common.ts` is a later clean-up |
| Q3 | A PO number and a GRN number are issued at confirm, with no gaps. A draft has a null number |
| Q3b | Confirming a PO needs one permission, with no second person (ADR-0025 Q4). The second-person rule (D31) applies to the approval steps: an over-tolerance receipt and a quality concession. Keep `same_person_approval` in the contract for those |
| Q4 | PO line statuses are `open`, `closed` (short-closed by the buyer) and `cancelled` |
| Q5 | Drop `at_gate` and `put_away` from the stage list for v1, because nothing feeds them (R9). The gate task and put-away tracking add them back. Keep the nullable ids so a receipt with no expected receipt appears |
| Q6 | Accept the codes-only event, triggered by `inspectionRequired` (ADR-0025 wins over quality-design §6.1). Widening inventory's receive result to return lot and handling-unit ids is a later inventory contract task |
| Q7 | "Counted by" is the last person to save the draft. A difference between counted and expected needs a discrepancy before confirm. Below the under-tolerance, the discrepancy must be `short`. `inspect` stays: inventory sets the status from the item's tracking policy, and `inspectionRequired` tells quality |
| Q8 | The contract defines the domain error codes as constants only. Carrying them through `platform/write` is a later platform task, before the purchasing backend. Use `WRITE-003` for a version conflict |
| Q9 | `MarkRequestReady` needs `quality.inspection.edit`. Priorities are `normal` and `urgent`. Retest dates are a later source. v1 has no inspector assignment: whoever starts the inspection is the inspector |
| Q10 | In v1 a standard is scoped by item and supplier only |
| Q11 | Approval is needed for any `use_as_is` and for releasing a failed lot. The end state without inventory is `recorded`. The event is `quality.disposition_decided.v1` |
| Q12 | `dispositionId` on inventory's status change is a later inventory contract task |
| Q13 | No stories now. The axe check stands in. A story task comes later |
| Q14 | UI-T01 may change `core/inventory/ui` (a mechanical swap of imports and a deletion), as a stated exception |
| Q15 | Use whichever generator spelling works, and record it in the pull request. The missing module `CLAUDE.md` and rules files are a later generator task |
| Q16 | A table with state tabs is right for v1 |
| Q17 | Confirmed: the host passes locations and reasons as props |
| Q18 and Q19 | Later: the party task decides how `finance-core`'s parties relate to suppliers. The UI kit's Indian number grouping is a rule 8 issue, for a `platform/ui` task |

## One small change in merged files

Add the `export` keyword (nothing else) to:
- in `inventory-commands.ts`: `commandId`, `commandEnvelope`, `linesOf`, `positiveQuantity`, `reference`, `code`;
- in `inventory-read.ts`: `pageSize`, `pageToken`.

Don't add them to `index.ts`. The new files import them by relative path. The existing `inventory-commands.spec.ts` and `inventory-read.spec.ts` must pass without edits. (The file names say "inventory"; a rename to a neutral file is a later question, Q2.)

## The contract (draft; copy it, adjusting only for compile errors)

File `core/contracts/src/purchasing-read.ts`:

~~~ts
import { z } from 'zod';
import { code, positiveQuantity, reference } from './inventory-commands';
import { pageSize, pageToken, quantitySchema, stockAttributeSchema } from './inventory-read';

export const purchasingLimits = {
  reasonLength: 200,
  declaredUnitsPerLineMax: 500,
} as const;

export const purchasingReadPaths = {
  purchaseOrders: '/v1/purchasing/purchase-orders',
  purchaseOrder: '/v1/purchasing/purchase-orders/{purchaseOrderId}',
  inboundBoard: '/v1/purchasing/inbound-board',
  expectedReceipt: '/v1/purchasing/expected-receipts/{expectedReceiptId}',
} as const;

export const purchasingMessages = {
  reasonRequired: 'Give a reason.',
  reasonTooLong: `A reason is at most ${purchasingLimits.reasonLength} characters.`,
  version: 'The version is a whole number from 1.',
  newOrChange: 'A new document has no version. A change needs the version you read.',
  duplicateLine: 'A line appears twice.',
  supplierValuesOnly: 'A declared unit takes supplier values only.',
  datesReversed: 'The "from" date must not be after the "to" date.',
  oneDocument: 'A row names an expected receipt, a goods receipt, or both.',
} as const;

export const purchaseOrderStatuses = ['draft', 'confirmed', 'cancelled', 'closed'] as const;
/** Read from receipt progress; never stored on the order. */
export const receiptProgressStates = ['not_received', 'partly_received', 'fully_received'] as const;
export const purchaseOrderLineStatuses = ['open', 'cancelled', 'closed'] as const; // Q4
export const purchaseOrderEventKinds = ['confirmed', 'amended', 'cancelled', 'closed'] as const;
export const expectedReceiptStatuses = ['draft', 'submitted', 'voided', 'received'] as const;
export const submitterKinds = ['buyer', 'supplier'] as const;
/** The v1 server emits expected, unloading, in_review and confirmed. at_gate and put_away wait for the gate module and inventory (Q5). */
export const inboundStages = ['expected', 'at_gate', 'unloading', 'in_review', 'confirmed', 'put_away'] as const;

const id = z.uuid();
const date = z.iso.date();
const count = z.number().int().min(0);
export const version = z.number().int().min(1, purchasingMessages.version);
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });

/** Where a document came from. A re-sent document with the same system key and external id is the same document. */
export const documentSourceSchema = z.object({
  systemKey: code,
  externalId: reference,
  externalVersion: reference.optional(),
});

const supplierAttribute = stockAttributeSchema.refine((attribute) => attribute.source === 'supplier', {
  message: purchasingMessages.supplierValuesOnly,
});

export const declaredUnitShape = {
  typeKey: code,
  label: reference,
  quantity: positiveQuantity,
  attributes: z.array(supplierAttribute),
};

const documentPage = { nextPageToken: z.string().nullable() };

export const purchaseOrderListQuerySchema = z.object({
  search: z.string().optional(),
  supplierId: id.optional(),
  status: z.enum(purchaseOrderStatuses).optional(),
  receiptProgress: z.enum(receiptProgressStates).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export const purchaseOrderRowSchema = z.object({
  id,
  /** Null while the order is a draft (Q3). */
  number: z.string().nullable(),
  revision: version,
  version,
  supplier: namedRef,
  orderDate: date,
  status: z.enum(purchaseOrderStatuses),
  receiptProgress: z.enum(receiptProgressStates),
  lineCount: count,
});

export const purchaseOrderPageSchema = z.object({ rows: z.array(purchaseOrderRowSchema), ...documentPage });

export const purchaseOrderLineSchema = z.object({
  lineId: id,
  lineNumber: z.number().int().min(1),
  item: namedRef,
  variant: variantRef.nullable(),
  orderedQuantity: quantitySchema,
  receivedQuantity: quantitySchema,
  /** Ordered minus received, never below zero. */
  openQuantity: quantitySchema,
  expectedDate: date.nullable(),
  unitPrice: unitPriceSchema.nullable(),
  status: z.enum(purchaseOrderLineStatuses),
  note: z.string().nullable(),
});

export const purchaseOrderEventSchema = z.object({
  kind: z.enum(purchaseOrderEventKinds),
  revision: version,
  occurredAt: z.iso.datetime(),
  by: person,
  reason: z.string().nullable(),
});

export const purchaseOrderDetailSchema = z.object({
  ...purchaseOrderRowSchema.shape,
  branch: z.object({ id, code: z.string() }),
  note: z.string().nullable(),
  source: documentSourceSchema.nullable(),
  lines: z.array(purchaseOrderLineSchema),
  events: z.array(purchaseOrderEventSchema),
});

export const inboundBoardQuerySchema = z
  .object({
    supplierId: id.optional(),
    stage: z.enum(inboundStages).optional(),
    arrivalFrom: date.optional(),
    arrivalTo: date.optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine((query) => query.arrivalFrom === undefined || query.arrivalTo === undefined || query.arrivalFrom <= query.arrivalTo, {
    message: purchasingMessages.datesReversed,
    path: ['arrivalFrom'],
  });

/** Rows come from expected receipts. A goods receipt made with no expected receipt has a null expectedReceiptId (Q5). */
export const inboundBoardRowSchema = z
  .object({
    expectedReceiptId: id.nullable(),
    expectedReceiptNumber: z.string().nullable(),
    goodsReceiptId: id.nullable(),
    goodsReceiptNumber: z.string().nullable(),
    supplier: namedRef,
    expectedArrivalDate: date.nullable(),
    supplierDocumentRef: z.string().nullable(),
    vehicleRef: z.string().nullable(),
    lineCount: count,
    declaredUnitCount: count,
    stage: z.enum(inboundStages),
  })
  .refine((row) => row.expectedReceiptId !== null || row.goodsReceiptId !== null, {
    message: purchasingMessages.oneDocument,
    path: ['expectedReceiptId'],
  });

export const inboundBoardPageSchema = z.object({ rows: z.array(inboundBoardRowSchema), ...documentPage });

export const expectedReceiptLineSchema = z.object({
  lineId: id,
  purchaseOrder: z.object({ id, number: z.string().nullable() }),
  purchaseOrderLineId: id,
  item: namedRef,
  variant: variantRef.nullable(),
  quantity: positiveQuantity,
  supplierLotCode: z.string().nullable(),
  units: z.array(z.object({ unitId: id, ...declaredUnitShape })),
});

export const expectedReceiptDetailSchema = z.object({
  id,
  number: z.string().nullable(),
  version,
  status: z.enum(expectedReceiptStatuses),
  submittedBy: z.enum(submitterKinds),
  supplier: namedRef,
  expectedArrivalDate: date,
  supplierDocumentRef: z.string().nullable(),
  vehicleRef: z.string().nullable(),
  replaces: id.nullable(),
  lines: z.array(expectedReceiptLineSchema),
});

export type PurchaseOrderListQuery = z.infer<typeof purchaseOrderListQuerySchema>;
export type PurchaseOrderRow = z.infer<typeof purchaseOrderRowSchema>;
export type PurchaseOrderPage = z.infer<typeof purchaseOrderPageSchema>;
export type PurchaseOrderLine = z.infer<typeof purchaseOrderLineSchema>;
export type PurchaseOrderDetail = z.infer<typeof purchaseOrderDetailSchema>;
export type InboundBoardQuery = z.infer<typeof inboundBoardQuerySchema>;
export type InboundBoardRow = z.infer<typeof inboundBoardRowSchema>;
export type InboundBoardPage = z.infer<typeof inboundBoardPageSchema>;
export type ExpectedReceiptDetail = z.infer<typeof expectedReceiptDetailSchema>;
~~~

File `core/contracts/src/purchasing-commands.ts`:

~~~ts
import { z } from 'zod';
import {
  code,
  commandId,
  inventoryCommandErrors,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
  reference,
} from './inventory-commands';
import {
  declaredUnitShape,
  documentSourceSchema,
  purchaseOrderStatuses,
  purchasingLimits,
  purchasingMessages,
  version,
} from './purchasing-read';

/** The codes these commands add to the write envelope. The transport for them is a separate change (Q8). */
export const purchasingCommandErrors = {
  idempotencyConflict: inventoryCommandErrors.idempotencyConflict,
  supplierInactive: { code: 'supplier_inactive', message: 'The supplier is inactive. Choose an active one.' },
  purchaseOrderNotOpen: { code: 'purchase_order_not_open', message: 'The purchase order is not open.' },
  purchaseOrderLineClosed: { code: 'purchase_order_line_closed', message: 'The purchase order line is closed.' },
  unitNotAllowed: { code: 'unit_not_allowed', message: 'This unit cannot be used for this item.' },
  expectedReceiptVoided: { code: 'expected_receipt_voided', message: 'The expected receipt was voided.' },
  approvalRequired: { code: 'approval_required', message: 'Someone with the approve permission must do this.' },
  samePersonApproval: { code: 'same_person_approval', message: 'The person who entered this cannot approve it.' },
} as const;

const id = z.uuid();
const reason = z.string().trim().min(1, purchasingMessages.reasonRequired).max(purchasingLimits.reasonLength, purchasingMessages.reasonTooLong);
const note = z.string().max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong).nullable().default(null);
const nullableVersion = version.nullable();

/** A new document has no id and no version; a change has both. */
const isNewOrChange = (command: { documentId: string | null; expectedVersion: number | null }) =>
  (command.documentId === null) === (command.expectedVersion === null);

const hasUniqueLineIds = (lines: readonly { lineId: string | null }[]) => {
  const ids = lines.flatMap((line) => (line.lineId === null ? [] : [line.lineId]));
  return new Set(ids).size === ids.length;
};

const purchaseOrderLine = z.object({
  /** Null for a new line; the server gives it a stable id. */
  lineId: id.nullable(),
  itemId: id,
  variantId: id.nullable(),
  orderedQuantity: positiveQuantity,
  expectedDate: z.iso.date().nullable(),
  unitPrice: unitPriceSchema.nullable().default(null),
  note,
});

/** On an amendment a removed line is cancelled, not left out. */
const amendedLine = z.object({ ...purchaseOrderLine.shape, cancelled: z.boolean().default(false) });

export const savePurchaseOrderSchema = z
  .object({
    commandId,
    /** Null starts a new draft; an id changes that draft. */
    purchaseOrderId: id.nullable(),
    expectedVersion: nullableVersion,
    supplierId: id,
    orderDate: z.iso.date(),
    note,
    /** Null: entered here. The server then sets the system key to loomtiq. */
    source: documentSourceSchema.nullable().default(null),
    lines: linesOf(purchaseOrderLine),
  })
  .refine((command) => isNewOrChange({ documentId: command.purchaseOrderId, expectedVersion: command.expectedVersion }), {
    message: purchasingMessages.newOrChange,
    path: ['expectedVersion'],
  })
  .refine((command) => hasUniqueLineIds(command.lines), { message: purchasingMessages.duplicateLine, path: ['lines'] });

export const confirmPurchaseOrderSchema = z.object({ commandId, purchaseOrderId: id, expectedVersion: version });

export const amendPurchaseOrderSchema = z
  .object({
    commandId,
    purchaseOrderId: id,
    expectedRevision: version,
    reason,
    note,
    lines: linesOf(amendedLine),
  })
  .refine((command) => hasUniqueLineIds(command.lines), { message: purchasingMessages.duplicateLine, path: ['lines'] });

const endPurchaseOrder = { commandId, purchaseOrderId: id, expectedVersion: version, reason };
export const cancelPurchaseOrderSchema = z.object(endPurchaseOrder);
/** Closing leaves a short-received line short: "no more is coming". */
export const closePurchaseOrderSchema = z.object(endPurchaseOrder);

export const purchaseOrderResultSchema = z.object({
  commandId,
  purchaseOrderId: id,
  revision: version,
  status: z.enum(purchaseOrderStatuses),
});

const expectedReceiptLine = z.object({
  /** A line that points to no purchase order line is refused. */
  purchaseOrderLineId: id,
  quantity: positiveQuantity,
  supplierLotCode: reference.nullable(),
  units: z.array(z.object(declaredUnitShape)).max(purchasingLimits.declaredUnitsPerLineMax),
});

export const saveExpectedReceiptSchema = z
  .object({
    commandId,
    expectedReceiptId: id.nullable(),
    expectedVersion: nullableVersion,
    supplierId: id,
    expectedArrivalDate: z.iso.date(),
    supplierDocumentRef: reference.nullable(),
    vehicleRef: reference.nullable(),
    /** The expected receipt this one corrects. The server voids nothing by itself. */
    replaces: id.nullable(),
    source: documentSourceSchema.nullable().default(null),
    lines: linesOf(expectedReceiptLine),
  })
  .refine((command) => isNewOrChange({ documentId: command.expectedReceiptId, expectedVersion: command.expectedVersion }), {
    message: purchasingMessages.newOrChange,
    path: ['expectedVersion'],
  });

export const submitExpectedReceiptSchema = z.object({ commandId, expectedReceiptId: id, expectedVersion: version });
export const voidExpectedReceiptSchema = z.object({ commandId, expectedReceiptId: id, expectedVersion: version, reason });

export const expectedReceiptResultSchema = z.object({ commandId, expectedReceiptId: id, version });

export type SavePurchaseOrderInput = z.infer<typeof savePurchaseOrderSchema>;
export type ConfirmPurchaseOrderInput = z.infer<typeof confirmPurchaseOrderSchema>;
export type AmendPurchaseOrderInput = z.infer<typeof amendPurchaseOrderSchema>;
export type CancelPurchaseOrderInput = z.infer<typeof cancelPurchaseOrderSchema>;
export type ClosePurchaseOrderInput = z.infer<typeof closePurchaseOrderSchema>;
export type PurchaseOrderResult = z.infer<typeof purchaseOrderResultSchema>;
export type SaveExpectedReceiptInput = z.infer<typeof saveExpectedReceiptSchema>;
export type SubmitExpectedReceiptInput = z.infer<typeof submitExpectedReceiptSchema>;
export type VoidExpectedReceiptInput = z.infer<typeof voidExpectedReceiptSchema>;
export type ExpectedReceiptResult = z.infer<typeof expectedReceiptResultSchema>;
~~~

**Zod 4 note.** Don't call `.extend()` on a schema that has `.refine()` (the code above avoids it by spreading `.shape` first). If zod rejects a spread, fix it locally and say so in the pull request.

## Permission keys these commands will use (named here; declared by the backend task, not now)

`purchasing.purchase-order.view / save / edit / cancel / approve / print / export`, `purchasing.expected-receipt.view / save / edit / cancel`. Only the allowed actions: save, view, edit, cancel, approve, print, export.

## Files

Create: `core/contracts/src/purchasing-read.ts`, `core/contracts/src/purchasing-commands.ts`, `core/contracts/tests/purchasing.spec.ts`.
Change: `core/contracts/src/index.ts` (export the two new files' names, in the file's order, after the inventory block); `inventory-commands.ts` and `inventory-read.ts` (the `export` keywords only).
Don't touch: any other module, `reference.ts`, `finance-core.ts`.

## Acceptance criteria and checks

Name each test `PUR-T00 TC<n>` plus the behaviour.

- **AC1** *Given* a save body for a purchase order, *when* parsed, *then* good values pass and bad ones name their field.
  - **TC1** (unit) A good new draft passes and `note` and `source` default to null. Each of these is rejected, naming the field: no lines, 501 lines, an ordered quantity of `"0"`, a repeated `lineId`, a new draft that carries an `expectedVersion`, a change with no `expectedVersion`.
- **AC2** *Given* a lifecycle command, *when* parsed, *then* it carries what the server needs.
  - **TC2** (unit) Cancel and close need a reason: a blank one and a 201-character one are rejected. Confirm needs `expectedVersion`. Amend needs `expectedRevision` of at least 1, accepts a line with `cancelled: true`, and rejects a repeated `lineId`.
- **AC3** *Given* an expected receipt, *when* parsed, *then* its declared units are supplier-only.
  - **TC3** (unit) A good body passes. A line with no `purchaseOrderLineId` is rejected. A declared unit whose attribute has `source: 'measured'` is rejected. 501 declared units on one line are rejected. `replaces` may be null.
- **AC4** *Given* read data, *when* parsed, *then* shapes and defaults hold.
  - **TC4** (unit) The list query defaults the page size to 50 and rejects 501. An unknown status is rejected. A detail with `openQuantity` as `{ value, unit }` passes, and one with a JavaScript number as a quantity is rejected.
  - **TC5** (unit) An inbound board row with both ids null is rejected; with one id it passes. A query with `arrivalFrom` after `arrivalTo` is rejected. An unknown stage is rejected, and all six stages are accepted.
- **AC5** *Given* the error constants, *then* they are consistent.
  - **TC6** (unit) Error codes are unique. `idempotencyConflict` is the same object inventory exports. Every code is lowercase words with underscores.
- **AC6** Nothing merged changes behaviour.
  - **TC7** (unit) `inventory-commands.spec.ts` and `inventory-read.spec.ts` pass with no edit.
- **AC7** Checks pass:
  - `pnpm exec nx run core-contracts:lint`, `:typecheck`, `:test`;
  - delete `core/contracts/dist`, then `pnpm exec nx run core-contracts:build --skip-nx-cache`;
  - `pnpm exec nx run core-inventory:typecheck` (inventory imports the contract);
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd`. Every exported name is used by PUR-T00b, PUR-T01, PUR-T01b or the backend tasks; if knip reports one as unused, stop and tell the planner.
  - A word check on the two new files: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile" -- core/contracts/src/purchasing-read.ts core/contracts/src/purchasing-commands.ts` prints nothing.

## Out of scope

Taxes, discounts and totals. Goods receipt (PUR-T00b). Reversal, resolving a discrepancy, importing POs (PUR-T00c). Supplier (party) read contract, which belongs to master data. Endpoint paths for commands. Permission declarations. The inbound summary read. Any in-module rule such as "declared unit quantities add up to the line quantity" (server work).

=====
