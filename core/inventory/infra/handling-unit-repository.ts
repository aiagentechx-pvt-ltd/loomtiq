import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { MAX_CONTAINMENT_CHAIN } from '../domain/tracking-pack';
import { readOnHandByKey } from './balance-repository';
import { handlingUnit } from './handling-unit-schema';
import { stockKey } from './schema';

/** A handling unit to find by code, or to insert when that code is new. */
export interface HandlingUnitToStore {
  branchId: string;
  code: string;
  typeKey: string;
  /** The unit it is made inside. That code must be in the same call, with no parent of its own. */
  parentCode: string | null;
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

/**
 * First code wins. Parents are inserted before the units that name them, so each batch is by code
 * but the outer batch comes first. Two postings that make crossing trees of new codes can still
 * deadlock; PostgreSQL reports that as 40P01 and the write pipeline retries or refuses.
 */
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

function newHandlingUnitRow(
  stamp: WriteStamp,
  entry: HandlingUnitToStore,
  parents: ReadonlyMap<string, StoredHandlingUnit>,
) {
  return {
    id: uuidv7(),
    ...stampInsert(stamp),
    branchId: entry.branchId,
    code: entry.code,
    typeKey: entry.typeKey,
    parentHandlingUnitId: parentIdOf(entry, parents),
  };
}

function parentIdOf(
  entry: HandlingUnitToStore,
  parents: ReadonlyMap<string, StoredHandlingUnit>,
): string | null {
  if (entry.parentCode === null) {
    return null;
  }
  const parent = parents.get(entry.parentCode);
  if (!parent) {
    throw new Error(
      `Handling unit ${entry.code} names parent ${entry.parentCode}, not in the call.`,
    );
  }
  return parent.id;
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
 * in the same call is not inserted again (the first entry wins), and a conflict leaves
 * the stored row, with the branch and parent it was made with. Units with no parent go
 * first, so a unit made here is inserted with its parent's id; a stored unit keeps its own.
 */
export async function findOrCreateHandlingUnits(
  tx: AppDatabase,
  stamp: WriteStamp,
  units: readonly HandlingUnitToStore[],
): Promise<ReadonlyMap<string, StoredHandlingUnit>> {
  const ordered = dedupedUnits(units);
  const outer = await storeUnits(tx, stamp, {
    entries: ordered.filter((entry) => entry.parentCode === null),
    parents: new Map(),
  });
  const inner = await storeUnits(tx, stamp, {
    entries: ordered.filter((entry) => entry.parentCode !== null),
    parents: outer,
  });
  return new Map([...outer, ...inner]);
}

async function storeUnits(
  tx: AppDatabase,
  stamp: WriteStamp,
  batch: {
    entries: readonly HandlingUnitToStore[];
    parents: ReadonlyMap<string, StoredHandlingUnit>;
  },
): Promise<ReadonlyMap<string, StoredHandlingUnit>> {
  const { entries, parents } = batch;
  if (entries.length === 0) {
    return new Map();
  }
  const inserted = await tx
    .insert(handlingUnit)
    .values(entries.map((entry) => newHandlingUnitRow(stamp, entry, parents)))
    .onConflictDoNothing({ target: [handlingUnit.tenantId, handlingUnit.code] })
    .returning({ id: handlingUnit.id });
  const madeIds = new Set(inserted.map((row) => row.id));
  const rows = await tx
    .select()
    .from(handlingUnit)
    .where(and(eq(handlingUnit.tenantId, stamp.tenantId), codesMatch(entries)));
  return storedByCode(entries, rows, madeIds);
}

/**
 * Locks the units in id order, before any balance. A single-table query: Drizzle's
 * `for('update', { of })` writes a schema-qualified OF that PostgreSQL refuses.
 * `no key update`, not `update`: a child or attribute value inserted earlier in the posting
 * holds a key-share lock on the unit, which `update` would wait on in another posting.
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
    .for('no key update');
}

/**
 * Sets the parent of locked units in one statement: only `parent_handling_unit_id` changes, never
 * `branch_id` (a unit moves only inside its branch). Each row's version goes up by one.
 */
export async function setHandlingUnitParent(
  tx: AppDatabase,
  stamp: WriteStamp,
  change: {
    readonly handlingUnitIds: readonly string[];
    readonly parentHandlingUnitId: string | null;
  },
): Promise<void> {
  if (change.handlingUnitIds.length === 0) {
    return;
  }
  const updated = await tx
    .update(handlingUnit)
    .set({
      parentHandlingUnitId: change.parentHandlingUnitId,
      ...stampUpdate(stamp),
      version: sql`${handlingUnit.version} + 1`,
    })
    .where(inArray(handlingUnit.id, [...change.handlingUnitIds]))
    .returning({ id: handlingUnit.id });
  if (updated.length !== change.handlingUnitIds.length) {
    throw new Error(
      `Handling units ${change.handlingUnitIds.join(', ')} were locked, but ${updated.length} were updated.`,
    );
  }
}

/** A handling unit and the unit it sits in. */
export interface HandlingUnitNode {
  readonly id: string;
  readonly branchId: string;
  readonly code: string;
  readonly typeKey: string;
  readonly parentHandlingUnitId: string | null;
}

const nodeColumns = {
  id: handlingUnit.id,
  branchId: handlingUnit.branchId,
  code: handlingUnit.code,
  typeKey: handlingUnit.typeKey,
  parentHandlingUnitId: handlingUnit.parentHandlingUnitId,
};

function refuseDeeperTree(level: number, unitIds: readonly string[]): void {
  if (level > MAX_CONTAINMENT_CHAIN) {
    throw new Error(
      `Handling units ${unitIds.join(', ')} sit deeper than ${MAX_CONTAINMENT_CHAIN} levels.`,
    );
  }
}

/** Which column a level is matched on, and the ids the next level starts from. */
interface TreeWalk {
  readonly matchedOn: typeof handlingUnit.id | typeof handlingUnit.parentHandlingUnitId;
  readonly nextIds: (fresh: readonly HandlingUnitNode[], found: ReadonlySet<string>) => string[];
}

/** One query per level of the tree, at most five; a deeper tree throws. */
async function walkTree(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
  walk: TreeWalk,
): Promise<Map<string, HandlingUnitNode>> {
  const found = new Map<string, HandlingUnitNode>();
  let level = [...new Set(handlingUnitIds)];
  for (let depth = 1; level.length > 0; depth += 1) {
    refuseDeeperTree(depth, level);
    const rows = await tx
      .select(nodeColumns)
      .from(handlingUnit)
      .where(inArray(walk.matchedOn, level));
    const fresh = rows.filter((row) => !found.has(row.id));
    fresh.forEach((row) => found.set(row.id, row));
    level = walk.nextIds(fresh, new Set(found.keys()));
  }
  return found;
}

/** One query for the units with these ids, by id. An unknown id, or another tenant's, is absent. */
export async function findHandlingUnits(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<Map<string, HandlingUnitNode>> {
  if (handlingUnitIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select(nodeColumns)
    .from(handlingUnit)
    .where(inArray(handlingUnit.id, [...handlingUnitIds]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** One query for the stored units with exactly these codes, of any branch. A code that is not stored is absent. */
export async function findHandlingUnitsByCode(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<HandlingUnitNode[]> {
  if (codes.length === 0) {
    return [];
  }
  return tx
    .select(nodeColumns)
    .from(handlingUnit)
    .where(inArray(handlingUnit.code, [...codes]));
}

/** Reads the units and every unit above them. */
export function readUnitsAndParents(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<Map<string, HandlingUnitNode>> {
  return walkTree(tx, handlingUnitIds, {
    matchedOn: handlingUnit.id,
    nextIds: (fresh, found) =>
      [...new Set(fresh.flatMap((row) => row.parentHandlingUnitId ?? []))].filter(
        (id) => !found.has(id),
      ),
  });
}

/** Reads every unit nested in the given ones. */
export function readNestedUnits(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<Map<string, HandlingUnitNode>> {
  return walkTree(tx, handlingUnitIds, {
    matchedOn: handlingUnit.parentHandlingUnitId,
    nextIds: (fresh) => fresh.map((row) => row.id),
  });
}

/** A stock key directly in a unit whose on-hand is not zero, its place and its on-hand. */
export interface HandlingUnitContentKey {
  readonly stockKeyId: string;
  readonly handlingUnitId: string;
  readonly locationId: string;
  readonly onHand: string;
}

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
  return keys.flatMap(({ stockKeyId, handlingUnitId, locationId }) => {
    const keyOnHand = onHand.get(stockKeyId) ?? '0';
    return handlingUnitId !== null && compareDecimal(keyOnHand, '0') !== 0
      ? [{ stockKeyId, handlingUnitId, locationId, onHand: keyOnHand }]
      : [];
  });
}
