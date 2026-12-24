import { and, eq, isNull } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { run } from './delivery-schema';

export type RunRow = typeof run.$inferSelect;

/** Opens a run that sends. The connection is locked, so it has no other open run. */
export async function insertRun(
  tx: AppDatabase,
  created: Pick<RunRow, 'branchId' | 'connectionId' | 'leaseUntil' | 'read' | 'notRouted'> & {
    readonly stamp: WriteStamp;
  },
): Promise<RunRow> {
  const { stamp, ...values } = created;
  const [inserted] = await tx
    .insert(run)
    .values({ ...stampInsert(stamp), ...values, id: uuidv7(), kind: 'send', startedAt: stamp.at })
    .returning();
  if (!inserted) {
    throw new Error(`The run of connection ${values.connectionId} was not stored.`);
  }
  return inserted;
}

/** The open run of a connection. There is one at most. */
export async function findOpenRun(
  tx: AppDatabase,
  connectionId: string,
): Promise<RunRow | undefined> {
  const [found] = await tx
    .select()
    .from(run)
    .where(and(eq(run.connectionId, connectionId), isNull(run.finishedAt)));
  return found;
}

export async function updateRun(
  tx: AppDatabase,
  found: RunRow,
  change: Partial<Pick<RunRow, 'leaseUntil' | 'finishedAt' | 'sent' | 'failed'>> & {
    readonly stamp: WriteStamp;
  },
): Promise<void> {
  const { stamp, ...values } = change;
  await tx
    .update(run)
    .set({ ...values, ...stampUpdate({ ...stamp, version: found.version + 1 }) })
    .where(eq(run.id, found.id));
}
