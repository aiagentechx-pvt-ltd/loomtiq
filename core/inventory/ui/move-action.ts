import type { StockLine } from '@loomtiq/contracts';
import type { StockToMove } from './use-move-stock';

/** The status reason of stock that waits for an inspection, as the server writes it. */
const AWAITING_QUALITY = 'awaiting_qc';

/** The Move action of the chosen line. */
export interface MoveAction {
  /** An earlier move has no answer yet: it is settled before another one starts. */
  isUnanswered: boolean;
  /** Opens the dialog. */
  onStart: (stock: StockToMove) => void;
}

function isAwaitingQuality(line: StockLine): boolean {
  return line.statusReason === AWAITING_QUALITY;
}

/**
 * The line, or anything in its handling unit, waits for quality. Its inspection request names the
 * stock line, and a move makes a new line, so the decision would not find the stock.
 */
export function stockAwaitsQuality({ line, unit }: StockToMove): boolean {
  return (
    isAwaitingQuality(line) ||
    (unit !== null && [...unit.contents, ...unit.nestedContents].some(isAwaitingQuality))
  );
}
