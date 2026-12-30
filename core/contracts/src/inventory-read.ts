import { z } from 'zod';
import { queryText } from './query-text';

/** Rule 3: quantities are decimal strings with their unit, never JavaScript numbers. */
export const inventoryReadLimits = {
  /** What `NUMERIC(20,6)` holds before the point: `QUANTITY_INTEGER_DIGITS` in `@loomtiq/quantity`. */
  integerDigits: 14,
  decimalDigits: 6,
  unitCodeLength: 10,
  pageSizeMax: 500,
  pageSizeDefault: 50,
  scanLengthMax: 200,
  searchLengthMax: 100,
} as const;

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const inventoryReadPaths = {
  stockStateLabels: '/v1/inventory/stock-state-labels',
  stockSummary: '/v1/inventory/stock-summary',
  stock: '/v1/inventory/stock',
  stockGroups: '/v1/inventory/stock-groups',
  stockLine: '/v1/inventory/stock/{stockKeyId}',
  stockPickOrder: '/v1/inventory/stock/pick-order',
  ledger: '/v1/inventory/ledger',
  locations: '/v1/inventory/locations',
  handlingUnit: '/v1/inventory/handling-units/{handlingUnitId}',
  scan: '/v1/inventory/scan',
  putAwayQueue: '/v1/inventory/put-away-queue',
  placeRack: '/v1/inventory/locations/{locationId}/rack',
  lotInputs: '/v1/inventory/lots/{lotId}/inputs',
} as const;

export const ledgerQueryNeedsOneTarget =
  'Ask about a stock key or an item, not both and not neither.';

export const ledgerQueryDatesReversed = 'The "from" date must not be after the "to" date.';

/** Same set as `ToneName` in `platform/ui`; core must not import the UI kit. */
export const stockStateTones = [
  'cyan',
  'orange',
  'violet',
  'amber',
  'teal',
  'blue',
  'rose',
  'indigo',
] as const;

export const stockStatuses = ['available', 'quality_hold', 'blocked', 'damaged'] as const;

export const stockAttributeSources = ['supplier', 'measured'] as const;

/** No leading zeros: "0", "0.5" and "12" are valid, "007" is not. */
const decimalDigits = `(0|[1-9][0-9]{0,${inventoryReadLimits.integerDigits - 1}})(\\.[0-9]{1,${inventoryReadLimits.decimalDigits}})?`;

const decimalMessage = `Enter a number with up to ${inventoryReadLimits.integerDigits} digits before the decimal point and ${inventoryReadLimits.decimalDigits} decimals.`;

const unsignedDecimal = z.string().regex(new RegExp(`^${decimalDigits}$`), decimalMessage);

export const signedDecimal = z.string().regex(new RegExp(`^-?${decimalDigits}$`), decimalMessage);

const unitCode = z
  .string()
  .regex(
    new RegExp(`^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`),
    `A unit code is 1 to ${inventoryReadLimits.unitCodeLength} letters or digits.`,
  );

export const quantitySchema = z.object({ value: unsignedDecimal, unit: unitCode });

export type Quantity = z.infer<typeof quantitySchema>;

/** For ledger lines, where stock can leave. */
export const signedQuantitySchema = z.object({ value: signedDecimal, unit: unitCode });

export type SignedQuantity = z.infer<typeof signedQuantitySchema>;

const id = z.uuid();
const instant = z.iso.datetime();
const businessDate = z.iso.date();
export const pageToken = z.string().min(1);

export const stockAttributeSchema = z.object({
  code: z.string().min(1),
  /** Decimals as decimal strings, dates as `YYYY-MM-DD`, booleans as "true" or "false". */
  value: z.string(),
  unit: unitCode.optional(),
  source: z.enum(stockAttributeSources),
});

export type StockAttribute = z.infer<typeof stockAttributeSchema>;

export const stockLineSchema = z.object({
  stockKeyId: id,
  item: z.object({ id, code: z.string(), name: z.string() }),
  variant: z.object({ id, code: z.string(), label: z.string() }).nullable(),
  location: z.object({ id, code: z.string(), type: z.string(), path: z.string() }),
  status: z.enum(stockStatuses),
  statusReason: z.string().nullable(),
  /** A label key from the pack, see `stockStateLabelSchema`. */
  stateKey: z.string(),
  segment: z.object({ id, code: z.string(), kind: z.string() }).nullable(),
  onHand: quantitySchema,
  reserved: quantitySchema.nullable(),
  availableToPromise: quantitySchema.nullable(),
  lot: z
    .object({
      id,
      code: z.string(),
      attributes: z.array(stockAttributeSchema),
      /** The last day the lot may be used; null when it has none (ADR-0038 D2). Left out by a read that does not give it. */
      expiryDate: businessDate.nullable().optional(),
    })
    .nullable(),
  handlingUnit: z
    .object({
      id,
      code: z.string(),
      typeKey: z.string(),
      attributes: z.array(stockAttributeSchema),
    })
    .nullable(),
  lastMovementAt: instant,
});

