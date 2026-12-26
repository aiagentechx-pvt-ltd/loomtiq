import { productionFloorErrors } from '@loomtiq/contracts';
import { compareQuantity, type Quantity } from '@loomtiq/quantity';
import { isSameLot, leftoverOf, totalWith, type LotOfItem, type PostedMovement } from '../domain';
import { ProductionRefusal } from './refusal';

/** Refuses to take back more of a lot than is left of what `movements` brought for the order. */
export function assertLeft(
  movements: readonly PostedMovement[],
  lines: readonly (LotOfItem & { readonly quantity: Quantity })[],
  field: string,
): void {
  for (const line of lines) {
    const { unit } = line.quantity;
    const ofLot = lines.filter((other) => isSameLot(other, line));
    const back = ofLot.reduce((sum, { quantity }) => totalWith(sum, quantity), {
      value: '0',
      unit,
    });
    const left = leftoverOf(movements, line, unit);
    if (compareQuantity(back, left) > 0) {
      const detail = `${back.value} ${back.unit} against ${left.value} ${left.unit}`;
      throw new ProductionRefusal(productionFloorErrors.leftoverTooMuch, field, detail);
    }
  }
}
