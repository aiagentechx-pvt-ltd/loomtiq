import type { AllocationBoardRow, PutAwayQueueRow, StockCountRow } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';

/** One piece of work on the storekeeper home. */
export type NextUpTask =
  | {
      kind: 'issue';
      materialRequestId: string;
      number: string;
      forDocument: AllocationBoardRow['forDocument'];
      /** The earliest date one of its lines is needed. */
      neededBy: string;
      /** Lines are counted, not their quantities: those can be in different units. */
      lineCount: number;
      /** Stock is held for at least one line, so there is something to pick. */
      canPick: boolean;
    }
  | { kind: 'put_away'; row: PutAwayQueueRow }
  | { kind: 'count'; count: StockCountRow };

export type NextUpKind = NextUpTask['kind'];

type IssueTask = Extract<NextUpTask, { kind: 'issue' }>;

/** A line that was issued in full stays on the board of its open request, with nothing left to issue. */
function isOpen(line: AllocationBoardRow): boolean {
  return compareDecimal(line.need.value, '0') > 0;
}

function holdsStock(line: AllocationBoardRow): boolean {
  return compareDecimal(line.allocated.value, '0') > 0;
}

function withLine(task: IssueTask | undefined, line: AllocationBoardRow): IssueTask {
  const { materialRequestId, number, forDocument, neededBy } = line;
  if (task === undefined) {
    const canPick = holdsStock(line);
    return {
      kind: 'issue',
      materialRequestId,
      number,
      forDocument,
      neededBy,
      lineCount: 1,
      canPick,
    };
  }
  return {
    ...task,
    neededBy: neededBy < task.neededBy ? neededBy : task.neededBy,
    lineCount: task.lineCount + 1,
    canPick: task.canPick || holdsStock(line),
  };
}

/** One task per request with open lines, the one needed first on top. */
export function issueTasks(lines: readonly AllocationBoardRow[]): NextUpTask[] {
  const taskByRequest = new Map<string, IssueTask>();
  for (const line of lines.filter(isOpen)) {
    const { materialRequestId } = line;
    taskByRequest.set(materialRequestId, withLine(taskByRequest.get(materialRequestId), line));
  }
  return [...taskByRequest.values()].sort(
    (a, b) => a.neededBy.localeCompare(b.neededBy) || a.number.localeCompare(b.number),
  );
}

/** The received stock that waits for put-away, the longest waiting on top. */
export function putAwayTasks(rows: readonly PutAwayQueueRow[]): NextUpTask[] {
  return [...rows]
    .sort((a, b) => Date.parse(a.lastMovementAt) - Date.parse(b.lastMovementAt))
    .map((row) => ({ kind: 'put_away', row }));
}

/** The counts being counted, the one opened first on top. */
export function countTasks(counts: readonly StockCountRow[]): NextUpTask[] {
  return [...counts]
    .sort((a, b) => Date.parse(a.frozenAt) - Date.parse(b.frozenAt))
    .map((count) => ({ kind: 'count', count }));
}
