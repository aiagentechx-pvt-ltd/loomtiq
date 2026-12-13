import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
  toFixedString,
} from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/contracts';

export const SAMPLE_OVER_PERCENT = '5';
export const SAMPLE_UNDER_PERCENT = '5';

function scaleOf(value: string): number {
  const dot = value.indexOf('.');
  return dot < 0 ? 0 : value.length - dot - 1;
}

function percentOf(openValue: string, percent: string): string {
  return plainString(parseDecimal(openValue).times(parseDecimal(percent)).dividedBy(100));
}

/** Sample rule: over or under five percent of open, with approval beyond. */
export function toleranceResult(
  openQuantity: Quantity,
  countedValue: string,
): 'within' | 'over' | 'under' {
  try {
    const overLimit = addDecimal(
      openQuantity.value,
      percentOf(openQuantity.value, SAMPLE_OVER_PERCENT),
    );
    const underLimit = subtractDecimal(
      openQuantity.value,
      percentOf(openQuantity.value, SAMPLE_UNDER_PERCENT),
    );
    if (compareDecimal(countedValue, overLimit) > 0) {
      return 'over';
    }
    if (compareDecimal(countedValue, underLimit) < 0) {
      return 'under';
    }
    return 'within';
  } catch {
    return 'within';
  }
}

export function quantityDifference(expected: Quantity, countedValue: string): Quantity | null {
  if (countedValue.trim() === '') {
    return null;
  }
  try {
    const counted = countedValue.trim();
    const places = Math.max(scaleOf(expected.value), scaleOf(counted));
    const raw =
      compareDecimal(expected.value, counted) >= 0
        ? parseDecimal(expected.value).minus(parseDecimal(counted))
        : parseDecimal(counted).minus(parseDecimal(expected.value));
    return { value: toFixedString(raw, places), unit: expected.unit };
  } catch {
    return null;
  }
}

/** The sample edition's gross weight tolerance, both ways. */
export const SAMPLE_WEIGHT_PERCENT = '2';

/** Sample rule: a gross weight beyond two percent of the declared weight, either way. */
export function weightResult(
  declaredValue: string,
  measuredValue: string,
): 'within' | 'over' | 'under' {
  const margin = percentOf(declaredValue, SAMPLE_WEIGHT_PERCENT);
  if (compareDecimal(measuredValue, addDecimal(declaredValue, margin)) > 0) {
    return 'over';
  }
  if (compareDecimal(measuredValue, subtractDecimal(declaredValue, margin)) < 0) {
    return 'under';
  }
  return 'within';
}
