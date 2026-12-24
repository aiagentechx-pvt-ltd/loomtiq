import type { StockCheck } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, plainString, toFixedString } from '@loomtiq/decimal';

export type StockCheckRow = StockCheck['rows'][number];

const TENTHS_IN_PERCENT = 10;
const TENTHS_IN_WHOLE = 1000;

/** How large the difference is: the whole quantity when one side has none, and nothing in two units. */
function differenceSizeOf({ here, there, difference, result }: StockCheckRow): string | null {
  if (result === 'unit_differs') {
    return null;
  }
  const quantity = difference ?? here ?? there;
  return quantity === null ? null : plainString(parseDecimal(quantity.value).abs());
}

/** The largest difference first. Rows in two units come last, because nothing says how far they are apart. */
export function largestDifferenceFirst(rows: readonly StockCheckRow[]): StockCheckRow[] {
  return rows
    .map((row) => ({ row, size: differenceSizeOf(row) }))
    .sort((left, right) => {
      if (left.size === null || right.size === null) {
        return Number(left.size === null) - Number(right.size === null);
      }
      return compareDecimal(right.size, left.size);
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
