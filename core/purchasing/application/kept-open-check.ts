import { purchasingCommandErrors } from '@loomtiq/contracts';
import { keepOpenBeyondShortage } from '../domain/kept-open';
import { refuseWith } from './errors';

/** Refuses a line that keeps more open than is missing on it. `field` names the line. */
export function assertKeptOpenFits(
  field: string,
  line: Parameters<typeof keepOpenBeyondShortage>[0],
): void {
  const index = keepOpenBeyondShortage(line);
  if (index !== null) {
    refuseWith(
      purchasingCommandErrors.keepOpenBeyondShortage,
      `${field}.discrepancies.${index}.quantity`,
    );
  }
}
