import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { findExpectedReceiptForUpdate } from '../infra/expected-receipt-repository';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import type { AcceptedLine } from './accepted-lines';
import { recordClaimsOfReceipt } from './claim-record';
import { notFound } from './errors';
import { recomputeExpectedReceiptProgress } from './line-progress';
import type { DatedCommandOptions } from './options';
import { recordWaitingCharge } from './waiting-charge-record';

/** The confirmed goods receipt is a part of its expected receipt: what is still expected there changes. */
async function recordPart(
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

/** What a goods receipt leaves behind once it is confirmed: its waiting charge, its part of the delivery, its claims. */
export async function recordConfirmed(
  options: DatedCommandOptions,
  tx: AppDatabase,
  confirmed: { receipt: GoodsReceiptRecord; lines: readonly AcceptedLine[]; stamp: WriteStamp },
): Promise<AuditedRow[]> {
  const { receipt, stamp } = confirmed;
  const chargeAudit = await recordWaitingCharge(options, tx, { receipt, stamp });
  const progressAudit = await recordPart(tx, receipt, stamp);
  const claimAudit = await recordClaimsOfReceipt(tx, {
    ...confirmed,
    claimedOn: options.businessDate,
  });
  return [...chargeAudit, ...progressAudit, ...claimAudit];
}
