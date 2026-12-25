import { z } from 'zod';
import { code, commandId, positiveQuantity } from './inventory-commands';
import { movementSummarySchema } from './inventory-movement';
import { pageSize, pageToken, quantitySchema, signedQuantitySchema } from './inventory-read';
import { recipeOutputRoles } from './production-recipe';
import { count, date, id, namedRef, person, variantRef } from './purchasing-refs';

/**
 * draft: may still change, has no number. released: numbered, with its own copy of the recipe and a
 * material request. in_progress: something was issued, dispensed or reported. completed: all output
 * is reported and settled. closed: its variances were reviewed. cancelled: withdrawn before it started.
 */
export const orderStatuses = [
  'draft',
  'released',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const;

/** `packed`: pieces filled from the order's main output, by the packed item's own recipe (ADR-0039 D6). */
export const orderOutputRoles = [...recipeOutputRoles, 'packed'] as const;

/** Why the status changed or a posting was undone. A cancel and a reversal also have a reason of their own. */
export const orderEventReasons = [
  'saved',
  'released',
  'first_issue',
  'first_dispensing',
  'first_output',
  'completed',
  'closed',
  'cancelled',
  'posting_reversed',
] as const;

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const orderPaths = {
  list: '/v1/production/orders',
  detail: '/v1/production/orders/{orderId}',
  save: '/v1/production/orders',
  release: '/v1/production/orders/release',
  complete: '/v1/production/orders/complete',
  close: '/v1/production/orders/close',
  cancel: '/v1/production/orders/cancel',
} as const;

export const orderLimits = {
  /**
   * The decimals of a scaled figure before it is rounded: exact for a percentage of a batch. A
   * quantity divided by its base batch may never end, and is cut here.
   */
  exactDecimals: 14,
} as const;

export const orderMessages = {
  wholePieces: 'Packed pieces are a whole number.',
  packedRepeated: 'A packed item and variant is on an order once.',
  neededDatesReversed: 'The "from" date must not be after the "to" date.',
} as const;

/** Why an order that has not started is withdrawn. */
export const orderCancelReasons = [
  'no_longer_needed',
  'entered_in_error',
  'material_not_available',
] as const;

export const orderErrors = {
  orderNotFound: {
    code: 'order_not_found',
    message: 'There is no production order with this id in this branch.',
  },
  orderNotDraft: {
    code: 'order_not_draft',
    message: 'This order was released or cancelled, so it cannot be edited.',
  },
  stepNotAllowed: {
    code: 'order_step_not_allowed',
    message: 'The order cannot take this step from the status it is in.',
  },
  itemInactive: {
    code: 'order_item_inactive',
    message: 'An item or variant on this order does not exist or is inactive.',
  },
  placeNotProduction: {
    code: 'order_place_not_production',
    message: 'Choose an active production place of this branch.',
  },
  recipeVersionNotUsable: {
    code: 'order_recipe_version_not_usable',
    message: 'Choose a published recipe version of the item to make.',
  },
  packedRecipeMissing: {
    code: 'order_packed_recipe_missing',
    message: 'A packed item has no published recipe by quantity.',
  },
  residueDoesNotFit: {
    code: 'order_residue_does_not_fit',
    message:
      'The rounding difference has more decimals than the item that takes it allows. Change the quantity.',
  },
  neededByPassed: {
    code: 'order_needed_by_passed',
    message: 'The needed-by date is in the past. Change it before the release.',
  },
  alreadyStarted: {
    code: 'order_already_started',
    message: 'Something was issued, dispensed or reported, so the order cannot be cancelled.',
  },
  mainOutputNotReported: {
    code: 'order_main_output_not_reported',
    message: 'The main output was not reported yet.',
  },
  outputNotSettled: {
    code: 'order_output_not_settled',
    message: 'Some output still waits for an inspection or an adjustment.',
  },
} as const;

const version = z.number().int().min(1);

const packedOutputInput = z.object({
  itemId: id,
  variantId: id.nullable().default(null),
  /** Pieces, in the item's piece unit. */
  count: positiveQuantity.refine((pieces) => /^[0-9]+$/.test(pieces.value), {
    message: orderMessages.wholePieces,
    path: ['value'],
  }),
});

const packedKey = (packed: { itemId: string; variantId: string | null }) =>
  `${packed.itemId}:${packed.variantId ?? ''}`;

/** The branch comes from the signed-in user, never from the body. */
export const saveOrderCommandSchema = z.object({
  commandId,
  /** The draft to write over. Null makes a new order. */
  draft: z.object({ orderId: id, expectedVersion: version }).nullable().default(null),
  itemId: id,
  variantId: id.nullable().default(null),
  quantity: positiveQuantity,
  productionPlaceId: id,
  /** A business date at the branch; the material request takes the same one. */
  neededBy: date,
  recipeVersionId: id,
  packedOutputs: z
    .array(packedOutputInput)
    .refine((packed) => new Set(packed.map(packedKey)).size === packed.length, {
      message: orderMessages.packedRepeated,
    })
    .default([]),
});

export const saveOrderResultSchema = z.object({ commandId, orderId: id, version });

const orderToChange = { commandId, orderId: id, expectedVersion: version };

export const releaseOrderCommandSchema = z.object(orderToChange);
export const completeOrderCommandSchema = z.object(orderToChange);
export const closeOrderCommandSchema = z.object(orderToChange);
export const cancelOrderCommandSchema = z.object({
  ...orderToChange,
  reasonCode: z.enum(orderCancelReasons),
});

export const orderStatusResultSchema = z.object({
  commandId,
  orderId: id,
  status: z.enum(orderStatuses),
  version,
});

export const releaseOrderResultSchema = orderStatusResultSchema.extend({
  number: z.string(),
  materialRequestId: id,
});

export const orderListQuerySchema = z
  .object({
    status: z.enum(orderStatuses).optional(),
    neededFrom: date.optional(),
    neededTo: date.optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine(
    ({ neededFrom, neededTo }) =>
      neededFrom === undefined || neededTo === undefined || neededFrom <= neededTo,
    { message: orderMessages.neededDatesReversed, path: ['neededTo'] },
  );

const orderFields = {
  orderId: id,
  /** Null until the order is released. */
  number: z.string().nullable(),
  item: namedRef,
  variant: variantRef.nullable(),
  quantity: quantitySchema,
  status: z.enum(orderStatuses),
  neededBy: date,
};

export const orderRowSchema = z.object(orderFields);

export const orderPageSchema = z.object({
  rows: z.array(orderRowSchema),
  nextPageToken: z.string().nullable(),
});

/** A scaled figure before rounding, so it may have more decimals than a quantity. */
const exactQuantitySchema = z.object({
  value: z.string().regex(new RegExp(`^[0-9]+(\\.[0-9]{1,${orderLimits.exactDecimals}})?$`)),
  unit: quantitySchema.shape.unit,
});

const personAtInstant = z.object({ by: person, at: z.iso.datetime() });

export const orderLineSchema = z.object({
  /** Null on a draft: its lines are a preview and are fixed at release. */
  lineId: id.nullable(),
  lineNo: count.min(1),
  /** The packed output whose own recipe the line comes from. Null for a line of the order's recipe, or an extra one. */
  packedOutputNo: count.min(1).nullable(),
  item: namedRef,
  variant: variantRef.nullable(),
  stage: z.string().nullable(),
  /** Set on a line beyond the recipe: a code from the pack's reasons. */
  extraReasonCode: code.nullable(),
  exact: exactQuantitySchema,
  /** In the item's base unit. */
  rounded: quantitySchema,
  lowerLimit: quantitySchema,
  upperLimit: quantitySchema,
  /** The latest accepted one; its limits are the ones above. */
  deviation: personAtInstant.extend({ reason: z.string() }).nullable(),
  dispensed: quantitySchema,
  finished: personAtInstant.nullable(),
});

export const orderOutputSchema = z.object({
  outputNo: count.min(1),
  role: z.enum(orderOutputRoles),
  item: namedRef,
  variant: variantRef.nullable(),
  expected: quantitySchema,
  reported: quantitySchema,
  /** Reported against expected, in percent (unit P1). */
  yield: quantitySchema,
});

/** What packing used of the main output. Compared in its base unit, never posted (ADR-0039 D6). */
export const orderPackingUseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('compared'),
    expected: quantitySchema,
    consumed: quantitySchema,
    /** Consumed beyond the expected quantity; below zero when packing used less. */
    loss: signedQuantitySchema,
  }),
  /** The lot has no value for the attribute that links the two units. */
  z.object({
    kind: z.literal('not_comparable'),
    consumed: quantitySchema,
    attributeKey: z.string(),
  }),
]);

