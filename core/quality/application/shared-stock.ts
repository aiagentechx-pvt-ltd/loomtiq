import { qualityStockKeyErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  findUnpassedRequestNumberOnKeys,
  type RequestToDecide,
} from '../infra/disposition-repository';
import { receiptOf } from '../infra/receipt-result-repository';
import { DecisionRefusal } from './decision-refusal';

/**
 * Refuses to release a stock key that another open request holds and has not passed: the release
 * would free stock that request still judges or has failed. Receipts of one item into one place
 * share a stock key, so two requests that both have a source document never refuse each other.
 *
 * Call it once the stock has moved and the request is marked decided. The request then does not
 * find itself, and a move or a receipt onto the key at the same moment has committed, because it
 * changes the same stock. The refusal undoes the movement with the rest of the command.
 */
export async function refuseReleaseOfSharedStock(
  tx: AppDatabase,
  request: RequestToDecide,
  releasedKeyIds: readonly string[],
): Promise<void> {
  const otherNumber = await findUnpassedRequestNumberOnKeys(tx, {
    branchId: request.branchId,
    stockKeyIds: releasedKeyIds,
    sources: receiptOf(request) === null ? 'any' : 'without_document',
  });
  if (otherNumber !== null) {
    throw new DecisionRefusal(qualityStockKeyErrors.underInspection, 'action', [otherNumber]);
  }
}
