import type { AppDatabase } from '@loomtiq/db';
import { queryStockKeyTracking } from '../infra/stock-queries';

/** The lot and the handling unit a stock key holds; null for the one it does not have. */
export interface StockKeyTracking {
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  /** The unit's type, which can limit the attributes the unit takes. */
  readonly handlingUnitTypeKey: string | null;
}

/**
 * The lot and handling unit of each stock key, read inside the caller's transaction. Takes any
 * number of keys. A key that does not exist, or is not visible to the caller, is absent.
 */
export async function readStockKeyTracking(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, StockKeyTracking>> {
  const rows = await queryStockKeyTracking(tx, stockKeyIds);
  return new Map(
    rows.map(({ stockKeyId, ...tracking }): [string, StockKeyTracking] => [stockKeyId, tracking]),
  );
}
