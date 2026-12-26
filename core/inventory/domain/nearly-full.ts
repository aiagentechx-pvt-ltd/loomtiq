/** What is used of a place's capacity: both are whole counts, not quantities of stock. */
export interface CapacityUse {
  readonly used: number;
  readonly capacityUnits: number;
}

const WHOLE_PERCENT = 100;

/** Whether the use reaches the percent of the capacity. Products of whole numbers keep it exact. */
export function isNearlyFull(
  { used, capacityUnits }: CapacityUse,
  nearlyFullPercent: number,
): boolean {
  return used * WHOLE_PERCENT >= nearlyFullPercent * capacityUnits;
}

/** Sorts the place with the larger share of its capacity in use first. */
export function byFullestFirst(a: CapacityUse, b: CapacityUse): number {
  return b.used * a.capacityUnits - a.used * b.capacityUnits;
}
