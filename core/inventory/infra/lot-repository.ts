import { and, eq, inArray, or, type SQL } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { ExpirySource } from '../domain/lot-expiry';
import { lot } from './schema';

/** A lot to find by item and code, or to insert when that pair is new. */
export interface LotToStore {
  itemId: string;
  code: string;
  originPartyId: string | null;
  originLotCode: string | null;
  manufactureDate: string | null;
  expiryDate: string | null;
  /** Where the expiry date came from. Null without an expiry date. */
  expirySource: ExpirySource | null;
  retestDate: string | null;
}

/** The stored lot, and whether this call inserted it. */
export interface StoredLot {
  id: string;
  itemId: string;
  code: string;
  originPartyId: string | null;
  originLotCode: string | null;
  manufactureDate: string | null;
  expiryDate: string | null;
  retestDate: string | null;
  made: boolean;
}

function compareItemThenCode(left: LotToStore, right: LotToStore): number {
  if (left.itemId < right.itemId) {
    return -1;
  }
  if (left.itemId > right.itemId) {
    return 1;
  }
  if (left.code < right.code) {
    return -1;
  }
  if (left.code > right.code) {
    return 1;
  }
  return 0;
}

/** First pair wins. Insert order is item id, then code, so two callers cannot deadlock. */
function dedupedLots(lots: readonly LotToStore[]): LotToStore[] {
  const seen = new Map<string, Set<string>>();
  const kept: LotToStore[] = [];
  for (const entry of lots) {
    let codes = seen.get(entry.itemId);
    if (!codes) {
      codes = new Set();
      seen.set(entry.itemId, codes);
    }
    if (codes.has(entry.code)) {
      continue;
    }
    codes.add(entry.code);
    kept.push(entry);
  }
  kept.sort(compareItemThenCode);
  return kept;
}

function newLotRow(stamp: WriteStamp, entry: LotToStore) {
  return {
    id: uuidv7(),
    ...stampInsert(stamp),
    itemId: entry.itemId,
    code: entry.code,
    originPartyId: entry.originPartyId,
    originLotCode: entry.originLotCode,
    manufactureDate: entry.manufactureDate,
    expiryDate: entry.expiryDate,
    expirySource: entry.expirySource,
    retestDate: entry.retestDate,
  };
}

/** What names a lot: one item has a code only once. */
export type LotName = Pick<LotToStore, 'itemId' | 'code'>;

export function matchesLotNames(entries: readonly LotName[]): SQL {
  const matches: SQL[] = [];
  for (const entry of entries) {
    const match = and(eq(lot.itemId, entry.itemId), eq(lot.code, entry.code));
    if (match) {
      matches.push(match);
    }
  }
  const combined = or(...matches);
  if (!combined) {
    throw new Error('There is no lot pair to read.');
  }
  return combined;
}

function toStoredLot(row: typeof lot.$inferSelect, made: boolean): StoredLot {
  return {
    id: row.id,
    itemId: row.itemId,
    code: row.code,
    originPartyId: row.originPartyId,
    originLotCode: row.originLotCode,
    manufactureDate: row.manufactureDate,
    expiryDate: row.expiryDate,
    retestDate: row.retestDate,
    made,
  };
}

function storedByItemAndCode(
  ordered: readonly LotToStore[],
  rows: readonly (typeof lot.$inferSelect)[],
  madeIds: ReadonlySet<string>,
): Map<string, Map<string, StoredLot>> {
  const byPair = new Map<string, Map<string, StoredLot>>();
  for (const row of rows) {
    let byCode = byPair.get(row.itemId);
    if (!byCode) {
      byCode = new Map();
      byPair.set(row.itemId, byCode);
    }
    byCode.set(row.code, toStoredLot(row, madeIds.has(row.id)));
  }
  const result = new Map<string, Map<string, StoredLot>>();
  for (const entry of ordered) {
    const stored = byPair.get(entry.itemId)?.get(entry.code);
    if (!stored) {
      throw new Error(
        `Lot ${entry.code} for item ${entry.itemId} was not visible after the insert.`,
      );
    }
    let byCode = result.get(entry.itemId);
    if (!byCode) {
      byCode = new Map();
      result.set(entry.itemId, byCode);
    }
    byCode.set(entry.code, stored);
  }
  return result;
}

/**
 * Finds each lot by item and code, or inserts it. One pair is one lot: a repeat
 * in the same call is not inserted again, and a conflict leaves the stored row.
 */
export async function findOrCreateLots(
  tx: AppDatabase,
  stamp: WriteStamp,
  lots: readonly LotToStore[],
): Promise<ReadonlyMap<string, ReadonlyMap<string, StoredLot>>> {
  const ordered = dedupedLots(lots);
  if (ordered.length === 0) {
    return new Map();
  }
  const inserted = await tx
    .insert(lot)
    .values(ordered.map((entry) => newLotRow(stamp, entry)))
    .onConflictDoNothing({ target: [lot.tenantId, lot.itemId, lot.code] })
    .returning({ id: lot.id });
  const madeIds = new Set(inserted.map((row) => row.id));
  const rows = await tx
    .select()
    .from(lot)
    .where(and(eq(lot.tenantId, stamp.tenantId), matchesLotNames(ordered)));
  return storedByItemAndCode(ordered, rows, madeIds);
}

/** One query for the lots with these ids, by id. An unknown id, or another tenant's, is absent. */
export async function findLots(
  tx: AppDatabase,
  lotIds: readonly string[],
): Promise<Map<string, StoredLot>> {
  if (lotIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(lot)
    .where(inArray(lot.id, [...lotIds]));
  return new Map(rows.map((row) => [row.id, toStoredLot(row, false)]));
}

/** One query for the stored lots of these items and codes. A pair that is not stored is absent. */
export async function findLotsByItemAndCode(
  tx: AppDatabase,
  names: readonly LotName[],
): Promise<StoredLot[]> {
  if (names.length === 0) {
    return [];
  }
  const rows = await tx.select().from(lot).where(matchesLotNames(names));
  return rows.map((row) => toStoredLot(row, false));
}
