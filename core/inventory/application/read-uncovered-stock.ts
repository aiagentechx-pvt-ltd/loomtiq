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

/** A key whose stock differs from what its requests cover, both in the item's base unit. */
export interface MismatchedStockKey {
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

interface ComparedStockKey extends MismatchedStockKey {
  /** A sign, never an amount: above zero when the key holds more than others wait for, below zero when less. */
  readonly heldVersusWaiting: number;
}

interface ReadContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

async function compareLeftStock(
  tx: AppDatabase,
  { branchId, ports }: ReadContext,
  movedKeys: readonly MovedStockKey[],
): Promise<ComparedStockKey[]> {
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
    const movedBase = baseTotalOf(lookups, key, moved);
    const withMovedAddedBack = (value: string) =>
      quantityIn(lookups.unitCodes, balance.baseUnitId, addDecimal(value, movedBase));
    return [
      {
        stockKeyId,
        held: withMovedAddedBack(balance.onHand),
        covered: withMovedAddedBack(waitingBase),
        heldVersusWaiting: compareDecimal(balance.onHand, waitingBase),
      },
    ];
  });
}

/**
 * The keys that still hold more than others wait for. Call it after the movement, in the same
 * transaction: the movement holds the balance rows, so no count or receipt can slip in between.
 */
export async function readUncoveredStock(
  tx: AppDatabase,
  context: ReadContext,
  movedKeys: readonly MovedStockKey[],
): Promise<MismatchedStockKey[]> {
  const compared = await compareLeftStock(tx, context, movedKeys);
  return compared
    .filter(({ heldVersusWaiting }) => heldVersusWaiting > 0)
    .map(({ stockKeyId, held, covered }) => ({ stockKeyId, held, covered }));
}

/** The keys left with less than others wait for. Call it after the movement too, in the same transaction. */
export async function readShortStock(
  tx: AppDatabase,
  context: ReadContext,
  movedKeys: readonly MovedStockKey[],
): Promise<MismatchedStockKey[]> {
  const compared = await compareLeftStock(tx, context, movedKeys);
  return compared
    .filter(({ heldVersusWaiting }) => heldVersusWaiting < 0)
    .map(({ stockKeyId, held, covered }) => ({ stockKeyId, held, covered }));
}
