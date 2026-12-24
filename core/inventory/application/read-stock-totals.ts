import type { SignedQuantity } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { sumStockByItemAndLocation, type StockTotalsFilter } from '../infra/stock-totals-queries';
import type { InventoryReadPorts } from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

export interface StockTotal {
  readonly itemId: string;
  readonly itemCode: string;
  readonly locationId: string;
  readonly locationCode: string;
  /** In the item's base unit. Below zero when the balances are. */
  readonly quantity: SignedQuantity;
  /**
   * The latest change of a balance in the total. A reservation changes one too. It is the instant
   * the command started, so a change that waited for a lock can be saved some time after it.
   */
  readonly lastChangedAt: Date;
}

/**
 * The branch's own on-hand stock per item and physical location, for a comparison with another
 * system. Every status counts. A total of zero is left out, unless its balances changed after
 * `zeroTotalsChangedAfter`: stock that was just used up is then still told from stock that was
 * never there. The statement count is fixed.
 */
export async function readStockTotals(
  tx: AppDatabase,
  { ports, ...filter }: StockTotalsFilter & { readonly ports: InventoryReadPorts },
): Promise<StockTotal[]> {
  const totals = await sumStockByItemAndLocation(tx, filter);
  const unitCodes = await unitCodesOf(tx, ports, totals);
  return totals.map(({ baseUnitId, onHand, ...total }) => ({
    ...total,
    quantity: quantityIn(unitCodes, baseUnitId, onHand),
  }));
}
