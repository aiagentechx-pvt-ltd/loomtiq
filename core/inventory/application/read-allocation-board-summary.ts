import {
  allocationBoardSummaryQuerySchema,
  allocationBoardSummarySchema,
  type AllocationBoardSummary,
  type CoverageKind,
} from '@loomtiq/contracts';
import { loadBoardLines } from '../infra/allocation-board-queries';
import { coverageOfLine, loadStockOfLines, windowDays } from './allocation-board-lines';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

/**
 * The tile counts of the same lines the board lists, over the caller's scope, dated by the
 * business date the host gives. Counts only: quantities of different items are never summed.
 */
export async function readAllocationBoardSummary(
  reader: InventoryReader,
  request: { businessDate: string; query: unknown },
): Promise<AllocationBoardSummary> {
  const { businessDate } = request;
  const parsed = parseQuery(allocationBoardSummaryQuerySchema, request.query);
  return readInScope(reader, async (tx) => {
    const lines = await loadBoardLines(tx, {
      businessDate,
      neededWithinDays: windowDays(parsed.window),
    });
    const stock = await loadStockOfLines(tx, lines);
    const kinds = lines.map(
      (line) => coverageOfLine(line, { stock, today: businessDate }).coverage.kind,
    );
    const countOf = (kind: CoverageKind) => kinds.filter((found) => found === kind).length;
    return allocationBoardSummarySchema.parse({
      businessDate,
      linesInWindow: lines.length,
      fullyCovered: countOf('allocated') + countOf('can_allocate'),
      coveredAfterInspection: countOf('waiting_on_inspection'),
      short: countOf('short'),
    });
  });
}
