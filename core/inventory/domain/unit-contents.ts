import { compareDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';

/** A stock key in a handling unit's tree and its on-hand, in the item's base unit. */
export interface UnitContent {
  readonly stockKeyId: string;
  readonly baseQuantity: Quantity;
}

/**
 * Whether a unit holds exactly the expected keys and quantities, no more and no less. Ids compare
 * without letter case, because a caller may send a UUID in capitals. A key expected twice never
 * matches.
 */
export function holdsExactly(
  held: readonly UnitContent[],
  expected: readonly UnitContent[],
): boolean {
  const expectedByKey = new Map(
    expected.map(({ stockKeyId, baseQuantity }) => [stockKeyId.toLowerCase(), baseQuantity]),
  );
  return (
    held.length === expected.length &&
    held.every(({ stockKeyId, baseQuantity }) => {
      const expectedQuantity = expectedByKey.get(stockKeyId.toLowerCase());
      return (
        expectedQuantity?.unit === baseQuantity.unit &&
        compareDecimal(expectedQuantity.value, baseQuantity.value) === 0
      );
    })
  );
}
