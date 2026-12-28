/** A gate visit, of which only the gate-in is needed to match a goods receipt. */
export interface VisitInstant {
  readonly gateInAt: Date;
}

/**
 * The latest visit whose gate-in is not after the anchor, or null when none is.
 * Visits arrive oldest gate-in first. A gate-in at the same instant as the anchor counts.
 */
export function visitOfReceipt<T extends VisitInstant>(
  visitsOldestFirst: readonly T[],
  anchor: Date,
): T | null {
  let chosen: T | null = null;
  for (const visit of visitsOldestFirst) {
    if (visit.gateInAt.getTime() > anchor.getTime()) {
      break;
    }
    chosen = visit;
  }
  return chosen;
}
