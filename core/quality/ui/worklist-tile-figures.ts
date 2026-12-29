import type { WorklistPage, WorklistRow, WorklistSummary } from '@loomtiq/contracts';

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

const MINUTES_PER_HOUR = 60;

/** The median turnaround as hours when it is a whole number of hours, otherwise as minutes. */
export function turnaroundFigure(medianMinutes: number | null): string | null {
  if (medianMinutes === null) {
    return null;
  }
  if (medianMinutes % MINUTES_PER_HOUR === 0) {
    return `${String(medianMinutes / MINUTES_PER_HOUR)} h`;
  }
  return `${String(medianMinutes)} min`;
}

/** The oldest overdue request's number, or null when none is overdue. */
export function oldestOverdueName(summary: WorklistSummary): string | null {
  return summary.oldestOverdue?.number ?? null;
}
