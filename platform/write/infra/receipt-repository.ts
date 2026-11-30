import { eq } from 'drizzle-orm';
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
