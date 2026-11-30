import { z } from 'zod';
import {
  commandId,
  inventoryCommandErrors,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { currencyCode, unitPriceSchema } from './money';
import {
  declaredUnitShape,
  documentSourceSchema,
  purchaseOrderStatuses,
  purchasingLimits,
  purchasingMessages,
  version,
} from './purchasing-read';

/** The codes these commands add to the write envelope. The transport for them is a separate change. */
export const purchasingCommandErrors = {
  idempotencyConflict: inventoryCommandErrors.idempotencyConflict,
  supplierInactive: {
    code: 'supplier_inactive',
    message: 'The supplier is inactive. Choose an active one.',
  },
  purchaseOrderNotOpen: {
    code: 'purchase_order_not_open',
    message: 'The purchase order is not open.',
  },
  purchaseOrderLineClosed: {
    code: 'purchase_order_line_closed',
    message: 'The purchase order line is closed.',
  },
  unitNotAllowed: {
    code: 'unit_not_allowed',
    message: 'This unit cannot be used for this item.',
  },
  expectedReceiptVoided: {
    code: 'expected_receipt_voided',
    message: 'The expected receipt was voided.',
  },
  approvalRequired: {
    code: 'approval_required',
    message: 'Someone with the approve permission must do this.',
  },
  samePersonApproval: {
    code: 'same_person_approval',
    message: 'The person who entered this cannot approve it.',
  },
} as const;

const id = z.uuid();
const reason = z
  .string()
  .trim()
  .min(1, purchasingMessages.reasonRequired)
  .max(purchasingLimits.reasonLength, purchasingMessages.reasonTooLong);
const note = z
  .string()
  .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
  .nullable()
  .default(null);
const nullableVersion = version.nullable();

/** A new document has no id and no version; a change has both. */
const isNewOrChange = (command: { documentId: string | null; expectedVersion: number | null }) =>
  (command.documentId === null) === (command.expectedVersion === null);

const hasUniqueLineIds = (lines: readonly { lineId: string | null }[]) => {
  const ids = lines.flatMap((line) => (line.lineId === null ? [] : [line.lineId]));
  return new Set(ids).size === ids.length;
};

interface PricedOrder {
  currency: string | null;
  lines: readonly {
    orderedQuantity: { unit: string };
    unitPrice: { currency: string; unit: string } | null;
  }[];
}

/** Every priced line is in the order currency and per its own ordered unit. Each issue names its line. */
function checkLinePrices(order: PricedOrder, context: z.RefinementCtx) {
  order.lines.forEach((line, index) => {
    if (line.unitPrice === null) {
      return;
    }
    if (line.unitPrice.currency !== order.currency) {
      context.addIssue({
        code: 'custom',
        message: purchasingMessages.priceCurrency,
        path: ['lines', index, 'unitPrice', 'currency'],
      });
    }
    if (line.unitPrice.unit !== line.orderedQuantity.unit) {
      context.addIssue({
        code: 'custom',
        message: purchasingMessages.priceUnit,
        path: ['lines', index, 'unitPrice', 'unit'],
      });
    }
  });
}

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
    /** Null when no line has a price. */
    currency: currencyCode.nullable().default(null),
    note,
    /** Null: entered here. The server then sets the system key to loomtiq. */
    source: documentSourceSchema.nullable().default(null),
    lines: linesOf(purchaseOrderLine),
  })
  .refine(
    (command) =>
      isNewOrChange({
        documentId: command.purchaseOrderId,
        expectedVersion: command.expectedVersion,
      }),
    { message: purchasingMessages.newOrChange, path: ['expectedVersion'] },
  )
  .refine((command) => hasUniqueLineIds(command.lines), {
    message: purchasingMessages.duplicateLine,
    path: ['lines'],
  })
  .superRefine(checkLinePrices);

export const confirmPurchaseOrderSchema = z.object({
  commandId,
  purchaseOrderId: id,
  expectedVersion: version,
});

export const amendPurchaseOrderSchema = z
  .object({
    commandId,
    purchaseOrderId: id,
    expectedRevision: version,
    reason,
    /** Null when no line has a price. */
    currency: currencyCode.nullable().default(null),
    note,
    lines: linesOf(amendedLine),
  })
  .refine((command) => hasUniqueLineIds(command.lines), {
    message: purchasingMessages.duplicateLine,
    path: ['lines'],
  })
  .superRefine(checkLinePrices);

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
  .refine(
    (command) =>
      isNewOrChange({
        documentId: command.expectedReceiptId,
        expectedVersion: command.expectedVersion,
      }),
    { message: purchasingMessages.newOrChange, path: ['expectedVersion'] },
  );

export const submitExpectedReceiptSchema = z.object({
  commandId,
  expectedReceiptId: id,
  expectedVersion: version,
});
export const voidExpectedReceiptSchema = z.object({
  commandId,
  expectedReceiptId: id,
  expectedVersion: version,
  reason,
});

export const expectedReceiptResultSchema = z.object({
  commandId,
  expectedReceiptId: id,
  version,
});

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
