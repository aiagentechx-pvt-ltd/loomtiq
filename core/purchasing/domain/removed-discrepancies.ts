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

/** One entry that is gone, in parts: the page words them. */
export interface RemovedDiscrepancy {
  readonly purchaseOrderLineId: string;
  readonly kind: string;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly reasonCode: string;
  readonly disposition: string;
}

function entriesOf(lines: readonly RecordedLine[]): RemovedDiscrepancy[] {
  return lines.flatMap(({ purchaseOrderLineId, unit, discrepancies }) =>
    discrepancies.map(({ kind, quantityValue, reasonCode, disposition }) => ({
      purchaseOrderLineId,
      kind,
      quantity: { value: plainString(parseDecimal(quantityValue)), unit },
      reasonCode,
      disposition,
    })),
  );
}

/**
 * The discrepancies the next save of a draft no longer holds as they were. They are compared by order
 * line and content, because a save stores every line and entry anew.
 */
export function removedDiscrepancies(
  before: readonly RecordedLine[],
  after: readonly RecordedLine[],
): RemovedDiscrepancy[] {
  const kept = entriesOf(after).map((entry) => JSON.stringify(entry));
  return entriesOf(before).filter((entry) => {
    const keptIndex = kept.indexOf(JSON.stringify(entry));
    if (keptIndex === -1) return true;
    // Each kept entry answers for one stored entry, so one of two equal ones is still noticed.
    kept.splice(keptIndex, 1);
    return false;
  });
}

/**
 * What the history stores of a removed or changed discrepancy. `removedDiscrepanciesSchema` in
 * ui/discrepancy-words.ts reads it: change both together, and rows already stored keep their form.
 */
export type AuditedRemoval = Omit<RemovedDiscrepancy, 'purchaseOrderLineId'> & {
  /** Null when the saver cannot see the order line. */
  readonly orderNumber: string | null;
  readonly orderLineNumber: number | null;
};

/** One audited value holds at most 8192 bytes, so a save that changes many entries fills several fields. */
const REMOVALS_PER_FIELD = 10;

/** The audited fields of the entries: `removed_discrepancies`, then `removed_discrepancies_2` and so on. */
export function removalFields(
  removals: readonly AuditedRemoval[],
): { field: string; after: AuditedRemoval[] }[] {
  const fieldCount = Math.ceil(removals.length / REMOVALS_PER_FIELD);
  return Array.from({ length: fieldCount }, (_, index) => ({
    field: index === 0 ? 'removed_discrepancies' : `removed_discrepancies_${index + 1}`,
    after: removals.slice(index * REMOVALS_PER_FIELD, (index + 1) * REMOVALS_PER_FIELD),
  }));
}
