import {
  countMeasuresSchema,
  reportPeriodQuerySchema,
  type CountMeasures,
} from '@loomtiq/contracts';
import { reportWindowsOf, type DateWindow } from '@loomtiq/periods';
import {
  findPostedCounts,
  lineTotalsByCount,
  type StockCountLineTotalsRow,
} from '../infra/stock-count-queries';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

function accuracyOf(totals: readonly StockCountLineTotalsRow[]) {
  return totals.reduce(
    (accuracy, count) => ({
      matchedLines: accuracy.matchedLines + count.countedLineCount - count.varianceLineCount,
      countedLines: accuracy.countedLines + count.lineCount,
    }),
    { matchedLines: 0, countedLines: 0 },
  );
}

/**
 * How many lines of the branch's posted counts matched the record exactly, in the period and in
 * the one before it. Two statements, whatever the number of counts.
 */
export function readCountMeasures(
  reader: InventoryReader,
  scope: { readonly branchId: string; readonly businessDate: string; readonly query: unknown },
): Promise<CountMeasures> {
  const { period } = parseQuery(reportPeriodQuerySchema, scope.query);
  const windows = reportWindowsOf(period, scope.businessDate);
  return readInScope(reader, async (tx) => {
    const counts = await findPostedCounts(tx, {
      branchId: scope.branchId,
      windows: [windows.current, windows.previous],
    });
    const totals = await lineTotalsByCount(
      tx,
      counts.map(({ id }) => id),
    );
    const accuracyIn = ({ from, to }: DateWindow) =>
      accuracyOf(
        counts.flatMap(({ id, postedOn }) => {
          const count = totals.get(id);
          const isInWindow = postedOn !== null && from <= postedOn && postedOn <= to;
          return count !== undefined && isInWindow ? [count] : [];
        }),
      );
    return countMeasuresSchema.parse({
      accuracy: { current: accuracyIn(windows.current), previous: accuracyIn(windows.previous) },
    });
  });
}
