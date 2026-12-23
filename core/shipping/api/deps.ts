import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { ShippingPorts } from '../application/ports';
import type { ShippingReader } from '../application/read-deps';

export interface ShippingDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: ShippingPorts;
  /** The business date of a branch, as the host works it out. */
  readonly businessDateOf: (branchId: string) => Promise<string>;
  /** User id to display name, for the sheets. */
  readonly personNames: ShippingReader['personNames'];
  /** Branch id to name, for the sheets. */
  readonly branchNames: ShippingReader['branchNames'];
}
