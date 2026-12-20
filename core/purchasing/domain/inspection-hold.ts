import type { DiscrepancyLine } from './accepted-quantity';

const holdableKinds: readonly string[] = ['short', 'excess'];

/**
 * A short or excess line marked inspect asks inventory to hold the whole line. Damaged and wrong
 * goods stay unposted, so they never ask for a hold.
 */
export function needsInspectionHold(discrepancies: readonly DiscrepancyLine[]): boolean {
  return discrepancies.some(
    (discrepancy) =>
      holdableKinds.includes(discrepancy.kind) && discrepancy.disposition === 'inspect',
  );
}
