import { subtractDecimal } from '@loomtiq/decimal';
import { compareQuantity, isZeroQuantity, type Quantity } from '@loomtiq/quantity';
import { assertSameUnit } from './same-unit';

/** Stock that a material request keeps for its order. */
interface Hold {
  readonly reservationId: string;
  /** What it still holds, in the base unit of the item. */
  readonly quantity: Quantity;
}

interface SplitOverHolds {
  /** What each hold gives, in the order they were named. */
  readonly held: readonly Hold[];
  /** What no hold covers. Null when they cover it all. */
  readonly notHeld: Quantity | null;
}

/** Takes a quantity from the holds first, so that what the request keeps for the order is used up before any other stock. */
export function splitOverHolds(quantity: Quantity, holds: readonly Hold[]): SplitOverHolds {
  let remaining = quantity;
  const held: Hold[] = [];
  for (const { reservationId, quantity: kept } of holds) {
    assertSameUnit(kept.unit, remaining.unit);
    const taken = compareQuantity(kept, remaining) < 0 ? kept : remaining;
    if (!isZeroQuantity(taken)) {
      held.push({ reservationId, quantity: taken });
      remaining = { value: subtractDecimal(remaining.value, taken.value), unit: remaining.unit };
    }
  }
  return { held, notHeld: isZeroQuantity(remaining) ? null : remaining };
}
