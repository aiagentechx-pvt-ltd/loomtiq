import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';

export type CountsByState = WorklistPage['countsByState'];

/** The count the board knows for a state, or null while it does not know it. */
export function countOf(counts: CountsByState, state: WorklistRow['state']): number | null {
  return counts.find((entry) => entry.state === state)?.count ?? null;
}

/** A tile's figure as text: null while the count is unknown, never a zero standing in for it. */
export function tileFigure(counts: CountsByState, state: WorklistRow['state']): string | null {
  const count = countOf(counts, state);
  return count === null ? null : String(count);
}
