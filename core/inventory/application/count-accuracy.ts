import type { DateWindow } from '@loomtiq/periods';
import type { findPostedCounts, lineTotalsByCount } from '../infra/stock-count-queries';

/** Posted counts with their line totals, read once for all the windows. */
interface PostedCounts {
  readonly counts: Awaited<ReturnType<typeof findPostedCounts>>;
  readonly totals: Awaited<ReturnType<typeof lineTotalsByCount>>;
}

/** The lines of the counts posted in the window, and how many of them matched the record exactly. */
export function accuracyIn({ from, to }: DateWindow, { counts, totals }: PostedCounts) {
  return counts
    .filter(({ postedOn }) => postedOn !== null && from <= postedOn && postedOn <= to)
    .flatMap(({ id }) => totals.get(id) ?? [])
    .reduce(
      (accuracy, count) => ({
        matchedLines: accuracy.matchedLines + count.countedLineCount - count.varianceLineCount,
        countedLines: accuracy.countedLines + count.lineCount,
      }),
      { matchedLines: 0, countedLines: 0 },
    );
}
