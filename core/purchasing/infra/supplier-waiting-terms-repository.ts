import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { supplierWaitingTerms } from './schema';

export interface SupplierWaitingTermsRecord {
  id: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
  freeMinutes: number;
  rateAmount: string;
  rateCurrency: string;
}

export interface WaitingTermsValues {
  freeMinutes: number;
  rateAmount: string;
  rateCurrency: string;
}

export async function findSupplierWaitingTerms(
  tx: AppDatabase,
  target: { branchId: string; supplierId: string },
): Promise<SupplierWaitingTermsRecord | null> {
  const rows = await tx
    .select()
    .from(supplierWaitingTerms)
    .where(
      and(
        eq(supplierWaitingTerms.branchId, target.branchId),
        eq(supplierWaitingTerms.supplierId, target.supplierId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    return null;
  }
  // The columns are NOT NULL; the money column helper types them as nullable.
  if (row.rateAmount === null || row.rateCurrency === null) {
    throw new Error(`Waiting terms ${row.id} have no rate.`);
  }
  return { ...row, rateAmount: row.rateAmount, rateCurrency: row.rateCurrency };
}

/** Stores the first terms of a supplier at a branch, at version 1. */
export async function insertSupplierWaitingTerms(
  tx: AppDatabase,
  input: {
    id: string;
    target: { branchId: string; supplierId: string };
    values: WaitingTermsValues;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(supplierWaitingTerms).values({
    ...stampInsert({ ...input.stamp, version: 1 }),
    id: input.id,
    ...input.target,
    ...input.values,
  });
}

/** Changes the terms in place, only if the stored version is still the one read. */
export async function updateSupplierWaitingTerms(
  tx: AppDatabase,
  input: {
    current: { id: string; version: number };
    values: WaitingTermsValues;
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const { current } = input;
  const updated = await tx
    .update(supplierWaitingTerms)
    .set({ ...input.values, ...stampUpdate({ ...input.stamp, version: current.version + 1 }) })
    .where(
      and(
        eq(supplierWaitingTerms.id, current.id),
        eq(supplierWaitingTerms.version, current.version),
      ),
    )
    .returning({ id: supplierWaitingTerms.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}
