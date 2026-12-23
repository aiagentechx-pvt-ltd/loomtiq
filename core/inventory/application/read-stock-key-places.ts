import type { AppDatabase } from '@loomtiq/db';
import { queryStockKeyPlaces } from '../infra/stock-queries';

export interface StockKeyPlace {
  readonly locationId: string;
  readonly code: string;
  readonly name: string;
  readonly locationType: string;
}

/**
 * The place where each stock key sits, read inside the caller's transaction. Up to 10,000 keys
 * are one statement. A key that does not exist, or is not visible to the caller, is absent.
 */
export async function readStockKeyPlaces(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, StockKeyPlace>> {
  const rows = await queryStockKeyPlaces(tx, stockKeyIds);
  return new Map(
    rows.map(({ stockKeyId, ...place }): [string, StockKeyPlace] => [stockKeyId, place]),
  );
}
