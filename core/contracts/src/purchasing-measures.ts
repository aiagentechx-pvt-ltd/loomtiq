import { z } from 'zod';
import { count, date } from './purchasing-refs';
import { comparedSchema, measureMessages } from './report-period';

export const purchasingMeasurePaths = {
  receiving: '/v1/purchasing/receiving-measures',
  arrivalPackages: '/v1/purchasing/arrival-packages',
} as const;

/** How many weeks the dock-to-stock trend covers, the running week included. */
export const receivingTrendWeeks = 12;

/** Whole minutes from the vehicle's gate-in until all stock of the receipt is available. Null when `receiptCount` is 0. */
const medianMinutes = count.nullable();

const dockToStockSchema = z.object({
  medianMinutes,
  /** The receipts the median covers. 0 when the host cannot tell when stock was released. */
  receiptCount: count,
  /** Receipts confirmed in the period with a lot still to be decided. They are not in the median. */
  waitingCount: count,
});

const confirmedSameDaySchema = z
  .object({
    /** Receipts confirmed on their own business date. */
    sameDay: count,
    /** All receipts confirmed in the period. */
    confirmed: count,
  })
  .refine(({ sameDay, confirmed }) => sameDay <= confirmed, {
    message: measureMessages.partAboveWhole,
    path: ['sameDay'],
  });

/** Receipts of the active branch, dated by the business date they were confirmed on. */
export const receivingMeasuresSchema = z.object({
  dockToStock: comparedSchema(dockToStockSchema),
  confirmedSameDay: comparedSchema(confirmedSameDaySchema),
  /** The trend, oldest week first, whatever period is asked for. A week the median covers no receipt of is in it with null. */
  weeks: z
    .array(
      z.object({
        /** A Monday. */
        weekStartsOn: date,
        medianMinutes,
        /** The receipts of the week the median covers. */
        receiptCount: count,
      }),
    )
    .length(receivingTrendWeeks),
});

/** Declared packages of the active branch now. The packages of one receipt are in one figure only. */
export const arrivalPackagesSchema = z.object({
  /** Not arrived, due from today through six days after. Overdue receipts are not in it. */
  expectedNextSevenDays: count,
  /** The vehicle is gated in, or unloading has started. */
  atGateOrUnloading: count,
  /** Unloaded, and the goods receipt is not confirmed yet. */
  receiptOpen: count,
});

export type ReceivingMeasures = z.infer<typeof receivingMeasuresSchema>;
export type ArrivalPackages = z.infer<typeof arrivalPackagesSchema>;
