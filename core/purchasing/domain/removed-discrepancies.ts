import { parseDecimal, plainString } from '@loomtiq/decimal';

interface RecordedEntry {
  kind: string;
  quantityValue: string;
  reasonCode: string;
  disposition: string;
}

/** One line of a draft, with what was recorded about it. */
export interface RecordedLine {
  purchaseOrderLineId: string;
  unit: string;
  discrepancies: readonly RecordedEntry[];
}

function entryText(entry: RecordedEntry, unit: string): string {
  const quantity = plainString(parseDecimal(entry.quantityValue));
  return `${entry.kind} ${quantity} ${unit}, ${entry.reasonCode}, ${entry.disposition}`;
}

export interface RemovedDiscrepancy {
  purchaseOrderLineId: string;
  /** Kind, quantity, reason code and decision code, as the history stores them. */
  text: string;
}

/**
 * The discrepancies the next save of a draft no longer holds. They are compared by order line and
 * content, because a save stores every line and entry anew.
 */
export function removedDiscrepancies(
  before: readonly RecordedLine[],
  after: readonly RecordedLine[],
): RemovedDiscrepancy[] {
  const keptTexts = after.flatMap((line) =>
    line.discrepancies.map((entry) => `${line.purchaseOrderLineId} ${entryText(entry, line.unit)}`),
  );
  const removed: RemovedDiscrepancy[] = [];
  for (const line of before) {
    for (const entry of line.discrepancies) {
      const text = entryText(entry, line.unit);
      const keptIndex = keptTexts.indexOf(`${line.purchaseOrderLineId} ${text}`);
      if (keptIndex === -1) {
        removed.push({ purchaseOrderLineId: line.purchaseOrderLineId, text });
      } else {
        // Each kept entry answers for one stored entry, so one of two equal ones is still noticed.
        keptTexts.splice(keptIndex, 1);
      }
    }
  }
  return removed;
}
