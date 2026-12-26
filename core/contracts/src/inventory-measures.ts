import { z } from 'zod';
import { count } from './purchasing-refs';
import { comparedSchema, measureMessages } from './report-period';

export const inventoryMeasurePaths = {
  stockMeasures: '/v1/inventory/stock-measures',
  countMeasures: '/v1/inventory/count-measures',
} as const;

/**
 * Stock of the active branch now. A package is a handling unit that holds stock itself, or a stock
 * line outside any unit, so a pallet of 20 packages counts as 20.
 */
export const stockMeasuresSchema = z
  .object({
    /** Stock keys with stock on hand, outside production and virtual places. */
    stockLines: count,
    /** Of those, on hold: blocked, damaged or held after a check. Stock waiting for its first inspection is not in it. */
    heldStockLines: count,
    packagesInInspection: count,
    packagesAwaitingPutAway: count,
  })
  .refine(({ heldStockLines, stockLines }) => heldStockLines <= stockLines, {
    message: measureMessages.partAboveWhole,
    path: ['heldStockLines'],
  });

export const recordAccuracySchema = z
  .object({
    /** Lines whose counted quantity equals the recorded one exactly. */
    matchedLines: count,
    /** All lines of the posted counts. */
    countedLines: count,
  })
  .refine(({ matchedLines, countedLines }) => matchedLines <= countedLines, {
    message: measureMessages.partAboveWhole,
    path: ['matchedLines'],
  });

/** Stock counts of the active branch, dated by the business date they were posted on. */
export const countMeasuresSchema = z.object({ accuracy: comparedSchema(recordAccuracySchema) });

export type StockMeasures = z.infer<typeof stockMeasuresSchema>;
export type CountMeasures = z.infer<typeof countMeasuresSchema>;
