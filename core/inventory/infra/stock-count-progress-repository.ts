import { and, asc, eq, inArray, isNull, notExists, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampUpdate, type WriteStamp } from '@loomtiq/write';
import { balance, location, stockKey } from './schema';
import { findStockKeys } from './stock-key-repository';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from './stock-count-schema';

export interface StockCountRecord {
  readonly id: string;
  readonly branchId: string;
  readonly number: string;
  readonly state: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
}

export interface CountLineRecord {
  readonly id: string;
  readonly stockCountId: string;
  readonly lineNo: number;
  readonly stockKeyId: string;
  readonly itemId: string;
  readonly countedBase: string | null;
  readonly countedValue: string | null;
  readonly countedUnit: string | null;
}

export interface RecordedCountLine {
  readonly id: string;
  readonly countedValue: string;
  readonly countedUnit: string;
  readonly countedBase: string;
  readonly countedByName: string;
}

export interface StockWithoutLine {
  readonly stockKeyId: string;
  readonly placeCode: string;
}

export interface UncountedLine {
  readonly lineNo: number;
}

export interface StockCountStateChange {
  readonly state: string;
  readonly finishedAt?: Date;
  readonly finishedByName?: string;
  readonly cancelReasonCode?: string;
}

export interface CountLineToPost {
  readonly id: string;
  readonly lineNo: number;
  readonly stockKeyId: string;
  readonly itemId: string;
  readonly expectedBase: string;
  readonly countedBase: string | null;
  readonly countedById: string | null;
}

const POSTED_STATE = 'posted';

const countRecordColumns = {
  id: stockCount.id,
  branchId: stockCount.branchId,
  number: stockCount.number,
  state: stockCount.state,
  version: stockCount.version,
  updatedAt: stockCount.updatedAt,
  updatedBy: stockCount.updatedBy,
};

