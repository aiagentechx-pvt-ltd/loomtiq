import {
  countMeasuresSchema,
  reportPeriodQuerySchema,
  type CountMeasures,
} from '@loomtiq/contracts';
import { reportWindowsOf } from '@loomtiq/periods';
import { accuracyIn, readPostedCounts } from './count-accuracy';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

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
    const posted = await readPostedCounts(tx, {
      branchId: scope.branchId,
      windows: [windows.current, windows.previous],
    });
    return countMeasuresSchema.parse({
      accuracy: {
        current: accuracyIn(windows.current, posted),
        previous: accuracyIn(windows.previous, posted),
      },
    });
  });
}
