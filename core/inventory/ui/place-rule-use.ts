/** A place is over capacity only when a limit is set and more units than that are in it. */
export function isOverCapacity(capacityUnits: number | null, used: number | undefined): boolean {
  return capacityUnits !== null && used !== undefined && used > capacityUnits;
}
