import { formatDecimal } from '@loomtiq/decimal';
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

/** Language of the digit grouping until the branch language is available to screens. */
const DISPLAY_LOCALE = 'en';

const PLAIN_DECIMAL = /^-?\d+(?:\.\d+)?$/;
const TRAILING_ZEROS = /\.?0+$/;

/** Groups the digits and drops the zeros after the point; every non-zero digit stays, as text only. A leading '+' (a signed variance) is kept. */
function shortDecimalText(value: string): string {
  if (value.startsWith('+')) return `+${shortDecimalText(value.slice(1))}`;
  if (!PLAIN_DECIMAL.test(value)) return value;
  const shortValue = value.includes('.') ? value.replace(TRAILING_ZEROS, '') : value;
  const shortFraction = shortValue.split('.')[1] ?? '';
  const digits = formatDecimal(shortValue, DISPLAY_LOCALE, shortFraction.length);
  return digits === '-0' ? '0' : digits;
}

/** The grouped decimal without trailing zeros and the unit's short label (or code when none is catalogued). */
export function quantityText(quantity: QuantityLike | null): string {
  return quantity === null
    ? NO_VALUE
    : `${shortDecimalText(quantity.value)} ${unitSymbol(quantity.unit)}`;
}

export function textOrDash(text: string | null | undefined): string {
  return text === null || text === undefined || text === '' ? NO_VALUE : text;
}
