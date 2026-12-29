import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { BranchClockOf, GatePorts } from '../application/ports';

export interface GateDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: GatePorts;
  readonly branchClockOf?: BranchClockOf | undefined;
}
