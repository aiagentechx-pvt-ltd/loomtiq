import { purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import { findExpectedReceiptForUpdate } from '../infra/expected-receipt-repository';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { findDeclaredLinesOf } from '../infra/line-progress-facts';
import { refuseWith } from './errors';
import { readStillExpected } from './line-progress';

const ZERO = '0';

/** The quantity still expected, by the id of the order line. */
export type StillExpectedByOrderLine = ReadonlyMap<string, string>;

/**
 * What is still expected of each order line that the expected receipt names. Refuses a delivery with
 * nothing still expected. The caller holds the expected receipt, so the answer cannot change.
 */
export async function expectedByOrderLine(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<StillExpectedByOrderLine> {
  const { lines } = await readStillExpected(tx, expectedReceiptId);
  if (lines.every((line) => compareDecimal(line.stillExpected, ZERO) === 0)) {
    refuseWith(purchasingCommandErrors.nothingStillExpected, 'expectedReceiptId');
  }
  const byReceiptLine = new Map(
    lines.map((line) => [line.expectedReceiptLineId, line.stillExpected]),
  );
  const declared = await findDeclaredLinesOf(tx, expectedReceiptId);
  return new Map(
    declared.map((line) => [line.purchaseOrderLineId, byReceiptLine.get(line.id) ?? ZERO]),
  );
}

/**
 * What is still expected of each order line, with the expected receipt held. Refuses a delivery that
 * was received in the meantime, as an old second draft of it could still be confirmed.
 */
export async function stillExpectedOf(
  tx: AppDatabase,
  { expectedReceiptId }: GoodsReceiptRecord,
): Promise<StillExpectedByOrderLine> {
  if (expectedReceiptId === null) {
    return new Map();
  }
  await findExpectedReceiptForUpdate(tx, expectedReceiptId);
  return expectedByOrderLine(tx, expectedReceiptId);
}
