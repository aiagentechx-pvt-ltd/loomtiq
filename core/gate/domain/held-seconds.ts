const MILLIS_PER_SECOND = 1000;

/** Whole seconds a vehicle was held, up to its decision or to now. Clocks can differ, so never below zero. */
export function heldSeconds(stoppedAt: Date, until: Date): number {
  return Math.max(0, Math.floor((until.getTime() - stoppedAt.getTime()) / MILLIS_PER_SECOND));
}
