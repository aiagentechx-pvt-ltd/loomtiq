import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { ticket, ticketCounter, ticketHistory } from './schema';

export type TicketRow = typeof ticket.$inferSelect;
export type HistoryRow = typeof ticketHistory.$inferSelect;

export interface NewTicketRow {
  readonly id: string;
  readonly number: string;
  readonly employeeCode: string;
  readonly employeeName: string;
  readonly branchId: string | null;
  readonly module: string;
  readonly category: string;
  readonly description: string;
  readonly priority: string;
  readonly screen: string | null;
  readonly recordRef: string | null;
  readonly requestId: string | null;
  readonly stamp: WriteStamp;
}

/**
 * The next number of a series. The counter is one row per series, locked by this statement until
 * the transaction ends, so concurrent tickets queue and a rolled-back ticket gives its number back.
 */
export async function nextTicketValue(
  tx: AppDatabase,
  series: string,
  stamp: WriteStamp,
  id: string,
): Promise<number> {
  const [row] = await tx
    .insert(ticketCounter)
    .values({ id, ...stampInsert(stamp), series, lastValue: 1 })
    .onConflictDoUpdate({
      target: [ticketCounter.tenantId, ticketCounter.series],
      set: {
        lastValue: sql`${ticketCounter.lastValue} + 1`,
        ...stampUpdate(stamp),
        version: sql`${ticketCounter.version} + 1`,
      },
    })
    .returning({ lastValue: ticketCounter.lastValue });
  if (!row) {
    throw new Error('The ticket counter did not return a value.');
  }
  return row.lastValue;
}

export async function insertTicket(tx: AppDatabase, input: NewTicketRow): Promise<TicketRow> {
  const { stamp, ...fields } = input;
  const [row] = await tx
    .insert(ticket)
    .values({ ...fields, ...stampInsert(stamp), status: 'open' })
    .returning();
  if (!row) {
    throw new Error('The ticket was not stored.');
  }
  return row;
}

export async function insertHistory(
  tx: AppDatabase,
  input: {
    id: string;
    ticketId: string;
    status: string;
    note: string | null;
    byName: string;
    stamp: WriteStamp;
  },
): Promise<HistoryRow> {
  const { stamp, ...fields } = input;
  const [row] = await tx
    .insert(ticketHistory)
    .values({ ...fields, ...stampInsert(stamp) })
    .returning();
  if (!row) {
    throw new Error('The ticket history row was not stored.');
  }
  return row;
}

export async function findTicket(tx: AppDatabase, id: string): Promise<TicketRow | null> {
  const [row] = await tx.select().from(ticket).where(eq(ticket.id, id));
  return row ?? null;
}

/** Null when the version moved on, so the pipeline reports the conflict. */
export async function updateTicketStatus(
  tx: AppDatabase,
  input: { id: string; expectedVersion: number; status: string; stamp: WriteStamp },
): Promise<TicketRow | null> {
  const [row] = await tx
    .update(ticket)
    .set({ status: input.status, ...stampUpdate(input.stamp) })
    .where(and(eq(ticket.id, input.id), eq(ticket.version, input.expectedVersion)))
    .returning();
  return row ?? null;
}

export async function listHistory(tx: AppDatabase, ticketIds: string[]): Promise<HistoryRow[]> {
  if (ticketIds.length === 0) {
    return [];
  }
  return tx
    .select()
    .from(ticketHistory)
    .where(inArray(ticketHistory.ticketId, ticketIds))
    .orderBy(asc(ticketHistory.createdAt), asc(ticketHistory.id));
}

export interface TicketPageQuery {
  /** Only this user's tickets, or every ticket of the tenant when absent. */
  readonly raisedBy?: string;
  readonly status?: string;
  readonly page: number;
  readonly pageSize: number;
}

/** Newest first. Row-level security already limits every read to the tenant. */
export async function listTickets(
  tx: AppDatabase,
  query: TicketPageQuery,
): Promise<{ rows: TicketRow[]; total: number }> {
  const where = and(
    query.raisedBy ? eq(ticket.createdBy, query.raisedBy) : undefined,
    query.status ? eq(ticket.status, query.status) : undefined,
  );
  const [totalRow] = await tx.select({ total: count() }).from(ticket).where(where);
  const rows = await tx
    .select()
    .from(ticket)
    .where(where)
    .orderBy(desc(ticket.createdAt), desc(ticket.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { rows, total: totalRow?.total ?? 0 };
}
