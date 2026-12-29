import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { findExpectedReceiptForUpdate } from '../infra/expected-receipt-repository';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { notFound } from './errors';
import { recomputeExpectedReceiptProgress } from './line-progress';

/** The confirmed goods receipt is a part of its expected receipt: what is still expected there changes. */
export async function recordPart(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  stamp: WriteStamp,
): Promise<AuditedRow[]> {
  const { expectedReceiptId } = receipt;
  if (expectedReceiptId === null) {
    return [];
  }
  const expected = await findExpectedReceiptForUpdate(tx, expectedReceiptId);
  if (!expected) {
    throw notFound('Expected receipt', expectedReceiptId);
  }
  const { auditedRows } = await recomputeExpectedReceiptProgress(tx, {
    expectedReceiptId,
    version: expected.version,
    stamp,
  });
  return [...auditedRows];
}
