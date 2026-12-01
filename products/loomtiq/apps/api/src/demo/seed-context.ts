import { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { MasterDataWriteDeps } from '@loomtiq/master-data';
import type { OrgWriteDeps, SiteLedger } from '@loomtiq/org';
import type { ReferenceWriteDeps } from '@loomtiq/reference';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { registeredPermissions } from '../permissions';

export interface SeedActor {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly auth: VerifiedAuthContext;
  readonly granted: ReadonlySet<string>;
  readonly actorLabel: string;
}

export function freshCatalogue(): PermissionCatalogue {
  const catalogue = new PermissionCatalogue();
  catalogue.register(registeredPermissions);
  return catalogue;
}

export function orgDeps(actor: SeedActor, sites: SiteLedger): OrgWriteDeps {
  return {
    db: actor.db,
    catalogue: actor.catalogue,
    resolver: actor.resolver,
    auth: actor.auth,
    granted: actor.granted,
    actor: { type: 'user', id: actor.auth.userId, label: actor.actorLabel },
    sites,
  };
}

export function referenceDeps(actor: SeedActor): ReferenceWriteDeps {
  return {
    db: actor.db,
    catalogue: actor.catalogue,
    resolver: actor.resolver,
    auth: actor.auth,
    granted: actor.granted,
    actor: { type: 'user', id: actor.auth.userId, label: actor.actorLabel },
  };
}

export function masterDeps(actor: SeedActor, ports: ModulePorts): MasterDataWriteDeps {
  return {
    db: actor.db,
    catalogue: actor.catalogue,
    resolver: actor.resolver,
    auth: actor.auth,
    granted: actor.granted,
    actor: { type: 'user', id: actor.auth.userId, label: actor.actorLabel },
    isActiveUnit: ports.isActiveUnit,
    listeners: ports.itemListeners,
  };
}

export async function commandCaller(actor: SeedActor): Promise<WriteCaller> {
  return {
    db: actor.db,
    catalogue: actor.catalogue,
    resolver: actor.resolver,
    auth: actor.auth,
    granted: actor.granted,
    scope: await actor.resolver.resolve(actor.auth),
    actor: { type: 'user', id: actor.auth.userId, label: actor.actorLabel },
  };
}
