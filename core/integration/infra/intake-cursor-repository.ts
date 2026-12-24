import { eq, inArray } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { intakeCursor } from './schema';

export type IntakeCursorRow = typeof intakeCursor.$inferSelect;

/** How far intake has read for a connection. Absent before its first pass. */
export async function findIntakeCursor(
  tx: AppDatabase,
  connectionId: string,
): Promise<IntakeCursorRow | undefined> {
  const [found] = await tx
    .select()
    .from(intakeCursor)
    .where(eq(intakeCursor.connectionId, connectionId));
  return found;
}

/** The cursors of these connections. One that intake has not read for yet has none. */
export function findIntakeCursors(
  tx: AppDatabase,
  connectionIds: readonly string[],
): Promise<IntakeCursorRow[]> {
  return tx
    .select()
    .from(intakeCursor)
    .where(inArray(intakeCursor.connectionId, [...connectionIds]));
}

/** Moves the cursor of a connection, or makes it. Returns its id. */
export async function saveIntakeCursor(
  tx: AppDatabase,
  saved: {
    readonly connection: { readonly id: string; readonly branchId: string };
    readonly found: IntakeCursorRow | undefined;
    readonly readUpTo: Date;
    readonly stamp: WriteStamp;
  },
): Promise<string> {
  const { connection, found, readUpTo, stamp } = saved;
  if (found) {
    await tx
      .update(intakeCursor)
      .set({ readUpTo, ...stampUpdate({ ...stamp, version: found.version + 1 }) })
      .where(eq(intakeCursor.id, found.id));
    return found.id;
  }
  const id = uuidv7();
  await tx.insert(intakeCursor).values({
    ...stampInsert(stamp),
    id,
    branchId: connection.branchId,
    connectionId: connection.id,
    readUpTo,
  });
  return id;
}
