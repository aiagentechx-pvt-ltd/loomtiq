import type { AppDatabase } from '@loomtiq/db';
import type { DateWindow } from '@loomtiq/periods';
import { findPostedCounts, lineTotalsByCount } from '../infra/stock-count-queries';

type PostedCounts = Awaited<ReturnType<typeof readPostedCounts>>;

/** The branch's counts posted in the windows, with their line totals. Always two statements. */
export async function readPostedCounts(
  tx: AppDatabase,
  scope: { readonly branchId: string; readonly windows: readonly DateWindow[] },
) {
  const counts = await findPostedCounts(tx, scope);
  const countIds = counts.map(({ id }) => id);
  return { counts, totals: await lineTotalsByCount(tx, countIds) };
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
