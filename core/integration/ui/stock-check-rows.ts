import type { StockCheck } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, plainString, toFixedString } from '@loomtiq/decimal';

export type StockCheckRow = StockCheck['rows'][number];

const TENTHS_IN_PERCENT = 10;
const TENTHS_IN_WHOLE = 1000;

/** What is between the two sides: all of it when one side has none, and nothing between two units. */
function gapOf({ here, there, difference, result }: StockCheckRow): string | null {
  if (result === 'unit_differs') {
    return null;
  }
  const quantity = difference ?? here ?? there;
  return quantity === null ? null : plainString(parseDecimal(quantity.value).abs());
}

/** The largest gap first. Rows in two units come last, because nothing says how far they are apart. */
export function largestGapFirst(rows: readonly StockCheckRow[]): StockCheckRow[] {
  return rows
    .map((row) => ({ row, gap: gapOf(row) }))
    .sort((left, right) => {
      if (left.gap === null || right.gap === null) {
        return Number(left.gap === null) - Number(right.gap === null);
      }
      return compareDecimal(right.gap, left.gap);
    })
    .map(({ row }) => row);
}

/** The matched share in percent, or null when nothing was compared. Cut, so 99.96 never reads as 100. */
export function matchedShare({ compared, matched }: StockCheck['totals']): string | null {
  if (compared === 0) {
    return null;
  }
  const tenthsOfPercent = parseDecimal(String(matched))
    .times(TENTHS_IN_WHOLE)
    .dividedToIntegerBy(compared);
  return toFixedString(tenthsOfPercent.div(TENTHS_IN_PERCENT), 1);
}
