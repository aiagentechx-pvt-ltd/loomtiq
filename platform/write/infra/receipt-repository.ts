import { and, asc, eq, inArray, lt, notInArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { commandReceipt } from './schema';

export type CommandReceiptRow = typeof commandReceipt.$inferSelect;

/** Tenant isolation is row-level security; the session already scopes the read. */
export async function findReceipt(
  tx: AppDatabase,
  commandId: string,
): Promise<CommandReceiptRow | null> {
  const [row] = await tx
    .select()
    .from(commandReceipt)
    .where(eq(commandReceipt.commandId, commandId))
    .limit(1);
  return row ?? null;
}

export async function insertReceipt(
  tx: AppDatabase,
  row: {
    readonly tenantId: string;
    readonly commandId: string;
    readonly commandType: string;
    readonly payloadHash: string;
    readonly result: unknown;
  },
): Promise<void> {
  await tx.insert(commandReceipt).values(row);
}

/**
 * Deletes up to `limit` receipts created before `cutoff`, oldest first, and returns how many went.
 * Receipts of `keepCommandTypes` stay whatever their age.
 * Row-level security limits it to the session's tenant; a session with no tenant deletes nothing.
 */
export async function deleteExpiredReceipts(
  tx: AppDatabase,
  {
    cutoff,
    limit,
    keepCommandTypes,
  }: {
    readonly cutoff: Date;
    readonly limit: number;
    readonly keepCommandTypes: readonly string[];
  },
): Promise<number> {
  const expired = tx
    .select({ commandId: commandReceipt.commandId })
    .from(commandReceipt)
    .where(
      and(
        lt(commandReceipt.createdAt, cutoff),
        notInArray(commandReceipt.commandType, [...keepCommandTypes]),
      ),
    )
    .orderBy(asc(commandReceipt.createdAt))
    .limit(limit);
  const deleted = await tx
    .delete(commandReceipt)
    .where(inArray(commandReceipt.commandId, expired))
    .returning({ commandId: commandReceipt.commandId });
  return deleted.length;
}
