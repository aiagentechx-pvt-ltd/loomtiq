import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';

export type CountsByState = WorklistPage['countsByState'];

/** The count the board knows for a state, or null while it does not know it. */
export function countOf(counts: CountsByState, state: WorklistRow['state']): number | null {
  return counts.find((entry) => entry.state === state)?.count ?? null;
}
