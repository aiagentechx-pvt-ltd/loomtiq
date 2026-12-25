import { addDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import { totalWith } from './judge-dispensing';
import type { PostedMovement } from './leftover';

interface ItemRef {
  readonly itemId: string;
  readonly variantId: string | null;
}

/** One bulk lot that pieces were filled from. */
export interface PackedLot<Output> {
  /** Null when the bulk is not tracked by lot. */
  readonly lotId: string | null;
  readonly consumed: Quantity;
  readonly pieces: readonly { readonly output: Output; readonly count: string }[];
}

const isOf = (one: ItemRef, other: ItemRef) =>
  one.itemId === other.itemId && one.variantId === other.variantId;

function addedTo<Output>(
  lot: PackedLot<Output> | undefined,
  added: PackedLot<Output>,
): PackedLot<Output> {
  if (lot === undefined) {
    return added;
  }
  const pieces = [...lot.pieces];
  for (const { output, count } of added.pieces) {
    const index = pieces.findIndex((known) => known.output === output);
    const known = pieces[index];
    if (known === undefined) {
      pieces.push({ output, count });
    } else {
      pieces[index] = { output, count: addDecimal(known.count, count) };
    }
  }
  return { ...lot, consumed: totalWith(lot.consumed, added.consumed), pieces };
}

/** What one movement packed. Null when it filled no pieces. */
function packedIn<Output extends ItemRef>(
  { movementId, lines }: PostedMovement,
  bulkItem: ItemRef,
  packedOutputs: readonly Output[],
): PackedLot<Output> | null {
  const filled = lines.flatMap((line): PackedLot<Output>['pieces'] => {
    const output = packedOutputs.find((packed) => isOf(packed, line));
    const { value: count } = line.quantity;
    return line.effect === 'produced' && output !== undefined ? [{ output, count }] : [];
  });
  if (filled.length === 0) {
    return null;
  }
  const [bulk, ...otherBulk] = lines.filter(
    (line) => line.effect === 'consumed' && isOf(bulkItem, line),
  );
  if (bulk === undefined || otherBulk.length > 0) {
    throw new Error(`Movement ${movementId} filled pieces, but not from one bulk line.`);
  }
  const { lotId, quantity: consumed } = bulk;
  const empty = { lotId, consumed, pieces: [] };
  return filled.reduce<PackedLot<Output>>(
    (lot, piece) => addedTo(lot, { lotId, consumed: { ...consumed, value: '0' }, pieces: [piece] }),
    empty,
  );
}

/** What packing took of each bulk lot, and the pieces it filled, over the movements of an order. One that was reversed did not happen. */
export function packedByLot<Output extends ItemRef>(
  movements: readonly PostedMovement[],
  bulkItem: ItemRef,
  packedOutputs: readonly Output[],
): PackedLot<Output>[] {
  const reversed = new Set(movements.flatMap(({ reversalOf }) => reversalOf ?? []));
  const lots = new Map<string | null, PackedLot<Output>>();
  for (const movement of movements) {
    if (movement.reversalOf !== null || reversed.has(movement.movementId)) {
      continue;
    }
    const packed = packedIn(movement, bulkItem, packedOutputs);
    if (packed !== null) {
      lots.set(packed.lotId, addedTo(lots.get(packed.lotId), packed));
    }
  }
  return [...lots.values()];
}
