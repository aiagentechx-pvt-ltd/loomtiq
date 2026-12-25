import { z } from 'zod';
import {
  quantitySchema,
  signedQuantitySchema,
  stockAttributeSchema,
  stockStatuses,
} from './inventory-read';
import { unitPriceSchema } from './money';

export const inventoryCommandLimits = {
  linesMax: 500,
  noteLength: 500,
  codeLength: 40,
  referenceLength: 100,
  attributesMax: 50,
} as const;

/** One place for the endpoint paths, so the screens, the floor app and the API cannot drift apart. */
export const inventoryMovementPaths = {
  receipt: '/v1/inventory/movements/receipt',
  putAway: '/v1/inventory/movements/put-away',
  transfer: '/v1/inventory/movements/transfer',
  adjustment: '/v1/inventory/movements/adjustment',
  statusChange: '/v1/inventory/movements/status-change',
  issueToProduction: '/v1/inventory/movements/issue-to-production',
  returnFromProduction: '/v1/inventory/movements/return-from-production',
  generalIssue: '/v1/inventory/movements/general-issue',
  ship: '/v1/inventory/movements/ship',
  scrap: '/v1/inventory/movements/scrap',
  openingBalance: '/v1/inventory/movements/opening-balance',
  productionReport: '/v1/inventory/movements/production-report',
  reversal: '/v1/inventory/movements/reversal',
} as const;

/** The two codes these commands add to the write envelope (ADR-0008 §3 and §6). */
export const inventoryCommandErrors = {
  idempotencyConflict: {
    code: 'idempotency_conflict',
    message: 'This command id was already used with different content.',
  },
  sequenceGap: {
    code: 'sequence_gap',
    message: 'A command from this device is missing before this one. Resend from the gap.',
  },
  insufficientStock: {
    code: 'insufficient_stock',
    message: 'There is not enough unreserved stock at this stock key.',
  },
  dispositionRequired: {
    code: 'disposition_required',
    message: 'Stock leaves "awaiting_qc" only through a quality disposition.',
  },
  unitNotConvertible: {
    code: 'unit_not_convertible',
    message: 'This unit has no conversion to the item base unit.',
  },
  quantityTooPrecise: {
    code: 'quantity_too_precise',
    message: 'This quantity has more decimals than its unit allows.',
  },
  notSupportedYet: {
    code: 'not_supported_yet',
    message: 'Lots, handling units and variants are not supported yet.',
  },
  routeNotAllowed: {
    code: 'route_not_allowed',
    message: 'A movement of this type cannot go between these locations.',
  },
  reversalNotAllowed: {
    code: 'reversal_not_allowed',
    message: 'This movement cannot be reversed here.',
  },
} as const;

export const inventoryCommandMessages = {
  commandId: 'The command id must be a UUID version 7.',
  businessDate: 'Enter a date as YYYY-MM-DD.',
  noteTooLong: `A note is at most ${inventoryCommandLimits.noteLength} characters.`,
  linesRequired: 'Add at least one line.',
  linesTooMany: `A command has at most ${inventoryCommandLimits.linesMax} lines.`,
  productionLinesRequired: 'Add at least one consumed or produced line.',
  productionLinesTooMany: `Consumed and produced lines together are at most ${inventoryCommandLimits.linesMax}.`,
  code: `A code is 1 to ${inventoryCommandLimits.codeLength} lowercase letters, digits or underscores.`,
  quantityPositive: 'The quantity must be more than zero.',
  quantityNotZero: 'The change must not be zero.',
  sequence: 'The sequence is a whole number from 1.',
  locationCode: 'A location code uses letters, digits, dots, underscores and hyphens.',
  attributesTooMany: `A lot or handling unit takes at most ${inventoryCommandLimits.attributesMax} attribute values at once.`,
  attributeRepeated: 'An attribute is listed twice with the same source.',
  lotDatesReversed: 'The manufacture date must not be after the expiry date.',
  statusReasonNeedsHold: 'A status reason goes only with stock on quality hold.',
} as const;

const id = z.uuid();

