import { z } from 'zod';
import { code, commandId, stockAttributeValuesSchema } from './inventory-commands';

const id = z.uuid();

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const trackingCommandPaths = {
  trackingDimensions: '/v1/inventory/tracking-policy/dimensions',
  attributes: '/v1/inventory/attributes',
} as const;

export const trackingMessages = {
  expiryNeedsLot: 'An expiry date can be required only for an item tracked by lot.',
  attributesRequired: 'Add at least one attribute value.',
  measuredOnly: 'Only a measured value can be recorded here.',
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

/** Tracking policy version 1 (ADR-0028 D9). No serial flag (D10). */
export const setTrackingDimensionsSchema = z
  .object({
    commandId,
    itemId: id,
    lotTracked: z.boolean(),
    expiryRequired: z.boolean(),
    handlingUnitTracked: z.boolean(),
  })
  .refine((policy) => policy.lotTracked || !policy.expiryRequired, {
    message: trackingMessages.expiryNeedsLot,
    path: ['expiryRequired'],
  });

export const trackingDimensionsResultSchema = z.object({
  commandId,
  itemId: id,
  lotTracked: z.boolean(),
  expiryRequired: z.boolean(),
  handlingUnitTracked: z.boolean(),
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

export type SetTrackingDimensionsInput = z.infer<typeof setTrackingDimensionsSchema>;
export type TrackingDimensionsResult = z.infer<typeof trackingDimensionsResultSchema>;
export type RecordAttributesCommand = z.infer<typeof recordAttributesCommandSchema>;
export type RecordAttributesResult = z.infer<typeof recordAttributesResultSchema>;
