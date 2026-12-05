import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { PurchasingPorts } from '../application/ports';

export interface PurchasingDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: PurchasingPorts;
  /** The business date of a branch. Without it, the arrival windows and the summary are refused. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
}
