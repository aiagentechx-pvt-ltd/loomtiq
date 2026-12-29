import { and, asc, eq, gt, ilike, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  inspection,
  inspectionRequest,
  inspectionRequestStockKey,
  PRODUCTION_OUTPUT_SOURCE,
} from './schema';

export type RequestRecord = typeof inspectionRequest.$inferSelect;

/** The filters of the worklist that the tab counts also follow (everything except the state). */
export interface RequestFilter {
  readonly branchId: string;
  readonly kind?: string;
  readonly search?: string;
  readonly dueTo?: string;
  /** Only requests whose inspection uses this standard; a request with no inspection never matches. */
  readonly standardCode?: string;
  /** No request has an inspector in the slice, so a filter by one matches nothing. */
  readonly byInspector?: boolean;
  /** Requests given to this person, or whose inspection this person started. */
  readonly mineUserId?: string;
  /** Only requests of one receipt: the three are given together (the contract checks that). */
  readonly receiptModule?: string;
  readonly receiptType?: string;
  readonly receiptId?: string;
}

export interface RequestPageQuery extends RequestFilter {
  readonly state?: string;
  readonly afterId?: string;
  readonly limit: number;
}

/** `%`, `_` and `\` in a search term match themselves. */
function contains(column: Parameters<typeof ilike>[0], term: string): SQL {
  return ilike(column, `%${term.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
}

function filterConditions(tx: AppDatabase, filter: RequestFilter): SQL[] {
  const conditions: SQL[] = [eq(inspectionRequest.branchId, filter.branchId)];
  if (filter.kind !== undefined) {
    conditions.push(eq(inspectionRequest.kind, filter.kind));
  }
  if (filter.dueTo !== undefined) {
    conditions.push(lte(inspectionRequest.dueDate, filter.dueTo));
  }
  if (filter.standardCode !== undefined) {
    // A subquery, so the page and the counts each stay one statement.
    const usingStandard = tx
      .select({ requestId: inspection.requestId })
      .from(inspection)
      .where(eq(inspection.standardCode, filter.standardCode));
    conditions.push(inArray(inspectionRequest.id, usingStandard));
  }
  if (filter.search !== undefined && filter.search.trim() !== '') {
    // A request of several lots names none of them itself: its stock keys do.
    const holdingLot = tx
      .select({ requestId: inspectionRequestStockKey.requestId })
      .from(inspectionRequestStockKey)
      .where(contains(inspectionRequestStockKey.lotCode, filter.search));
    const match = or(
      contains(inspectionRequest.number, filter.search),
      contains(inspectionRequest.lotCode, filter.search),
      inArray(inspectionRequest.id, holdingLot),
    );
    if (match) {
      conditions.push(match);
    }
  }
  if (filter.byInspector === true) {
    conditions.push(sql`false`);
  }
  if (filter.mineUserId !== undefined) {
    const startedByCaller = tx
      .select({ requestId: inspection.requestId })
      .from(inspection)
      .where(eq(inspection.createdBy, filter.mineUserId));
    const mine = or(
      eq(inspectionRequest.assigneeId, filter.mineUserId),
      inArray(inspectionRequest.id, startedByCaller),
    );
    if (mine) {
      conditions.push(mine);
    }
  }
  if (filter.receiptModule !== undefined) {
    conditions.push(ne(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE));
    conditions.push(eq(inspectionRequest.sourceModule, filter.receiptModule));
  }
  if (filter.receiptType !== undefined) {
    conditions.push(eq(inspectionRequest.sourceType, filter.receiptType));
  }
  if (filter.receiptId !== undefined) {
    conditions.push(eq(inspectionRequest.sourceId, filter.receiptId));
  }
  return conditions;
}

export function selectRequests(tx: AppDatabase, query: RequestPageQuery): Promise<RequestRecord[]> {
  const conditions = filterConditions(tx, query);
  if (query.state !== undefined) {
    conditions.push(eq(inspectionRequest.state, query.state));
  }
  if (query.afterId !== undefined) {
    conditions.push(gt(inspectionRequest.id, query.afterId));
  }
  return tx
    .select()
    .from(inspectionRequest)
    .where(and(...conditions))
    .orderBy(asc(inspectionRequest.id))
    .limit(query.limit);
}

export async function countRequestsByState(
  tx: AppDatabase,
  filter: RequestFilter,
): Promise<ReadonlyMap<string, number>> {
  const rows = await tx
    .select({ state: inspectionRequest.state, total: sql<number>`count(*)::int` })
    .from(inspectionRequest)
    .where(and(...filterConditions(tx, filter)))
    .groupBy(inspectionRequest.state);
  return new Map(rows.map((row) => [row.state, row.total]));
}

export async function findRequest(
  tx: AppDatabase,
  branchId: string,
  requestId: string,
): Promise<RequestRecord | null> {
  const rows = await tx
    .select()
    .from(inspectionRequest)
    .where(and(eq(inspectionRequest.branchId, branchId), eq(inspectionRequest.id, requestId)))
    .limit(1);
  return rows[0] ?? null;
}
