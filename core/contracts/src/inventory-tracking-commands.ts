import { z } from 'zod';
import { code, commandId, stockAttributeValuesSchema } from './inventory-commands';
import { quantitySchema } from './inventory-read';

const id = z.uuid();

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const trackingCommandPaths = {
  trackingDimensions: '/v1/inventory/tracking-policy/dimensions',
  attributes: '/v1/inventory/attributes',
} as const;

export const lifeSpanLimits = { amountMax: 9999 } as const;

export const lifeSpanUnits = ['day', 'month'] as const;

/** `multiply`: the lot's value is base units per one other unit. `divide`: other units per one base unit. */
export const lotConversionDirections = ['multiply', 'divide'] as const;

export const trackingMessages = {
  expiryNeedsLot: 'An expiry date can be required only for an item tracked by lot.',
  lifeNeedsLot: 'A shelf life or a minimum life can be set only for an item tracked by lot.',
  lifeAmount: `Enter a whole number from 1 to ${lifeSpanLimits.amountMax}.`,
  attributesRequired: 'Add at least one attribute value.',
  measuredOnly: 'Only a measured value can be recorded here.',
  conversionNeedsLot: 'A lot conversion can be set only for an item tracked by lot.',
  // The policy save raises these (#1567), because they need the attribute definitions.
  conversionUnitPair: 'The attribute does not link these two units in this direction.',
  conversionAttribute: 'A lot conversion needs a decimal attribute marked as a conversion factor.',
  conversionFixedRelation:
    'These two units already have a fixed relation. Choose a unit without one.',
} as const;

export const trackingErrors = {
  lotRequired: {
    code: 'lot_required',
    message: 'This item is tracked by lot. Enter the lot.',
  },
  lotNotTracked: {
    code: 'lot_not_tracked',
    message: 'This item is not tracked by lot. Leave the lot out.',
  },
  lotMismatch: {
    code: 'lot_mismatch',
    message: 'This lot already exists with a different origin or date.',
  },
  expiryRequired: {
    code: 'expiry_required',
    message: 'This item needs an expiry date on its lot.',
  },
  manufactureDateAfterToday: {
    code: 'manufacture_date_after_today',
    message: 'The manufacture date cannot be after today.',
  },
  handlingUnitRequired: {
    code: 'handling_unit_required',
    message: 'This item is kept in handling units. Enter the handling unit.',
  },
  handlingUnitNotTracked: {
    code: 'handling_unit_not_tracked',
    message: 'This item is not kept in handling units. Leave the handling unit out.',
  },
  attributeNotDefined: {
    code: 'attribute_not_defined',
    message: 'This attribute is not defined for this lot or handling unit.',
  },
  attributeSourceNotAllowed: {
    code: 'attribute_source_not_allowed',
    message: 'This attribute does not take a value from this source.',
  },
  attributeValueInvalid: {
    code: 'attribute_value_invalid',
    message: 'This value does not fit the attribute.',
  },
  attributeRequired: {
    code: 'attribute_required',
    message: 'This attribute is required at receipt.',
  },
  trackingChangeStrandsStock: {
    code: 'tracking_change_strands_stock',
    message:
      'Stock exists that this tracking change would leave behind. Move or reclassify it first.',
  },
} as const;

/** Refusals about how long stock may still be used (ADR-0038 D4 and D6). The server's detail names the lot and its date. */
export const shelfLifeErrors = {
  stockExpired: {
    code: 'stock_expired',
    message: 'This stock is past its expiry date. It cannot be used.',
  },
  receiptLifeTooShort: {
    code: 'receipt_life_too_short',
    message: 'This lot has less life left than its receipt needs.',
  },
  dispatchLifeTooShort: {
    code: 'dispatch_life_too_short',
    message: 'This stock has less life left than a dispatch needs.',
  },
} as const;

/** Refusals of a line converted by its lot's value (ADR-0037 D3 and D5). The server's detail names the lot and attribute, or the entered quantity. */
export const lotConversionErrors = {
  factorMissing: {
    code: 'lot_conversion_factor_missing',
    message: 'This lot has no value to convert this unit with.',
  },
  roundsToZero: {
    code: 'lot_conversion_rounds_to_zero',
    message: 'This quantity rounds to zero in the base unit.',
  },
} as const;

