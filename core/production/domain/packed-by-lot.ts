import { addDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import { totalWith } from './judge-dispensing';
import type { PostedMovement } from './leftover';
import { isSameItem, standingMovements, type ItemRef } from './standing-movements';

/** One bulk lot that pieces were filled from. */
export interface PackedLot<Output> {
  /** Null when the bulk is not tracked by lot. */
  readonly lotId: string | null;
  readonly consumed: Quantity;
  readonly pieces: readonly { readonly output: Output; readonly count: string }[];
}

type Pieces<Output> = PackedLot<Output>['pieces'];

/** The pieces of each output once, with their count. */
function piecesTogether<Output>(filled: Pieces<Output>): Pieces<Output> {
  const counts = new Map<Output, string>();
  for (const { output, count } of filled) {
    counts.set(output, addDecimal(counts.get(output) ?? '0', count));
  }
  return [...counts].map(([output, count]) => ({ output, count }));
}

/** What one movement packed. Null when it filled no pieces. */
function packedIn<Output extends ItemRef>(
  { movementId, lines }: PostedMovement,
  bulkItem: ItemRef,
  packedOutputs: readonly Output[],
): PackedLot<Output> | null {
  const filled = lines.flatMap((line): Pieces<Output> => {
    const output = packedOutputs.find((packed) => isSameItem(packed, line));
    const { value: count } = line.quantity;
    return line.effect === 'produced' && output !== undefined ? [{ output, count }] : [];
  });
  if (filled.length === 0) {
    return null;
  }
  const [bulk, ...otherBulk] = lines.filter(
    (line) => line.effect === 'consumed' && isSameItem(bulkItem, line),
  );
  if (bulk === undefined || otherBulk.length > 0) {
    throw new Error(`Movement ${movementId} filled pieces, but not from one bulk line.`);
  }
  return { lotId: bulk.lotId, consumed: bulk.quantity, pieces: piecesTogether(filled) };
}

/** What packing took of each bulk lot, and the pieces it filled, over the movements of an order. One that was reversed did not happen. */
export function packedByLot<Output extends ItemRef>(
  movements: readonly PostedMovement[],
  bulkItem: ItemRef,
  packedOutputs: readonly Output[],
): PackedLot<Output>[] {
  const lots = new Map<string | null, PackedLot<Output>>();
  for (const movement of standingMovements(movements)) {
    const packed = packedIn(movement, bulkItem, packedOutputs);
    if (packed === null) {
      continue;
    }
    const before = lots.get(packed.lotId);
    lots.set(
      packed.lotId,
      before === undefined
        ? packed
        : {
            lotId: packed.lotId,
            consumed: totalWith(before.consumed, packed.consumed),
            pieces: piecesTogether([...before.pieces, ...packed.pieces]),
          },
    );
  }
  return [...lots.values()];
}