/** Reason codes, movement sub-types and status reasons come from packs; the contract holds only codes. */
export const code = z
  .string()
  .regex(
    new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`),
    inventoryCommandMessages.code,
  );

export const reference = z.string().min(1).max(inventoryCommandLimits.referenceLength);

const plainDate = z.iso.date(inventoryCommandMessages.businessDate);

export const stockAttributeValuesSchema = z
  .array(stockAttributeSchema)
  .max(inventoryCommandLimits.attributesMax, inventoryCommandMessages.attributesTooMany)
  .refine(
    (values) =>
      new Set(values.map((value) => `${value.code}:${value.source}`)).size === values.length,
    {
      message: inventoryCommandMessages.attributeRepeated,
    },
  );

/** Found by item and code, or made (ADR-0028 D3). Stated origin and dates must agree with an existing lot. */
export const lotInputSchema = z
  .object({
    code: reference,
    /** Checked party id of who made or numbered the lot; null when unknown or our own. */
    originPartyId: id.nullable().default(null),
    /** The origin's own lot code, where ours differs. */
    originLotCode: reference.nullable().default(null),
    manufactureDate: plainDate.nullable().default(null),
    expiryDate: plainDate.nullable().default(null),
    retestDate: plainDate.nullable().default(null),
    attributes: stockAttributeValuesSchema.default([]),
  })
  .refine(
    (lot) =>
      lot.manufactureDate === null ||
      lot.expiryDate === null ||
      lot.manufactureDate <= lot.expiryDate,
    { message: inventoryCommandMessages.lotDatesReversed, path: ['expiryDate'] },
  );

/** Found by code (unique per tenant), or made. The caller sends the code (M2-Q7). */
export const handlingUnitInputSchema = z.object({
  code: reference,
  typeKey: code,
  /** The unit it sits in, joined by code or made (ADR-0028 D6). One level. */
  parent: z.object({ code: reference, typeKey: code }).nullable().default(null),
  attributes: stockAttributeValuesSchema.default([]),
});

/** A decimal string with no digit from 1 to 9 is zero ("0", "0.0", "-0"). */
export const hasNonZeroDigit = (value: string) => /[1-9]/.test(value);

export const positiveQuantity = quantitySchema.refine(
  (quantity) => hasNonZeroDigit(quantity.value),
  {
    message: inventoryCommandMessages.quantityPositive,
    path: ['value'],
  },
);

const nonZeroQuantity = signedQuantitySchema.refine((quantity) => hasNonZeroDigit(quantity.value), {
  message: inventoryCommandMessages.quantityNotZero,
  path: ['value'],
});

/** Rule 11: made once per user intent and reused on every retry (ADR-0008 §1). */
export const commandId = z.uuidv7(inventoryCommandMessages.commandId);

/** The branch comes from the session, never from the body. */
export const commandEnvelope = {
  commandId,
  businessDate: z.iso.date(inventoryCommandMessages.businessDate),
  device: z
    .object({
      deviceId: id,
      sequence: z
        .number()
        .int(inventoryCommandMessages.sequence)
        .min(1, inventoryCommandMessages.sequence),
    })
    .optional(),
  note: z
    .string()
    .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
    .optional(),
};

/** For commands that keep no business date. */
export const commandIdEnvelope = {
  commandId,
};

export const linesOf = <Line extends z.ZodType>(line: Line) =>
  z
    .array(line)
    .min(1, inventoryCommandMessages.linesRequired)
    .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany);

const openingOrHoldStatus = z.enum(['available', 'quality_hold']);

/** The purchase order, packing list, job or dispatch the movement comes from. */
export const sourceDocumentSchema = z.object({ type: code, id: id.nullable(), code: reference });

const receiveLineSchema = z.object({
  itemId: id,
  variantId: id.nullable(),
  quantity: positiveQuantity,
  toLocationId: id,
  lot: lotInputSchema.optional(),
  handlingUnit: handlingUnitInputSchema.optional(),
  /** Asks for the received stock to land on quality hold. Left optional so callers need not send it. */
  holdForInspection: z.boolean().optional(),
  /** The person accepts this line although its lot has little life left (ADR-0038 D4). */
  shortLifeConfirmed: z.boolean().optional(),
});

/** Existing stock that leaves its place (issue, ship, scrap). Not the on-hand read row. */
export const commandStockLineSchema = z.object({
  stockKeyId: id,
  quantity: positiveQuantity,
});

const placeStockLineSchema = z.object({
  stockKeyId: id,
  quantity: positiveQuantity,
  toLocationId: id,
});

const adjustLineSchema = z.object({ stockKeyId: id, quantity: nonZeroQuantity });

const changeStatusLineSchema = z.object({
  stockKeyId: id,
  quantity: positiveQuantity,
  toStatus: z.enum(stockStatuses),
  toStatusReason: code.nullable(),
});

const openingBalanceLineSchema = z.object({
  itemId: id,
  variantId: id.nullable(),
  quantity: positiveQuantity,
  toLocationId: id,
  status: openingOrHoldStatus.default('available'),
  unitCost: unitPriceSchema.optional(),
  lot: lotInputSchema.optional(),
  handlingUnit: handlingUnitInputSchema.optional(),
});

const producedLineSchema = z
  .object({
    itemId: id,
    variantId: id.nullable(),
    quantity: positiveQuantity,
    toLocationId: id,
    status: openingOrHoldStatus,
    /** Why held output waits. Only with quality_hold; the server uses awaiting_qc when a held line gives none. */
    statusReason: code.nullable().default(null),
    /** Found by item and code, or made (ADR-0028 D3). Required for a lot-tracked item, refused for any other; the server checks that. */
    lot: lotInputSchema.optional(),
    /** Found by code or made, with its parent, as on a receipt line (ADR-0028 D6). Required for a unit-tracked item, refused for any other; the server checks that. */
    handlingUnit: handlingUnitInputSchema.optional(),
  })
  .refine((line) => line.statusReason === null || line.status === 'quality_hold', {
    message: inventoryCommandMessages.statusReasonNeedsHold,
    path: ['statusReason'],
  });

export const receiveCommandSchema = z.object({
  ...commandEnvelope,
  /** The purchase order, packing list or ASN the goods come from. */
  sourceDocument: sourceDocumentSchema.nullable().default(null),
  lines: linesOf(receiveLineSchema),
});

export const putAwayCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(placeStockLineSchema),
});

/**
 * Within one branch. A source document names what the move serves (an inspection request);
 * a transfer that names one cannot be reversed.
 */
export const transferCommandSchema = z.object({
  ...commandEnvelope,
  sourceDocument: sourceDocumentSchema.optional(),
  lines: linesOf(placeStockLineSchema),
});

export const adjustCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  lines: linesOf(adjustLineSchema),
});

/** Whether `toStatus` differs from the stock key's current status needs the database, so the server checks it. */
export const changeStatusCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  /** Quality's disposition. Stock leaves "awaiting_qc" only with one; the server checks that (ADR-0026 Q1). */
  dispositionId: id.nullable().default(null),
  lines: linesOf(changeStatusLineSchema),
});

export const issueToProductionCommandSchema = z.object({
  ...commandEnvelope,
  sourceDocument: sourceDocumentSchema.nullable().default(null),
  lines: linesOf(placeStockLineSchema),
});

export const returnFromProductionCommandSchema = z.object({
  ...commandEnvelope,
  sourceDocument: sourceDocumentSchema.nullable().default(null),
  lines: linesOf(placeStockLineSchema),
});

export const generalIssueCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  lines: linesOf(commandStockLineSchema),
});

export const shipCommandSchema = z.object({
  ...commandEnvelope,
  sourceDocument: sourceDocumentSchema,
  lines: linesOf(commandStockLineSchema),
});

export const scrapCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  lines: linesOf(commandStockLineSchema),
});

export const openingBalanceCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(openingBalanceLineSchema),
});

export const productionReportCommandSchema = z
  .object({
    ...commandEnvelope,
    sourceDocument: sourceDocumentSchema,
    consumed: z.array(commandStockLineSchema),
    produced: z.array(producedLineSchema),
  })
  .refine((command) => command.consumed.length + command.produced.length > 0, {
    message: inventoryCommandMessages.productionLinesRequired,
  })
  .refine(
    // prettier-ignore
    (command) => command.consumed.length + command.produced.length <= inventoryCommandLimits.linesMax,
    { message: inventoryCommandMessages.productionLinesTooMany },
  );

export const reverseCommandSchema = z.object({
  ...commandEnvelope,
  movementId: id,
  reasonCode: code,
});

/**
 * Reverses one movement of a source document. Only the module that owns the document sends it, as a
 * nested command; there is no route. It is refused when the movement names another document.
 */
export const reverseDocumentMovementCommandSchema = reverseCommandSchema.extend({
  sourceDocument: sourceDocumentSchema,
});

/** A replay of the same command returns the same result (ADR-0008 §3). */
export const movementResultSchema = z.object({
  commandId,
  movementId: id,
  lineIds: z.array(id),
});

/** A line received although its lot has little life left. */
export const shortLifeWarningSchema = z.object({
  /** From 1, in the command's order. */
  lineNumber: z.number().int().min(1),
  lotCode: reference,
  expiryDate: plainDate,
  /** Below zero when the lot has already expired. */
  daysLeft: z.number().int(),
});

/** After movementResultSchema. One entry per command line, in the command's order. */
export const receiveResultSchema = movementResultSchema.extend({
  lines: z.array(
    z.object({
      lineId: id,
      itemId: id,
      variantId: id.nullable(),
      toStockKeyId: id,
      status: z.enum(stockStatuses),
      statusReason: code.nullable(),
    }),
  ),
  /** Has a default, because a result stored before it existed is read again on a retry. */
  shortLifeWarnings: z.array(shortLifeWarningSchema).default([]),
});

/** Put-away, transfer, issue to production and return from production. */
export const placeResultSchema = movementResultSchema.extend({
  lines: z.array(
    z.object({
      lineId: id,
      fromStockKeyId: id,
      toStockKeyId: id,
    }),
  ),
});

/** Production report: consumed keys and the new output keys, in command order. */
export const productionResultSchema = movementResultSchema.extend({
  consumed: z.array(z.object({ lineId: id, fromStockKeyId: id })),
  produced: z.array(z.object({ lineId: id, itemId: id, toStockKeyId: id })),
});

/** Version 0 of the tracking policy (inventory design 6.1): only the inspection flag. */
export const setInspectionRequiredSchema = z.object({
  commandId,
  itemId: id,
  inspectionRequired: z.boolean(),
});
export const trackingPolicyResultSchema = z.object({
  commandId,
  itemId: id,
  inspectionRequired: z.boolean(),
});

export const physicalLocationTypes = [
  'storage',
  'receiving',
  'staging',
  'quality',
  'production',
] as const;
export const createLocationSchema = z.object({
  commandId,
  parentId: id.nullable(),
  locationType: z.enum(physicalLocationTypes),
  code: z
    .string()
    .min(1)
    .max(inventoryCommandLimits.codeLength)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, inventoryCommandMessages.locationCode),
  name: z.string().trim().min(1).max(200),
});
export const locationResultSchema = z.object({ commandId, locationId: id, path: z.string() });

export const inventoryCommandPaths = {
  trackingPolicy: '/v1/inventory/tracking-policy',
  location: '/v1/inventory/locations',
} as const;

export type SourceDocument = z.infer<typeof sourceDocumentSchema>;
export type ReceiveCommand = z.infer<typeof receiveCommandSchema>;
export type PutAwayCommand = z.infer<typeof putAwayCommandSchema>;
export type TransferCommand = z.infer<typeof transferCommandSchema>;
export type AdjustCommand = z.infer<typeof adjustCommandSchema>;
export type ChangeStatusCommand = z.infer<typeof changeStatusCommandSchema>;
export type IssueToProductionCommand = z.infer<typeof issueToProductionCommandSchema>;
export type ReturnFromProductionCommand = z.infer<typeof returnFromProductionCommandSchema>;
export type GeneralIssueCommand = z.infer<typeof generalIssueCommandSchema>;
export type ShipCommand = z.infer<typeof shipCommandSchema>;
export type ScrapCommand = z.infer<typeof scrapCommandSchema>;
export type OpeningBalanceCommand = z.infer<typeof openingBalanceCommandSchema>;
export type ProductionReportCommand = z.infer<typeof productionReportCommandSchema>;
export type ReverseCommand = z.infer<typeof reverseCommandSchema>;
export type ReverseDocumentMovementCommand = z.infer<typeof reverseDocumentMovementCommandSchema>;
export type MovementResult = z.infer<typeof movementResultSchema>;
export type ShortLifeWarning = z.infer<typeof shortLifeWarningSchema>;
export type ReceiveResult = z.infer<typeof receiveResultSchema>;
export type PlaceResult = z.infer<typeof placeResultSchema>;
export type ProductionResult = z.infer<typeof productionResultSchema>;
export type SetInspectionRequiredInput = z.infer<typeof setInspectionRequiredSchema>;
export type LotInput = z.infer<typeof lotInputSchema>;
export type HandlingUnitInput = z.infer<typeof handlingUnitInputSchema>;
export type CreateLocationInput = z.infer<typeof createLocationSchema>;
