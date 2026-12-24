import { itemMasterMessages } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findItemCopies, type ItemCopyRecord } from '../infra/item-copy-repository';
import { findLocations, type LocationRecord } from '../infra/location-repository';
import { findStockKeys, type StockKeyRecord } from '../infra/stock-key-repository';
import { refuse } from './line-support';
import type { InventoryPorts } from './ports';

export const LOCATION_NOT_FOUND = 'The location was not found in this branch.';
export const LOCATION_INACTIVE = 'The location is inactive. Choose an active one.';
export const KEY_NOT_FOUND = 'The stock key was not found in this branch.';

/** What a posting names on its lines; keys bring their own items and places. */
export interface PostingLookupRequest {
  readonly stockKeyIds: readonly string[];
  readonly itemIds: readonly string[];
  readonly locationIds: readonly string[];
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/**
 * What a posting reads before its line loop: the stock keys, the item copies and places of the
 * lines and keys, and the unit code of every base unit. The getters refuse as the per-line reads did.
 */
export class PostingLookups {
  constructor(
    private readonly found: {
      readonly keys: ReadonlyMap<string, StockKeyRecord>;
      readonly items: ReadonlyMap<string, ItemCopyRecord>;
      readonly places: ReadonlyMap<string, LocationRecord>;
      readonly unitCodes: ReadonlyMap<string, string>;
    },
  ) {}

  /** Unit code by unit id, for the base unit of every item read. */
  get unitCodes(): ReadonlyMap<string, string> {
    return this.found.unitCodes;
  }

  stockKey(stockKeyId: string): StockKeyRecord | undefined {
    return this.found.keys.get(stockKeyId);
  }

  /**
   * The item copy, if there is one. The contract allows ids in any case and the database gives them in
   * lower case. `activeItem` still takes the id only as the database gives it.
   */
  itemOf(itemId: string): ItemCopyRecord | undefined {
    return this.found.items.get(itemId.toLowerCase());
  }

  itemOfKey(stockKeyId: string): ItemCopyRecord | undefined {
    const key = this.found.keys.get(stockKeyId);
    return key && this.found.items.get(key.itemId);
  }

  location(locationId: string): LocationRecord | undefined {
    return this.found.places.get(locationId);
  }

  /** An active item copy, or a refusal naming the field. */
  activeItem(itemId: string, field: string): ItemCopyRecord {
    const item = this.found.items.get(itemId);
    if (!item) {
      return refuse(`${field}.itemId`, itemMasterMessages.itemNotFound, itemId);
    }
    if (!item.active) {
      return refuse(`${field}.itemId`, itemMasterMessages.itemInactive, itemId);
    }
    return item;
  }

  /** An active physical location on this branch, or a refusal. */
  branchTargetLocation(lookup: { branchId: string; locationId: string }): LocationRecord {
    const target = this.found.places.get(lookup.locationId);
    if (!target || target.branchId !== lookup.branchId) {
      return refuse('toLocationId', LOCATION_NOT_FOUND, lookup.locationId);
    }
    if (!target.active) {
      return refuse('toLocationId', LOCATION_INACTIVE, lookup.locationId);
    }
    return target;
  }

  /** The from key in this branch and its item copy, or a refusal. */
  fromStockKey(lookup: { branchId: string; stockKeyId: string; field: string }): {
    key: StockKeyRecord;
    item: ItemCopyRecord;
  } {
    const { branchId, stockKeyId, field } = lookup;
    const key = this.found.keys.get(stockKeyId);
    if (!key || key.branchId !== branchId) {
      return refuse(`${field}.stockKeyId`, KEY_NOT_FOUND, stockKeyId);
    }
    const item = this.found.items.get(key.itemId);
    if (!item) {
      throw new Error(`Stock key ${key.id} names an item that is not visible.`);
    }
    return { key, item };
  }

  /** The from key in this branch, its item copy, and the location it sits on. */
  stockKeyWithPlace(lookup: { branchId: string; stockKeyId: string; field: string }): {
    key: StockKeyRecord;
    item: ItemCopyRecord;
    place: LocationRecord;
  } {
    const { key, item } = this.fromStockKey(lookup);
    const place = this.found.places.get(key.locationId);
    if (!place) {
      throw new Error(`Stock key ${key.id} names a location that is not visible.`);
    }
    return { key, item, place };
  }
}

/** Reads the keys first, then the items and places of the lines and keys, then every unit code. */
export async function loadPostingLookups(
  tx: AppDatabase,
  ports: InventoryPorts,
  wanted: PostingLookupRequest,
): Promise<PostingLookups> {
  const keys = await findStockKeys(tx, unique(wanted.stockKeyIds));
  const keyRecords = [...keys.values()];
  const items = await findItemCopies(
    tx,
    unique([...wanted.itemIds, ...keyRecords.map((key) => key.itemId)]),
  );
  const places = await findLocations(
    tx,
    unique([...wanted.locationIds, ...keyRecords.map((key) => key.locationId)]),
  );
  const baseUnitIds = unique([...items.values()].map((item) => item.baseUnitId));
  const unitCodes: ReadonlyMap<string, string> =
    baseUnitIds.length === 0 ? new Map() : await ports.unitCodes(tx, baseUnitIds);
  return new PostingLookups({ keys, items, places, unitCodes });
}
