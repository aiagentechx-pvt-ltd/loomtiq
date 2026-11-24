/** One audited result of a write. A rule that changes input is `overwritten`. */
export type WriteOutcome = 'created' | 'updated' | 'overwritten' | 'conflict';

export function writeOutcome(
  existed: boolean,
  overwritten: number,
): Exclude<WriteOutcome, 'conflict'> {
  if (overwritten > 0) {
    return 'overwritten';
  }
  return existed ? 'updated' : 'created';
}
