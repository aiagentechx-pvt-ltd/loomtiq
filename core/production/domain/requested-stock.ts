import { addDecimal, parseDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';

interface LineToSupply {
  readonly itemId: string;
  readonly variantId: string | null;
  /** The most that may be dispensed, in the item's base unit. Null on a linked line, which has no base quantity. */
  readonly upperLimit: Quantity | null;
}

export interface RequestedStock {
  readonly itemId: string;
  readonly variantId: string | null;
  readonly quantity: Quantity;
}

/**
 * What the store is asked for: the upper limits, with the lines of one item and variant added
 * together, because a request takes each once (ADR-0039 D5). An item with nothing to ask for is
 * left out.
 */
export function requestedStock(lines: readonly LineToSupply[]): RequestedStock[] {
  const byItem = new Map<string, RequestedStock>();
  for (const { itemId, variantId, upperLimit } of lines) {
    if (upperLimit === null) {
      continue;
    }
    const key = `${itemId}:${variantId ?? ''}`;
    const { value, unit } = upperLimit;
    const total = addDecimal(byItem.get(key)?.quantity.value ?? '0', value);
    byItem.set(key, { itemId, variantId, quantity: { value: total, unit } });
  }
  return [...byItem.values()].filter(({ quantity }) => !parseDecimal(quantity.value).isZero());
}
