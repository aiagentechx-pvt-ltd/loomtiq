import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { insertInChunks } from './insert-in-chunks';
import { stockSnapshot, stockSnapshotLine } from './reconciliation-schema';

export interface NewStockSnapshot {
  readonly branchId: string;
  readonly connectionId: string;
  /** When the external system's stock was read. */
  readonly takenAt: Date;
  readonly fileName: string;
  readonly importedBy: { readonly id: string; readonly name: string };
  readonly lines: readonly {
    readonly rowNumber: number;
    readonly itemCode: string;
    readonly locationCode: string;
    readonly quantity: string;
    readonly unit: string;
  }[];
  /** Its instant is the import. */
  readonly stamp: WriteStamp;
}

/** Stores the file and its lines. Returns the file's id. */
export async function insertStockSnapshot(
  tx: AppDatabase,
  { lines, importedBy, stamp, ...file }: NewStockSnapshot,
): Promise<string> {
  const snapshotId = uuidv7();
  const standard = stampInsert({ ...stamp, version: 1 });
  await tx.insert(stockSnapshot).values({
    ...standard,
    ...file,
    id: snapshotId,
    rowCount: lines.length,
    importedAt: stamp.at,
    importedById: importedBy.id,
    importedByName: importedBy.name,
  });
  await insertInChunks(lines, (chunk) =>
    tx.insert(stockSnapshotLine).values(
      chunk.map(({ quantity, unit, ...line }) => ({
        ...standard,
        ...line,
        id: uuidv7(),
        branchId: file.branchId,
        snapshotId,
        quantityValue: quantity,
        quantityUnit: unit,
      })),
    ),
  );
  return snapshotId;
}
