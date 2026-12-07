import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  applyItemChange,
  changeStatusCommand,
  readLocationsByIds,
  readStockKeyLocationType,
  receiveStockCommand,
  type InventoryHttpPorts,
  type TrackingDefinitions,
} from '@loomtiq/inventory';
import type { GatePorts } from '@loomtiq/gate';
import { ItemChangeListeners, readItemsByIds, readPartiesByIds } from '@loomtiq/master-data';
import { companyIdOfBranch, readBranch, type OrgCaller } from '@loomtiq/org';
import { readExpectedReceiptsByIds, type PurchasingPorts } from '@loomtiq/purchasing';
import { createInspectionRequestCommand, type QualityPorts } from '@loomtiq/quality';
import { isActiveUnit, readUnitCodes } from '@loomtiq/reference';
import {
  loadApparelStockStates,
  loadTrackingDefinitions,
  type ResolvedStockStates,
} from './pack-source';

export interface ModulePortsInput {
  readonly db: AppDatabase;
  readonly resolver: ScopeResolver;
  /** Override the apparel pack root in tests. */
  readonly apparelPackRoot?: string;
}

export interface ModulePorts {
  readonly inventory: InventoryHttpPorts;
  readonly purchasing: PurchasingPorts;
  readonly gate: GatePorts;
  readonly quality: QualityPorts;
  readonly itemListeners: ItemChangeListeners;
  readonly isActiveUnit: typeof isActiveUnit;
}

/** Builds the three module port objects and the master-data item listener wiring. */
export function buildModulePorts(input: ModulePortsInput): ModulePorts {
  const stockStates = loadApparelStockStates(input.apparelPackRoot);
  const trackingDefinitions = loadTrackingDefinitions(input.apparelPackRoot);
  const inventory = inventoryPorts(stockStates, trackingDefinitions);
  const quality = qualityPorts(inventory);
  const purchasing = purchasingPorts(input, inventory, quality);
  const itemListeners = new ItemChangeListeners();
  itemListeners.register(applyItemChange);
  return {
    inventory,
    purchasing,
    gate: gatePorts(),
    quality,
    itemListeners,
    isActiveUnit,
  };
}

function inventoryPorts(
  stockStates: ResolvedStockStates,
  trackingDefinitions: TrackingDefinitions,
): InventoryHttpPorts {
  return {
    unitCodes: readUnitCodes,
    stockStates: () => stockStates,
    trackingDefinitions: () => trackingDefinitions,
  };
}

function purchasingPorts(
  input: ModulePortsInput,
  inventory: InventoryHttpPorts,
  quality: QualityPorts,
): PurchasingPorts {
  return {
    lookupItems: namedItems,
    lookupSuppliers: namedParties,
    lookupLocations: async (tx, ids) => {
      const rows = await readLocationsByIds(tx, ids);
      return new Map(rows.map((row) => [row.id, { id: row.id, code: row.code }]));
    },
    companyOfBranch: async (auth, branchId) => {
      const caller: OrgCaller = { db: input.db, auth, resolver: input.resolver };
      return (await readBranch(caller, branchId)).companyId;
    },
    receiveStock: (call) =>
      call.executeNested(
        receiveStockCommand({ branchId: call.branchId, ports: inventory }),
        call.command,
      ),
    createInspectionRequest: (call) =>
      call.executeNested(
        createInspectionRequestCommand({
          branchId: call.branchId,
          companyId: call.companyId,
          ports: quality,
        }),
        call.command,
      ),
  };
}

function gatePorts(): GatePorts {
  return {
    lookupExpectedReceipts: async (tx, ids) => {
      const rows = await readExpectedReceiptsByIds(tx, ids);
      return new Map(
        rows.map((row) => [row.id, { id: row.id, status: row.status, branchId: row.branchId }]),
      );
    },
  };
}

function qualityPorts(inventory: InventoryHttpPorts): QualityPorts {
  return {
    lookupItems: namedItems,
    lookupSuppliers: namedParties,
    lookupStockLocationType: readStockKeyLocationType,
    changeStockStatus: (call) =>
      call.executeNested(
        changeStatusCommand({ branchId: call.branchId, ports: inventory }),
        call.command,
      ),
    companyOfBranch: companyIdOfBranch,
  };
}

async function namedItems(tx: AppDatabase, ids: readonly string[]) {
  const rows = await readItemsByIds(tx, ids);
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, code: row.code, name: row.name, active: row.active },
    ]),
  );
}

async function namedParties(tx: AppDatabase, ids: readonly string[]) {
  const rows = await readPartiesByIds(tx, ids);
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, code: row.code, name: row.name, active: row.active },
    ]),
  );
}
