import type { AppDatabase } from '@loomtiq/db';
import { queryStockKeyPlaces } from '../infra/stock-queries';

export interface StockKeyPlace {
  readonly locationId: string;
  readonly code: string;
  readonly name: string;
  readonly locationType: string;
}

/**
 * The place where each stock key sits, read inside the caller's transaction in one
 * statement. A key that does not exist, or is not visible to the caller, is absent.
 */
export async function readStockKeyPlaces(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, StockKeyPlace>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const rows = await queryStockKeyPlaces(tx, stockKeyIds);
  return new Map(
    rows.map(({ stockKeyId, ...place }): [string, StockKeyPlace] => [stockKeyId, place]),
  );
}
