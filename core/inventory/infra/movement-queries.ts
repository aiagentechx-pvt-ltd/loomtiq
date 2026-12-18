import { and, asc, count, eq, gt } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  lookUpMovementLines,
  type MovementLineRecord,
  type MovementLineRow,
} from './movement-line-lookups';
import { movement, movementLine } from './schema';

export interface MovementHeaderRow {
  readonly movementId: string;
  readonly movementType: string;
  readonly postedAt: Date;
  readonly businessDate: string;
  readonly postedById: string;
  readonly postedByName: string;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly sourceDocumentType: string | null;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentCode: string | null;
  readonly reversalOf: string | null;
}

export async function findMovementHeader(
  tx: AppDatabase,
  movementId: string,
): Promise<MovementHeaderRow | null> {
  const rows = await tx
    .select({
      movementId: movement.id,
      movementType: movement.movementType,
      postedAt: movement.postedAt,
      businessDate: movement.businessDate,
      postedById: movement.createdBy,
      postedByName: movement.postedByName,
      reasonCode: movement.reasonCode,
      note: movement.note,
      sourceDocumentType: movement.sourceDocumentType,
      sourceDocumentId: movement.sourceDocumentId,
      sourceDocumentCode: movement.sourceDocumentCode,
      reversalOf: movement.reversalOf,
    })
    .from(movement)
    .where(eq(movement.id, movementId))
    .limit(1);
  return rows[0] ?? null;
}

export async function countMovementLines(tx: AppDatabase, movementId: string): Promise<number> {
  const rows = await tx
    .select({ lineCount: count() })
    .from(movementLine)
    .where(eq(movementLine.movementId, movementId));
  return rows[0]?.lineCount ?? 0;
}

/** The driving query: one page of movement_line columns only, in line-number order. */
function pageMovementLineRecords(
  tx: AppDatabase,
  filter: { movementId: string; afterLineNumber: number | undefined; limit: number },
): Promise<MovementLineRecord[]> {
  return tx
    .select({
      id: movementLine.id,
      lineNumber: movementLine.lineNumber,
      fromStockKeyId: movementLine.fromStockKeyId,
      toStockKeyId: movementLine.toStockKeyId,
      quantityValue: movementLine.quantityValue,
      quantityUnit: movementLine.quantityUnit,
      baseQuantity: movementLine.baseQuantity,
    })
    .from(movementLine)
    .where(
      and(
        eq(movementLine.movementId, filter.movementId),
        filter.afterLineNumber === undefined
          ? undefined
          : gt(movementLine.lineNumber, filter.afterLineNumber),
      ),
    )
    .orderBy(asc(movementLine.lineNumber))
    .limit(filter.limit);
}

/** One page of a movement's lines, one driving query plus id-list lookups, never a join. */
export async function pageMovementLines(
  tx: AppDatabase,
  filter: { movementId: string; afterLineNumber: number | undefined; limit: number },
): Promise<MovementLineRow[]> {
  const lines = await pageMovementLineRecords(tx, filter);
  if (lines.length === 0) {
    return [];
  }
  return lookUpMovementLines(tx, lines);
}
