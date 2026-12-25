import type { AppDatabase } from '@loomtiq/db';
import { findMovesOnto } from '../infra/taken-stock-queries';

/** Every stock key a move led from, by the key it led to: one query for each step back. */
async function sourcesByKey(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  const sources = new Map<string, Set<string>>();
  let step = [...new Set(stockKeyIds)];
  while (step.length > 0) {
    step.forEach((stockKeyId) => sources.set(stockKeyId, new Set()));
    const moves = await findMovesOnto(tx, step);
    moves.forEach((move) => sources.get(move.toStockKeyId)?.add(move.fromStockKeyId));
    const earlier = new Set(moves.map(({ fromStockKeyId }) => fromStockKeyId));
    // Stock that was moved away and back would lead round in a circle.
    step = [...earlier].filter((stockKeyId) => !sources.has(stockKeyId));
  }
  return sources;
}

/**
 * The stock keys that the stock of each key lay under before it was moved there, over all its moves.
 * A document that names a stock key does not follow the stock when somebody moves it, so a module
 * that looks for the document of some stock asks for its earlier keys too. A key can hold stock of
 * several moves, and then all their keys come back. The order of the moves is not looked at, so
 * they can include a key whose stock came to an earlier place only after this stock had left. Meant for stock of a lot: other stock shares its
 * keys with everything that ever passed through. Read inside the caller's transaction, without a
 * lock. Ids are in lower case, as stored.
 */
export async function readEarlierStockKeys(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  const sources = await sourcesByKey(tx, stockKeyIds);
  const earlierOf = (stockKeyId: string): ReadonlySet<string> => {
    const earlier = new Set(sources.get(stockKeyId));
    // A Set also visits what is added while it is walked, so this goes back to the first key.
    earlier.forEach((source) => sources.get(source)?.forEach((older) => earlier.add(older)));
    earlier.delete(stockKeyId);
    return earlier;
  };
  return new Map(stockKeyIds.map((stockKeyId) => [stockKeyId, earlierOf(stockKeyId)]));
}
