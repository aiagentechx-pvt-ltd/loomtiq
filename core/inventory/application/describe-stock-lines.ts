import type { StockLine } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { InventoryReadPorts } from './read-deps';
import { linesWithBranchForIds } from './read-stock';

/** A stock line and the branch its stock key belongs to. */
export type StockLineOfKey = StockLine & { readonly branchId: string };

/**
 * What these stock keys hold and where, read inside the caller's transaction with the statements
 * of one stock read, however many keys are asked. Lines come in the order of the ids; a key with
 * no on-hand, or one the caller's row-level security hides, is absent.
 */
export async function describeStockLines(
  tx: AppDatabase,
  ports: InventoryReadPorts,
  stockKeyIds: readonly string[],
): Promise<StockLineOfKey[]> {
  const { rules } = ports.stockStates();
  const found = await linesWithBranchForIds({ tx, ports, stockKeyIds, rules });
  return found.map(({ line, branchId }) => ({ ...line, branchId }));
}
