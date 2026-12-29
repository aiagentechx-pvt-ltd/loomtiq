import type {
  CloseExpectedReceiptRestInput,
  CloseRestDecision,
  ExpectedReceiptDetail,
  Quantity,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { newCommandId } from '@loomtiq/ui/form';

/** A line of an expected receipt that still expects something. */
export interface RestLine {
  readonly line: ExpectedReceiptDetail['lines'][number];
  readonly stillExpected: Quantity;
}

/** What a clerk chose for one line of the rest. */
export interface RestChoice {
  readonly decision: CloseRestDecision;
  readonly reasonCode: string;
  readonly note: string | null;
}

/** One intent to close the rest as it was read. It keeps its command id however often its body is built. */
export interface RestClosing {
  readonly commandId: string;
  readonly expectedReceiptId: string;
  readonly expectedVersion: number;
  readonly lines: readonly RestLine[];
}

/**
 * The lines that still expect something. Only for a delivery with a confirmed part: a delivery nothing
 * was received of expects its whole declared quantity too, and the board says which of the two it is.
 */
export function restLinesOf(expected: Pick<ExpectedReceiptDetail, 'lines'>): RestLine[] {
  return expected.lines.flatMap((line) => {
    const stillExpected = line.progress?.stillExpected;
    return stillExpected && compareDecimal(stillExpected.value, '0') > 0
      ? [{ line, stillExpected }]
      : [];
  });
}

export function startRestClosing(expected: ExpectedReceiptDetail): RestClosing {
  return {
    commandId: newCommandId(),
    expectedReceiptId: expected.id,
    expectedVersion: expected.version,
    lines: restLinesOf(expected),
  };
}

/** The command that closes all of the rest, or null while a line has no choice. `choices` is by line id. */
export function closeRestBody(
  closing: RestClosing,
  choices: ReadonlyMap<string, RestChoice>,
): CloseExpectedReceiptRestInput | null {
  const lines: CloseExpectedReceiptRestInput['lines'] = [];
  for (const { line, stillExpected } of closing.lines) {
    const choice = choices.get(line.lineId);
    if (!choice) {
      return null;
    }
    lines.push({ expectedReceiptLineId: line.lineId, quantity: stillExpected, ...choice });
  }
  const { commandId, expectedReceiptId, expectedVersion } = closing;
  return { commandId, expectedReceiptId, expectedVersion, lines };
}
