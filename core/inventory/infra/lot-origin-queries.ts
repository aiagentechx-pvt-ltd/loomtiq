import { and, asc, eq, exists } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { matchesLotNames, type LotName } from './lot-repository';
import type { MovementHeaderRow } from './movement-queries';
import { lot, movement, movementLine, stockKey } from './schema';

export type LotOriginRow = LotName &
  Pick<MovementHeaderRow, 'sourceDocumentType' | 'sourceDocumentId' | 'sourceDocumentCode'>;

/**
 * Each stored lot with the document of the movement that made it, in one query. The posting that
 * makes a lot stamps the lot and its own movement with the same instant and person, so a movement
 * with another stamp did not make it. That is how a lot made in a branch the caller cannot see comes
 * back with no document, instead of the first one the caller can see. Only two postings of one
 * person in the same millisecond look alike; the first by movement id is taken.
 */
export function queryLotOrigins(
  tx: AppDatabase,
  names: readonly LotName[],
): Promise<LotOriginRow[]> {
  const bringsLotIn = exists(
    tx
      .select({ id: movementLine.id })
      .from(movementLine)
      .innerJoin(
        stockKey,
        and(
          eq(stockKey.tenantId, movementLine.tenantId),
          eq(stockKey.id, movementLine.toStockKeyId),
        ),
      )
      .where(
        and(
          eq(movementLine.tenantId, movement.tenantId),
          eq(movementLine.branchId, movement.branchId),
          eq(movementLine.movementId, movement.id),
          eq(stockKey.lotId, lot.id),
        ),
      ),
  );
  return tx
    .selectDistinctOn([lot.id], {
      itemId: lot.itemId,
      code: lot.code,
      sourceDocumentType: movement.sourceDocumentType,
      sourceDocumentId: movement.sourceDocumentId,
      sourceDocumentCode: movement.sourceDocumentCode,
    })
    .from(lot)
    .leftJoin(
      movement,
      and(
        eq(movement.tenantId, lot.tenantId),
        eq(movement.postedAt, lot.createdAt),
        eq(movement.createdBy, lot.createdBy),
        bringsLotIn,
      ),
    )
    .where(matchesLotNames(names))
    .orderBy(asc(lot.id), asc(movement.id));
}
