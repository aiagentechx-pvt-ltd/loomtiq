import { and, asc, count, countDistinct, desc, eq, ilike, inArray, lt, lte, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { dispatch, dispatchLine } from './schema';

export type DispatchRow = typeof dispatch.$inferSelect;
export type DispatchLineRow = typeof dispatchLine.$inferSelect;

/** Which gate passes of a branch to list, newest first. A pass is issued when its dispatch is made. */
export interface GatePassPage {
  readonly branchId: string;
  /** Only passes that come after this one in newest-first order. The id breaks a tie in one instant. */
  readonly after?: { readonly issuedAt: Date; readonly gatePassId: string } | undefined;
  readonly search?: string | undefined;
  readonly limit: number;
}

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

function comesAfter(after: GatePassPage['after']) {
  return after === undefined
    ? undefined
    : // The bound repeats the first term so that created_at can be an index condition.
      and(
        lte(dispatch.createdAt, after.issuedAt),
        or(
          lt(dispatch.createdAt, after.issuedAt),
          and(eq(dispatch.createdAt, after.issuedAt), lt(dispatch.id, after.gatePassId)),
        ),
      );
}

const LIKE_SPECIALS = /[\\%_]/g;

/** A part of the pass, vehicle, dispatch or delivery note number; LIKE's special characters are taken literally. */
function matches(search: string | undefined) {
  if (search === undefined) {
    return undefined;
  }
  const pattern = `%${search.replace(LIKE_SPECIALS, '\\$&')}%`;
  return or(
    ilike(dispatch.passNumber, pattern),
    ilike(dispatch.vehicleRef, pattern),
    ilike(dispatch.number, pattern),
    ilike(dispatch.deliveryNoteRef, pattern),
  );
}

/** The dispatches of one page of a branch's gate passes, newest first. One statement. */
export function pageGatePasses(tx: AppDatabase, page: GatePassPage): Promise<DispatchRow[]> {
  return tx
    .select()
    .from(dispatch)
    .where(and(eq(dispatch.branchId, page.branchId), comesAfter(page.after), matches(page.search)))
    .orderBy(desc(dispatch.createdAt), desc(dispatch.id))
    .limit(page.limit);
}
