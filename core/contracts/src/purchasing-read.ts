import { z } from 'zod';
import { code, positiveQuantity, reference } from './inventory-commands';
import { pageSize, pageToken, quantitySchema, stockAttributeSchema } from './inventory-read';
import { currencyCode, unitPriceSchema } from './money';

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

export type PurchaseOrderListQuery = z.infer<typeof purchaseOrderListQuerySchema>;
export type PurchaseOrderRow = z.infer<typeof purchaseOrderRowSchema>;
export type PurchaseOrderPage = z.infer<typeof purchaseOrderPageSchema>;
export type PurchaseOrderLine = z.infer<typeof purchaseOrderLineSchema>;
export type PurchaseOrderDetail = z.infer<typeof purchaseOrderDetailSchema>;
export type InboundBoardQuery = z.infer<typeof inboundBoardQuerySchema>;
export type InboundBoardRow = z.infer<typeof inboundBoardRowSchema>;
export type InboundBoardPage = z.infer<typeof inboundBoardPageSchema>;
export type ExpectedReceiptDetail = z.infer<typeof expectedReceiptDetailSchema>;
