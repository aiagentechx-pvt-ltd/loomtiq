import type { AppDatabase } from '@loomtiq/db';
import { findLotsByItemAndCode } from '../infra/lot-repository';
import { queryStockAwaitingInspection } from '../infra/stock-awaiting-inspection-queries';

interface WantedLot {
  readonly itemId: string;
  readonly variantId: string | null;
  readonly lotCode: string;
}

/** What waits for an inspection at one stock key of a lot. */
export interface StockAwaitingInspection extends WantedLot {
  readonly stockKeyId: string;
  /** Null for loose stock. */
  readonly handlingUnitCode: string | null;
  /** All that lies there, an exact decimal in the base unit of the item. */
  readonly onHand: string;
  readonly baseUnitId: string;
}

/**
 * Every stock key of these lots at the branch that has stock and is held because it awaits an
 * inspection. Stock held for another reason, such as a claim, is left out: the release after the
 * inspection would free it. For a module that asks for the inspection of whole lots. Two queries,
 * whatever the number of lots, inside the caller's transaction, so it sees what that transaction
 * posted; it takes no lock.
 */
export async function readStockAwaitingInspection(
  tx: AppDatabase,
  { branchId, lots }: { readonly branchId: string; readonly lots: readonly WantedLot[] },
): Promise<readonly StockAwaitingInspection[]> {
  const storedLots = await findLotsByItemAndCode(
    tx,
    lots.map(({ itemId, lotCode }) => ({ itemId, code: lotCode })),
  );
  const variantsOfLots = storedLots.flatMap(({ id: lotId, itemId, code }) =>
    lots
      .filter((wanted) => wanted.itemId === itemId && wanted.lotCode === code)
      .map(({ variantId }) => ({ lotId, itemId, variantId })),
  );
  return queryStockAwaitingInspection(tx, { branchId, lots: variantsOfLots });
}
