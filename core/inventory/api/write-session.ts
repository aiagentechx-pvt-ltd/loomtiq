import type { WriteCaller } from '@loomtiq/write';
import type { InventoryPorts } from '../application/ports';
import type { InventoryDeps } from './deps';
import type { SignedIn } from './request';

/** The ports of a route's commands. An optional port missing here is off on every route, in silence. */
export function writePorts(deps: { readonly ports: InventoryPorts }): InventoryPorts {
  return {
    unitCodes: deps.ports.unitCodes,
    entryDecimals: deps.ports.entryDecimals,
    ...(deps.ports.confirmRelease && { confirmRelease: deps.ports.confirmRelease }),
    ...(deps.ports.requestIssued && { requestIssued: deps.ports.requestIssued }),
    companyOfBranch: deps.ports.companyOfBranch,
    branchToday: deps.ports.branchToday,
    ...(deps.ports.shelfLifeRules && { shelfLifeRules: deps.ports.shelfLifeRules }),
    trackingDefinitions: deps.ports.trackingDefinitions,
    ...(deps.ports.allocationPolicy && { allocationPolicy: deps.ports.allocationPolicy }),
    ...(deps.ports.stockCountRules && { stockCountRules: deps.ports.stockCountRules }),
    ...(deps.ports.placeZones && { placeZones: deps.ports.placeZones }),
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
