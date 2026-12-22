import { and, asc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn, stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { printer } from './schema';

const NAME_UNIQUE_INDEX = 'printer_tenant_branch_name_lower_uidx';

export interface PrinterValues {
  name: string;
  host: string;
  dpi: number;
  labelWidthMm: number;
  labelHeightMm: number;
  active: boolean;
}

export interface PrinterRecord extends PrinterValues {
  id: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

const recordColumns = {
  id: printer.id,
  version: printer.version,
  updatedAt: printer.updatedAt,
  updatedBy: printer.updatedBy,
  name: printer.name,
  host: printer.host,
  dpi: printer.dpi,
  labelWidthMm: printer.labelWidthMm,
  labelHeightMm: printer.labelHeightMm,
  active: printer.active,
};

function printerOfBranch(tx: AppDatabase, target: { branchId: string; printerId: string }) {
  return tx
    .select(recordColumns)
    .from(printer)
    .where(and(eq(printer.branchId, target.branchId), eq(printer.id, target.printerId)))
    .limit(1);
}

/** The printer of this branch, or null when the id is unknown, of another branch or another tenant. */
export async function findPrinter(
  tx: AppDatabase,
  target: { branchId: string; printerId: string },
): Promise<PrinterRecord | null> {
  const rows = await printerOfBranch(tx, target);
  return rows[0] ?? null;
}

/**
 * As `findPrinter`, holding the row until commit: first prints on one printer take turns, so the
 * second sees the first's job in its printed check.
 */
export async function lockPrinter(
  tx: AppDatabase,
  target: { branchId: string; printerId: string },
): Promise<PrinterRecord | null> {
  const rows = await printerOfBranch(tx, target).for('update');
  return rows[0] ?? null;
}

/** Every printer of the branch, switched off or not, by name. */
export function listPrinters(tx: AppDatabase, branchId: string): Promise<PrinterRecord[]> {
  return tx
    .select(recordColumns)
    .from(printer)
    .where(eq(printer.branchId, branchId))
    .orderBy(asc(printer.name), asc(printer.id));
}

/** `'name_taken'` when the branch already has a printer of that name in any letter case. */
async function nameTakenOr<T>(write: () => Promise<T>): Promise<T | 'name_taken'> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolationOn(error, NAME_UNIQUE_INDEX)) {
      return 'name_taken';
    }
    throw error;
  }
}

/** Stores a new printer of the branch at version 1. */
export async function insertPrinter(
  tx: AppDatabase,
  input: { id: string; branchId: string; values: PrinterValues; stamp: WriteStamp },
): Promise<'name_taken' | 'ok'> {
  return nameTakenOr(async (): Promise<'ok'> => {
    await tx.insert(printer).values({
      ...stampInsert({ ...input.stamp, version: 1 }),
      id: input.id,
      branchId: input.branchId,
      ...input.values,
    });
    return 'ok';
  });
}

/** Changes the printer in place, only if the stored version is still the one read. */
export async function updatePrinter(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; values: PrinterValues; stamp: WriteStamp },
): Promise<'conflict' | 'name_taken' | 'ok'> {
  const { current } = input;
  return nameTakenOr(async (): Promise<'conflict' | 'ok'> => {
    const updated = await tx
      .update(printer)
      .set({ ...input.values, ...stampUpdate({ ...input.stamp, version: current.version + 1 }) })
      .where(and(eq(printer.id, current.id), eq(printer.version, current.version)))
      .returning({ id: printer.id });
    return updated.length === 0 ? 'conflict' : 'ok';
  });
}
