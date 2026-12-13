import type { ReceivingFinding } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandSession } from '@loomtiq/write';

/** A master record the request names. Quality never imports master-data; the host looks it up. */
export interface NamedRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
}

/** The call another module's command needs: the host runs it inside this transaction. */
export interface NestedCall {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  readonly command: unknown;
}

export interface QualityPorts {
  readonly lookupItems: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlyMap<string, NamedRecord>>;
  readonly lookupSuppliers: (
    tx: AppDatabase,
    supplierIds: readonly string[],
  ) => Promise<ReadonlyMap<string, NamedRecord>>;
  /** The type of the location a stock key sits in; null when the key is unknown. Runs in the command's transaction. */
  readonly lookupStockLocationType: (
    tx: AppDatabase,
    stockKeyId: string,
  ) => Promise<string | null>;
  /** Changes a stock status through inventory (QA-T03). */
  readonly changeStockStatus: (call: NestedCall) => Promise<unknown>;
  /** The company a branch belongs to, for numbering (QA-T03's controller). */
  readonly companyOfBranch: (tx: AppDatabase, branchId: string) => Promise<string>;
  /**
   * The receiving findings of the source document line a request was made from. The host decides
   * which source documents it answers for; without it, a request shows no findings.
   */
  readonly receivingFindings?: (
    tx: AppDatabase,
    source: { module: string; type: string; id: string; lineId: string },
  ) => Promise<readonly ReceivingFinding[]>;
}
