import { and, asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { itemCopy, movement, movementLine, stockKey } from './schema';

const fromKey = alias(stockKey, 'reversal_from_key');

export interface NewMovement {
  readonly id: string;
  readonly branchId: string;
  readonly movementType: string;
  readonly commandId: string;
  readonly businessDate: string;
  readonly postedAt: Date;
  readonly postedByName: string;
  readonly sourceDocumentType: string | null;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentCode: string | null;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly dispositionId: string | null;
  readonly reversalOf: string | null;
}

export interface NewMovementLine {
  readonly id: string;
  readonly branchId: string;
  readonly movementId: string;
  readonly lineNumber: number;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly baseQuantity: string;
  readonly conversionTier: string;
  readonly conversionFactor: string;
}

export type MovementRecord = Pick<
  NewMovement,
  | 'branchId'
  | 'movementType'
  | 'commandId'
  | 'businessDate'
  | 'reasonCode'
  | 'note'
  | 'dispositionId'
  | 'sourceDocumentType'
  | 'sourceDocumentId'
  | 'sourceDocumentCode'
  | 'reversalOf'
> & { readonly id: string };

export interface MovementLineRecord {
  readonly id: string;
  readonly lineNumber: number;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly baseQuantity: string;
  readonly conversionTier: string;
  readonly conversionFactor: string;
  /** Base unit of the from-key's item; used to label the prepared base quantity. */
  readonly baseUnitId: string;
}

type JoinedMovementRow = {
  readonly movementId: string;
  readonly branchId: string;
  readonly movementType: string;
  readonly commandId: string;
  readonly businessDate: string;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly dispositionId: string | null;
  readonly sourceDocumentType: string | null;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentCode: string | null;
  readonly reversalOf: string | null;
  readonly lineId: string | null;
  readonly lineNumber: number | null;
  readonly fromStockKeyId: string | null;
  readonly toStockKeyId: string | null;
  readonly quantityValue: string | null;
  readonly quantityUnit: string | null;
  readonly baseQuantity: string | null;
  readonly conversionTier: string | null;
  readonly conversionFactor: string | null;
  readonly baseUnitId: string | null;
};

export async function insertMovement(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewMovement,
): Promise<void> {
  await tx.insert(movement).values({ ...input, ...stampInsert(stamp) });
}

export async function insertMovementLines(
  tx: AppDatabase,
  stamp: WriteStamp,
  lines: readonly NewMovementLine[],
): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  await tx.insert(movementLine).values(lines.map((line) => ({ ...line, ...stampInsert(stamp) })));
}

function asMovementRecord(row: JoinedMovementRow): MovementRecord {
  return {
    id: row.movementId,
    branchId: row.branchId,
    movementType: row.movementType,
    commandId: row.commandId,
    businessDate: row.businessDate,
    reversalOf: row.reversalOf,
    reasonCode: row.reasonCode,
    dispositionId: row.dispositionId,
    note: row.note,
    sourceDocumentType: row.sourceDocumentType,
    sourceDocumentId: row.sourceDocumentId,
    sourceDocumentCode: row.sourceDocumentCode,
  };
}

function asLineRecord(row: JoinedMovementRow): MovementLineRecord | null {
  if (
    row.lineId === null ||
    row.lineNumber === null ||
    row.fromStockKeyId === null ||
    row.toStockKeyId === null ||
    row.quantityValue === null ||
    row.quantityUnit === null ||
    row.baseQuantity === null ||
    row.conversionTier === null ||
    row.conversionFactor === null ||
    row.baseUnitId === null
  ) {
    return null;
  }
  return {
    id: row.lineId,
    lineNumber: row.lineNumber,
    fromStockKeyId: row.fromStockKeyId,
    toStockKeyId: row.toStockKeyId,
    quantityValue: row.quantityValue,
    quantityUnit: row.quantityUnit,
    baseQuantity: row.baseQuantity,
    conversionTier: row.conversionTier,
    conversionFactor: row.conversionFactor,
    baseUnitId: row.baseUnitId,
  };
}

/** One movement and its lines in line-number order, or null when missing in this tenant. */
export async function findMovementWithLines(
  tx: AppDatabase,
  movementId: string,
): Promise<{ movement: MovementRecord; lines: MovementLineRecord[] } | null> {
  const rows: JoinedMovementRow[] = await tx
    .select({
      movementId: movement.id,
      branchId: movement.branchId,
      movementType: movement.movementType,
      commandId: movement.commandId,
      businessDate: movement.businessDate,
      reasonCode: movement.reasonCode,
      note: movement.note,
      dispositionId: movement.dispositionId,
      sourceDocumentType: movement.sourceDocumentType,
      sourceDocumentId: movement.sourceDocumentId,
      sourceDocumentCode: movement.sourceDocumentCode,
      reversalOf: movement.reversalOf,
      lineId: movementLine.id,
      lineNumber: movementLine.lineNumber,
      fromStockKeyId: movementLine.fromStockKeyId,
      toStockKeyId: movementLine.toStockKeyId,
      quantityValue: movementLine.quantityValue,
      quantityUnit: movementLine.quantityUnit,
      baseQuantity: movementLine.baseQuantity,
      conversionTier: movementLine.conversionTier,
      conversionFactor: movementLine.conversionFactor,
      baseUnitId: itemCopy.baseUnitId,
    })
    .from(movement)
    .leftJoin(movementLine, eq(movementLine.movementId, movement.id))
    .leftJoin(
      fromKey,
      and(eq(fromKey.tenantId, movementLine.tenantId), eq(fromKey.id, movementLine.fromStockKeyId)),
    )
    .leftJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, fromKey.tenantId), eq(itemCopy.id, fromKey.itemId)),
    )
    .where(eq(movement.id, movementId))
    .orderBy(asc(movementLine.lineNumber));
  const header = rows[0];
  if (!header) {
    return null;
  }
  return {
    movement: asMovementRecord(header),
    lines: rows.flatMap((row) => {
      const line = asLineRecord(row);
      return line === null ? [] : [line];
    }),
  };
}
