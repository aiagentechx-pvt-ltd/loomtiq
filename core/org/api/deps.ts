import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { SiteLedger } from '../application/writes';

export interface OrgDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly sites?: SiteLedger;
}
