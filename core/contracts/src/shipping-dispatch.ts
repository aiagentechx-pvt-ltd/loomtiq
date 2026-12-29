import { z } from 'zod';
import {
  commandEnvelope,
  commandId,
  inventoryCommandLimits,
  linesOf,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { driverName, shortText, vehicleRef } from './gate-visit';
import { count, date, id, namedRef, person, variantRef } from './purchasing-refs';

/**
 * ready: numbered, with its gate pass, at the dock. shipped: through the gate, stock posted out.
 * cancelled: withdrawn before the gate; its pass no longer lets the vehicle through.
 */
export const dispatchStatuses = ['ready', 'shipped', 'cancelled'] as const;

export const dispatchLimits = {
  customerNameLength: 200,
  destinationLength: 200,
  listMax: 100,
  cancelReasonLength: 200,
} as const;

export const dispatchPaths = {
  create: '/v1/shipping/dispatches',
  list: '/v1/shipping/dispatches',
  sheet: '/v1/shipping/dispatches/{dispatchId}',
  /** GET with `?code=`: the pass code from the QR, the pass number or the dispatch number. */
  lookup: '/v1/shipping/dispatches/lookup',
  /** GET with `?stockKeyId=`: the ready dispatches with a line of this stock key. */
  byStockKey: '/v1/shipping/dispatches/by-stock-key',
  gateOut: '/v1/shipping/dispatches/gate-out',
  cancel: '/v1/shipping/dispatches/cancel',
} as const;

export const dispatchMessages = {
  lineRepeated: 'Each handling unit and each stock line can be on a dispatch once.',
  passCodeInvalid: 'This is not a dispatch pass code.',
} as const;

const DISPATCH_PASS_CODE =
  /^dp-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** What the QR holds: "dp-" and a random version-4 UUID, as the inbound pass does. A scanner may send capitals or spaces. */
export const dispatchPassCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(DISPATCH_PASS_CODE, dispatchMessages.passCodeInvalid);

/** A whole unit (everything in it ships) or loose stock in the item's base unit. */
const dispatchLineInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unit'), handlingUnitId: id }),
  z.object({ kind: z.literal('stock'), stockKeyId: id, quantity: positiveQuantity }),
]);

export type DispatchLineInput = z.infer<typeof dispatchLineInputSchema>;

const targetKey = (line: DispatchLineInput) =>
  line.kind === 'unit'
    ? `unit:${line.handlingUnitId.toLowerCase()}`
    : `stock:${line.stockKeyId.toLowerCase()}`;

const noRepeatedTarget = (lines: DispatchLineInput[]) =>
  new Set(lines.map(targetKey)).size === lines.length;

/** The branch comes from the signed-in user, never from the body. */
export const createDispatchSchema = z.object({
  ...commandEnvelope,
  customerName: shortText(dispatchLimits.customerNameLength),
  /** The customer's order number, as text: there is no sales order yet. */
  customerReference: reference,
  destination: shortText(dispatchLimits.destinationLength).nullable().default(null),
  vehicleRef,
  driverName,
  sealRef: reference.nullable().default(null),
  /**
   * The number of the delivery note that travels with the goods. Not `reference`: typed text is
   * trimmed, and the database cannot store a NUL.
   */
  deliveryNoteRef: shortText(inventoryCommandLimits.referenceLength).nullable().default(null),
  lines: linesOf(dispatchLineInputSchema).refine(noRepeatedTarget, {
    message: dispatchMessages.lineRepeated,
  }),
});

export const dispatchResultSchema = z.object({
  commandId,
  dispatchId: id,
  number: z.string(),
  passNumber: z.string(),
  passCode: dispatchPassCode,
});

export const recordDispatchGateOutSchema = z.object({ ...commandEnvelope, dispatchId: id });

export const dispatchGateOutResultSchema = z.object({
  commandId,
  dispatchId: id,
  /** One for loose stock, one for whole units; two when the dispatch has both. */
  shipMovementIds: z.array(id).min(1).max(2),
  /** A UTC instant set by the server. */
  shippedAt: z.iso.datetime(),
});

/** `expectedVersion` is the dispatch's `version` as the clerk read it. The reason is kept in the audit trail. */
export const cancelDispatchSchema = z.object({
  ...commandEnvelope,
  dispatchId: id,
  expectedVersion: z.number().int().min(1),
  reason: shortText(dispatchLimits.cancelReasonLength),
});

export const cancelDispatchResultSchema = z.object({
  commandId,
  dispatchId: id,
  /** The version after the cancel. */
  version: z.number().int().min(1),
});

const unitRef = z.object({ id, code: z.string(), typeKey: z.string() });

/**
 * One row per stock key shipped, as it was when the dispatch was made. `handlingUnit` holds the
 * key; `namedUnit` is the unit the clerk named (a pallet when the key sits in a package on it); its type is not kept.
 * Both are null for a loose line.
 */
export const dispatchLineSchema = z.object({
  lineNumber: z.number().int().min(1),
  stockKeyId: id,
  item: namedRef,
  variant: variantRef.nullable(),
  place: z.object({ id, code: z.string() }),
  /** Null for stock without a lot, and on dispatches made before lots were kept. */
  lotCode: z.string().nullable(),
  quantity: quantitySchema,
  handlingUnit: unitRef.nullable(),
  namedUnit: z.object({ id, code: z.string() }).nullable(),
});

