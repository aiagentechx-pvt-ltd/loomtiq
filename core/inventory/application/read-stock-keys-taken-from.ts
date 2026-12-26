import type { AppDatabase } from '@loomtiq/db';
import { findStockKeysTakenFrom } from '../infra/taken-stock-queries';

/**
 * Which of these stock keys a movement took stock from: a transfer, a change of status, scrap, a
 * count that found less. A reversal and the movement it undid do not count. Several postings can
 * fill one key, and once stock was taken from it nobody can tell whose is left. So a module that
 * undoes one of them asks this once its reversal has locked the stock, in the same transaction:
 * asked earlier, a movement posted at that moment is missed. Ids are in lower case, as stored.
 */
export async function readStockKeysTakenFrom(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlySet<string>> {
  return stockKeyIds.length === 0 ? new Set() : findStockKeysTakenFrom(tx, stockKeyIds);
}
