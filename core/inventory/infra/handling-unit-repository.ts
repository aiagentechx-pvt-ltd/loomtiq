import { and, asc, eq, inArray, or, type SQL } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { readOnHandByKey } from './balance-repository';
import { handlingUnit } from './handling-unit-schema';
import { stockKey } from './schema';

/** A handling unit to find by code, or to insert when that code is new. */
export interface HandlingUnitToStore {
  branchId: string;
  code: string;
  typeKey: string;
  parentHandlingUnitId: string | null;
}

/** The stored handling unit, and whether this call inserted it. */
export interface StoredHandlingUnit {
  id: string;
  branchId: string;
  code: string;
  typeKey: string;
  parentHandlingUnitId: string | null;
  made: boolean;
}

function compareCode(left: HandlingUnitToStore, right: HandlingUnitToStore): number {
  if (left.code < right.code) {
    return -1;
  }
  if (left.code > right.code) {
    return 1;
  }
  return 0;
}

/** First code wins. Insert order is code, so two callers cannot deadlock. */
function dedupedUnits(units: readonly HandlingUnitToStore[]): HandlingUnitToStore[] {
  const seen = new Set<string>();
  const kept: HandlingUnitToStore[] = [];
  for (const entry of units) {
    if (seen.has(entry.code)) {
      continue;
    }
    seen.add(entry.code);
    kept.push(entry);
  }
  kept.sort(compareCode);
  return kept;
}

function newHandlingUnitRow(stamp: WriteStamp, entry: HandlingUnitToStore) {
  return {
    id: uuidv7(),
    ...stampInsert(stamp),
    branchId: entry.branchId,
    code: entry.code,
    typeKey: entry.typeKey,
    parentHandlingUnitId: entry.parentHandlingUnitId,
  };
}

function codesMatch(entries: readonly HandlingUnitToStore[]): SQL {
  const matches: SQL[] = [];
  for (const entry of entries) {
    matches.push(eq(handlingUnit.code, entry.code));
  }
  const combined = or(...matches);
  if (!combined) {
    throw new Error('findOrCreateHandlingUnits has no code to read.');
  }
  return combined;
}

function toStoredUnit(row: typeof handlingUnit.$inferSelect, made: boolean): StoredHandlingUnit {
  return {
    id: row.id,
    branchId: row.branchId,
    code: row.code,
    typeKey: row.typeKey,
    parentHandlingUnitId: row.parentHandlingUnitId,
    made,
  };
}

function storedByCode(
  ordered: readonly HandlingUnitToStore[],
  rows: readonly (typeof handlingUnit.$inferSelect)[],
  madeIds: ReadonlySet<string>,
): Map<string, StoredHandlingUnit> {
  const byCode = new Map<string, StoredHandlingUnit>();
  for (const row of rows) {
    byCode.set(row.code, toStoredUnit(row, madeIds.has(row.id)));
  }
  const result = new Map<string, StoredHandlingUnit>();
  for (const entry of ordered) {
    const stored = byCode.get(entry.code);
    if (!stored) {
      throw new Error(`Handling unit ${entry.code} was not visible after the insert.`);
    }
    result.set(entry.code, stored);
  }
  return result;
}

/**
 * Finds each handling unit by code, or inserts it. One code is one unit: a repeat
 * in the same call is not inserted again, and a conflict leaves the stored row,
 * with the branch it was made in.
 */
export async function findOrCreateHandlingUnits(
  tx: AppDatabase,
  stamp: WriteStamp,
  units: readonly HandlingUnitToStore[],
): Promise<ReadonlyMap<string, StoredHandlingUnit>> {
  const ordered = dedupedUnits(units);
  if (ordered.length === 0) {
    return new Map();
  }
  const inserted = await tx
    .insert(handlingUnit)
    .values(ordered.map((entry) => newHandlingUnitRow(stamp, entry)))
    .onConflictDoNothing({ target: [handlingUnit.tenantId, handlingUnit.code] })
    .returning({ id: handlingUnit.id });
  const madeIds = new Set(inserted.map((row) => row.id));
  const rows = await tx
    .select()
    .from(handlingUnit)
    .where(and(eq(handlingUnit.tenantId, stamp.tenantId), codesMatch(ordered)));
  return storedByCode(ordered, rows, madeIds);
}

/**
 * Locks the units in id order, before any balance. A single-table query: Drizzle's
 * `for('update', { of })` writes a schema-qualified OF that PostgreSQL refuses.
 */
export async function lockHandlingUnits(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<void> {
  if (handlingUnitIds.length === 0) {
    return;
  }
  await tx
    .select({ id: handlingUnit.id })
    .from(handlingUnit)
    .where(inArray(handlingUnit.id, [...handlingUnitIds]))
    .orderBy(asc(handlingUnit.id))
    .for('update');
}

/** A stock key directly in a unit whose on-hand is not zero, and its place. */
export interface HandlingUnitContentKey {
  readonly stockKeyId: string;
  readonly handlingUnitId: string;
  readonly locationId: string;
}

/** A decimal string with no digit from 1 to 9 is zero. */
const NON_ZERO = /[1-9]/;

/** One read of the units' keys, then one on-hand lookup; no join that grows with the lines. */
export async function readHandlingUnitContents(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<HandlingUnitContentKey[]> {
  if (handlingUnitIds.length === 0) {
    return [];
  }
  const keys = await tx
    .select({
      stockKeyId: stockKey.id,
      handlingUnitId: stockKey.handlingUnitId,
      locationId: stockKey.locationId,
    })
    .from(stockKey)
    .where(inArray(stockKey.handlingUnitId, [...handlingUnitIds]));
  const onHand = await readOnHandByKey(
    tx,
    keys.map((key) => key.stockKeyId),
  );
  return keys.flatMap(({ stockKeyId, handlingUnitId, locationId }) =>
    handlingUnitId !== null && NON_ZERO.test(onHand.get(stockKeyId) ?? '0')
      ? [{ stockKeyId, handlingUnitId, locationId }]
      : [],
  );
}