export type StockLine = z.infer<typeof stockLineSchema>;

const ledgerPlace = z.object({ locationId: id, code: z.string(), status: z.enum(stockStatuses) });

export const ledgerRowSchema = z.object({
  movementId: id,
  lineId: id,
  movementType: z.string(),
  postedAt: instant,
  businessDate,
  from: ledgerPlace,
  to: ledgerPlace,
  /** As entered. */
  quantity: signedQuantitySchema,
  baseQuantity: signedQuantitySchema,
  /** `in` when the stock key the read is filtered by gained the quantity, `out` when it lost it; absent on other reads. */
  direction: z.enum(['in', 'out']).optional(),
  reasonCode: z.string().nullable(),
  sourceDocument: z.object({ type: z.string(), id: id.nullable(), code: z.string() }).nullable(),
  postedBy: z.object({ id, name: z.string() }),
  reversalOf: id.nullable(),
});

export type LedgerRow = z.infer<typeof ledgerRowSchema>;

export const stockStateLabelSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  tone: z.enum(stockStateTones),
  order: z.number().int().min(0),
});

export type StockStateLabel = z.infer<typeof stockStateLabelSchema>;

/** One row per state and unit: quantities in different units are never added together. */
export const stockSummaryRowSchema = z.object({
  stateKey: z.string(),
  quantity: quantitySchema,
  stockLineCount: z.number().int().min(0),
});

export type StockSummaryRow = z.infer<typeof stockSummaryRowSchema>;

export const pageSize = z.coerce
  .number()
  .int()
  .min(1)
  .max(inventoryReadLimits.pageSizeMax, `Page size is at most ${inventoryReadLimits.pageSizeMax}.`)
  .default(inventoryReadLimits.pageSizeDefault);

export const stockSummaryQuerySchema = z.object({ locationId: id.optional() });

export type StockSummaryQuery = z.infer<typeof stockSummaryQuerySchema>;

export const stockQuerySchema = z.object({
  search: queryText('search').optional(),
  itemId: id.optional(),
  variantId: id.optional(),
  locationId: id.optional(),
  locationType: queryText('locationType').min(1).optional(),
  status: z.enum(stockStatuses).optional(),
  stateKey: queryText('stateKey').optional(),
  lotId: id.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export type StockQuery = z.infer<typeof stockQuerySchema>;

export const ledgerQuerySchema = z
  .object({
    stockKeyId: id.optional(),
    itemId: id.optional(),
    from: businessDate.optional(),
    to: businessDate.optional(),
    movementType: queryText('movementType').optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine((query) => (query.stockKeyId === undefined) !== (query.itemId === undefined), {
    message: ledgerQueryNeedsOneTarget,
    path: ['stockKeyId'],
  })
  .refine((query) => query.from === undefined || query.to === undefined || query.from <= query.to, {
    message: ledgerQueryDatesReversed,
    path: ['from'],
  });

export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

export const stockPageSchema = z.object({
  rows: z.array(stockLineSchema),
  nextPageToken: z.string().nullable(),
});

export type StockPage = z.infer<typeof stockPageSchema>;

export const ledgerPageSchema = z.object({
  rows: z.array(ledgerRowSchema),
  nextPageToken: z.string().nullable(),
});

export type LedgerPage = z.infer<typeof ledgerPageSchema>;

export const stockSummarySchema = z.object({ rows: z.array(stockSummaryRowSchema) });

export type StockSummary = z.infer<typeof stockSummarySchema>;

export const stockStateLabelsSchema = z.object({ states: z.array(stockStateLabelSchema) });

export type StockStateLabels = z.infer<typeof stockStateLabelsSchema>;

export const locationRowSchema = z.object({
  id,
  code: z.string(),
  name: z.string(),
  type: z.string(),
  path: z.string(),
});
export const locationListQuerySchema = z.object({
  /** One location type, or several joined by commas ("storage,staging"). An unknown type matches nothing. */
  type: queryText('type').min(1).optional(),
  /** Part of the code or the name, any case. */
  search: queryText('search').trim().min(1).max(inventoryReadLimits.searchLengthMax).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});
export type LocationListQuery = z.input<typeof locationListQuerySchema>;
export const locationListSchema = z.object({
  rows: z.array(locationRowSchema),
  nextPageToken: z.string().nullable(),
});
export type LocationRow = z.infer<typeof locationRowSchema>;
export type LocationList = z.infer<typeof locationListSchema>;

const unitRef = z.object({ id, code: z.string(), typeKey: z.string() });

export const handlingUnitViewSchema = unitRef.extend({
  parent: unitRef.nullable(),
  /** Null when the unit and everything nested in it hold nothing (D4). */
  location: z.object({ id, code: z.string(), path: z.string() }).nullable(),
  attributes: z.array(stockAttributeSchema),
  children: z.array(unitRef),
  /** Stock lines the unit holds directly. */
  contents: z.array(stockLineSchema),
  /** Stock lines held by the units nested in it, at any depth; `contents` is not repeated. */
  nestedContents: z.array(stockLineSchema),
});

export type HandlingUnitView = z.infer<typeof handlingUnitViewSchema>;

/** As the scanner sent it, group separator included; never trimmed. */
export const scanQuerySchema = z.object({
  scanned: queryText('scanned').min(1).max(inventoryReadLimits.scanLengthMax),
});

export type ScanQuery = z.infer<typeof scanQuerySchema>;

const itemRef = z.object({ id, code: z.string(), name: z.string() });

export const scanReferenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('variant'),
    item: itemRef,
    variantId: id,
    gtin: z.string(),
  }),
  z.object({
    kind: z.literal('lot'),
    lotId: id,
    item: itemRef,
    code: z.string(),
    originLotCode: z.string().nullable(),
  }),
  z.object({
    kind: z.literal('handling_unit'),
    handlingUnitId: id,
    code: z.string(),
    typeKey: z.string(),
  }),
  z.object({
    kind: z.literal('location'),
    locationId: id,
    path: z.string(),
  }),
]);

