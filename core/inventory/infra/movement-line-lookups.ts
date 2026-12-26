import type { AppDatabase } from '@loomtiq/db';
import {
  findItemCopies,
  findItemVariantCopies,
  type ItemCopyRecord,
  type ItemVariantCopyRecord,
} from './item-copy-repository';
import { findLocations, type LocationRecord } from './location-repository';
import { findStockKeys, type StockKeyRecord } from './stock-key-repository';

interface MovementLinePlace {
  readonly locationId: string;
  readonly code: string;
  readonly status: string;
}

/** One end of a line as stock: its key, the lot and the handling unit on it, and the kind of place it is at. */
export interface MovementLineEnd {
  readonly stockKeyId: string;
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  readonly locationType: string;
}

export interface MovementLineRow {
  readonly lineId: string;
  readonly movementId: string;
  readonly lineNumber: number;
  readonly itemId: string;
  readonly itemCode: string;
  readonly itemName: string;
  readonly baseUnitId: string;
  readonly variant: { readonly id: string; readonly code: string; readonly label: string } | null;
  readonly fromEnd: MovementLineEnd;
  readonly toEnd: MovementLineEnd;
  readonly from: MovementLinePlace;
  readonly to: MovementLinePlace;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly baseQuantity: string;
}

export interface MovementLineRecord {
  readonly id: string;
  readonly movementId: string;
  readonly lineNumber: number;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly baseQuantity: string;
}

interface MovementLineLookups {
  readonly keys: ReadonlyMap<string, StockKeyRecord>;
  readonly places: ReadonlyMap<string, LocationRecord>;
  readonly items: ReadonlyMap<string, ItemCopyRecord>;
  readonly variants: ReadonlyMap<string, ItemVariantCopyRecord>;
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

async function loadMovementLineLookups(
  tx: AppDatabase,
  lines: readonly MovementLineRecord[],
): Promise<MovementLineLookups> {
  const keys = await findStockKeys(
    tx,
    uniqueIds(lines.flatMap((line) => [line.fromStockKeyId, line.toStockKeyId])),
  );
  const keyRecords = [...keys.values()];
  const places = await findLocations(tx, uniqueIds(keyRecords.map((key) => key.locationId)));
  const items = await findItemCopies(tx, uniqueIds(keyRecords.map((key) => key.itemId)));
  const variants = await findItemVariantCopies(
    tx,
    uniqueIds(keyRecords.flatMap((key) => (key.variantId === null ? [] : [key.variantId]))),
  );
  return { keys, places, items, variants };
}

function placeOf(
  lookups: MovementLineLookups,
  line: MovementLineRecord,
  stockKeyId: string,
): { place: MovementLinePlace; key: StockKeyRecord; end: MovementLineEnd } {
  const key = lookups.keys.get(stockKeyId);
  if (key === undefined) {
    throw new Error(`Movement line ${line.id} names stock key ${stockKeyId}, which was not found.`);
  }
  const location = lookups.places.get(key.locationId);
  if (location === undefined) {
    throw new Error(`Stock key ${key.id} names place ${key.locationId}, which was not found.`);
  }
  return {
    key,
    place: { locationId: location.id, code: location.code, status: key.status },
    end: {
      stockKeyId: key.id,
      lotId: key.lotId,
      handlingUnitId: key.handlingUnitId,
      locationType: location.locationType,
    },
  };
}

function variantOf(
  lookups: MovementLineLookups,
  line: MovementLineRecord,
  key: StockKeyRecord,
): MovementLineRow['variant'] {
  if (key.variantId === null) {
    return null;
  }
  const variant = lookups.variants.get(key.variantId);
  if (variant === undefined) {
    throw new Error(
      `Movement line ${line.id} names variant ${key.variantId}, which was not found.`,
    );
  }
  return { id: variant.id, code: variant.code, label: variant.label };
}

function lineRowOf(line: MovementLineRecord, lookups: MovementLineLookups): MovementLineRow {
  const from = placeOf(lookups, line, line.fromStockKeyId);
  const to = placeOf(lookups, line, line.toStockKeyId);
  const item = lookups.items.get(from.key.itemId);
  if (item === undefined) {
    throw new Error(`Movement line ${line.id} names item ${from.key.itemId}, which was not found.`);
  }
  const variant = variantOf(lookups, line, from.key);
  return {
    lineId: line.id,
    movementId: line.movementId,
    lineNumber: line.lineNumber,
    itemId: item.id,
    itemCode: item.code,
    itemName: item.name,
    baseUnitId: item.baseUnitId,
    variant,
    fromEnd: from.end,
    toEnd: to.end,
    from: from.place,
    to: to.place,
    quantityValue: line.quantityValue,
    quantityUnit: line.quantityUnit,
    baseQuantity: line.baseQuantity,
  };
}

/**
 * The lookups read the from-key's item and variant for the line. Every writer of
 * movement_line (storeMoveLedger and appendInboundLines, which every posting, reversal,
 * pack and production path goes through) builds the to-key from the from-key's item and
 * variant, so both ends always name the same item and variant.
 */
export async function lookUpMovementLines(
  tx: AppDatabase,
  lines: readonly MovementLineRecord[],
): Promise<MovementLineRow[]> {
  const lookups = await loadMovementLineLookups(tx, lines);
  return lines.map((line) => lineRowOf(line, lookups));
}
