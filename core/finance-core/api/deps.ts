import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { WhereUsedRegistry } from '@loomtiq/write';

export interface FinanceCoreDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly whereUsed: WhereUsedRegistry;
}
