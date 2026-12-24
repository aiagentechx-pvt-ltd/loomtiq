import { and, eq } from 'drizzle-orm';
import type { Connection } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { connection, flow } from './schema';

export type ConnectionRow = typeof connection.$inferSelect;
export type FlowRow = typeof flow.$inferSelect;
type FlowKey = Connection['flows'][number]['flowKey'];

/** What a person fills in on the connection's form. */
export type ConnectionSetup = Pick<
  Connection,
  | 'name'
  | 'settings'
  | 'sandbox'
  | 'retryWaitsMinutes'
  | 'sendsInParallelMax'
  | 'adapterTimeoutSeconds'
>;

/** Writes a connection. Returns its id. */
export async function insertConnection(
  tx: AppDatabase,
  created: ConnectionSetup & {
    readonly branchId: string;
    readonly adapterKey: string;
    readonly state: Connection['state'];
    readonly stamp: WriteStamp;
  },
): Promise<string> {
  const { stamp, ...values } = created;
  const id = uuidv7();
  await tx.insert(connection).values({ ...stampInsert(stamp), ...values, id });
  return id;
}

/** Writes one row for each flow, all in the same state. */
export async function insertFlows(
  tx: AppDatabase,
  created: {
    readonly connection: { readonly id: string; readonly branchId: string };
    readonly flowKeys: readonly FlowKey[];
    readonly state: FlowRow['state'];
    readonly switchedOnAt: Date | null;
    readonly stamp: WriteStamp;
  },
): Promise<Pick<FlowRow, 'id' | 'flowKey'>[]> {
  if (created.flowKeys.length === 0) {
    return [];
  }
  return tx
    .insert(flow)
    .values(
      created.flowKeys.map((flowKey) => ({
        ...stampInsert(created.stamp),
        id: uuidv7(),
        branchId: created.connection.branchId,
        connectionId: created.connection.id,
        flowKey,
        state: created.state,
        switchedOnAt: created.switchedOnAt,
      })),
    )
    .returning({ id: flow.id, flowKey: flow.flowKey });
}

/**
 * Locks a connection the caller may see, so that two changes of it run one after the other. The lock
 * leaves its key alone, so rows that belong to the connection can still be written meanwhile.
 */
export async function lockConnection(
  tx: AppDatabase,
  connectionId: string,
): Promise<ConnectionRow | undefined> {
  const [locked] = await tx
    .select()
    .from(connection)
    .where(eq(connection.id, connectionId))
    .for('no key update');
  return locked;
}

/** Changes a locked connection and raises its version by one. Returns the new version. */
export async function updateConnection(
  tx: AppDatabase,
  locked: ConnectionRow,
  change: {
    readonly values: Partial<ConnectionSetup & Pick<Connection, 'state' | 'unitMappingsVersion'>>;
    readonly stamp: WriteStamp;
  },
): Promise<number> {
  const version = locked.version + 1;
  await tx
    .update(connection)
    .set({ ...change.values, ...stampUpdate({ ...change.stamp, version }) })
    .where(eq(connection.id, locked.id));
  return version;
}

/** One flow of a connection. */
export async function findFlow(
  tx: AppDatabase,
  wanted: { readonly connectionId: string; readonly flowKey: FlowKey },
): Promise<FlowRow | undefined> {
  const [found] = await tx
    .select()
    .from(flow)
    .where(and(eq(flow.connectionId, wanted.connectionId), eq(flow.flowKey, wanted.flowKey)));
  return found;
}

export async function updateFlow(
  tx: AppDatabase,
  found: FlowRow,
  change: Pick<FlowRow, 'state' | 'switchedOnAt'> & { readonly stamp: WriteStamp },
): Promise<void> {
  const { stamp, ...values } = change;
  await tx
    .update(flow)
    .set({ ...values, ...stampUpdate({ ...stamp, version: found.version + 1 }) })
    .where(eq(flow.id, found.id));
}
