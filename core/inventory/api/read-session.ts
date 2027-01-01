import { InternalServerErrorException } from '@nestjs/common';
import type { InventoryReadPorts, InventoryReader } from '../application/read-deps';
import type { InventoryDeps } from './deps';
import type { SignedIn } from './request';

/** Reads see the branches of the signed-in principal's scope. */
export function readerOf(principal: SignedIn, deps: InventoryDeps): InventoryReader {
  const { db, resolver, ports } = deps;
  return { db, auth: principal.auth, resolver, personNames: ports.personNames };
}

/** An optional port missing here is off on every read that uses these ports, in silence. */
export function readPortsOf(deps: { readonly ports: InventoryReadPorts }): InventoryReadPorts {
  return {
    unitCodes: deps.ports.unitCodes,
    stockStates: deps.ports.stockStates,
    ...(deps.ports.stockHealth && { stockHealth: deps.ports.stockHealth }),
    ...(deps.ports.shelfLifeRules && { shelfLifeRules: deps.ports.shelfLifeRules }),
  };
}

/** The active branch's business date, read before a read's own transaction starts. */
export function businessDateOf(principal: SignedIn, deps: InventoryDeps): Promise<string> {
  if (deps.businessDateOf === undefined) {
    throw new InternalServerErrorException(
      'The host gave inventory no businessDateOf, so a read cannot be dated.',
    );
  }
  return deps.businessDateOf(principal.branchId);
}
