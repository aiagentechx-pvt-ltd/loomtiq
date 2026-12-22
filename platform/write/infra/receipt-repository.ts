import { asc, eq, inArray, lt } from 'drizzle-orm';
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
 * Row-level security limits it to the session's tenant; a session with no tenant deletes nothing.
 */
export async function deleteExpiredReceipts(
  tx: AppDatabase,
  { cutoff, limit }: { readonly cutoff: Date; readonly limit: number },
): Promise<number> {
  const expired = tx
    .select({ commandId: commandReceipt.commandId })
    .from(commandReceipt)
    .where(lt(commandReceipt.createdAt, cutoff))
    .orderBy(asc(commandReceipt.createdAt))
    .limit(limit);
  const deleted = await tx
    .delete(commandReceipt)
    .where(inArray(commandReceipt.commandId, expired))
    .returning({ commandId: commandReceipt.commandId });
  return deleted.length;
}
