import { z } from 'zod';
import { gateStopSummarySchema } from './gate-stop';
import { code, positiveQuantity, reference } from './inventory-commands';
import {
  inventoryReadLimits,
  pageSize,
  pageToken,
  quantitySchema,
  stockAttributeSchema,
} from './inventory-read';
import { currencyCode, unitPriceSchema } from './money';
import { count, date, id, namedRef, person, variantRef } from './purchasing-refs';

export const purchasingLimits = {
  reasonLength: 200,
  declaredUnitsPerLineMax: 500,
  photosPerDiscrepancyMax: 10,
  photosPerReceiptMax: 20,
  discrepanciesPerLineMax: 20,
  claimsPerLineMax: 20,
  searchLengthMax: 100,
  packageAttributesMax: 30,
  labelsPerReceiptMax: 2000,
} as const;

export const purchasingReadPaths = {
  purchaseOrders: '/v1/purchasing/purchase-orders',
  purchaseOrder: '/v1/purchasing/purchase-orders/{purchaseOrderId}',
  inboundBoard: '/v1/purchasing/inbound-board',
  inboundSummary: '/v1/purchasing/inbound-board/summary',
  expectedReceipt: '/v1/purchasing/expected-receipts/{expectedReceiptId}',
  goodsReceipt: '/v1/purchasing/goods-receipts/{goodsReceiptId}',
  openOrderSuppliers: '/v1/purchasing/open-order-lines/suppliers',
  openOrderLines: '/v1/purchasing/open-order-lines',
  packageTypes: '/v1/purchasing/package-types',
  packageLabels: '/v1/purchasing/expected-receipts/{expectedReceiptId}/package-labels',
  restClosureReasons: '/v1/purchasing/rest-closure-reasons',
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
  keepOpenOnlyForShort: 'Only a missing quantity can be kept open.',
  keepOpenNeedsExpectedReceipt:
    'A quantity can be kept open only when the goods receipt has an expected receipt.',
  claimRepeated: 'A claim appears twice on one line.',
  datesReversed: 'The "from" date must not be after the "to" date.',
  stageAndStages: 'Give one stage or a list of stages, not both.',
  stagesRepeated: 'A stage appears twice.',
  windowAndDates: 'Give an arrival window or arrival dates, not both.',
  oneDocument: 'A row names an expected receipt, a goods receipt, or both.',
  priceCurrency: 'A line price is in the currency of the order. Set the order currency.',
  priceUnit: 'A line price is per the unit the line is ordered in.',
  packageNumberRepeated: 'A package number appears twice.',
  tooManyPackagesOnLine: `An order line declares at most ${purchasingLimits.declaredUnitsPerLineMax} packages in one receipt.`,
  tooManyPackages: `A receipt declares at most ${purchasingLimits.labelsPerReceiptMax} packages. Split it into smaller receipts.`,
  weightUnitsDiffer: 'Give the net and gross weight in the same unit.',
  allowedValuesForEnumerated:
    'An enumerated attribute lists its allowed values; no other type does.',
  unitForDecimalOnly: 'A decimal attribute has a unit and its decimals; no other type has either.',
  attributeRepeated: 'An attribute appears twice on one package.',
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
export const inboundStages = [
  'expected',
  'unloading',
  'in_review',
  /** A goods receipt is confirmed, something is still expected, and no draft is open. */
  'part_received',
  'confirmed',
] as const;
/** Windows are relative to the branch's business date, which the server resolves. */
export const inboundArrivalWindows = ['overdue', 'today', 'next_7_days'] as const;

export const version = z.number().int().min(1, purchasingMessages.version);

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
  /** The supplier's package number; unique within the expected receipt. */
  label: reference,
  /** From the edition pack's package types. */
  typeKey: code,
  lotCode: reference.nullable(),
  /** In the order line's unit. */
  quantity: positiveQuantity,
  netWeight: positiveQuantity.nullable(),
  grossWeight: positiveQuantity.nullable(),
  attributes: z.array(supplierAttribute).max(purchasingLimits.packageAttributesMax),
};

