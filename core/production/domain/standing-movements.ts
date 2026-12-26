import { addDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import type { PostedMovement } from './leftover';
import { assertSameUnit } from './same-unit';

export interface ItemRef {
  readonly itemId: string;
  readonly variantId: string | null;
}

export const isSameItem = (one: ItemRef, other: ItemRef) =>
  one.itemId === other.itemId && one.variantId === other.variantId;

/** The movements that still count: a posting that was reversed did not happen, and neither did its reversal. */
export function standingMovements(movements: readonly PostedMovement[]): PostedMovement[] {
  const reversed = new Set(movements.flatMap(({ reversalOf }) => reversalOf ?? []));
  return movements.filter(
    ({ movementId, reversalOf }) => reversalOf === null && !reversed.has(movementId),
  );
}

/** Every line that brought output in. */
export const producedLinesOf = (
  movements: readonly PostedMovement[],
): PostedMovement['lines'][number][] =>
  standingMovements(movements).flatMap(({ lines }) =>
    lines.filter(({ effect }) => effect === 'produced'),
  );

/** What was brought in of one output, over all the reports that still count. `unit` is the base unit of its item. */
export function reportedOf(
  movements: readonly PostedMovement[],
  output: ItemRef,
  unit: string,
): Quantity {
  let value = '0';
  for (const { quantity } of producedLinesOf(movements).filter((line) =>
    isSameItem(line, output),
  )) {
    assertSameUnit(quantity.unit, unit);
    value = addDecimal(value, quantity.value);
  }
  return { value, unit };
}
