import { and, asc, count, countDistinct, desc, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { dispatch, dispatchLine } from './schema';

export type DispatchRow = typeof dispatch.$inferSelect;
export type DispatchLineRow = typeof dispatchLine.$inferSelect;

/** What the lines of one dispatch add up to. */
export interface LineTotals {
  readonly lineCount: number;
  readonly unitCount: number;
}

/** The newest dispatches of the caller's scope (ids are time-ordered), optionally of one status. */
export function pageDispatches(
  tx: AppDatabase,
  ask: { status: string | undefined; limit: number },
): Promise<DispatchRow[]> {
  return tx
    .select()
    .from(dispatch)
    .where(ask.status === undefined ? undefined : eq(dispatch.status, ask.status))
    .orderBy(desc(dispatch.id))
    .limit(ask.limit);
}

/** One grouped query for the lines and named units of every dispatch asked. */
export async function countDispatchLines(
  tx: AppDatabase,
  dispatchIds: readonly string[],
): Promise<ReadonlyMap<string, LineTotals>> {
  if (dispatchIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      dispatchId: dispatchLine.dispatchId,
      lineCount: count(),
      unitCount: countDistinct(dispatchLine.namedUnitId),
    })
    .from(dispatchLine)
    .where(inArray(dispatchLine.dispatchId, [...dispatchIds]))
    .groupBy(dispatchLine.dispatchId);
  return new Map(
    rows.map((row) => [row.dispatchId, { lineCount: row.lineCount, unitCount: row.unitCount }]),
  );
}

export async function findDispatchById(
  tx: AppDatabase,
  dispatchId: string,
): Promise<DispatchRow | null> {
  const [found] = await tx.select().from(dispatch).where(eq(dispatch.id, dispatchId));
  return found ?? null;
}

/** Dispatches with this pass code, pass number or number. Each is unique in the tenant, so at most three. */
export function findDispatchesByCode(
  tx: AppDatabase,
  ask: { passCode: string; code: string },
): Promise<DispatchRow[]> {
  return tx
    .select()
    .from(dispatch)
    .where(
      or(
        eq(dispatch.passCode, ask.passCode),
        eq(dispatch.passNumber, ask.code),
        eq(dispatch.number, ask.code),
      ),
    );
}

/** The newest ready dispatches with a line of this stock key. A dispatch has at most one line of a key. */
export function findReadyDispatchesOfStock(
  tx: AppDatabase,
  ask: { stockKeyId: string; limit: number },
): Promise<{ dispatchId: string; number: string }[]> {
  return tx
    .select({ dispatchId: dispatch.id, number: dispatch.number })
    .from(dispatchLine)
    .innerJoin(dispatch, eq(dispatch.id, dispatchLine.dispatchId))
    .where(and(eq(dispatchLine.stockKeyId, ask.stockKeyId), eq(dispatch.status, 'ready')))
    .orderBy(desc(dispatch.id))
    .limit(ask.limit);
}

/** The lines of every dispatch asked, in line order. */
export function loadDispatchLines(
  tx: AppDatabase,
  dispatchIds: readonly string[],
): Promise<DispatchLineRow[]> {
  return tx
    .select()
    .from(dispatchLine)
    .where(inArray(dispatchLine.dispatchId, [...dispatchIds]))
    .orderBy(asc(dispatchLine.dispatchId), asc(dispatchLine.lineNumber));
}
