import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
  toFixedString,
} from '@loomtiq/decimal';
import {
  keepOpenDisposition,
  type ExpectedReceiptDetail,
  type GoodsReceiptLine,
  type Quantity,
} from '@loomtiq/contracts';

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

/** What the next part of a line is compared with: the declared quantity until a part arrived. */
export function stillExpectedOf(
  line: Pick<ExpectedReceiptDetail['lines'][number], 'progress' | 'quantity'>,
): Quantity {
  return line.progress?.stillExpected ?? line.quantity;
}

/** What the delivery declared of a line, and what it lost before the next part. */
export interface ClosedBefore {
  readonly declared: Quantity;
  readonly closed: Quantity;
  /** What earlier parts recorded as damaged or wrong. */
  readonly damagedOrWrong: Quantity;
}

/** What a line lost before the next part, or null when the server does not say. */
export function closedBeforeOf(
  line: Pick<ExpectedReceiptDetail['lines'][number], 'progress'>,
): ClosedBefore | null {
  const { declared, closed, damagedOrWrong } = line.progress ?? {};
  if (!declared || !closed) return null;
  // An older server leaves it out, and never judged it either.
  return { declared, closed, damagedOrWrong: damagedOrWrong ?? { ...closed, value: '0' } };
}

export type DecidedDiscrepancy = Pick<
  GoodsReceiptLine['discrepancies'][number],
  'disposition' | 'quantity'
>;

export function keptOpenQuantities(discrepancies: readonly DecidedDiscrepancy[]): Quantity[] {
  return discrepancies
    .filter(({ disposition }) => disposition === keepOpenDisposition)
    .map(({ quantity }) => quantity);
}

export function keptOpenValue(discrepancies: readonly DecidedDiscrepancy[]): string {
  return keptOpenQuantities(discrepancies).reduce(
    (total, { value }) => addDecimal(total, value),
    '0',
  );
}

/**
 * Judges one part of a delivery as domain/receipt-tolerance.ts does. Too much is judged against the
 * order line. Too little is judged against what is still expected, and a quantity kept open counts as
 * arrived. What the part leaves short is then added to what was closed before and judged against the
 * declared quantity. `stillExpected` is null when no expected receipt names the order line.
 */
export function partToleranceResult(part: {
  orderLineOpen: Quantity;
  stillExpected: Quantity | null;
  closedBefore: ClosedBefore | null;
  countedValue: string;
  discrepancies: readonly DecidedDiscrepancy[];
}): 'within' | 'over' | 'under' {
  const { orderLineOpen, stillExpected, closedBefore, countedValue, discrepancies } = part;
  const againstOrderLine = toleranceResult(orderLineOpen, countedValue);
  if (againstOrderLine === 'over' || stillExpected === null) {
    return againstOrderLine;
  }
  const keptOpen = keptOpenValue(discrepancies);
  try {
    const arrivedOrKeptOpen = addDecimal(countedValue, keptOpen);
    const closing = subtractDecimal(stillExpected.value, arrivedOrKeptOpen);
    if (toleranceResult(stillExpected, arrivedOrKeptOpen) === 'under') {
      return 'under';
    }
    if (closedBefore === null || compareDecimal(closing, '0') <= 0) {
      return 'within';
    }
    const { declared, closed } = closedBefore;
    return toleranceResult(
      declared,
      subtractDecimal(declared.value, addDecimal(closed.value, closing)),
    );
  } catch {
    // A count that is not a number yet is judged once it is one, as in toleranceResult.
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
