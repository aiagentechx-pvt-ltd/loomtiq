/** A gate visit, of which only the gate-in is needed to match a goods receipt. */
interface VisitInstant {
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

/**
 * Whether a goods receipt with this anchor was unloaded from a vehicle that came in before `visit`.
 * An anchor before every known gate-in (a clock mismatch, or a host without the list of visits)
 * proves no earlier vehicle, so the answer is no.
 */
export function isOfEarlierVisit(
  visit: VisitInstant,
  visitsOldestFirst: readonly VisitInstant[],
  anchor: Date,
): boolean {
  const ownVisit = visitOfReceipt(visitsOldestFirst, anchor);
  return ownVisit !== null && ownVisit.gateInAt.getTime() < visit.gateInAt.getTime();
}
