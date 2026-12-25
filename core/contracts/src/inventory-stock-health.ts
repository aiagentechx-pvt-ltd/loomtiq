import { z } from 'zod';
import { recordAccuracySchema } from './inventory-measures';
import { code } from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { count, date, namedRef, variantRef } from './purchasing-refs';

export const stockHealthPaths = {
  stockAge: '/v1/inventory/stock-age',
  idleStock: '/v1/inventory/idle-stock',
  zoneFill: '/v1/inventory/zone-fill',
  countAccuracy: '/v1/inventory/count-accuracy',
} as const;

export const stockHealthLimits = {
  daysMax: 3650,
  idleLinesMax: 10,
  accuracyMonths: 6,
} as const;

export const stockHealthMessages = {
  bandsDoNotAddUp: 'The packages of the age bands do not add up to the packages in stock.',
  oldIsNoBandEdge: 'Stock counts as old after the last day of an age band.',
  daysNotOffered: 'The days asked for are not one of the choices.',
  shareWithoutCapacity: 'A zone has a share exactly when it has a capacity.',
} as const;

/** A count of whole days that stock is old, or has not moved. */
export const stockHealthDaysSchema = z.number().int().min(1).max(stockHealthLimits.daysMax);

const stockAgeBandSchema = z.object({
  /** The pack's words for the band. */
  label: z.string().min(1),
  firstDay: count,
  /** Null for the open band at the end. */
  lastDay: count.nullable(),
  packages: count,
});

/**
 * Stock of the active branch now, by age. Packages and places are those of `stockMeasuresSchema`.
 * A package is as old as its oldest stock, counted from the business date that stock first came in:
 * a receipt, an opening balance, a production report or a stock adjustment.
 */
export const stockAgeSchema = z
  .object({
    packages: count,
    /** One exact total for each base unit in stock. */
    quantities: z.array(quantitySchema),
    /** Null when the pack sets no bands. */
    bands: z.array(stockAgeBandSchema).min(1).nullable(),
    /** The last day before stock counts as old, from the pack. Null when it sets none. */
    oldAfterDays: count.nullable(),
  })
  .superRefine(({ packages, bands, oldAfterDays }, ctx) => {
    const packagesInBands = bands?.reduce((total, band) => total + band.packages, 0);
    if (packagesInBands !== undefined && packagesInBands !== packages) {
      ctx.addIssue({
        code: 'custom',
        message: stockHealthMessages.bandsDoNotAddUp,
        path: ['bands'],
      });
    }
    if (oldAfterDays !== null && !bands?.some(({ lastDay }) => lastDay === oldAfterDays)) {
      ctx.addIssue({
        code: 'custom',
        message: stockHealthMessages.oldIsNoBandEdge,
        path: ['oldAfterDays'],
      });
    }
  });

/** Without `days` the server takes the first choice of the pack. */
export const idleStockQuerySchema = z.object({
  days: z.coerce.number().pipe(stockHealthDaysSchema).optional(),
});

const idleStockLineSchema = z.object({
  item: namedRef,
  variant: variantRef.nullable(),
  lotCode: z.string().nullable(),
  packages: count,
  quantity: quantitySchema,
  firstReceivedOn: date,
  lastMovedOn: date,
  idleDays: count,
});

/**
 * Packages that have not moved for `days` or longer. A package with several items or lots is in a
 * line of each, so the lines may name more packages than there are.
 */
export const idleStockSchema = z
  .object({
    /** The days that were used. Null when none were asked for and the pack offers none: all stock then counts as idle. */
    days: stockHealthDaysSchema.nullable(),
    /** The days the pack offers to choose from. */
    dayChoices: z.array(stockHealthDaysSchema),
    /** All idle packages, and the items they hold, not only those in `lines`. */
    packages: count,
    items: count,
    /** The first lines, longest idle first, by item, variant and lot. */
    lines: z.array(idleStockLineSchema).max(stockHealthLimits.idleLinesMax),
  })
  .refine(
    ({ days, dayChoices }) =>
      dayChoices.length === 0 || dayChoices.some((choice) => choice === days),
    {
      message: stockHealthMessages.daysNotOffered,
      path: ['days'],
    },
  );

const zoneFillRowSchema = z
  .object({
    /** The zone of the pack with its words. Null for the places that no zone applies to. */
    zone: z.object({ key: code, label: z.string().min(1) }).nullable(),
    /** Outermost handling units in the places that have a capacity. */
    units: count,
    /** What those places take together. Null when none of them has a capacity. */
    capacityUnits: z.number().int().min(1).nullable(),
    /** `units` of `capacityUnits` in percent. Above 100 when places are overfull. */
    sharePercent: quantitySchema.shape.value.nullable(),
    placesWithoutCapacity: count,
  })
  .refine(
    ({ capacityUnits, sharePercent }) => (capacityUnits === null) === (sharePercent === null),
    {
      message: stockHealthMessages.shareWithoutCapacity,
      path: ['sharePercent'],
    },
  );

export const zoneFillSchema = z.object({ zones: z.array(zoneFillRowSchema) });

/** The stock counts of the active branch by the month they were posted in, oldest first. */
export const countAccuracySchema = z.object({
  months: z
    .array(
      z.object({
        /** The first day of the month. */
        monthStartsOn: date,
        /** Null when no line was counted. */
        accuracy: recordAccuracySchema.nullable(),
      }),
    )
    .length(stockHealthLimits.accuracyMonths),
});

export type StockAge = z.infer<typeof stockAgeSchema>;
export type IdleStockQuery = z.infer<typeof idleStockQuerySchema>;
export type IdleStock = z.infer<typeof idleStockSchema>;
export type IdleStockLine = z.infer<typeof idleStockLineSchema>;
export type ZoneFill = z.infer<typeof zoneFillSchema>;
export type CountAccuracy = z.infer<typeof countAccuracySchema>;
