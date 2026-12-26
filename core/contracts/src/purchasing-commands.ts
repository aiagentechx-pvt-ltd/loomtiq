import { z } from 'zod';
import {
  commandEnvelope,
  commandId,
  commandIdEnvelope,
  inventoryCommandErrors,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { trimmedText } from './item-master';
import { currencyCode, unitPriceSchema } from './money';
import {
  declaredUnitSchema,
  documentSourceSchema,
  purchaseOrderStatuses,
  purchasingLimits,
  purchasingMessages,
  version,
} from './purchasing-read';
import {
  discrepancyShape,
  goodsReceiptLot,
  receivedUnitShape,
  unpostedDiscrepancyKinds,
} from './purchasing-goods-receipt-read';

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
  overReceiptNotApproved: {
    code: 'over_receipt_not_approved',
    message: 'The quantity is beyond tolerance and nobody has approved it.',
  },
  samePersonApproval: {
    code: 'same_person_approval',
    message: 'The person who entered this cannot approve it.',
  },
  tooManyDecimals: {
    code: 'too_many_decimals',
    message: 'The quantity has more decimals than its unit allows.',
  },
  unitUnknown: {
    code: 'unit_unknown',
    message: 'The unit is not in the unit list, so its decimals are not known.',
  },
  expectedReceiptInUse: {
    code: 'expected_receipt_in_use',
    message: 'Receiving has started on this expected receipt, so it cannot be voided.',
  },
  declaredBeyondTolerance: {
    code: 'declared_beyond_tolerance',
    message:
      'With what other expected receipts already declare, this line is beyond the open quantity and its tolerance.',
  },
  supplierDocumentInUse: {
    code: 'supplier_document_in_use',
    message:
      'Another live expected receipt from this supplier already has this supplier document number.',
  },
  packagesDoNotAddUp: {
    code: 'packages_do_not_add_up',
    message: 'When packages are declared, the line quantity is the sum of their quantities.',
  },
  packageTypeUnknown: {
    code: 'package_type_unknown',
    message: 'This package type is not set up for the edition.',
  },
  packageAttributeInvalid: {
    code: 'package_attribute_invalid',
    message:
      'This attribute is not set up for the package type, or its value does not fit its type.',
  },
  packageAttributeMissing: {
    code: 'package_attribute_missing',
    message: 'A required attribute of this package type is missing.',
  },
  unloadingNotAllowed: {
    code: 'unloading_not_allowed',
    message: 'This unloading action does not fit the current unloading state.',
  },
  unloadingStillOpen: {
    code: 'unloading_still_open',
    message: 'Unloading is still running or paused. Complete it before confirming.',
  },
  draftAlreadyOpen: {
    code: 'draft_already_open',
    message: 'This delivery is already being received. Reload to continue it.',
  },
  grossBelowNet: {
    code: 'gross_below_net',
    message: 'The gross weight is less than the net weight.',
  },
} as const;

const id = z.uuid();
export const reason = z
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

interface NumberedPackages {
  lines: readonly { units: readonly { label: string }[] }[];
}

/** Each repeat after the first names its own package. Numbers are compared as written: the supplier's number is kept as given. */
function checkPackageNumbers(command: NumberedPackages, context: z.RefinementCtx) {
  const seen = new Set<string>();
  command.lines.forEach((line, lineIndex) => {
    line.units.forEach((unit, unitIndex) => {
      if (seen.has(unit.label)) {
        context.addIssue({
          code: 'custom',
          message: purchasingMessages.packageNumberRepeated,
          path: ['lines', lineIndex, 'units', unitIndex, 'label'],
        });
      }
      seen.add(unit.label);
    });
  });
}

const expectedReceiptLine = z.object({
  /** A line that points to no purchase order line is refused. */
  purchaseOrderLineId: id,
  quantity: positiveQuantity,
  supplierLotCode: reference.nullable(),
  units: z
    .array(declaredUnitSchema)
    .max(purchasingLimits.declaredUnitsPerLineMax, purchasingMessages.tooManyPackagesOnLine),
});

export const saveExpectedReceiptSchema = z
  .object({
    commandId,
    expectedReceiptId: id.nullable(),
    expectedVersion: nullableVersion,
    supplierId: id,
    expectedArrivalDate: z.iso.date(),
    supplierDocumentRef: reference.nullable(),
    /**
     * The document's own date. It decides the year the number belongs to. Optional, because a receipt
     * typed by hand has none: then the arrival date decides.
     */
    supplierDocumentDate: z.iso.date().optional(),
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
  )
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.purchaseOrderLineId)).size === command.lines.length,
    { message: purchasingMessages.duplicateLine, path: ['lines'] },
  )
  // The labels and the received packages list no more than this, so a larger receipt could not be opened there.
  .refine(
    (command) =>
      command.lines.reduce((total, line) => total + line.units.length, 0) <=
      purchasingLimits.labelsPerReceiptMax,
    { message: purchasingMessages.tooManyPackages, path: ['lines'] },
  )
  .superRefine(checkPackageNumbers);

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