const sameWeightUnit = (unit: {
  netWeight: { unit: string } | null;
  grossWeight: { unit: string } | null;
}) =>
  unit.netWeight === null ||
  unit.grossWeight === null ||
  unit.netWeight.unit === unit.grossWeight.unit;

const hasUniqueAttributeCodes = (unit: { attributes: readonly { code: string }[] }) =>
  new Set(unit.attributes.map((attribute) => attribute.code)).size === unit.attributes.length;

/** The command side: lot and weights default to null. */
export const declaredUnitSchema = z
  .object({
    ...declaredUnitShape,
    lotCode: declaredUnitShape.lotCode.default(null),
    netWeight: declaredUnitShape.netWeight.default(null),
    grossWeight: declaredUnitShape.grossWeight.default(null),
  })
  .refine(sameWeightUnit, {
    message: purchasingMessages.weightUnitsDiffer,
    path: ['grossWeight', 'unit'],
  })
  .refine(hasUniqueAttributeCodes, {
    message: purchasingMessages.attributeRepeated,
    path: ['attributes'],
  });

const documentPage = { nextPageToken: z.string().nullable() };

export const purchaseOrderListQuerySchema = z.object({
  search: z.string().max(purchasingLimits.searchLengthMax).optional(),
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
  /** Null when the order was entered here. */
  source: documentSourceSchema.nullable(),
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

/** `expected,unloading` in a query string, or an array. */
function stagesFromQuery(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export const inboundBoardQuerySchema = z
  .object({
    supplierId: id.optional(),
    stage: z.enum(inboundStages).optional(),
    stages: z.preprocess(
      stagesFromQuery,
      z
        .array(z.enum(inboundStages))
        .min(1)
        .max(inboundStages.length)
        .refine((stages) => new Set(stages).size === stages.length, {
          message: purchasingMessages.stagesRepeated,
        })
        .optional(),
    ),
    search: z.string().trim().min(1).max(purchasingLimits.searchLengthMax).optional(),
    arrivalFrom: date.optional(),
    arrivalTo: date.optional(),
    arrivalWindow: z.enum(inboundArrivalWindows).optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine(
    (query) =>
      query.arrivalFrom === undefined ||
      query.arrivalTo === undefined ||
      query.arrivalFrom <= query.arrivalTo,
    { message: purchasingMessages.datesReversed, path: ['arrivalFrom'] },
  )
  .refine((query) => query.stage === undefined || query.stages === undefined, {
    message: purchasingMessages.stageAndStages,
    path: ['stages'],
  })
  .refine(
    (query) =>
      query.arrivalWindow === undefined ||
      (query.arrivalFrom === undefined && query.arrivalTo === undefined),
    { message: purchasingMessages.windowAndDates, path: ['arrivalWindow'] },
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
    /** Each purchase order once, in line order. Empty for a goods receipt with no expected receipt. */
    purchaseOrderNumbers: z.array(z.string()),
    /** The declared units counted by type; one entry per type. */
    packageCounts: z.array(z.object({ typeKey: code, count })),
    /** An instant in UTC: the start of the newest goods receipt that is not discarded. Not the vehicle's arrival. */
    receivingStartedAt: z.iso.datetime().nullable(),
    /** An instant in UTC: when unloading was completed and the review began. Null outside `in_review`. Absent from an older server. */
    reviewStartedAt: z.iso.datetime().nullable().optional(),
    /** An instant in UTC: the newest gate-in of the expected receipt. Null when no vehicle has been gated in. */
    arrivedAt: z.iso.datetime().nullable(),
    /** An instant in UTC: when the newest goods receipt that is not discarded was confirmed. Null until then. */
    confirmedAt: z.iso.datetime().nullable(),
    /** Discrepancies recorded on the newest goods receipt that is not discarded. */
    discrepancyCount: count,
    /** Decided by the server from the branch business date; a screen never computes it. */
    isLate: z.boolean(),
    stage: z.enum(inboundStages),
    /** Lines and declared packages still expected after a part was confirmed. 0 before any part. */
    stillExpectedLineCount: count.default(0),
    stillExpectedPackageCount: count.default(0),
    /** A business date: when the first part that left something open was confirmed. Null when nothing was kept open. */
    stillExpectedSince: date.nullable().default(null),
    /** Null when no vehicle was stopped, or a newer visit exists. The stage does not change with a stop. */
    gateStop: gateStopSummarySchema.nullable().default(null),
  })
  .refine((row) => row.expectedReceiptId !== null || row.goodsReceiptId !== null, {
    message: purchasingMessages.oneDocument,
    path: ['expectedReceiptId'],
  });

export const inboundBoardPageSchema = z.object({
  rows: z.array(inboundBoardRowSchema),
  ...documentPage,
});

/** The tile counts over the same branches as the board (the caller's scope), dated by the active branch's business date. */
export const inboundSummarySchema = z.object({
  businessDate: date,
  expectedToday: count,
  overdue: count,
  unloading: count,
  /** Every live draft goods receipt, unloading or in review. */
  openGoodsReceipts: count,
  /** Live drafts with at least one discrepancy. */
  openWithDiscrepancies: count,
  /**
   * Whole minutes, rounded down, that the goods receipts still unloading have been unloading on average as of
   * the host clock, from unloading start (receivingStartedAt), not gate-in. Null when none is unloading or the
   * host gives no clock.
   */
  unloadingAverageMinutes: count.nullable(),
  /** Rows on the Active tab, ignoring search and filters. */
  activeTotal: count,
  /** Rows on the Next 7 days tab, ignoring search and filters. */
  nextSevenDaysTotal: count,
});

/** Decimal places a quantity in a unit may carry, from the unit list. A screen never hard-codes one. */
export const unitDecimalsSchema = z.number().int().min(0).max(inventoryReadLimits.decimalDigits);

export const packageAttributeValueTypes = [
  'text',
  'decimal',
  'date',
  'boolean',
  'enumerated',
] as const;

const packageAttributeSchema = z
  .object({
    code,
    label: z.string(),
    valueType: z.enum(packageAttributeValueTypes),
    /** A decimal attribute's unit, fixed by the pack; null otherwise. */
    unit: z.string().nullable(),
    unitDecimals: unitDecimalsSchema.nullable(),
    required: z.boolean(),
    /** Required and non-empty for an enumerated attribute; null for every other type. */
    allowedValues: z.array(z.object({ value: z.string(), label: z.string() })).nullable(),
  })
  .refine(
    (attribute) =>
      attribute.valueType === 'enumerated'
        ? attribute.allowedValues !== null && attribute.allowedValues.length > 0
        : attribute.allowedValues === null,
    { message: purchasingMessages.allowedValuesForEnumerated, path: ['allowedValues'] },
  )
  .refine(
    (attribute) =>
      attribute.valueType === 'decimal'
        ? attribute.unit !== null && attribute.unitDecimals !== null
        : attribute.unit === null && attribute.unitDecimals === null,
    { message: purchasingMessages.unitForDecimalOnly, path: ['unit'] },
  );

export const packageTypeSchema = z.object({
  typeKey: code,
  /** As the pack names it. */
  label: z.string(),
  attributes: z.array(packageAttributeSchema),
  /** The type keys a unit of this type may hold, as a pallet holds cartons; empty when it holds stock only. Absent when the host does not say. */
  mayContain: z.array(code).optional(),
});

export const packageTypesSchema = z.object({ rows: z.array(packageTypeSchema) });

export const openOrderLinesQuerySchema = z.object({
  supplierId: id,
  pageSize,
  pageToken: pageToken.optional(),
});

export const openOrderLineSchema = z.object({
  purchaseOrder: z.object({ id, number: z.string() }),
  purchaseOrderLineId: id,
  lineNumber: z.number().int().min(1),
  item: namedRef,
  /** Ordered less accepted on confirmed goods receipts. A line with nothing open is not listed. */
  openQuantity: positiveQuantity,
  /** Declared on other live expected receipts: draft or submitted, not voided, not named by a confirmed goods receipt. */
  declaredOnOtherExpectedReceipts: quantitySchema,
  unitDecimals: unitDecimalsSchema,
  expectedDate: date.nullable(),
});

export const openOrderLinePageSchema = z.object({
  rows: z.array(openOrderLineSchema),
  ...documentPage,
});

/** Active suppliers with at least one open line at the caller's active branch, by name. */
export const openOrderSuppliersSchema = z.object({ rows: z.array(namedRef) });

export type OpenOrderLinesQuery = z.infer<typeof openOrderLinesQuerySchema>;
export type OpenOrderLine = z.infer<typeof openOrderLineSchema>;
export type OpenOrderLinePage = z.infer<typeof openOrderLinePageSchema>;
export type OpenOrderSuppliers = z.infer<typeof openOrderSuppliersSchema>;

/** What is left of a line after the parts that arrived. */
export const lineProgressSchema = z.object({
  declared: quantitySchema,
  stillExpected: quantitySchema,
  /** The shortages that will not come. Left out for a supplier user, and by an older server. */
  closed: quantitySchema.optional(),
  /** What the confirmed parts recorded as damaged or wrong. Left out as `closed` is. */
  damagedOrWrong: quantitySchema.optional(),
});

export const expectedReceiptLineSchema = z.object({
  lineId: id,
  purchaseOrder: z.object({ id, number: z.string().nullable() }),
  purchaseOrderLineId: id,
  item: namedRef,
  variant: variantRef.nullable(),
  quantity: positiveQuantity,
  supplierLotCode: z.string().nullable(),
  /** The item's stock is kept by lot, so its receipt needs a lot and may carry the lot's dates. False when the server does not say, so the screen asks for no dates. */
  trackedByLot: z.boolean().default(false),
  units: z.array(z.object({ unitId: id, ...declaredUnitShape })),
  /** Null when the server does not say. */
  progress: lineProgressSchema.nullable().default(null),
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
  /** The goods receipt draft open for this expected receipt; null when none. A confirmed or discarded goods receipt never shows here. */
  openGoodsReceiptId: id.nullable(),
  /** The newest gate visit that names this expected receipt has no gate-out yet. */
  vehicleOnSite: z.boolean(),
  gatePassIssued: z.boolean(),
  lines: z.array(expectedReceiptLineSchema),
});

/** One label per declared package. `packageCode` is loomtiq's code; `label` is the supplier's number. */
export const packageLabelSchema = z.object({
  /** The declared package's id: what a print job names. */
  id,
  packageCode: reference,
  label: reference,
  number: z.number().int().min(1),
  total: count,
  lotCode: reference.nullable(),
  item: namedRef,
  quantity: quantitySchema,
});

export const packageLabelsSchema = z.object({
  expectedReceiptNumber: z.string().nullable(),
  supplier: namedRef,
  labels: z.array(packageLabelSchema).max(purchasingLimits.labelsPerReceiptMax),
});

export type PurchaseOrderListQuery = z.infer<typeof purchaseOrderListQuerySchema>;
export type PurchaseOrderRow = z.infer<typeof purchaseOrderRowSchema>;
export type PurchaseOrderPage = z.infer<typeof purchaseOrderPageSchema>;
export type PurchaseOrderLine = z.infer<typeof purchaseOrderLineSchema>;
export type PurchaseOrderDetail = z.infer<typeof purchaseOrderDetailSchema>;
export type InboundStage = (typeof inboundStages)[number];
export type InboundBoardQuery = z.infer<typeof inboundBoardQuerySchema>;
export type InboundBoardRow = z.infer<typeof inboundBoardRowSchema>;
export type InboundBoardPage = z.infer<typeof inboundBoardPageSchema>;
export type InboundSummary = z.infer<typeof inboundSummarySchema>;
export type LineProgress = z.infer<typeof lineProgressSchema>;
export type ExpectedReceiptDetail = z.infer<typeof expectedReceiptDetailSchema>;
export type PackageLabel = z.infer<typeof packageLabelSchema>;
export type PackageLabels = z.infer<typeof packageLabelsSchema>;

export { gateStopSummarySchema, type GateStopSummary } from './gate-stop';
