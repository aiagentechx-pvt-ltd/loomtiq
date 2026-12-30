import { z } from 'zod';
import {
  code,
  commandId,
  inventoryCommandMessages,
  positiveQuantity,
  reference,
  shortLifeWarningSchema,
} from './inventory-commands';
import { quantitySchema, stockAttributeSchema } from './inventory-read';
import { packageIssueSchema } from './purchasing-package-issue';
import { purchasingLimits, purchasingMessages, version } from './purchasing-read';
import { date, id, namedRef, person, variantRef } from './purchasing-refs';
import { unloadingSchema } from './purchasing-unloading';
import { waitingChargeSchema } from './purchasing-waiting';

export const goodsReceiptStatuses = ['draft', 'confirmed', 'discarded'] as const;
export const discrepancyKinds = ['short', 'excess', 'damaged', 'wrong_item'] as const;
/** The decisions that settle a discrepancy. `discrepancyDecisions` adds the one that keeps it open. */
export const discrepancyDispositions = ['accept', 'return', 'claim', 'inspect'] as const;
/** The missing quantity is still expected on the same expected receipt. For `short` only. */
export const keepOpenDisposition = 'keep_open';
/** Every decision a discrepancy can hold. */
export const discrepancyDecisions = [...discrepancyDispositions, keepOpenDisposition] as const;
export const toleranceResults = ['within', 'over', 'under'] as const;

/** Kinds that are never posted: they cannot be accepted. */
export const unpostedDiscrepancyKinds = ['damaged', 'wrong_item'] as const;

const percent = quantitySchema.shape.value;

export const measuredAttributeSchema = stockAttributeSchema.refine(
  (attribute) => attribute.source === 'measured',
  { message: purchasingMessages.measuredValuesOnly },
);

/** The pallet a unit sits on, named as inventory's `handlingUnitInputSchema.parent`. */
export const palletRefSchema = z.object({ code: reference, typeKey: code });

export const receivedUnitShape = {
  /** Null: the server numbers it. */
  code: reference.nullable(),
  typeKey: code,
  quantity: positiveQuantity,
  attributes: z.array(measuredAttributeSchema),
  /** The declared unit this one matches, so one scan matches one declared unit. */
  matchesDeclaredUnitId: id.nullable(),
  /** Set by the per-scan command. The draft save refuses units, so it is null there. */
  pallet: palletRefSchema.nullable().default(null),
};

/**
 * A line's lot as the receiving screen sends it, with the dates on its label. No default: it would
 * change the payload hash of a draft sent again (ADR-0008 §3).
 */
export const goodsReceiptLot = z
  .object({
    code: reference,
    attributes: z.array(stockAttributeSchema),
    manufactureDate: date.nullable().optional(),
    expiryDate: date.nullable().optional(),
  })
  .refine(
    (lot) => !lot.manufactureDate || !lot.expiryDate || lot.manufactureDate <= lot.expiryDate,
    {
      message: inventoryCommandMessages.lotDatesReversed,
      path: ['expiryDate'],
    },
  );

export const discrepancyShape = {
  kind: z.enum(discrepancyKinds),
  quantity: positiveQuantity,
  /** From the pack. */
  reasonCode: code,
  disposition: z.enum(discrepancyDecisions),
  note: z.string().max(500).nullable(),
  photoFileIds: z.array(id).max(purchasingLimits.photosPerDiscrepancyMax),
};

/** "These goods replace claim …": how much of a line's goods replaces what was claimed earlier. */
export const claimReplacementSchema = z.object({ claimId: id, quantity: positiveQuantity });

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
  lot: z
    .object({
      code: z.string(),
      attributes: z.array(stockAttributeSchema),
      /** Each date is null when the clerk gave none. */
      manufactureDate: date.nullable().optional(),
      expiryDate: date.nullable().optional(),
    })
    .nullable(),
  units: z.array(z.object({ unitId: id, ...receivedUnitShape })),
  discrepancies: z.array(z.object({ discrepancyId: id, ...discrepancyShape })),
  /** The earlier claims these goods replace. The confirm settles them. */
  replacesClaims: z.array(claimReplacementSchema).default([]),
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
  unloading: unloadingSchema,
  waitingCharge: waitingChargeSchema.nullable(),
  photoFileIds: z.array(id).max(purchasingLimits.photosPerReceiptMax),
  /** Null when the clerk wrote none, or when an older server does not say. */
  note: z.string().nullable().default(null),
  /** The issues flagged on declared packages, oldest first. Empty when an older server does not say. */
  packageIssues: z.array(packageIssueSchema).default([]),
  lines: z.array(goodsReceiptLineSchema),
});

/** Confirming returns the stock movement. A replay returns the same result (ADR-0008). */
export const goodsReceiptResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  version,
  status: z.enum(goodsReceiptStatuses),
  movementId: id.nullable(),
  /** The confirmed lines with little life left. Has a default, because a result stored before it existed is read again on a retry. */
  shortLifeWarnings: z.array(shortLifeWarningSchema).default([]),
});

export type ClaimReplacement = z.infer<typeof claimReplacementSchema>;
export type GoodsReceiptResult = z.infer<typeof goodsReceiptResultSchema>;
export type GoodsReceiptLine = z.infer<typeof goodsReceiptLineSchema>;
export type GoodsReceiptDetail = z.infer<typeof goodsReceiptDetailSchema>;
