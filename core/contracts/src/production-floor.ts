import { z } from 'zod';
import { shortText } from './gate-visit';
import {
  code,
  commandEnvelope,
  commandId,
  commandIdEnvelope,
  handlingUnitInputSchema,
  inventoryCommandLimits,
  linesOf,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { quantitySchema } from './inventory-read';
import {
  productionOrderPackingUseSchema,
  productionOrderStatuses,
  wholePieces,
} from './production-order';
import { id } from './purchasing-refs';

/** One place for the endpoint paths, so the screens, the field app and the API cannot drift apart. */
export const productionFloorPaths = {
  dispense: '/v1/production/orders/dispense',
  acceptDeviation: '/v1/production/orders/accept-deviation',
  finishLine: '/v1/production/orders/finish-line',
  addExtraLine: '/v1/production/orders/extra-lines',
  reportOutput: '/v1/production/orders/report-output',
  returnLeftover: '/v1/production/orders/return-leftover',
  reversePosting: '/v1/production/orders/reverse-posting',
} as const;

export const productionFloorErrors = {
  lineNotFound: {
    code: 'order_line_not_found',
    message: 'There is no order line with this id in this branch.',
  },
  lineFinished: {
    code: 'order_line_finished',
    message: 'This line is finished, so nothing more is dispensed against it.',
  },
  stockNotOfLine: {
    code: 'order_line_stock_mismatch',
    message: 'This stock is of another item or variant than the line.',
  },
  stockHeld: {
    code: 'order_stock_held',
    message: 'This stock is on hold, so it cannot be used.',
  },
  stockExpired: {
    code: 'order_stock_expired',
    message: 'This lot has expired, so it cannot be used.',
  },
  aboveUpperLimit: {
    code: 'order_line_above_limit',
    message: 'The total dispensed would be above the upper limit of the line.',
  },
  belowLowerLimit: {
    code: 'order_line_below_limit',
    message: 'The total dispensed is below the lower limit of the line.',
  },
  deviationAcceptedBySelf: {
    code: 'order_deviation_accepted_by_self',
    message: 'The person who accepted the deviation of this line cannot dispense against it.',
  },
  limitsReversed: {
    code: 'order_line_limits_reversed',
    message: 'The lower limit of a line must not be above its upper limit.',
  },
  extraReasonUnknown: {
    code: 'order_extra_reason_unknown',
    message: 'Choose a reason from the list for an extra line.',
  },
  outputNotOfOrder: {
    code: 'order_output_mismatch',
    message: 'This item and variant is not an output of the order.',
  },
  leftoverTooMuch: {
    code: 'order_leftover_too_much',
    message: 'More is returned than was brought and not dispensed.',
  },
  postingNotOfOrder: {
    code: 'order_posting_mismatch',
    message: 'This stock movement is not one of the order.',
  },
  outputUnderInspection: {
    code: 'order_output_under_inspection',
    message: 'This output has an open inspection, so its movement cannot be reversed.',
  },
} as const;

/** What a person writes; the stock movement keeps it as its note. */
const reason = shortText(inventoryCommandLimits.noteLength);

/**
 * A weighed or counted quantity taken from a scanned lot and consumed against one order line. The
 * scan gives the stock key, which holds the lot. Stock still in the store is issued first
 * (ADR-0039 D5).
 */
export const dispenseCommandSchema = z.object({
  ...commandEnvelope,
  orderLineId: id,
  stockKeyId: id,
  quantity: positiveQuantity,
});

/** The new limit takes the place of the line's own from the next dispensing on (ADR-0039 D5). */
export const acceptDeviationCommandSchema = z.object({
  ...commandIdEnvelope,
  orderLineId: id,
  limit: z.discriminatedUnion('side', [
    z.object({ side: z.literal('lower'), quantity: quantitySchema }),
    z.object({ side: z.literal('upper'), quantity: positiveQuantity }),
  ]),
  reason,
});

export const finishLineCommandSchema = z.object({ ...commandIdEnvelope, orderLineId: id });

/** Adds a line beyond the recipe. Posts nothing. */
export const addExtraLineCommandSchema = z.object({
  ...commandIdEnvelope,
  orderId: id,
  itemId: id,
  variantId: id.nullable().default(null),
  quantity: positiveQuantity,
  /** From the reasons the pack gives. */
  reasonCode: code,
});

const consumedStock = { stockKeyId: id, quantity: positiveQuantity };

const outputLine = {
  itemId: id,
  variantId: id.nullable().default(null),
  /** Where the goods are put down. Output that needs inspection goes to a quality place. */
  toLocationId: id,
  /** Required for an item tracked by unit; the server checks that. */
  handlingUnit: handlingUnitInputSchema.nullable().default(null),
};

/**
 * The main output, a co-product or a by-product. Strict, because a manufacture date is refused, not
 * dropped: it is the business date of the report that makes the lot.
 */
const madeLineSchema = z.strictObject({
  kind: z.literal('made'),
  ...outputLine,
  quantity: positiveQuantity,
  /** Required for an item tracked by lot, refused for any other; the server checks that. */
  lotCode: reference.nullable().default(null),
});

/** Pieces filled from one bulk lot, which gives them its code and manufacture date (ADR-0039 D6). */
const packedLineSchema = z.strictObject({
  kind: z.literal('packed'),
  ...outputLine,
  quantity: wholePieces,
  /** What was drawn for these pieces, so that packing shows its loss. Its lot is the bulk lot. */
  bulk: z.strictObject(consumedStock),
  /** The containers, labels and other materials these pieces used, each against its order line. */
  materials: z.array(z.strictObject({ orderLineId: id, ...consumedStock })).default([]),
});

/** One stock movement: a report can have some lines made and others packed. */
export const reportOutputCommandSchema = z.object({
  ...commandEnvelope,
  orderId: id,
  lines: linesOf(z.discriminatedUnion('kind', [madeLineSchema, packedLineSchema])),
});

/** Stock brought to the production place and not dispensed, back to the store. */
export const returnLeftoverCommandSchema = z.object({
  ...commandEnvelope,
  orderId: id,
  /** The line it was brought for. */
  orderLineId: id,
  /** A handling unit goes back whole, with all it still holds. */
  from: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('stock'), stockKeyId: id }),
    z.object({ kind: z.literal('handling_unit'), handlingUnitId: id }),
  ]),
  quantity: positiveQuantity,
  toLocationId: id,
});

