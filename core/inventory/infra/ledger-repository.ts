import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';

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
