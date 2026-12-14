import type { WriteCaller } from '@loomtiq/write';
import type { InventoryPorts } from '../application/ports';
import type { InventoryDeps } from './deps';
import type { SignedIn } from './request';

export function writePorts(deps: InventoryDeps): InventoryPorts {
  return {
    unitCodes: deps.ports.unitCodes,
    companyOfBranch: deps.ports.companyOfBranch,
    trackingDefinitions: deps.ports.trackingDefinitions,
    ...(deps.ports.allocationPolicy && { allocationPolicy: deps.ports.allocationPolicy }),
    ...(deps.ports.stockCountRules && { stockCountRules: deps.ports.stockCountRules }),
  };
}

export async function writeCaller(principal: SignedIn, deps: InventoryDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(principal.auth);
  const actor = { type: 'user' as const, id: principal.auth.userId, label: principal.loginId };
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope,
    actor,
  };
}