/** Undoes one stock movement of the order with a second one; the first stays as it was. */
export const reverseOrderPostingCommandSchema = z.object({
  ...commandEnvelope,
  orderId: id,
  movementId: id,
  reason,
});

/** The order after the command, and every movement it posted, in order. */
const postedOnOrder = {
  commandId,
  orderId: id,
  status: z.enum(productionOrderStatuses),
  movementIds: z.array(id),
};

export const dispenseResultSchema = z.object({
  ...postedOnOrder,
  orderLineId: id,
  /** The line's total after this dispensing. */
  dispensed: quantitySchema,
});

export const orderLineResultSchema = z.object({ commandId, orderId: id, orderLineId: id });

export const reportOutputResultSchema = z.object({
  ...postedOnOrder,
  /** The inspections opened for output that is held. */
  inspectionRequestIds: z.array(id),
  /** What packing used on the whole order so far. Null while nothing was packed. */
  packingUse: productionOrderPackingUseSchema.nullable(),
});

export const returnLeftoverResultSchema = z.object(postedOnOrder);
export const reverseOrderPostingResultSchema = z.object(postedOnOrder);

export type DispenseCommand = z.infer<typeof dispenseCommandSchema>;
export type DispenseResult = z.infer<typeof dispenseResultSchema>;
export type AcceptDeviationCommand = z.infer<typeof acceptDeviationCommandSchema>;
export type FinishLineCommand = z.infer<typeof finishLineCommandSchema>;
export type AddExtraLineCommand = z.infer<typeof addExtraLineCommandSchema>;
export type OrderLineResult = z.infer<typeof orderLineResultSchema>;
export type ReportOutputCommand = z.infer<typeof reportOutputCommandSchema>;
export type ReportOutputResult = z.infer<typeof reportOutputResultSchema>;
export type ReturnLeftoverCommand = z.infer<typeof returnLeftoverCommandSchema>;
export type ReturnLeftoverResult = z.infer<typeof returnLeftoverResultSchema>;
export type ReverseOrderPostingCommand = z.infer<typeof reverseOrderPostingCommandSchema>;
export type ReverseOrderPostingResult = z.infer<typeof reverseOrderPostingResultSchema>;