export type ScanReference = z.infer<typeof scanReferenceSchema>;

export const scanResultSchema = z.object({
  scanned: z.string(),
  /** Every element of a GS1 label as read; null when the scan is not GS1 (D11). */
  gs1Elements: z
    .array(
      z.object({
        applicationIdentifier: z.string().regex(/^\d{2,4}$/),
        value: z.string(),
      }),
    )
    .nullable(),
  /** Every match in this tenant; empty when none. */
  references: z.array(scanReferenceSchema),
});

export type ScanResult = z.infer<typeof scanResultSchema>;

/**
 * How precisely an input is known (ADR-0028 D8): from the report that made the lot, or from another
 * report of the same source document (D8's "by production order"). D8's exact level is not stored yet.
 */
export const lotTraceLevels = ['by_report', 'by_source_document'] as const;

/** What was consumed to make a lot, one level back. */
export const lotInputsSchema = z.object({
  lot: z.object({ id, code: z.string(), item: itemRef }),
  inputs: z.array(
    z.object({
      level: z.enum(lotTraceLevels),
      movementId: id,
      sourceDocument: z
        .object({ type: z.string(), id: id.nullable(), code: z.string().nullable() })
        .nullable(),
      item: itemRef,
      lot: z.object({ id, code: z.string() }).nullable(),
      handlingUnit: z.object({ id, code: z.string() }).nullable(),
      /** As entered. */
      quantity: quantitySchema,
    }),
  ),
  /** True when more inputs exist than the read returns. */
  truncated: z.boolean(),
});

export type LotInputs = z.infer<typeof lotInputsSchema>;
/** One item's stock in the order its allocation policy takes it (ADR-0038 D5). */
export const pickOrderQuerySchema = z.object({
  itemId: id,
  placeId: id.optional(),
});

export type PickOrderQuery = z.infer<typeof pickOrderQuerySchema>;

const pickOrderFacts = {
  /** The lot's, or the earliest one in a handling unit's tree. */
  expiryDate: businessDate.nullable(),
  onHand: quantitySchema,
  /** Expired, or with less life left than a dispatch needs: it cannot be picked. */
  belowMinimumLife: z.boolean(),
};

const pickOrderLot = z.object({ id, code: z.string() }).nullable();

export const pickOrderRowSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('loose'),
    stockKeyId: id,
    handlingUnit: z.null(),
    lot: pickOrderLot,
    ...pickOrderFacts,
  }),
  /** Stands for the whole tree, so it names no stock key; `lot` is null when the tree holds several. */
  z.object({
    kind: z.literal('unit'),
    stockKeyId: z.null(),
    handlingUnit: unitRef,
    lot: pickOrderLot,
    ...pickOrderFacts,
  }),
]);

export type PickOrderRow = z.infer<typeof pickOrderRowSchema>;

export const pickOrderSchema = z.object({
  policy: z.object({ id: z.string(), version: z.number().int().min(1) }),
  /** True when the policy takes the first expired first; a screen then shows the rows as an order to follow. */
  ordered: z.boolean(),
  rows: z.array(pickOrderRowSchema),
});

export type PickOrder = z.infer<typeof pickOrderSchema>;
