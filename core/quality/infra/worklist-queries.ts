import { and, asc, eq, gt, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { inspectionRequest } from './schema';

export type RequestRecord = typeof inspectionRequest.$inferSelect;

/** The filters of the worklist that the tab counts also follow (everything except the state). */
export interface RequestFilter {
  readonly branchId: string;
  readonly kind?: string;
  readonly search?: string;
  readonly dueTo?: string;
  /** No request has an inspector in the slice, so a filter by one matches nothing. */
  readonly byInspector?: boolean;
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

function filterConditions(filter: RequestFilter): SQL[] {
  const conditions: SQL[] = [eq(inspectionRequest.branchId, filter.branchId)];
  if (filter.kind !== undefined) {
    conditions.push(eq(inspectionRequest.kind, filter.kind));
  }
  if (filter.dueTo !== undefined) {
    conditions.push(lte(inspectionRequest.dueDate, filter.dueTo));
  }
  if (filter.search !== undefined && filter.search.trim() !== '') {
    const match = or(
      contains(inspectionRequest.number, filter.search),
      contains(inspectionRequest.lotCode, filter.search),
    );
    if (match) {
      conditions.push(match);
    }
  }
  if (filter.byInspector === true) {
    conditions.push(sql`false`);
  }
  return conditions;
}

export function selectRequests(tx: AppDatabase, query: RequestPageQuery): Promise<RequestRecord[]> {
  const conditions = filterConditions(query);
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
    .where(and(...filterConditions(filter)))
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
