import { en, type MessageKey } from '../i18n/en';
import { translate } from '../i18n/translate';

/** A decimal string with its unit code, as the contracts carry a quantity. */
interface QuantityLike {
  value: string;
  unit: string;
}

/** Shown for a value the API sent as null, so a missing value never reads as zero. */
const NO_VALUE = '—';

/**
 * Short label for a standard UN/ECE unit from the catalogue, or the raw code for a
 * tenant unit (and any code without a `unit.symbol.*` key).
 */
export function unitSymbol(unit: string): string {
  const key = `unit.symbol.${unit}`;
  return Object.hasOwn(en, key) ? translate(key as MessageKey) : unit;
}

/** The decimal string and the unit's short label (or code when none is catalogued). */
export function quantityText(quantity: QuantityLike | null): string {
  return quantity === null ? NO_VALUE : `${quantity.value} ${unitSymbol(quantity.unit)}`;
}

export function textOrDash(text: string | null | undefined): string {
  return text === null || text === undefined || text === '' ? NO_VALUE : text;
}
