import { worklistSummarySchema, type WorklistSummary } from '@loomtiq/contracts';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import {
  countDueRequests,
  findOldestOverdue,
  listFirstTurnaroundMinutes,
} from '../infra/worklist-queries';
import { inTenantScope, type QualityReader } from './read-worklist';

/** The middle value, or the mean of the two middle values, rounded to a whole minute. */
export function medianMinutes(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  const upper = ordered[middle];
  if (upper === undefined) {
    return null;
  }
  if (ordered.length % 2 === 1) {
    return upper;
  }
  const lower = ordered[middle - 1];
  if (lower === undefined) {
    return upper;
  }
  return Math.round((lower + upper) / 2);
}

/** The figures above the worklist, on the branch's business date. */
export async function readWorklistSummary(
  reader: QualityReader,
  businessDate: string,
  windowDays: number,
): Promise<WorklistSummary> {
  const from = addDaysToBusinessDate(businessDate, -(windowDays - 1));
  return inTenantScope(reader, async (tx) => {
    const counts = await countDueRequests(tx, reader.branchId, businessDate);
    const oldestOverdue =
      counts.overdue === 0 ? null : await findOldestOverdue(tx, reader.branchId, businessDate);
    const minutes = await listFirstTurnaroundMinutes(tx, reader.branchId, {
      from,
      to: businessDate,
    });
    return worklistSummarySchema.parse({
      dueToday: counts.dueToday,
      overdue: counts.overdue,
      oldestOverdue,
      awaitingDecision: counts.awaitingDecision,
      turnaround: { medianMinutes: medianMinutes(minutes), windowDays },
    });
  });
}
