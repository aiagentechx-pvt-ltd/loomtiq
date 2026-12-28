import { purchasingCommandErrors } from '@loomtiq/contracts';
import { findKeptOpenBeyondShortage, type CountedLine } from '../domain/kept-open';
import { refuseWith } from './errors';
import type { StillExpectedByOrderLine } from './still-expected';

const NOTHING = '0';

/**
 * Refuses lines that keep more of an order line open than is missing of it. Nothing is missing of an
 * order line that the expected receipt does not name: no progress would remember what it keeps open.
 */
export function assertKeptOpenFits(
  lines: readonly CountedLine[],
  stillExpected: StillExpectedByOrderLine,
): void {
  const beyond = findKeptOpenBeyondShortage(
    lines.map((line) => ({
      ...line,
      expectedValue: stillExpected.get(line.purchaseOrderLineId) ?? NOTHING,
    })),
  );
  if (beyond !== null) {
    refuseWith(
      purchasingCommandErrors.keepOpenBeyondShortage,
      `lines.${beyond.lineIndex}.discrepancies.${beyond.discrepancyIndex}.quantity`,
    );
  }
}
