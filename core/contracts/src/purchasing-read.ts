import { z } from 'zod';
import { code, positiveQuantity, reference } from './inventory-commands';
import { pageSize, pageToken, quantitySchema, stockAttributeSchema } from './inventory-read';
import { currencyCode, unitPriceSchema } from './money';

export const purchasingLimits = {
  reasonLength: 200,
  declaredUnitsPerLineMax: 500,
  photosPerDiscrepancyMax: 10,
  discrepanciesPerLineMax: 20,
} as const;

export const purchasingReadPaths = {
  purchaseOrders: '/v1/purchasing/purchase-orders',
  purchaseOrder: '/v1/purchasing/purchase-orders/{purchaseOrderId}',
  inboundBoard: '/v1/purchasing/inbound-board',
  expectedReceipt: '/v1/purchasing/expected-receipts/{expectedReceiptId}',
  goodsReceipt: '/v1/purchasing/goods-receipts/{goodsReceiptId}',
} as const;

export const purchasingMessages = {
  reasonRequired: 'Give a reason.',
  reasonTooLong: `A reason is at most ${purchasingLimits.reasonLength} characters.`,
  version: 'The version is a whole number from 1.',
  newOrChange: 'A new document has no version. A change needs the version you read.',
  duplicateLine: 'A line appears twice.',
  supplierValuesOnly: 'A declared unit takes supplier values only.',
  measuredValuesOnly: 'A received unit takes measured values only.',
  unpostedCannotBeAccepted: 'Damaged or wrong goods are not posted, so they cannot be accepted.',
  datesReversed: 'The "from" date must not be after the "to" date.',
  oneDocument: 'A row names an expected receipt, a goods receipt, or both.',
  priceCurrency: 'A line price is in the currency of the order. Set the order currency.',
  priceUnit: 'A line price is per the unit the line is ordered in.',
} as const;

export const purchaseOrderStatuses = ['draft', 'confirmed', 'cancelled', 'closed'] as const;
/** Read from receipt progress; never stored on the order. */
export const receiptProgressStates = ['not_received', 'partly_received', 'fully_received'] as const;
/** `closed` is short-closed by the buyer: no more is coming. */
export const purchaseOrderLineStatuses = ['open', 'closed', 'cancelled'] as const;
export const purchaseOrderEventKinds = ['confirmed', 'amended', 'cancelled', 'closed'] as const;
export const expectedReceiptStatuses = ['draft', 'submitted', 'voided', 'received'] as const;
export const submitterKinds = ['buyer', 'supplier'] as const;
/** The gate and put-away stages join when the gate module and put-away tracking feed them. */
export const inboundStages = ['expected', 'unloading', 'in_review', 'confirmed'] as const;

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

const supplierAttribute = stockAttributeSchema.refine(
  (attribute) => attribute.source === 'supplier',
  { message: purchasingMessages.supplierValuesOnly },
);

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
  /** Null while the order is a draft. */
  number: z.string().nullable(),
  revision: version,
  version,
  supplier: namedRef,
  orderDate: date,
  status: z.enum(purchaseOrderStatuses),
  receiptProgress: z.enum(receiptProgressStates),
  lineCount: count,
});

export const purchaseOrderPageSchema = z.object({
  rows: z.array(purchaseOrderRowSchema),
  ...documentPage,
});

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
  /** Null when no line has a price. */
  currency: currencyCode.nullable(),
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
  .refine(
    (query) =>
      query.arrivalFrom === undefined ||
      query.arrivalTo === undefined ||
      query.arrivalFrom <= query.arrivalTo,
    { message: purchasingMessages.datesReversed, path: ['arrivalFrom'] },
  );

/** Rows come from expected receipts. A goods receipt made with no expected receipt has a null expectedReceiptId. */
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

export const inboundBoardPageSchema = z.object({
  rows: z.array(inboundBoardRowSchema),
  ...documentPage,
});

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

export const goodsReceiptStatuses = ['draft', 'confirmed', 'discarded'] as const;
export const discrepancyKinds = ['short', 'excess', 'damaged', 'wrong_item'] as const;
export const discrepancyDispositions = ['accept', 'return', 'claim', 'inspect'] as const;
export const toleranceResults = ['within', 'over', 'under'] as const;

/** Kinds that are never posted: they cannot be accepted. */
export const unpostedDiscrepancyKinds = ['damaged', 'wrong_item'] as const;

const percent = quantitySchema.shape.value;

const measuredAttribute = stockAttributeSchema.refine(
  (attribute) => attribute.source === 'measured',
  { message: purchasingMessages.measuredValuesOnly },
);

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
  underPercent: percent,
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
  /** Null while a draft. */
  number: z.string().nullable(),
  version,
  status: z.enum(goodsReceiptStatuses),
  /** A plain business date at the branch. */
  businessDate: date,
  supplier: namedRef,
  expectedReceiptId: id.nullable(),
  deliveryNoteRef: z.string().nullable(),
  vehicleRef: z.string().nullable(),
  startedAt: z.iso.datetime(),
  confirmedAt: z.iso.datetime().nullable(),
  createdBy: person,
  /** The person who counted: the last one to save the draft. */
  lastSavedBy: person,
  needsApproval: z.boolean(),
  movementId: id.nullable(),
  lines: z.array(goodsReceiptLineSchema),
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
export type GoodsReceiptLine = z.infer<typeof goodsReceiptLineSchema>;
export type GoodsReceiptDetail = z.infer<typeof goodsReceiptDetailSchema>;
