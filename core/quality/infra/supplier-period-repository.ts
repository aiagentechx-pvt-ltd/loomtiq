import { and, asc, eq, gte, inArray, isNull, max, notExists, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  NO_FIGURES,
  type SupplierPeriodChange,
  type SupplierPeriodFigures,
  type SupplierPeriodKey,
} from '../domain/supplier-period';
import { outboxEvent } from './outbox-schema';
import { supplierPeriodEvent, supplierPeriodStat } from './supplier-period-schema';

/** A statement takes at most 65,535 parameters, and each row is one. */
const ROWS_PER_DELETE = 10_000;

/** The instant of the newest event that the figures hold; null before the first projection. */
export async function findNewestProjectedAt(tx: AppDatabase): Promise<Date | null> {
  const [newest] = await tx
    .select({ occurredAt: max(supplierPeriodEvent.occurredAt) })
    .from(supplierPeriodEvent);
  return newest?.occurredAt ?? null;
}

/** The oldest events from `since` on that the figures do not hold yet, at most `limit`. Null reads from the first one. */
export async function findUnprojectedEventIds(
  tx: AppDatabase,
  { since, limit }: { readonly since: Date | null; readonly limit: number },
): Promise<string[]> {
  const projected = tx
    .select({ id: supplierPeriodEvent.id })
    .from(supplierPeriodEvent)
    .where(eq(supplierPeriodEvent.id, outboxEvent.id));
  const rows = await tx
    .select({ id: outboxEvent.id })
    .from(outboxEvent)
    .where(and(since ? gte(outboxEvent.createdAt, since) : undefined, notExists(projected)))
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(limit);
  return rows.map(({ id }) => id);
}

const addedTo = (column: (typeof supplierPeriodStat)[keyof SupplierPeriodFigures]) =>
  sql`${column} + excluded.${sql.identifier(column.name)}`;

/** A key as text, to tell keys apart. */
export const periodKeyText = (key: SupplierPeriodKey): string =>
  JSON.stringify([key.branchId, key.supplierId, key.itemClass, key.month, key.headlineMeasureCode]);

