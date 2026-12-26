import { z } from 'zod';
import {
  code,
  commandEnvelope,
  commandId,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { quantitySchema, signedQuantitySchema } from './inventory-read';
import { purchasingLimits } from './purchasing-read';
import { count, id, person } from './purchasing-refs';

/** not_checked: the package declares no gross weight, or the edition gives no tolerance. */
export const packageWeightResults = ['within', 'over', 'under', 'not_checked'] as const;
export const beyondToleranceResults = ['over', 'under'] as const;
/** What a receiving finding measured. Only the gross weight today. */
export const receivingFindingKinds = ['gross_weight'] as const;

export const packageWeightLimits = { percentDecimals: 1 } as const;

export const packageWeightPaths = {
  record: '/v1/purchasing/goods-receipts/{goodsReceiptId}/package-weights',
  packages: '/v1/purchasing/goods-receipts/{goodsReceiptId}/packages',
  reasons: '/v1/purchasing/package-weight-reasons',
} as const;

const percent = quantitySchema.shape.value;
const signedPercent = signedQuantitySchema.shape.value;
const toleranceSchema = z.object({ overPercent: percent, underPercent: percent });
/** A pack's reason with its words, as every reason list of the receiving screens gives it. */
export const reasonRef = z.object({ code, label: z.string() });

/** One weighing of one declared package on a draft goods receipt. Weighing again adds a row; the latest counts. */
export const recordPackageWeightSchema = z.object({
  ...commandEnvelope,
  goodsReceiptId: id,
  /** The declared package: an expected receipt unit id. */
  packageId: id,
  /** A mass unit; the unit of the declared gross weight when the package declares one. */
  grossWeight: positiveQuantity,
  /** From the edition's weight reasons; only for a weight beyond tolerance. */
  reasonCode: code.nullable().default(null),
});

export const packageWeightResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  packageId: id,
  weighingId: id,
  result: z.enum(packageWeightResults),
});

export const packageWeighingSchema = z.object({
  weighingId: id,
  grossWeight: quantitySchema,
  result: z.enum(packageWeightResults),
  /** Measured less declared, in the declared unit. Null when not checked. */
  difference: signedQuantitySchema.nullable(),
  /** The difference as a percent of the declared weight, rounded half up to `percentDecimals`. For showing only: the result is decided exactly. */
  differencePercent: signedPercent.nullable(),
  /** The tolerance in force when weighed, kept so the result reads the same later. Null when not checked. */
  tolerance: toleranceSchema.nullable(),
  reason: reasonRef.nullable(),
  weighedAt: z.iso.datetime(),
  weighedBy: person,
});

export const receivedPackageSchema = z.object({
  packageId: id,
  packageCode: reference,
  /** The supplier's package number. */
  label: reference,
  typeKey: code,
  lotCode: z.string().nullable(),
  purchaseOrderLineId: id,
  /** False when the package's item is not kept in handling units: its scan is refused. True when the host does not say. */
  keptInUnits: z.boolean().default(true),
  quantity: quantitySchema,
  declaredGrossWeight: quantitySchema.nullable(),
  /** The latest weighing; null until weighed. */
  weighing: packageWeighingSchema.nullable(),
});

export const receivedPackagesSchema = z.object({
  goodsReceiptId: id,
  rows: z.array(receivedPackageSchema).max(purchasingLimits.labelsPerReceiptMax),
  /** Packages beyond tolerance with no reason yet. Confirm is refused while this is above zero. */
  reasonsMissing: count,
});

export const packageWeightReasonsSchema = z.object({ rows: z.array(reasonRef) });

/** One package of a goods receipt line whose latest weighing is beyond tolerance. Inspection shows these. */
export const receivingFindingSchema = z.object({
  packageCode: reference,
  packageLabel: reference,
  kind: z.enum(receivingFindingKinds),
  declared: quantitySchema,
  measured: quantitySchema,
  difference: signedQuantitySchema,
  differencePercent: signedPercent,
  tolerance: toleranceSchema,
  result: z.enum(beyondToleranceResults),
  reason: reasonRef,
});
export const receivingFindingsSchema = z.object({ rows: z.array(receivingFindingSchema) });

export const packageWeightErrors = {
  packageNotOnReceipt: {
    code: 'package_not_on_receipt',
    message: 'This package is not on the expected receipt of this goods receipt.',
  },
  weightUnitDiffers: {
    code: 'weight_unit_differs',
    message: 'Weigh the package in the unit of its declared gross weight.',
  },
  reasonNotNeeded: {
    code: 'package_weight_reason_not_needed',
    message: 'A reason is given only for a weight beyond tolerance.',
  },
  reasonUnknown: {
    code: 'package_weight_reason_unknown',
    message: "This reason is not one of the edition's weight reasons.",
  },
  reasonMissing: {
    code: 'package_weight_reason_missing',
    message: 'Give a reason for each package whose weight is beyond tolerance.',
  },
} as const;

export type RecordPackageWeightInput = z.infer<typeof recordPackageWeightSchema>;
export type PackageWeightResult = z.infer<typeof packageWeightResultSchema>;
export type ReceivedPackages = z.infer<typeof receivedPackagesSchema>;
export type PackageWeightReasons = z.infer<typeof packageWeightReasonsSchema>;
export type ReceivingFinding = z.infer<typeof receivingFindingSchema>;
export type ReceivingFindings = z.infer<typeof receivingFindingsSchema>;
