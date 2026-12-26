import { parseDecimal, plainString } from '@loomtiq/decimal';
import { unitDecimals, type Quantity } from '@loomtiq/quantity';
import { convertsTo, exactIn } from './exact-conversion';

/**
 * What was weighed or counted, in the base unit of its item. Null when the units do not convert, or
 * when inventory would have to round the result: the total judged here has to be the one it posts. A
 * quantity in the base unit is taken as it is, and inventory judges its decimals.
 */
export function exactBaseQuantity(entered: Quantity, baseUnit: string): Quantity | null {
  if (entered.unit === baseUnit) {
    return entered;
  }
  if (!convertsTo(entered.unit, baseUnit)) {
    return null;
  }
  const exact = exactIn({ value: parseDecimal(entered.value), unit: entered.unit }, baseUnit);
  const isRounded = exact.decimalPlaces() > unitDecimals(baseUnit);
  return isRounded ? null : { value: plainString(exact), unit: baseUnit };
}
