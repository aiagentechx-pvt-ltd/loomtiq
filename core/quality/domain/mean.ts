import { parseDecimal, roundExact } from '@loomtiq/decimal';

/** As many as a stored measure has. */
const MEAN_DECIMALS = 6;

/** The plain mean of `count` figures that add up to `total`. Null, never 0, without a figure. */
export function meanOf(total: string, count: number): string | null {
  return count === 0
    ? null
    : roundExact(parseDecimal(total).dividedBy(count), MEAN_DECIMALS, 'half-up');
}
