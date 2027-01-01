import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { InventoryPorts } from '../application/ports';
import type { InventoryReadPorts, InventoryReader } from '../application/read-deps';

/** Write and read ports share unitCodes; the host wires both, and the user directory, in one object. */
export type InventoryHttpPorts = InventoryPorts &
  InventoryReadPorts &
  Pick<InventoryReader, 'personNames'>;

export interface InventoryDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: InventoryHttpPorts;
  /** The branch's business date, from the host. The allocation board, the scan route, the count measures and the stock ages are refused without it. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
}
