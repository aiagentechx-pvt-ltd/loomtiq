import type { AppDatabase } from '@loomtiq/db';
import { queryHeldStockOfLot, type LotAtBranch } from '../infra/held-stock-queries';

/** What is held at one stock key of a lot. */
export interface HeldStockOfLot {
  readonly stockKeyId: string;
  /** Null for loose stock. */
  readonly handlingUnitCode: string | null;
  /** All that lies there, an exact decimal in the base unit of the item. */
  readonly onHand: string;
  readonly baseUnitId: string;
}

/**
 * Every stock key of the lot at the branch that is on hold and has stock, whatever the reason of the
 * hold. For a module that asks for the inspection of a whole lot. Read inside the caller's
 * transaction, so it sees what that transaction posted; it takes no lock.
 */
export async function readHeldStockOfLot(
  tx: AppDatabase,
  lot: LotAtBranch,
): Promise<readonly HeldStockOfLot[]> {
  return queryHeldStockOfLot(tx, lot);
}
