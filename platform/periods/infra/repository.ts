import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { fiscalPeriod, fiscalYear } from './schema';

type NewFiscalYear = typeof fiscalYear.$inferInsert;
type NewFiscalPeriod = typeof fiscalPeriod.$inferInsert;

export async function insertFiscalYear(
  tx: AppDatabase,
  row: NewFiscalYear,
): Promise<{ id: string } | undefined> {
  const [year] = await tx.insert(fiscalYear).values(row).returning({ id: fiscalYear.id });
  return year;
}

export async function insertFiscalPeriods(
  tx: AppDatabase,
  rows: NewFiscalPeriod[],
): Promise<{ id: string; periodNo: number }[]> {
  return tx
    .insert(fiscalPeriod)
    .values(rows)
    .returning({ id: fiscalPeriod.id, periodNo: fiscalPeriod.periodNo });
}

export async function setPeriodStatus(
  tx: AppDatabase,
  input: { periodId: string; status: string; actorId: string },
): Promise<void> {
  await tx
    .update(fiscalPeriod)
    .set({ status: input.status, updatedBy: input.actorId, updatedAt: new Date() })
    .where(eq(fiscalPeriod.id, input.periodId));
}
