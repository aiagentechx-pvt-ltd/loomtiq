import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { lockStockCount, type StockCountRecord } from '../infra/stock-count-repository';

/** The version the client read is not the stored one. */
export function stockCountVersionConflict(current: StockCountRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/** Locks the count of this branch, or refuses it as missing. */
export async function lockedStockCountOf(
  tx: AppDatabase,
  stockCountId: string,
  branchId: string,
): Promise<StockCountRecord> {
  const count = await lockStockCount(tx, stockCountId);
  if (!count || count.branchId !== branchId) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return count;
}
