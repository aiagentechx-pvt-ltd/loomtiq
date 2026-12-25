import type { AppDatabase } from '@loomtiq/db';

/** An item of master data, active or not. Production never imports master data; the host looks it up. */
export interface ItemRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly baseUnit: string;
  readonly baseDecimals: number;
}

export interface ItemVariantRecord {
  readonly id: string;
  readonly itemId: string;
  readonly code: string;
  readonly label: string;
  readonly active: boolean;
}

/** A stock location. Orders are made at one of type `production`. */
export interface PlaceRecord {
  readonly id: string;
  readonly code: string;
  readonly branchId: string;
  readonly locationType: string;
  readonly active: boolean;
}

/** Records by id, in one call and in the caller's transaction. An unknown id is left out. */
type LookupByIds<Found> = (
  tx: AppDatabase,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, Found>>;

/** The host wires each port. They are optional because the module is registered before they all exist (#1516 to #1518): a command or a read that needs a missing one answers `port_not_wired`. */
export interface ProductionPorts {
  readonly lookupItems?: LookupByIds<ItemRecord>;
  readonly lookupVariants?: LookupByIds<ItemVariantRecord>;
  readonly lookupPlaces?: LookupByIds<PlaceRecord>;
}