/** The one conversion by lot an item may name (ADR-0037 D1). */
export const lotConversionSchema = z.object({
  otherUnit: quantitySchema.shape.unit,
  attributeCode: code,
  direction: z.enum(lotConversionDirections),
});

/** Months are calendar months (ADR-0038 D1). */
export const lifeSpanSchema = z.object({
  amount: z
    .number()
    .int(trackingMessages.lifeAmount)
    .min(1, trackingMessages.lifeAmount)
    .max(lifeSpanLimits.amountMax, trackingMessages.lifeAmount),
  unit: z.enum(lifeSpanUnits),
});

const lifeFields = ['shelfLife', 'receiptMinimumLife', 'dispatchMinimumLife'] as const;

/**
 * Tracking policy version 1 (ADR-0028 D9). No serial flag (D10).
 * The command sets the whole policy: a life field left out is cleared. The fields have no default,
 * because a default would change the payload hash of a command sent again (ADR-0008 §3).
 */
export const setTrackingDimensionsSchema = z
  .object({
    commandId,
    itemId: id,
    lotTracked: z.boolean(),
    expiryRequired: z.boolean(),
    handlingUnitTracked: z.boolean(),
    shelfLife: lifeSpanSchema.nullable().optional(),
    receiptMinimumLife: lifeSpanSchema.nullable().optional(),
    dispatchMinimumLife: lifeSpanSchema.nullable().optional(),
    lotConversion: lotConversionSchema.nullable().optional(),
  })
  .refine((policy) => policy.lotTracked || !policy.expiryRequired, {
    message: trackingMessages.expiryNeedsLot,
    path: ['expiryRequired'],
  })
  .superRefine((policy, context) => {
    if (policy.lotTracked) {
      return;
    }
    for (const field of lifeFields.filter((name) => policy[name])) {
      context.addIssue({ code: 'custom', message: trackingMessages.lifeNeedsLot, path: [field] });
    }
    if (policy.lotConversion) {
      context.addIssue({
        code: 'custom',
        message: trackingMessages.conversionNeedsLot,
        path: ['lotConversion'],
      });
    }
  });

/** The life fields and the lot conversion have a default, because a result stored before they existed is read again on a retry. */
export const trackingDimensionsResultSchema = z.object({
  commandId,
  itemId: id,
  lotTracked: z.boolean(),
  expiryRequired: z.boolean(),
  handlingUnitTracked: z.boolean(),
  shelfLife: lifeSpanSchema.nullable().default(null),
  receiptMinimumLife: lifeSpanSchema.nullable().default(null),
  dispatchMinimumLife: lifeSpanSchema.nullable().default(null),
  lotConversion: lotConversionSchema.nullable().default(null),
});

export const attributeTargetKinds = ['lot', 'handling_unit'] as const;

/** Adds measured values; never overwrites (ADR-0011 §4, ADR-0028 D2). */
export const recordAttributesCommandSchema = z.object({
  commandId,
  target: z.object({ kind: z.enum(attributeTargetKinds), id }),
  reasonCode: code,
  attributes: stockAttributeValuesSchema
    .refine((values) => values.length > 0, { message: trackingMessages.attributesRequired })
    .refine((values) => values.every((value) => value.source === 'measured'), {
      message: trackingMessages.measuredOnly,
    }),
});

export const recordAttributesResultSchema = z.object({
  commandId,
  attributeValueIds: z.array(id),
});

export type LifeSpan = z.infer<typeof lifeSpanSchema>;
export type LotConversion = z.infer<typeof lotConversionSchema>;
export type SetTrackingDimensionsInput = z.infer<typeof setTrackingDimensionsSchema>;
export type TrackingDimensionsResult = z.infer<typeof trackingDimensionsResultSchema>;
export type RecordAttributesCommand = z.infer<typeof recordAttributesCommandSchema>;
export type RecordAttributesResult = z.infer<typeof recordAttributesResultSchema>;
