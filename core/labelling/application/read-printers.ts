import { printerSchema, type Printer } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { listPrinters, type PrinterValues } from '../infra/printer-repository';

/** Who is reading: the scope's rows, narrowed to the caller's active branch. */
export interface LabellingReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly branchId: string;
}

/** A stored printer as the contract shows it; a stored resolution outside the list fails loudly. */
export function printerOf(record: PrinterValues & { id: string; version: number }): Printer {
  return printerSchema.parse({
    id: record.id,
    name: record.name,
    host: record.host,
    dpi: record.dpi,
    widthMm: record.labelWidthMm,
    heightMm: record.labelHeightMm,
    active: record.active,
    version: record.version,
  });
}

/** Every printer of the caller's active branch, switched off or not, by name. */
export function readPrinters(caller: LabellingReadCaller): Promise<Printer[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    (await listPrinters(tx, caller.branchId)).map(printerOf),
  );
}
