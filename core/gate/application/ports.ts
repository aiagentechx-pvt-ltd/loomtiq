import type { AppDatabase } from '@loomtiq/db';

/** What the owner of expected receipts tells gate about one id. */
export interface ExpectedReceiptRecord {
  readonly id: string;
  /** Null until the expected receipt is submitted. */
  readonly number: string | null;
  readonly status: string;
  readonly branchId: string;
}

type Lookup<TRecord> = (
  tx: AppDatabase,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, TRecord>>;

/** The host wires each port to the module that owns the data. Gate imports no peer module. */
export interface GatePorts {
  /** Runs under the caller's row-level security; an id the caller cannot see is left out. */
  readonly lookupExpectedReceipts: Lookup<ExpectedReceiptRecord>;
}
