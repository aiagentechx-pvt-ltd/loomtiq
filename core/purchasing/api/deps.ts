import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ObjectStorage } from '@loomtiq/files';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { PurchasingPorts } from '../application/ports';

export interface PurchasingDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: PurchasingPorts;
  /** Where a goods receipt's photos are kept; the API streams their bytes. */
  readonly storage: ObjectStorage;
  /**
   * The business date of a branch. Without it, the board, the summary and the commands that stamp a
   * goods receipt with it are refused.
   */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
  /** The host's clock for the waiting status. Without it, that read is refused. */
  readonly now?: () => Date;
}
