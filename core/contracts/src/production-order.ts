import { z } from 'zod';
import {
  code,
  commandId,
  inventoryCommandLimits,
  inventoryCommandMessages,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { movementLineSchema, movementSummarySchema } from './inventory-movement';
import {
  inventoryReadLimits,
  pageSize,
  pageToken,
  quantitySchema,
  signedQuantitySchema,
} from './inventory-read';
import { itemVariantKey, recipeLinkRules, recipeOutputRoles } from './production-recipe';
import { count, date, id, namedRef, person, variantRef } from './purchasing-refs';

/**
 * draft: may still change, has no number. released: numbered, with its own copy of the recipe and a
 * material request. in_progress: something was issued, dispensed or reported. completed: all output
 * is reported and settled. closed: its variances were reviewed. cancelled: withdrawn before it started.
 */
export const productionOrderStatuses = [
  'draft',
  'released',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const;

/** `packed`: pieces filled from the order's main output, by the packed item's own recipe (ADR-0039 D6). */
export const productionOrderOutputRoles = [...recipeOutputRoles, 'packed'] as const;

/** Why the status changed or a posting was undone. A cancel and a reversal also have a reason of their own. */
export const productionOrderEventReasons = [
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

/** Which limit of a line: how little, or how much, may be dispensed. */
export const productionOrderLimitSides = ['lower', 'upper'] as const;

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const productionOrderPaths = {
  list: '/v1/production/orders',
  detail: '/v1/production/orders/{orderId}',
  save: '/v1/production/orders',
  release: '/v1/production/orders/release',
  complete: '/v1/production/orders/complete',
  close: '/v1/production/orders/close',
  cancel: '/v1/production/orders/cancel',
} as const;

export const productionOrderLimits = {
  /**
   * The decimals of a scaled figure before it is rounded: exact for a percentage of a batch. A
   * quantity divided by its base batch may never end, and is cut here.
   */
  exactDecimals: 14,
} as const;

export const productionOrderMessages = {
  wholePieces: 'Packed pieces are a whole number.',
  packedRepeated: 'A packed item and variant is on an order once.',
  packedIsMade: 'The item this order makes cannot also be one of its packed items.',
  neededDatesReversed: 'The "from" date must not be after the "to" date.',
} as const;

/** Why an order that has not started is withdrawn. */
export const productionOrderCancelReasons = [
  'no_longer_needed',
  'entered_in_error',
  'material_not_available',
] as const;

export const productionOrderErrors = {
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
  quantityUnitMismatch: {
    code: 'order_quantity_unit_mismatch',
    message: 'The recipe is stated in another kind of unit, so this quantity cannot be scaled.',
  },
  recipeVersionNotUsable: {
    code: 'order_recipe_version_not_usable',
    message: 'Choose a published recipe version of the item to make.',
  },
  packedRecipeMissing: {
    code: 'order_packed_recipe_missing',
    message: 'A packed item has no published recipe by quantity.',
  },
  packedRecipeUnrelated: {
    code: 'order_packed_recipe_unrelated',
    message: 'The recipe of a packed item does not use the item this order makes.',
  },
  outputRepeated: {
    code: 'order_output_repeated',
    message: 'A packed item is already an output of the recipe.',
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

/** A count of pieces, in the item's piece unit. */
export const wholePieces = positiveQuantity.refine((pieces) => /^[0-9]+$/.test(pieces.value), {
  message: productionOrderMessages.wholePieces,
  path: ['value'],
});

const packedOutputInput = z.object({
  itemId: id,
  variantId: id.nullable().default(null),
  quantity: wholePieces,
});

/** The branch comes from the signed-in user, never from the body. */
export const saveProductionOrderCommandSchema = z
  .object({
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
      .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany)
      .refine((packed) => new Set(packed.map(itemVariantKey)).size === packed.length, {
        message: productionOrderMessages.packedRepeated,
      })
      .default([]),
  })
  /** Output is reported by item and variant, so a repeated one could not be told apart. */
  .refine(
    (order) =>
      !order.packedOutputs.some((packed) => itemVariantKey(packed) === itemVariantKey(order)),
    {
      message: productionOrderMessages.packedIsMade,
      path: ['packedOutputs'],
    },
  );

export const saveProductionOrderResultSchema = z.object({ commandId, orderId: id, version });

const orderToChange = { commandId, orderId: id, expectedVersion: version };

export const releaseProductionOrderCommandSchema = z.object(orderToChange);
export const completeProductionOrderCommandSchema = z.object(orderToChange);
export const closeProductionOrderCommandSchema = z.object(orderToChange);
export const cancelProductionOrderCommandSchema = z.object({
  ...orderToChange,
  reasonCode: z.enum(productionOrderCancelReasons),
});

export const productionOrderStatusResultSchema = z.object({
  commandId,
  orderId: id,
  status: z.enum(productionOrderStatuses),
  version,
});

export const releaseProductionOrderResultSchema = productionOrderStatusResultSchema.extend({
  number: z.string(),
  /** Null when no line of the order asks for a quantity of stock. */
  materialRequestId: id.nullable(),
});

export const productionOrderListQuerySchema = z
  .object({
    /** The whole number, as printed on the order: how a scan finds it. */
    number: reference.optional(),
    status: z.enum(productionOrderStatuses).optional(),
    neededFrom: date.optional(),
    neededTo: date.optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine(
    ({ neededFrom, neededTo }) =>
      neededFrom === undefined || neededTo === undefined || neededFrom <= neededTo,
    { message: productionOrderMessages.neededDatesReversed, path: ['neededTo'] },
  );

const orderFields = {
  orderId: id,
  /** Null until the order is released. */
  number: z.string().nullable(),
  item: namedRef,
  variant: variantRef.nullable(),
  quantity: quantitySchema,
  status: z.enum(productionOrderStatuses),
  neededBy: date,
};

export const productionOrderRowSchema = z.object(orderFields);

export const productionOrderPageSchema = z.object({
  rows: z.array(productionOrderRowSchema),
  nextPageToken: z.string().nullable(),
});

const exactDigits = `(0|[1-9][0-9]{0,${inventoryReadLimits.integerDigits - 1}})(\\.[0-9]{1,${productionOrderLimits.exactDecimals}})?`;
const { unit } = quantitySchema.shape;

/** A scaled figure before rounding, so it may have more decimals than a quantity. */
const exactQuantitySchema = z.object({
  value: z.string().regex(new RegExp(`^${exactDigits}$`)),
  unit,
});
const signedExactQuantitySchema = z.object({
  value: z.string().regex(new RegExp(`^-?${exactDigits}$`)),
  unit,
});

const personAtInstant = z.object({ by: person, at: z.iso.datetime() });

export const productionOrderLineSchema = z.object({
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
  /** The lot attribute that links the unit of `exact` to the item's base unit, and how. Null on a line that needs none. */
  linkAttributeKey: z.string().nullable(),
  linkRule: z.enum(recipeLinkRules).nullable(),
  /** In the unit the recipe states the line in. */
  exact: exactQuantitySchema,
  /**
   * In the item's base unit, like the two limits. All three are null on a linked line: only the
   * value of a lot gives its base quantity, and the order names no lot (ADR-0039 D6).
   */
  rounded: quantitySchema.nullable(),
  lowerLimit: quantitySchema.nullable(),
  upperLimit: quantitySchema.nullable(),
  /** The latest accepted one of each limit, if any; its quantity is the limit above. */
  deviations: z.array(
    personAtInstant.extend({ side: z.enum(productionOrderLimitSides), reason: z.string() }),
  ),
  dispensed: quantitySchema,
  finished: personAtInstant.nullable(),
});

export const productionOrderOutputSchema = z.object({
  outputNo: count.min(1),
  role: z.enum(productionOrderOutputRoles),
  item: namedRef,
  variant: variantRef.nullable(),
  expected: quantitySchema,
  reported: quantitySchema,
  /** Reported against expected, in percent (unit P1). Null when the expected quantity rounds to zero. */
  yield: quantitySchema.nullable(),
});

/** A lot or a handling unit. */
const stockRef = z.object({ id, code: z.string() });

/** The lot of the main output that was packed. Null when that item is not tracked by lot. */
const bulkLot = stockRef.nullable();

/** What packing used of one lot of the main output. Compared in its base unit, never posted (ADR-0039 D6). */
export const productionOrderPackingUseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('compared'),
    bulkLot,
    expected: quantitySchema,
    consumed: quantitySchema,
    /** Consumed beyond the expected quantity; below zero when packing used less. */
    loss: signedQuantitySchema,
  }),
  /** The lot has no value for the attribute that links the two units. */
  z.object({
    kind: z.literal('not_comparable'),
    bulkLot,
    consumed: quantitySchema,
    attributeKey: z.string(),
  }),
]);

/** A stock movement that names the order, with what it moved, so a person can tell which one to reverse. */
export const productionOrderPostingSchema = movementSummarySchema.extend({
  /** The movement that undid this one. */
  reversedBy: id.nullable(),
  lines: z.array(
    movementLineSchema
      .pick({ lineId: true, item: true, variant: true, from: true, to: true, baseQuantity: true })
      .extend({ lot: stockRef.nullable(), handlingUnit: stockRef.nullable() }),
  ),
});

export const productionOrderEventSchema = personAtInstant.extend({
  /** Null on the first event. The same as `to` when a posting was reversed. */
  from: z.enum(productionOrderStatuses).nullable(),
  to: z.enum(productionOrderStatuses),
  reason: z.enum(productionOrderEventReasons),
  /** What the person chose as the reason of a cancel or a reversal. Null on every other event. */
  reasonCode: code.nullable(),
  /** The stock movement that started the order, or the one that was reversed. */
  movementId: id.nullable(),
});

export const productionOrderSchema = z.object({
  ...orderFields,
  version,
  productionPlace: z.object({ id, code: z.string() }),
  recipeVersion: z.object({ recipeId: id, recipeVersionId: id, versionNumber: count.min(1) }),
  materialRequest: z.object({ id, number: z.string() }).nullable(),
  lines: z.array(productionOrderLineSchema),
  /**
   * What rounding left over, exact and in the unit of the batch, and the line that takes it. Null
   * for a recipe by quantity, which has none.
   */
  residue: z.object({ quantity: signedExactQuantitySchema, lineNo: count.min(1) }).nullable(),
  outputs: z.array(productionOrderOutputSchema),
  /** One entry for each lot that was packed from; empty while nothing was packed. */
  packingUse: z.array(productionOrderPackingUseSchema),
  /** The stock movements that name the order, oldest first. */
  postings: z.array(productionOrderPostingSchema),
  history: z.array(productionOrderEventSchema),
});

export type SaveProductionOrderCommand = z.infer<typeof saveProductionOrderCommandSchema>;
export type SaveProductionOrderResult = z.infer<typeof saveProductionOrderResultSchema>;
export type ReleaseProductionOrderCommand = z.infer<typeof releaseProductionOrderCommandSchema>;
export type ReleaseProductionOrderResult = z.infer<typeof releaseProductionOrderResultSchema>;
export type CompleteProductionOrderCommand = z.infer<typeof completeProductionOrderCommandSchema>;
export type CloseProductionOrderCommand = z.infer<typeof closeProductionOrderCommandSchema>;
export type CancelProductionOrderCommand = z.infer<typeof cancelProductionOrderCommandSchema>;
export type ProductionOrderStatusResult = z.infer<typeof productionOrderStatusResultSchema>;
export type ProductionOrderListQuery = z.infer<typeof productionOrderListQuerySchema>;
export type ProductionOrderRow = z.infer<typeof productionOrderRowSchema>;
export type ProductionOrderPage = z.infer<typeof productionOrderPageSchema>;
export type ProductionOrderLine = z.infer<typeof productionOrderLineSchema>;
export type ProductionOrderOutput = z.infer<typeof productionOrderOutputSchema>;
export type ProductionOrderPackingUse = z.infer<typeof productionOrderPackingUseSchema>;
export type ProductionOrderPosting = z.infer<typeof productionOrderPostingSchema>;
export type ProductionOrderEvent = z.infer<typeof productionOrderEventSchema>;
export type ProductionOrder = z.infer<typeof productionOrderSchema>;
