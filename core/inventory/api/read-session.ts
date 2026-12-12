import type { InventoryReadPorts, InventoryReader } from '../application/read-deps';
import type { InventoryDeps } from './deps';
import type { SignedIn } from './request';

/** Reads see the branches of the signed-in principal's scope. */
export function readerOf(principal: SignedIn, deps: InventoryDeps): InventoryReader {
  return { db: deps.db, auth: principal.auth, resolver: deps.resolver };
}

export function readPortsOf(deps: InventoryDeps): InventoryReadPorts {
  return { unitCodes: deps.ports.unitCodes, stockStates: deps.ports.stockStates };
}
