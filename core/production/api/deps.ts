import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import type { ProductionPorts } from '../application/ports';
import type { ProductionReader } from '../application/reader';
import { signedIn, type ProductionRequest } from './request';

export interface ProductionDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly ports: ProductionPorts;
}

/** Who writes, with the scope of their sign-in. */
export async function writeCallerOf(
  { db, catalogue, resolver }: ProductionDeps,
  request: ProductionRequest,
): Promise<WriteCaller> {
  const { auth, loginId, permissions } = signedIn(request);
  return {
    db,
    catalogue,
    resolver,
    auth,
    granted: permissions,
    scope: await resolver.resolve(auth),
    actor: { type: 'user', id: auth.userId, label: loginId },
  };
}

export const readerOf = (
  { db, resolver, ports }: ProductionDeps,
  request: ProductionRequest,
): ProductionReader => ({ db, resolver, ports, auth: signedIn(request).auth });