/** The order of the bytes, as Postgres sorts with the collation "C". Null comes last. */
function compareBytes(left: string | null, right: string | null): number {
  if (left === null || right === null) {
    return Number(left === null) - Number(right === null);
  }
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

/**
 * The one order in which rows are locked, as in the query of `deleteSupplierPeriods`. Not the order
 * of `periodKeyText`, whose closing quote puts "knit rib" before "knit", unlike Postgres.
 */
const compareKeys = (left: SupplierPeriodKey, right: SupplierPeriodKey): number =>
  compareBytes(left.branchId, right.branchId) ||
  compareBytes(left.supplierId, right.supplierId) ||
  compareBytes(left.itemClass, right.itemClass) ||
  compareBytes(left.month, right.month) ||
  compareBytes(left.headlineMeasureCode, right.headlineMeasureCode);

/**
 * Adds these figures to their rows, making the rows that are missing, and returns the row id of
 * each key by its text. Each key comes once. The rows stay locked until the transaction ends, and
 * are locked in one order, so two projections cannot deadlock.
 */
export async function addSupplierPeriodFigures(
  tx: AppDatabase,
  stamp: WriteStamp,
  changes: readonly SupplierPeriodChange[],
): Promise<ReadonlyMap<string, string>> {
  if (changes.length === 0) {
    return new Map();
  }
  const inOrder = [...changes].sort((left, right) => compareKeys(left.key, right.key));
  const rows = await tx
    .insert(supplierPeriodStat)
    .values(
      inOrder.map(({ key, added }) => ({
        id: uuidv7(),
        ...key,
        ...added,
        ...stampInsert(stamp),
      })),
    )
    .onConflictDoUpdate({
      target: [
        supplierPeriodStat.tenantId,
        supplierPeriodStat.branchId,
        supplierPeriodStat.supplierId,
        supplierPeriodStat.itemClass,
        supplierPeriodStat.month,
        supplierPeriodStat.headlineMeasureCode,
      ],
      set: {
        ...stampUpdate(stamp),
        version: sql`${supplierPeriodStat.version} + 1`,
        lotsInspected: addedTo(supplierPeriodStat.lotsInspected),
        lotsRejected: addedTo(supplierPeriodStat.lotsRejected),
        lotsDecided: addedTo(supplierPeriodStat.lotsDecided),
        lotsPassedFirstTime: addedTo(supplierPeriodStat.lotsPassedFirstTime),
        lotsScored: addedTo(supplierPeriodStat.lotsScored),
        scoreTotal: addedTo(supplierPeriodStat.scoreTotal),
      },
    })
    .returning({
      id: supplierPeriodStat.id,
      branchId: supplierPeriodStat.branchId,
      supplierId: supplierPeriodStat.supplierId,
      itemClass: supplierPeriodStat.itemClass,
      month: supplierPeriodStat.month,
      headlineMeasureCode: supplierPeriodStat.headlineMeasureCode,
    });
  return new Map(rows.map(({ id, ...key }) => [periodKeyText(key), id]));
}

/**
 * Makes the rows that are missing and locks them all until the transaction ends, by adding nothing
 * to them. Returns the row id of each key by its text.
 */
export function lockSupplierPeriods(
  tx: AppDatabase,
  stamp: WriteStamp,
  keys: readonly SupplierPeriodKey[],
): Promise<ReadonlyMap<string, string>> {
  return addSupplierPeriodFigures(
    tx,
    stamp,
    keys.map((key) => ({ key, added: NO_FIGURES })),
  );
}

export interface ProjectedEvent {
  readonly eventId: string;
  readonly branchId: string;
  readonly occurredAt: Date;
  /** Null for an event that changes no figure. */
  readonly supplierPeriodStatId: string | null;
}

/** Notes that the figures hold these events, and returns the ids that they did not hold before. */
export async function markEventsProjected(
  tx: AppDatabase,
  stamp: WriteStamp,
  events: readonly ProjectedEvent[],
): Promise<ReadonlySet<string>> {
  if (events.length === 0) {
    return new Set();
  }
  const added = await tx
    .insert(supplierPeriodEvent)
    .values(
      events.map(({ eventId, ...event }) => ({ id: eventId, ...event, ...stampInsert(stamp) })),
    )
    .onConflictDoNothing({ target: supplierPeriodEvent.id })
    .returning({ id: supplierPeriodEvent.id });
  return new Set(added.map(({ id }) => id));
}

/**
 * Deletes every figure the caller sees, with the notes of the events that they hold, and returns
 * how many rows of figures went. The rows are locked first, so a projection at the same time waits
 * for the end of this transaction and then makes its row again.
 */
export async function deleteSupplierPeriods(tx: AppDatabase): Promise<number> {
  const inByteOrder = (code: AnyPgColumn) => sql`${code} collate "C"`;
  const rows = await tx
    .select({ id: supplierPeriodStat.id })
    .from(supplierPeriodStat)
    // The order of `compareKeys`, in which a projection locks them, so the two cannot deadlock.
    .orderBy(
      asc(supplierPeriodStat.branchId),
      asc(supplierPeriodStat.supplierId),
      asc(inByteOrder(supplierPeriodStat.itemClass)),
      asc(supplierPeriodStat.month),
      asc(inByteOrder(supplierPeriodStat.headlineMeasureCode)),
    )
    .for('update');
  await tx.delete(supplierPeriodEvent).where(isNull(supplierPeriodEvent.supplierPeriodStatId));
  for (let start = 0; start < rows.length; start += ROWS_PER_DELETE) {
    const ids = rows.slice(start, start + ROWS_PER_DELETE).map(({ id }) => id);
    await tx
      .delete(supplierPeriodEvent)
      .where(inArray(supplierPeriodEvent.supplierPeriodStatId, ids));
    await tx.delete(supplierPeriodStat).where(inArray(supplierPeriodStat.id, ids));
  }
  return rows.length;
}
