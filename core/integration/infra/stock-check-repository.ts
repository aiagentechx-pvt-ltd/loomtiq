import { and, asc, desc, eq, exists, gt, notExists } from 'drizzle-orm';
import type { StockCheck } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { run } from './delivery-schema';
import { insertInChunks } from './insert-in-chunks';
import { stockCheck, stockCheckLine, stockSnapshot } from './reconciliation-schema';
import { connection } from './schema';

export interface NewStockCheck {
  readonly branchId: string;
  readonly connectionId: string;
  readonly snapshotId: string;
  readonly trigger: StockCheck['trigger'];
  readonly totals: StockCheck['totals'];
  readonly rows: StockCheck['rows'];
  /** Its instant is the check. */
  readonly stamp: WriteStamp;
}

/** Stores the check, its lines and its finished run. Returns the check's id. */
export async function insertStockCheck(
  tx: AppDatabase,
  { branchId, connectionId, snapshotId, trigger, totals, rows, stamp }: NewStockCheck,
): Promise<string> {
  const checkId = uuidv7();
  const standard = { ...stampInsert({ ...stamp, version: 1 }), branchId };
  await tx.insert(stockCheck).values({
    ...standard,
    ...totals,
    id: checkId,
    connectionId,
    snapshotId,
    checkedAt: stamp.at,
    trigger,
  });
  await insertInChunks(rows, (chunk) =>
    tx.insert(stockCheckLine).values(
      chunk.map(({ itemCode, locationCode, here, there, difference, result }) => ({
        ...standard,
        id: uuidv7(),
        checkId,
        itemCode,
        locationCode,
        hereValue: here?.value,
        hereUnit: here?.unit,
        thereValue: there?.value,
        thereUnit: there?.unit,
        differenceValue: difference?.value,
        result,
      })),
    ),
  );
  // Stored finished, so a check never waits for a sending run of the connection.
  await tx.insert(run).values({
    ...standard,
    id: uuidv7(),
    connectionId,
    kind: 'stock_check',
    startedAt: stamp.at,
    finishedAt: stamp.at,
  });
  return checkId;
}

export async function findLatestStockCheckId(
  tx: AppDatabase,
  connectionId: string,
): Promise<string | undefined> {
  const [latest] = await tx
    .select({ id: stockCheck.id })
    .from(stockCheck)
    .where(eq(stockCheck.connectionId, connectionId))
    .orderBy(desc(stockCheck.checkedAt), desc(stockCheck.id))
    .limit(1);
  return latest?.id;
}

/** A check with the stock file it compared. */
export async function findStockCheck(tx: AppDatabase, checkId: string) {
  const [found] = await tx
    .select({ check: stockCheck, snapshot: stockSnapshot })
    .from(stockCheck)
    .innerJoin(stockSnapshot, eq(stockSnapshot.id, stockCheck.snapshotId))
    .where(eq(stockCheck.id, checkId));
  return found;
}

export function findStockCheckLines(tx: AppDatabase, checkId: string) {
  return tx
    .select()
    .from(stockCheckLine)
    .where(eq(stockCheckLine.checkId, checkId))
    .orderBy(asc(stockCheckLine.itemCode), asc(stockCheckLine.locationCode));
}

/** The connections with a stock file and no check after `checkedAfter`. */
export async function findConnectionIdsDueForStockCheck(
  tx: AppDatabase,
  checkedAfter: Date,
): Promise<string[]> {
  const files = tx
    .select({ id: stockSnapshot.id })
    .from(stockSnapshot)
    .where(eq(stockSnapshot.connectionId, connection.id));
  const recentChecks = tx
    .select({ id: stockCheck.id })
    .from(stockCheck)
    .where(and(eq(stockCheck.connectionId, connection.id), gt(stockCheck.checkedAt, checkedAfter)));
  const found = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(and(exists(files), notExists(recentChecks)))
    .orderBy(asc(connection.id));
  return found.map(({ id }) => id);
}
