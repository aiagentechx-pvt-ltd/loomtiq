import { asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { ConnectionRow, FlowRow } from './connection-repository';
import { connection, flow } from './schema';

/** Every connection the caller may see, by name. */
export function findConnections(tx: AppDatabase): Promise<ConnectionRow[]> {
  return tx.select().from(connection).orderBy(asc(connection.name));
}

export async function findConnection(
  tx: AppDatabase,
  connectionId: string,
): Promise<ConnectionRow | undefined> {
  const [found] = await tx.select().from(connection).where(eq(connection.id, connectionId));
  return found;
}

/** The flows of these connections. */
export function findFlows(tx: AppDatabase, connectionIds: readonly string[]): Promise<FlowRow[]> {
  return tx
    .select()
    .from(flow)
    .where(inArray(flow.connectionId, [...connectionIds]));
}