const orderEventSchema = personAtInstant.extend({
  /** Null on the first event. The same as `to` when a posting was reversed. */
  from: z.enum(orderStatuses).nullable(),
  to: z.enum(orderStatuses),
  reason: z.enum(orderEventReasons),
  /** What the person gave as the reason of a cancel or a reversal. */
  reasonGiven: z.string().nullable(),
  /** The stock movement that started the order, or the one that was reversed. */
  movementId: id.nullable(),
});

export const orderSchema = z.object({
  ...orderFields,
  version,
  productionPlace: z.object({ id, code: z.string() }),
  recipeVersion: z.object({ recipeId: id, recipeVersionId: id, versionNumber: count.min(1) }),
  materialRequest: z.object({ id, number: z.string() }).nullable(),
  lines: z.array(orderLineSchema),
  /** What rounding left over and the line that takes it. Null for a recipe by quantity, which has none. */
  residue: z.object({ quantity: signedQuantitySchema, lineNo: count.min(1) }).nullable(),
  outputs: z.array(orderOutputSchema),
  /** Null while nothing was packed. */
  packingUse: orderPackingUseSchema.nullable(),
  /** The stock movements that name the order, oldest first. */
  postings: z.array(movementSummarySchema.extend({ reversedBy: id.nullable() })),
  history: z.array(orderEventSchema),
});

export type SaveOrderCommand = z.infer<typeof saveOrderCommandSchema>;
export type SaveOrderResult = z.infer<typeof saveOrderResultSchema>;
export type ReleaseOrderCommand = z.infer<typeof releaseOrderCommandSchema>;
export type ReleaseOrderResult = z.infer<typeof releaseOrderResultSchema>;
export type CompleteOrderCommand = z.infer<typeof completeOrderCommandSchema>;
export type CloseOrderCommand = z.infer<typeof closeOrderCommandSchema>;
export type CancelOrderCommand = z.infer<typeof cancelOrderCommandSchema>;
export type OrderStatusResult = z.infer<typeof orderStatusResultSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderRow = z.infer<typeof orderRowSchema>;
export type OrderPage = z.infer<typeof orderPageSchema>;
export type OrderLine = z.infer<typeof orderLineSchema>;
export type OrderOutput = z.infer<typeof orderOutputSchema>;
export type OrderPackingUse = z.infer<typeof orderPackingUseSchema>;
export type Order = z.infer<typeof orderSchema>;
