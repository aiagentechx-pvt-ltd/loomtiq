import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import { readBalances } from '../infra/balance-repository';
import { baseQuantityOf } from './line-support';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { quantityIn } from './read-quantities';

const ZERO_QUANTITY = '0';

/** A stock key stock was just moved off, and what may still wait on it. */
export interface MovedStockKey {
  readonly stockKeyId: string;
  /** What this transaction already took off the key. */
  readonly moved: readonly Quantity[];
  /** What others still wait for on the key. */
  readonly waiting: readonly Quantity[];
}

/** A key that held more than its requests cover, both in the item's base unit. */
export interface UncoveredStockKey {
  readonly stockKeyId: string;
  /** On hand before this transaction's movement. */
  readonly held: Quantity;
  /** Moved, plus what the other open requests still wait for. */
  readonly covered: Quantity;
}

function baseTotalOf(
  lookups: PostingLookups,
  key: { branchId: string; stockKeyId: string; field: string },
  quantities: readonly Quantity[],
): string {
  const { item } = lookups.fromStockKey(key);
  return quantities.reduce((total, quantity) => {
    const { baseQuantity } = baseQuantityOf(lookups.unitCodes, {
      quantity,
      item,
      field: key.field,
    });
    return addDecimal(total, baseQuantity.value);
  }, ZERO_QUANTITY);
}

/**
 * The keys that still hold more than others wait for. Call it after the movement, in the same
 * transaction: the movement holds the balance rows, so no count or receipt can slip in between.
 */
export async function readUncoveredStock(
  tx: AppDatabase,
  { branchId, ports }: { branchId: string; ports: InventoryPorts },
  movedKeys: readonly MovedStockKey[],
): Promise<UncoveredStockKey[]> {
  const stockKeyIds = movedKeys.map(({ stockKeyId }) => stockKeyId);
  const balances = new Map(
    (await readBalances(tx, stockKeyIds)).map((balance) => [balance.stockKeyId, balance]),
  );
  const lookups = await loadPostingLookups(tx, ports, {
    stockKeyIds,
    itemIds: [],
    locationIds: [],
  });
  return movedKeys.flatMap(({ stockKeyId, moved, waiting }, index) => {
    const balance = balances.get(stockKeyId);
    if (balance === undefined) {
      return [];
    }
    const key = { branchId, stockKeyId, field: `movedKeys.${index}` };
    const waitingBase = baseTotalOf(lookups, key, waiting);
    if (compareDecimal(balance.onHand, waitingBase) <= 0) {
      return [];
    }
    const movedBase = baseTotalOf(lookups, key, moved);
    const withMovedAddedBack = (value: string) =>
      quantityIn(lookups.unitCodes, balance.baseUnitId, addDecimal(value, movedBase));
    return [
      {
        stockKeyId,
        held: withMovedAddedBack(balance.onHand),
        covered: withMovedAddedBack(waitingBase),
      },
    ];
  });
}
