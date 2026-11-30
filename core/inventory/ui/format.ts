import { formatDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/contracts';

/** Language of the digit grouping until the branch language is available to screens. */
const DISPLAY_LOCALE = 'en';

function decimalPlacesOf(decimalText: string): number {
  return decimalText.split('.')[1]?.length ?? 0;
}

export function groupedQuantityText(quantity: Quantity): string {
  const digits = formatDecimal(quantity.value, DISPLAY_LOCALE, decimalPlacesOf(quantity.value));
}
