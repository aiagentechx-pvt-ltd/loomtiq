import type { GoodsReceiptLine, Quantity } from '@loomtiq/contracts';
import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  plainString,
  roundExact,
  subtractDecimal,
} from '@loomtiq/decimal';
import { isBeyondTolerance, type ReceivedPackageRow } from './package-weight-row';

/** The short percent is shown with one decimal, as the mockup draws it. */
const SHORT_PERCENT_DECIMALS = 1;

/** What the review figures read from each saved line. */
export type ReviewLine = Pick<
  GoodsReceiptLine,
  | 'purchaseOrderLineId'
  | 'expectedQuantity'
  | 'countedQuantity'
  | 'discrepancies'
  | 'toleranceCheck'
>;

export interface ReviewFigures {
  /** One exact total per unit; units are never added together. */
  expected: Quantity[];
  received: Quantity[];
  short: Quantity[];
  damaged: Quantity[];
  /** How many damaged discrepancies there are. */
  damagedCount: number;
  /** Short as a percent of expected, to one decimal; null unless the delivery has one unit and some short. */
  shortPercent: string | null;
  /** The under-tolerance percent every line shares; null when the lines differ or none is short. */
  shortTolerancePercent: string | null;
}

export interface PackageFigures {
  declared: number;
  weighed: number;
  beyondTolerance: number;
}

const ZERO = '0';
const PERCENT_OF_WHOLE = 100;

/** Adds the quantities that share a unit, keeping the order the units first appear in. */
export function sumByUnit(quantities: readonly Quantity[]): Quantity[] {
  const totals = new Map<string, string>();
  for (const { unit, value } of quantities) {
    totals.set(unit, addDecimal(totals.get(unit) ?? ZERO, value));
  }
  return [...totals].map(([unit, value]) => ({ value, unit }));
}

type OrderLineQuantities = Pick<ReviewLine, 'expectedQuantity' | 'countedQuantity'>;

/** What was expected and counted of each order line. Its lots all carry the same expected quantity. */
function quantitiesByOrderLine(lines: readonly ReviewLine[]): OrderLineQuantities[] {
  const quantities = new Map<string, OrderLineQuantities>();
  for (const { purchaseOrderLineId, expectedQuantity, countedQuantity } of lines) {
    const { unit, value } = countedQuantity;
    const countedBefore = quantities.get(purchaseOrderLineId)?.countedQuantity.value ?? ZERO;
    quantities.set(purchaseOrderLineId, {
      expectedQuantity,
      countedQuantity: { value: addDecimal(countedBefore, value), unit },
    });
  }
  return [...quantities.values()];
}

function shortOf({ expectedQuantity, countedQuantity }: OrderLineQuantities): Quantity | null {
  if (compareDecimal(countedQuantity.value, expectedQuantity.value) >= 0) return null;
  return {
    value: subtractDecimal(expectedQuantity.value, countedQuantity.value),
    unit: countedQuantity.unit,
  };
}

function shortPercentOf(expected: Quantity[], short: Quantity[]): string | null {
  const [expectedTotal] = expected;
  const [shortTotal] = short;
  if (expected.length !== 1 || short.length !== 1 || !expectedTotal || !shortTotal) return null;
  if (compareDecimal(expectedTotal.value, ZERO) <= 0) return null;
  const percent = parseDecimal(shortTotal.value)
    .times(PERCENT_OF_WHOLE)
    .dividedBy(parseDecimal(expectedTotal.value));
  return roundExact(percent, SHORT_PERCENT_DECIMALS, 'half-up');
}

function sharedUnderPercent(lines: readonly ReviewLine[]): string | null {
  const percents = new Set(
    lines.map((line) => plainString(parseDecimal(line.toleranceCheck.underPercent))),
  );
  const [only] = percents;
  return percents.size === 1 && only !== undefined ? only : null;
}

/** The quantity tiles of the review, from the lines the server saved. */
export function reviewFigures(lines: readonly ReviewLine[]): ReviewFigures {
  const orderLineQuantities = quantitiesByOrderLine(lines);
  const expected = sumByUnit(orderLineQuantities.map((orderLine) => orderLine.expectedQuantity));
  const short = sumByUnit(orderLineQuantities.flatMap((orderLine) => shortOf(orderLine) ?? []));
  const damagedDiscrepancies = lines.flatMap((line) =>
    line.discrepancies.filter((discrepancy) => discrepancy.kind === 'damaged'),
  );
  const shortPercent = shortPercentOf(expected, short);
  return {
    expected,
    received: sumByUnit(lines.map((line) => line.countedQuantity)),
    short,
    damaged: sumByUnit(damagedDiscrepancies.map((discrepancy) => discrepancy.quantity)),
    damagedCount: damagedDiscrepancies.length,
    shortPercent,
    shortTolerancePercent: shortPercent === null ? null : sharedUnderPercent(lines),
  };
}

/** The package tiles of the review: how many are declared, weighed and beyond tolerance. */
export function packageFigures(rows: readonly ReceivedPackageRow[]): PackageFigures {
  return {
    declared: rows.length,
    weighed: rows.filter((row) => row.weighing !== null).length,
    beyondTolerance: rows.filter(isBeyondTolerance).length,
  };
}
