import { sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { numberSeries } from './schema';

type NewSeries = Omit<typeof numberSeries.$inferInsert, keyof SeriesSettings>;

export interface SeriesSettings {
  readonly prefix: string;
  readonly template: string;
  readonly maxLength: number | null;
  readonly updatedBy: string;
  readonly updatedAt: Date;
}

/** Inserts a series, or replaces its settings without moving the counter. */
export async function upsertSeries(
  tx: AppDatabase,
  row: NewSeries,
  settings: SeriesSettings,
): Promise<void> {
  await tx
    .insert(numberSeries)
    .values({ ...row, ...settings })
    .onConflictDoUpdate({
      target: [
        numberSeries.tenantId,
        numberSeries.companyId,
        numberSeries.branchId,
        numberSeries.documentType,
        numberSeries.fiscalYearLabel,
      ],
      set: settings,
    });
}

export interface BumpedCounter {
  readonly next: number;
  readonly prefix: string;
  readonly template: string;
  readonly maxLength: number | null;
}

/** Moves the counter by `count` and returns the new next value with the series settings. */
export async function bumpCounter(
  tx: AppDatabase,
  filter: SQL | undefined,
  count: number,
): Promise<BumpedCounter | undefined> {
  const [row] = await tx
    .update(numberSeries)
    .set({ nextValue: sql`${numberSeries.nextValue} + ${count}`, updatedAt: new Date() })
    .where(filter)
    .returning({
      next: numberSeries.nextValue,
      prefix: numberSeries.prefix,
      template: numberSeries.template,
      maxLength: numberSeries.maxLength,
    });
  return row;
}

/** Moves the counter to at least `floor`, never backwards. Returns the next value. */
export async function raiseCounterTo(
  tx: AppDatabase,
  filter: SQL | undefined,
  floor: number,
): Promise<number | undefined> {
  const [row] = await tx
    .update(numberSeries)
    .set({
      nextValue: sql`greatest(${numberSeries.nextValue}, ${floor})`,
      updatedAt: new Date(),
    })
    .where(filter)
    .returning({ next: numberSeries.nextValue });
  return row?.next;
}
