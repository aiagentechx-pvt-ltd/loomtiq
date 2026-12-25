import type { LifeSpan } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findLots } from '../infra/lot-repository';
import { findStockKeys } from '../infra/stock-key-repository';
import { findLifeRulesForItems } from '../infra/tracking-policy-repository';

/** Until when a stock key's lot may be used, and the least life its item needs at dispatch. */
export interface StockLife {
  /** Null when the stock has no lot. */
  readonly lotCode: string | null;
  readonly expiryDate: string | null;
  /** The item's own minimum; null leaves the tenant's to decide. */
  readonly dispatchMinimumLife: LifeSpan | null;
}

/** The life of each stock key, by id, in three statements. A key the caller cannot see is absent. */
export async function describeStockLife(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, StockLife>> {
  const keys = [...(await findStockKeys(tx, stockKeyIds)).values()];
  const lotIds = new Set(keys.flatMap((key) => key.lotId ?? []));
  const lots = await findLots(tx, [...lotIds]);
  const lifeRules = await findLifeRulesForItems(
    tx,
    keys.map((key) => key.itemId),
  );
  return new Map(
    keys.map((key) => {
      const lot = key.lotId === null ? undefined : lots.get(key.lotId);
      return [
        key.id,
        {
          lotCode: lot?.code ?? null,
          expiryDate: lot?.expiryDate ?? null,
          dispatchMinimumLife: lifeRules.get(key.itemId)?.dispatchMinimumLife ?? null,
        },
      ];
    }),
  );
}
