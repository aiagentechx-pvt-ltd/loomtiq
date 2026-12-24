import type { StockMovedEvent } from '@loomtiq/contracts';

/** The ids of master data and stock that the records of some events name, each once. */
export interface MasterIds {
  readonly itemIds: readonly string[];
  readonly variantIds: readonly string[];
  readonly lotIds: readonly string[];
  readonly partyIds: readonly string[];
  readonly locationIds: readonly string[];
}

const distinct = (ids: readonly (string | null)[]): string[] => [
  ...new Set(ids.filter((id) => id !== null)),
];

export function masterIdsOf(events: readonly Pick<StockMovedEvent, 'lines'>[]): MasterIds {
  const lines = events.flatMap((event) => event.lines);
  const ends = lines.flatMap(({ from, to }) => [from, to]);
  return {
    itemIds: distinct(lines.map(({ itemId }) => itemId)),
    variantIds: distinct(lines.map(({ variantId }) => variantId)),
    lotIds: distinct(ends.map(({ lotId }) => lotId)),
    partyIds: distinct(ends.map(({ ownerPartyId }) => ownerPartyId)),
    locationIds: distinct(ends.map(({ locationId }) => locationId)),
  };
}
