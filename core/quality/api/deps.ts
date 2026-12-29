import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ObjectStorage } from '@loomtiq/files';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { QualityPorts } from '../application/ports';

export interface QualityDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: QualityPorts;
  /** The file storage the files module uses. Without it, the photo of a defect cannot be read. */
  readonly storage?: ObjectStorage;
  /** The business date of a branch. Without it, a decision uses the UTC date of the request. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
}
