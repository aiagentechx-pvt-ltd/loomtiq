import { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool } from '@loomtiq/db';
import { InMemoryObjectStorage } from '@loomtiq/files';
import type { PurchasingDeps } from '../api/deps';
import type { PurchasingPorts } from '../application/ports';
import type { PurchasingReadCaller } from '../application/read-support';

export const branchId = '0199b2a0-7c31-7abc-8def-000000000011';
const companyId = '0199b2a0-7c31-7abc-8def-000000000022';
const auth = {
  tenantId: '0199b2a0-7c31-7abc-8def-000000000033',
  userId: '0199b2a0-7c31-7abc-8def-000000000044',
  assignment: { level: 'corporate' as const },
};

/** A stand-in for something the check under test must never reach. */
function notReached(): never {
  throw new Error('This stand-in must not be used.');
}

const unreachablePorts: PurchasingPorts = {
  lookupItems: notReached,
  lookupUnits: notReached,
  entryDecimals: notReached,
  lookupSuppliers: notReached,
  lookupItemsByCode: notReached,
  lookupSuppliersByCode: notReached,
  lookupLocations: notReached,
  companyOfBranch: () => Promise.resolve(companyId),
  packageTypes: notReached,
  checkPackageAttributes: notReached,
  findGateArrivals: notReached,
  itemsTrackedByLot: notReached,
  receiveStock: notReached,
  createInspectionRequest: notReached,
};

/** A database whose pool never connects: any read or write made through it fails. */
const idleDatabase = () => createDatabase(createPool('postgresql://idle:idle@127.0.0.1:1/idle', 1));

export function idleDeps(): PurchasingDeps {
  return {
    db: idleDatabase(),
    catalogue: new PermissionCatalogue(),
    resolver: { resolve: notReached },
    ports: unreachablePorts,
    storage: new InMemoryObjectStorage(),
  };
}

/** A caller of the given supplier (or of our staff) that cannot read anything. */
export function idleReader(partyId: string | null): PurchasingReadCaller {
  return {
    db: idleDatabase(),
    auth,
    resolver: { resolve: notReached },
    ports: unreachablePorts,
    partyId,
    activeBranchId: branchId,
  };
}

export const verifiedAuth = auth;
