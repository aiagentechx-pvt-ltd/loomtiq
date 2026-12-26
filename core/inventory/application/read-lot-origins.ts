import type { SourceDocument } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { queryLotOrigins } from '../infra/lot-origin-queries';
import type { LotName } from '../infra/lot-repository';
import { sourceDocumentOf } from './read-movement';

export interface LotOrigin extends LotName {
  /**
   * The document of the receipt or production report that made the lot, also when that posting was
   * reversed later. Null for an opening balance, for a receipt that names none, and when the caller
   * cannot see that posting.
   */
  readonly madeBy: SourceDocument | null;
}

/**
 * Which document made each of these lots, in one query. For a module that reports output into a
 * lot and must not join a lot another document made. It runs in the caller's transaction, so it
 * sees a lot that transaction made, and takes no lock. A lot that is not stored is absent.
 * Another transaction may still make an absent lot first: read again after the posting, which waits
 * for that transaction.
 */
export async function readLotOrigins(
  tx: AppDatabase,
  lots: readonly LotName[],
): Promise<readonly LotOrigin[]> {
  if (lots.length === 0) {
    return [];
  }
  const rows = await queryLotOrigins(tx, lots);
  return rows.map((row) => ({
    itemId: row.itemId,
    code: row.code,
    madeBy: sourceDocumentOf(row),
  }));
}
