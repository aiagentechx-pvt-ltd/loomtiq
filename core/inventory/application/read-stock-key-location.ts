import type { AppDatabase } from '@loomtiq/db';
import { queryStockKeyLocationType } from '../infra/stock-queries';

/**
 * The location type of a stock key, read inside the caller's transaction so stock posted
 * earlier in it is seen (quality's request port). Null when the key does not exist.
 */
export function readStockKeyLocationType(
  tx: AppDatabase,
  stockKeyId: string,
): Promise<string | null> {
  return queryStockKeyLocationType(tx, stockKeyId);
}