export const dispatchSheetSchema = z.object({
  dispatchId: id,
  number: z.string(),
  status: z.enum(dispatchStatuses),
  /** Changes with the status; send it back as `expectedVersion` to cancel. */
  version: z.number().int().min(1),
  /** The branch the goods leave from, by its name today. */
  branchName: z.string(),
  businessDate: date,
  customerName: z.string(),
  customerReference: z.string(),
  destination: z.string().nullable(),
  vehicleRef: z.string(),
  driverName: z.string(),
  sealRef: z.string().nullable(),
  deliveryNoteRef: z.string().nullable(),
  passNumber: z.string(),
  passCode: dispatchPassCode,
  createdBy: person,
  createdAt: z.iso.datetime(),
  /** Null until gate-out. */
  shipped: z
    .object({ at: z.iso.datetime(), by: person, movementIds: z.array(id).min(1).max(2) })
    .nullable(),
  lines: z.array(dispatchLineSchema).max(inventoryCommandLimits.linesMax),
  /** The units named on the dispatch. */
  unitCount: count,
});

export const dispatchListQuerySchema = z.object({ status: z.enum(dispatchStatuses).optional() });

export const dispatchListRowSchema = z.object({
  dispatchId: id,
  number: z.string(),
  status: z.enum(dispatchStatuses),
  version: z.number().int().min(1),
  businessDate: date,
  customerName: z.string(),
  customerReference: z.string(),
  vehicleRef: z.string(),
  lineCount: count,
  unitCount: count,
  shippedAt: z.iso.datetime().nullable(),
});

/** Newest first, at most `listMax`. */
export const dispatchListSchema = z.object({
  rows: z.array(dispatchListRowSchema).max(dispatchLimits.listMax),
});

export const dispatchLookupQuerySchema = z.object({
  code: z.string().trim().min(1).max(inventoryCommandLimits.referenceLength),
});

/** Null when no dispatch of the caller's branch has this pass code, pass number or dispatch number. */
export const dispatchLookupSchema = z.object({ dispatch: dispatchSheetSchema.nullable() });

export const readyDispatchesQuerySchema = z.object({ stockKeyId: id });

/**
 * The ready dispatches with a line of one stock key, newest first, at most `listMax`: loose stock
 * can be on several. Empty when the stock is on none.
 */
export const readyDispatchesSchema = z.object({
  dispatches: z.array(z.object({ dispatchId: id, number: z.string() })).max(dispatchLimits.listMax),
});

export const dispatchErrors = {
  stockLineNotFound: {
    code: 'stock_line_not_found',
    message: 'This stock line has no stock in this branch.',
  },
  stockNotDispatchable: {
    code: 'stock_not_dispatchable',
    message: 'Only available stock in a storage or staging place can go on a dispatch.',
  },
  quantityNotInBaseUnit: {
    code: 'quantity_not_in_base_unit',
    message: "Enter the quantity in the item's base unit.",
  },
  stockInHandlingUnit: {
    code: 'stock_in_handling_unit',
    message: 'This stock is in a handling unit. Name the unit.',
  },
  unitNotFound: {
    code: 'unit_not_found',
    message: 'There is no handling unit with this id in this branch.',
  },
  unitNotDispatchable: {
    code: 'unit_not_dispatchable',
    message:
      'A unit goes on a dispatch only when it holds stock, all available, in one storage or staging place.',
  },
  unitInsideNamedUnit: {
    code: 'unit_inside_named_unit',
    message: 'This unit sits inside another unit on this dispatch. Name only the outer unit.',
  },
  quantityTooPrecise: {
    code: 'quantity_too_precise',
    message: 'This quantity has more decimals than its unit allows. Enter a rounder quantity.',
  },
  tooManyKeys: {
    code: 'dispatch_too_many_keys',
    message: `A dispatch holds at most ${inventoryCommandLimits.linesMax} stock keys, counting the keys inside its units. Make two dispatches.`,
  },
  stockOnOtherDispatches: {
    code: 'stock_on_other_dispatches',
    message: 'Dispatches not yet gated out already take this stock.',
  },
  dispatchNotFound: {
    code: 'dispatch_not_found',
    message: 'There is no dispatch with this id in this branch.',
  },
  dispatchAlreadyShipped: {
    code: 'dispatch_already_shipped',
    message: 'This dispatch has already gone through the gate.',
  },
  dispatchCancelled: {
    code: 'dispatch_cancelled',
    message: 'This dispatch was cancelled. Its gate pass is no longer valid.',
  },
  dispatchUnitChanged: {
    code: 'dispatch_unit_changed',
    message: 'A unit on this dispatch has changed since it was made. Tell the dispatch clerk.',
  },
  dispatchStockGone: {
    code: 'dispatch_stock_gone',
    message:
      'Stock on this dispatch is no longer where it was taken from. Tell the dispatch clerk.',
  },
  dispatchPlaceCounting: {
    code: 'dispatch_place_counting',
    message: 'A stock count has frozen the place this stock is in. Try again after the count.',
  },
} as const;

export type CreateDispatchInput = z.infer<typeof createDispatchSchema>;
export type DispatchResult = z.infer<typeof dispatchResultSchema>;
export type RecordDispatchGateOutInput = z.infer<typeof recordDispatchGateOutSchema>;
export type CancelDispatchInput = z.infer<typeof cancelDispatchSchema>;
export type CancelDispatchResult = z.infer<typeof cancelDispatchResultSchema>;
export type DispatchGateOutResult = z.infer<typeof dispatchGateOutResultSchema>;
export type DispatchSheet = z.infer<typeof dispatchSheetSchema>;
export type DispatchList = z.infer<typeof dispatchListSchema>;
export type DispatchListQuery = z.infer<typeof dispatchListQuerySchema>;
export type DispatchLookup = z.infer<typeof dispatchLookupSchema>;
export type ReadyDispatches = z.infer<typeof readyDispatchesSchema>;