/** What the over-receipt error carries, so the screen can name the line. */
export const overReceiptDetailSchema = z.object({
  lineId: id,
  openQuantity: quantitySchema,
  countedQuantity: quantitySchema,
  overPercent: quantitySchema.shape.value,
});

const discrepancyInput = z
  .object(discrepancyShape)
  .refine(
    (discrepancy) =>
      !(
        discrepancy.disposition === 'accept' &&
        unpostedDiscrepancyKinds.some((kind) => kind === discrepancy.kind)
      ),
    { message: purchasingMessages.unpostedCannotBeAccepted, path: ['disposition'] },
  );

const goodsReceiptLine = z.object({
  lineId: id.nullable(),
  purchaseOrderLineId: id,
  /** May be zero: nothing of this line arrived. */
  countedQuantity: quantitySchema,
  toLocationId: id,
  lot: goodsReceiptLot.nullable(),
  units: z.array(z.object(receivedUnitShape)),
  discrepancies: z.array(discrepancyInput).max(purchasingLimits.discrepanciesPerLineMax),
});

/** The server stamps the business date from the active branch; the body carries none. */
const goodsReceiptHeader = {
  ...commandIdEnvelope,
  supplierId: id,
  expectedReceiptId: id.nullable(),
  deliveryNoteRef: reference.nullable(),
  vehicleRef: reference.nullable(),
  photoFileIds: z.array(id).max(purchasingLimits.photosPerReceiptMax).default([]),
  /**
   * What the clerk writes about the delivery. Left out: the stored note stays; null or a blank text
   * clears it. No default: it would change the payload hash of a draft sent again (ADR-0008 §3).
   */
  note: trimmedText(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
    .transform((text) => (text === '' ? null : text))
    .nullable()
    .optional(),
};

export const saveGoodsReceiptDraftSchema = z
  .object({
    ...goodsReceiptHeader,
    goodsReceiptId: id.nullable(),
    expectedVersion: nullableVersion,
    lines: linesOf(goodsReceiptLine),
  })
  .refine(
    (command) =>
      isNewOrChange({
        documentId: command.goodsReceiptId,
        expectedVersion: command.expectedVersion,
      }),
    { message: purchasingMessages.newOrChange, path: ['expectedVersion'] },
  )
  .refine((command) => hasUniqueLineIds(command.lines), {
    message: purchasingMessages.duplicateLine,
    path: ['lines'],
  });

export const confirmGoodsReceiptSchema = z.object({
  ...commandEnvelope,
  goodsReceiptId: id,
  expectedVersion: version,
  /** The lines a person accepts although their lot has little life left (ADR-0038 D4). An id that is no line of the receipt is ignored. */
  shortLifeConfirmedLineIds: z.array(id).max(inventoryCommandLimits.linesMax).optional(),
});
export const discardGoodsReceiptDraftSchema = z.object({
  ...commandIdEnvelope,
  goodsReceiptId: id,
  expectedVersion: version,
  reason,
});

export type SaveGoodsReceiptDraftInput = z.infer<typeof saveGoodsReceiptDraftSchema>;
export type ConfirmGoodsReceiptInput = z.infer<typeof confirmGoodsReceiptSchema>;
export type DiscardGoodsReceiptDraftInput = z.infer<typeof discardGoodsReceiptDraftSchema>;

export const purchasingCommandPaths = {
  goodsReceiptDraft: '/v1/purchasing/goods-receipts',
  confirmGoodsReceipt: '/v1/purchasing/goods-receipts/{goodsReceiptId}/confirm',
  discardGoodsReceiptDraft: '/v1/purchasing/goods-receipts/{goodsReceiptId}/discard',
  recordUnloading: '/v1/purchasing/goods-receipts/{goodsReceiptId}/unloading',
  goodsReceiptPhoto: '/v1/purchasing/goods-receipts/{goodsReceiptId}/photos/{fileId}',
  purchaseOrder: '/v1/purchasing/purchase-orders',
  confirmPurchaseOrder: '/v1/purchasing/purchase-orders/{purchaseOrderId}/confirm',
  expectedReceipt: '/v1/purchasing/expected-receipts',
  submitExpectedReceipt: '/v1/purchasing/expected-receipts/{expectedReceiptId}/submit',
  voidExpectedReceipt: '/v1/purchasing/expected-receipts/{expectedReceiptId}/void',
  closeExpectedReceiptRest: '/v1/purchasing/expected-receipts/{expectedReceiptId}/close-rest',
} as const;
