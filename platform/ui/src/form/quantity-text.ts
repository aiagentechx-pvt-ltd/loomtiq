/** A decimal string with its unit code, as the contracts carry a quantity. */
interface QuantityLike {
  value: string;
  unit: string;
}

/** Shown for a value the API sent as null, so a missing value never reads as zero. */
const NO_VALUE = '—';

export function quantityText(quantity: QuantityLike | null): string {
}

export function textOrDash(text: string | null | undefined): string {
  return text === null || text === undefined || text === '' ? NO_VALUE : text;
}