/** Holds the count header until the transaction ends. */
export async function lockStockCount(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockCountRecord | null> {
  const [row] = await tx
    .select(countRecordColumns)
    .from(stockCount)
    .where(eq(stockCount.id, stockCountId))
    .for('update');
  return row ?? null;
}

/** Named count lines with the item of each stock key, in one query. */
export async function findCountLines(
  tx: AppDatabase,
  lineIds: readonly string[],
): Promise<CountLineRecord[]> {
  if (lineIds.length === 0) {
    return [];
  }
  return tx
    .select({
      id: stockCountLine.id,
      stockCountId: stockCountLine.stockCountId,
      lineNo: stockCountLine.lineNo,
      stockKeyId: stockCountLine.stockKeyId,
      itemId: stockKey.itemId,
      countedBase: stockCountLine.countedBase,
      countedValue: stockCountLine.countedValue,
      countedUnit: stockCountLine.countedUnit,
    })
    .from(stockCountLine)
    .innerJoin(
      stockKey,
      and(
        eq(stockKey.tenantId, stockCountLine.tenantId),
        eq(stockKey.id, stockCountLine.stockKeyId),
      ),
    )
    .where(inArray(stockCountLine.id, [...lineIds]));
}

function countedCase(
  lines: readonly RecordedCountLine[],
  pick: (line: RecordedCountLine) => SQL | string,
) {
  return sql.join(
    [
      sql`case ${stockCountLine.id}`,
      ...lines.map((line) => sql`when ${line.id} then ${pick(line)}`),
      sql`end`,
    ],
    sql` `,
  );
}

/** Stores counted quantities on the named lines in one statement. */
export async function recordCountedLine(
  tx: AppDatabase,
  input: {
    stamp: WriteStamp;
    stockCountId: string;
    lines: readonly RecordedCountLine[];
  },
): Promise<void> {
  const { stamp, stockCountId, lines } = input;
  const first = lines[0];
  if (!first) {
    return;
  }
  await tx
    .update(stockCountLine)
    .set({
      // Bound values arrive untyped; a quantity column needs the cast, or Postgres reads them as text.
      countedValue: countedCase(lines, (line) => sql`${line.countedValue}::numeric`),
      countedUnit: countedCase(lines, (line) => line.countedUnit),
      countedBase: countedCase(lines, (line) => sql`${line.countedBase}::numeric`),
      countedById: stamp.actorId,
      countedByName: first.countedByName,
      countedAt: stamp.at,
      ...stampUpdate({ ...stamp, version: stamp.version }),
      version: sql`${stockCountLine.version} + 1`,
    })
    .where(
      and(
        eq(stockCountLine.stockCountId, stockCountId),
        inArray(
          stockCountLine.id,
          lines.map((line) => line.id),
        ),
      ),
    );
}

function itemsOfCount(tx: AppDatabase, stockCountId: string) {
  return tx
    .select({ id: stockCountItem.itemId })
    .from(stockCountItem)
    .where(eq(stockCountItem.stockCountId, stockCountId));
}

/** Stock keys on the count's places that the snapshot would take: on-hand above zero, item in scope. */
function snapshotEligibleKeys(tx: AppDatabase, stockCountId: string) {
  return tx
    .select({ stockKeyId: stockKey.id })
    .from(stockCountLocation)
    .innerJoin(
      stockKey,
      and(
        eq(stockKey.tenantId, stockCountLocation.tenantId),
        eq(stockKey.locationId, stockCountLocation.locationId),
      ),
    )
    .innerJoin(
      balance,
      and(
        eq(balance.tenantId, stockKey.tenantId),
        eq(balance.branchId, stockKey.branchId),
        eq(balance.stockKeyId, stockKey.id),
      ),
    )
    .where(
      and(
        eq(stockCountLocation.stockCountId, stockCountId),
        or(
          notExists(itemsOfCount(tx, stockCountId)),
          inArray(stockKey.itemId, itemsOfCount(tx, stockCountId)),
        ),
      ),
    )
    .groupBy(stockKey.id)
    .having(sql`sum(${balance.qtyBase}) > 0`);
}

/**
 * One stock key on a scope place that the snapshot would take but that has no count line, or null.
 * A set difference, not an anti-join: row-level security makes the planner expect one row, and a
 * per-key anti-join then scans every line of the count for every key (64 s at 5,000 lines).
 */
export async function findStockWithoutLine(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockWithoutLine | null> {
  const countedKeys = tx
    .select({ stockKeyId: stockCountLine.stockKeyId })
    .from(stockCountLine)
    .where(eq(stockCountLine.stockCountId, stockCountId));
  const [missing] = await snapshotEligibleKeys(tx, stockCountId)
    .except(countedKeys)
    .orderBy(asc(sql`1`))
    .limit(1);
  if (!missing) {
    return null;
  }
  const [place] = await tx
    .select({ placeCode: location.code })
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(eq(stockKey.id, missing.stockKeyId));
  return { stockKeyId: missing.stockKeyId, placeCode: place?.placeCode ?? '' };
}

/** Line numbers of this count that still have no counted quantity, in line order. */
export async function findUncountedLines(
  tx: AppDatabase,
  stockCountId: string,
): Promise<UncountedLine[]> {
  return tx
    .select({ lineNo: stockCountLine.lineNo })
    .from(stockCountLine)
    .where(and(eq(stockCountLine.stockCountId, stockCountId), isNull(stockCountLine.countedBase)))
    .orderBy(asc(stockCountLine.lineNo));
}

/** Moves the count, only if the stored version is still the one read. */
export async function changeStockCountState(
  tx: AppDatabase,
  input: {
    current: StockCountRecord;
    stamp: WriteStamp;
    next: StockCountStateChange;
  },
): Promise<'conflict' | 'ok'> {
  const { current, stamp, next } = input;
  const updated = await tx
    .update(stockCount)
    .set({
      state: next.state,
      ...(next.finishedAt === undefined ? {} : { finishedAt: next.finishedAt }),
      ...(next.finishedByName === undefined ? {} : { finishedByName: next.finishedByName }),
      ...(next.cancelReasonCode === undefined ? {} : { cancelReasonCode: next.cancelReasonCode }),
      ...stampUpdate({ ...stamp, version: current.version + 1 }),
    })
    .where(and(eq(stockCount.id, current.id), eq(stockCount.version, current.version)))
    .returning({ id: stockCount.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Every line of the count with the item of its stock key, in one query. */
export async function findLinesToPost(
  tx: AppDatabase,
  stockCountId: string,
): Promise<CountLineToPost[]> {
  // Lines first, then their keys by id: a join here lets row-level security estimates turn the
  // key lookup into a per-line scan of every key (25M rows filtered at 5,000 lines).
  const lines = await tx
    .select({
      id: stockCountLine.id,
      lineNo: stockCountLine.lineNo,
      stockKeyId: stockCountLine.stockKeyId,
      expectedBase: stockCountLine.expectedBase,
      countedBase: stockCountLine.countedBase,
      countedById: stockCountLine.countedById,
    })
    .from(stockCountLine)
    .where(eq(stockCountLine.stockCountId, stockCountId))
    .orderBy(asc(stockCountLine.lineNo));
  const keys = await findStockKeys(
    tx,
    lines.map((line) => line.stockKeyId),
  );
  return lines.map((line) => {
    const key = keys.get(line.stockKeyId);
    if (!key) {
      throw new Error(
        `Count line ${line.id} names stock key ${line.stockKeyId}, which does not exist.`,
      );
    }
    return { ...line, itemId: key.itemId };
  });
}

/** Marks the count posted, only if the stored version is still the one read. */
export async function markStockCountPosted(
  tx: AppDatabase,
  input: {
    current: StockCountRecord;
    stamp: WriteStamp;
    postedOn: string;
    postedByName: string;
  },
): Promise<'conflict' | 'ok'> {
  const { current, stamp, postedOn, postedByName } = input;
  const updated = await tx
    .update(stockCount)
    .set({
      state: POSTED_STATE,
      postedOn,
      postedAt: stamp.at,
      postedByName,
      ...stampUpdate({ ...stamp, version: current.version + 1 }),
    })
    .where(and(eq(stockCount.id, current.id), eq(stockCount.version, current.version)))
    .returning({ id: stockCount.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Stores every posted movement id of the count in one update. */
export async function setPostedMovements(
  tx: AppDatabase,
  input: {
    stockCountId: string;
    stamp: WriteStamp;
    movementIds: readonly string[];
  },
): Promise<void> {
  await tx
    .update(stockCount)
    .set({
      postedMovementIds: [...input.movementIds],
      updatedBy: input.stamp.actorId,
      updatedAt: input.stamp.at,
    })
    .where(eq(stockCount.id, input.stockCountId));
}

/** Turns the freeze off on every place of the count, in one statement. */
export async function releaseCountFreeze(
  tx: AppDatabase,
  input: { stockCountId: string; stamp: WriteStamp },
): Promise<void> {
  await tx
    .update(stockCountLocation)
    .set({
      freezing: false,
      updatedBy: input.stamp.actorId,
      updatedAt: input.stamp.at,
      version: sql`${stockCountLocation.version} + 1`,
    })
    .where(eq(stockCountLocation.stockCountId, input.stockCountId));
}
