import { z } from 'zod';
import {
  code,
  commandEnvelope,
  commandId,
  inventoryCommandLimits,
  linesOf,
} from './inventory-commands';
import {
  pageSize,
  pageToken,
  quantitySchema,
  signedQuantitySchema,
  stockStatuses,
} from './inventory-read';

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const stockCountPaths = {
  counts: '/v1/inventory/stock-counts',
  record: '/v1/inventory/stock-counts/record',
  finish: '/v1/inventory/stock-counts/finish',
  post: '/v1/inventory/stock-counts/post',
  cancel: '/v1/inventory/stock-counts/cancel',
  sheet: '/v1/inventory/stock-counts/{stockCountId}/sheet',
  review: '/v1/inventory/stock-counts/{stockCountId}/review',
} as const;

/**
 * counting: counters enter what they find. review: counting is finished; the variances are checked.
 * posted: the variances are posted as adjustments of at most 500 lines each. cancelled: closed without posting.
 * A count freezes its places while it is counting or in review. The `freezing` flag on its places says so (T01).
 */
export const stockCountStates = ['counting', 'review', 'posted', 'cancelled'] as const;

/** The reason code on every adjustment a stock count posts. */
export const stockCountAdjustmentReason = 'count_variance';

export const stockCountLimits = {
  placesMax: 50,
  itemsMax: 200,
  /**
   * The most lines one count can ever hold. A contract cannot know the pack's `stockCount.maxLines`,
   * so this is the ceiling held in code: a pack may lower the limit, never raise it. The open command
   * checks the pack's limit (T03). It is not the 500-line command limit.
   */
  linesCeiling: 5000,
  /** Posting splits the variances into adjustments of at most this many lines (ADR-0029 D9). */
  adjustmentLinesMax: inventoryCommandLimits.linesMax,
} as const;

export const stockCountMessages = {
  duplicatePlace: 'A place is listed twice.',
  duplicateItem: 'An item is listed twice.',
  duplicateLine: 'A count line is listed twice.',
  version: 'The version is a whole number from 1.',
  blindHidesExpected: 'A blind count sheet never shows the expected quantity.',
} as const;

export const stockCountErrors = {
  stockFrozen: {
    code: 'stock_frozen_by_count',
    message: 'A stock count freezes this stock. Post or cancel the count first.',
  },
  stateNotAllowed: {
    code: 'count_state_not_allowed',
    message: 'The stock count is not in a state that allows this.',
  },
  scopeOverlap: {
    code: 'count_scope_overlap',
    message: 'Another open stock count already covers one of these places.',
  },
  placeNotCountable: {
    code: 'count_place_not_countable',
    message: 'Only active storage, staging and quality places of this branch can be counted.',
  },
  scopeEmpty: {
    code: 'count_scope_empty',
    message: 'No stock sits in these places for these items.',
  },
  scopeTooLarge: {
    code: 'count_scope_too_large',
    message:
      'This stock count has more lines than the limit. Count fewer places or items, or one zone at a time.',
  },
  scopeChanged: {
    code: 'count_scope_changed',
    message:
      'Stock appeared on the counted places after the count opened. Cancel it and open a new count.',
  },
  linesUncounted: {
    code: 'count_lines_uncounted',
    message: 'Enter a counted quantity on every line before finishing.',
  },
  lineNotOnCount: {
    code: 'count_line_not_on_count',
    message: 'This line is not on this stock count.',
  },
  posterCounted: {
    code: 'count_poster_is_counter',
    message: 'Someone who counted on this stock count cannot post it.',
  },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, stockCountMessages.version);
const instant = z.iso.datetime();
const businessDate = z.iso.date();
const lineCount = z.number().int().min(0);
const unit = quantitySchema.shape.unit;
const person = z.object({ id, name: z.string() });
const placeRef = z.object({ id, code: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });
const isUnique = (values: readonly string[]) => new Set(values).size === values.length;

export const openStockCountCommandSchema = z
  .object({
    ...commandEnvelope,
    /** Each place is counted with every active countable place under it. */
    locationIds: z.array(id).min(1).max(stockCountLimits.placesMax),
    /** Empty: every item on those places. */
    itemIds: z.array(id).max(stockCountLimits.itemsMax).default([]),
    /** Counters never see the expected quantity. */
    blind: z.boolean().default(false),
  })
  .refine((command) => isUnique(command.locationIds), {
    message: stockCountMessages.duplicatePlace,
    path: ['locationIds'],
  })
  .refine((command) => isUnique(command.itemIds), {
    message: stockCountMessages.duplicateItem,
    path: ['itemIds'],
  });

export const openStockCountResultSchema = z.object({
  commandId,
  stockCountId: id,
  number: z.string(),
  lineCount,
});

const countedLineInput = z.object({
  countLineId: id,
  /** What the counter found; zero is a count. Any unit with a fixed relation to the item's base unit. */
  counted: quantitySchema,
});

export const recordCountedQuantitiesCommandSchema = z
  .object({
    ...commandEnvelope,
    stockCountId: id,
    lines: linesOf(countedLineInput),
  })
  .refine((command) => isUnique(command.lines.map((line) => line.countLineId)), {
    message: stockCountMessages.duplicateLine,
    path: ['lines'],
  });

