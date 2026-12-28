import { purchasingCommandErrors } from '@loomtiq/contracts';
import { findKeptOpenBeyondShortage, type CountedLine } from '../domain/kept-open';
import { refuseWith } from './errors';

/** Refuses lines that keep more of an order line open than is missing of it. */
export function assertKeptOpenFits(lines: readonly CountedLine[]): void {
  const beyond = findKeptOpenBeyondShortage(lines);
  if (beyond !== null) {
    refuseWith(
      purchasingCommandErrors.keepOpenBeyondShortage,
      `lines.${beyond.lineIndex}.discrepancies.${beyond.discrepancyIndex}.quantity`,
    );
  }
}
