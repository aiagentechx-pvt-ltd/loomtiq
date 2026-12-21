import { uuidv7 } from '@loomtiq/db';
import { qty, receiveStockAt, seedItem, seedLocation, unitCodeOf } from './inventory-fixtures';

export const WHOLE_UNIT = 'NAR';
export const LEGACY_UNIT = 'KGM';
export const OLD_FRACTION = '10.5';
export const BUSINESS_DATE = '2026-12-21';

/** Whole stock of a unit with 0 decimals, and two places to move it between. */
export async function wholeStock() {
  const itemId = await seedItem({ unit: WHOLE_UNIT });
  const storage = await seedLocation('storage');
  const other = await seedLocation('storage');
  const floor = await seedLocation('production');
  const received = await receiveStockAt(itemId, storage, qty('10', WHOLE_UNIT));
  const keyId = received.data.lines[0]?.toStockKeyId ?? '';
  return { itemId, storage, other, floor, keyId };
}

/**
 * Stock that was posted when the unit still allowed a fraction: it is received in a unit with
 * decimals, then the item's base unit becomes a whole unit, as old data reads today.
 */
export async function oldFractionalStock(storage: string) {
  const known = new Set(unitCodeOf.keys());
  const itemId = await seedItem({ unit: LEGACY_UNIT });
  const received = await receiveStockAt(itemId, storage, qty(OLD_FRACTION, LEGACY_UNIT));
  for (const unitId of unitCodeOf.keys()) {
    if (!known.has(unitId)) {
      unitCodeOf.set(unitId, WHOLE_UNIT);
    }
  }
  return {
    itemId,
    keyId: received.data.lines[0]?.toStockKeyId ?? '',
    movementId: received.data.movementId,
  };
}

export function lineBody(lines: unknown[], overrides: Record<string, unknown> = {}) {
  return { commandId: uuidv7(), businessDate: BUSINESS_DATE, lines, ...overrides };
}

export type WholeStock = Awaited<ReturnType<typeof wholeStock>>;
