import { countAccuracySchema, stockHealthLimits, type CountAccuracy } from '@loomtiq/contracts';
import { monthWindowsUpTo } from '../domain/month-windows';
import { findPostedCounts, lineTotalsByCount } from '../infra/stock-count-queries';
import { accuracyIn } from './count-accuracy';
import { readInScope, type InventoryReader } from './read-deps';

/**
 * How many lines of the branch's posted counts matched the record, for each of the last calendar
 * months by posting date. The month of the business date counts so far. Two statements, whatever the
 * number of counts.
 */
export function readCountAccuracy(
  reader: InventoryReader,
  { branchId, businessDate }: { readonly branchId: string; readonly businessDate: string },
): Promise<CountAccuracy> {
  const windows = monthWindowsUpTo(businessDate, stockHealthLimits.accuracyMonths);
  return readInScope(reader, async (tx) => {
    const counts = await findPostedCounts(tx, { branchId, windows });
    const countIds = counts.map(({ id }) => id);
    const posted = { counts, totals: await lineTotalsByCount(tx, countIds) };
    return countAccuracySchema.parse({
      months: windows.map((window) => {
        const accuracy = accuracyIn(window, posted);
        return {
          monthStartsOn: window.from,
          accuracy: accuracy.countedLines === 0 ? null : accuracy,
        };
      }),
    });
  });
}