export const recordCountedQuantitiesResultSchema = z.object({
  commandId,
  stockCountId: id,
  lineCount,
  version,
});

/** Finish, post and cancel name the version the user read. */
const versionedCountCommand = {
  ...commandEnvelope,
  stockCountId: id,
  expectedVersion: version,
};

export const finishCountingCommandSchema = z.object(versionedCountCommand);
export const postStockCountCommandSchema = z.object(versionedCountCommand);
export const cancelStockCountCommandSchema = z.object({
  ...versionedCountCommand,
  reasonCode: code,
});

export const stockCountChangeResultSchema = z.object({
  commandId,
  stockCountId: id,
  state: z.enum(stockCountStates),
  version,
});

export const postStockCountResultSchema = stockCountChangeResultSchema.extend({
  /** The adjustment movements, in batch order; empty when every line matched. */
  movementIds: z.array(id),
});

export const stockCountListQuerySchema = z.object({
  state: z.enum(stockCountStates).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

const stockCountRowFields = {
  stockCountId: id,
  number: z.string(),
  state: z.enum(stockCountStates),
  blind: z.boolean(),
  /** The places named when opening; places under them are counted too. */
  places: z.array(placeRef),
  /** Zero: every item on those places. */
  itemCount: lineCount,
  lineCount,
  countedLineCount: lineCount,
  openedOn: businessDate,
  /** The instant the scope froze. */
  frozenAt: instant,
  openedBy: person,
};

export const stockCountRowSchema = z.object({
  ...stockCountRowFields,
  /** When counting was finished. Null until then. Absent from an older server. */
  finishedAt: instant.nullable().optional(),
  /** Lines counted differently from the record. Null when `finishedAt` is, so that a blind count gives nothing away. Absent from an older server. */
  varianceLineCount: lineCount.nullable().optional(),
});

export const stockCountPageSchema = z.object({
  rows: z.array(stockCountRowSchema),
  nextPageToken: z.string().nullable(),
});

const stockCountDetailFields = {
  ...stockCountRowFields,
  version,
  note: z.string().nullable(),
  cancelReasonCode: z.string().nullable(),
  postedOn: businessDate.nullable(),
  postedMovementIds: z.array(id),
};

const countLineFields = {
  countLineId: id,
  lineNo: z.number().int().min(1),
  place: placeRef,
  item: namedRef,
  variant: variantRef.nullable(),
  status: z.enum(stockStatuses),
  statusReason: z.string().nullable(),
  /** The item's base unit, so a blind sheet still knows what to count in. */
  baseUnit: unit,
  countedBy: person.nullable(),
  countedAt: instant.nullable(),
};

/** What counters see. */
export const stockCountSheetSchema = z
  .object({
    ...stockCountDetailFields,
    lines: z
      .array(
        z.object({
          ...countLineFields,
          /** On-hand at the freeze, in the base unit. Always null on a blind count. */
          expected: quantitySchema.nullable(),
          /** As entered. */
          counted: quantitySchema.nullable(),
        }),
      )
      .max(stockCountLimits.linesCeiling),
  })
  .refine((sheet) => !sheet.blind || sheet.lines.every((line) => line.expected === null), {
    message: stockCountMessages.blindHidesExpected,
    path: ['lines'],
  });

/** What the reviewer sees; every quantity is in the item's base unit. */
export const stockCountReviewSchema = z.object({
  ...stockCountDetailFields,
  lines: z
    .array(
      z.object({
        ...countLineFields,
        expected: quantitySchema,
        counted: quantitySchema.nullable(),
        /** Counted less expected; null until counted. */
        variance: signedQuantitySchema.nullable(),
        /** Held for material requests now. A shortage cannot take held stock. */
        reserved: quantitySchema,
      }),
    )
    .max(stockCountLimits.linesCeiling),
  varianceLineCount: lineCount,
});

export type OpenStockCountCommand = z.infer<typeof openStockCountCommandSchema>;
export type OpenStockCountResult = z.infer<typeof openStockCountResultSchema>;
export type RecordCountedQuantitiesCommand = z.infer<typeof recordCountedQuantitiesCommandSchema>;
export type RecordCountedQuantitiesResult = z.infer<typeof recordCountedQuantitiesResultSchema>;
export type FinishCountingCommand = z.infer<typeof finishCountingCommandSchema>;
export type PostStockCountCommand = z.infer<typeof postStockCountCommandSchema>;
export type CancelStockCountCommand = z.infer<typeof cancelStockCountCommandSchema>;
export type StockCountChangeResult = z.infer<typeof stockCountChangeResultSchema>;
export type PostStockCountResult = z.infer<typeof postStockCountResultSchema>;
export type StockCountListQuery = z.infer<typeof stockCountListQuerySchema>;
export type StockCountRow = z.infer<typeof stockCountRowSchema>;
export type StockCountPage = z.infer<typeof stockCountPageSchema>;
export type StockCountSheet = z.infer<typeof stockCountSheetSchema>;
export type StockCountReview = z.infer<typeof stockCountReviewSchema>;
