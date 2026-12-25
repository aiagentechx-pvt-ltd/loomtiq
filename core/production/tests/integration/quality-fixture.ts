import { permissionKey } from '@loomtiq/auth';
import type { CreateInspectionRequestInput } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import {
  changeStatusCommand,
  readShortStock,
  readStockKeyLocationType,
  readStockKeyPlaces,
  readUncoveredStock,
} from '@loomtiq/inventory';
import {
  createInspectionRequestCommand,
  decideDispositionCommand,
  INSPECTION_REQUEST_NUMBER_TYPE,
  inspectionRequest,
  permissions as qualityPermissions,
  type QualityPorts,
} from '@loomtiq/quality';
import type { ProductionPorts } from '../../index';
import {
  createPlace,
  inventoryPorts,
  runAsPlanner,
  seedSeries,
  TODAY,
  wiredToInventory,
} from './inventory-fixture';
import { asPlanner, branchOf } from './order-fixture';
import { catalogue } from './recipe-command-fixture';
import { home } from './recipe-fixture';

catalogue.register(qualityPermissions);
export const REQUEST_KEY = 'quality.request.save';
const QUALITY_KEYS = qualityPermissions.map(permissionKey);

/**
 * Inventory and quality with their own commands, wired as a host does, with a store and two quality
 * places. The items in `toInspect` need an inspection. `opened` lists the requests production asked for.
 */
export async function wiredToQuality(toInspect: readonly string[]) {
  const wired = await wiredToInventory();
  await seedSeries(INSPECTION_REQUEST_NUMBER_TYPE, 'INSP');
  const storeId = await createPlace('storage', 'STORE-1');
  const qualityId = await createPlace('quality', 'QUALITY-1');
  const otherQualityId = await createPlace('quality', 'QUALITY-2');
  const placeTypes = new Map([
    [storeId, 'storage'],
    [qualityId, 'quality'],
    [otherQualityId, 'quality'],
  ]);
  const opened: CreateInspectionRequestInput[] = [];
  const { lookupItems, lookupVariants, lookupPlaces } = wired.ports;
  const qualityPorts = {
    lookupItems,
    lookupVariants,
    lookupSuppliers: async () => new Map(),
    lookupStockPlaces: readStockKeyPlaces,
    lookupStockLocationType: readStockKeyLocationType,
  } satisfies Partial<QualityPorts>;
  const ports: Required<ProductionPorts> = {
    ...wired.ports,
    lookupPlaces: async (tx, ids) => {
      const known = await lookupPlaces(tx, ids);
      const others = [...placeTypes]
        .filter(([id]) => ids.includes(id))
        .map(([id, locationType]) => {
          const place = { id, code: locationType, branchId: branchOf(home()), locationType };
          return [id, { ...place, active: true }] as const;
        });
      return new Map([...known, ...others]);
    },
    itemsToInspect: async (_tx, ids) => new Set(ids.filter((id) => toInspect.includes(id))),
    createInspectionRequest: ({ executeNested, branchId, companyId, command }) => {
      opened.push(command);
      return executeNested(
        createInspectionRequestCommand({ branchId, companyId, ports: qualityPorts }),
        command,
      );
    },
  };
  return { ...wired, ports, storeId, qualityId, otherQualityId, opened };
}

/** Every inspection request quality has, oldest first, with its quantity as people write it. */
export async function inspectionRequests() {
  const rows = await asPlanner((tx) => tx.select().from(inspectionRequest));
  return rows
    .map((row) => ({ ...row, lotValue: addDecimal(row.lotValue, '0') }))
    .sort((one, other) => one.number.localeCompare(other.number));
}

/** Quality decides about the stock of a request that nobody inspected yet. */
export async function decide(requestId: string, action: 'adjust' | 'release'): Promise<void> {
  const branchId = branchOf(home());
  const companyId = await asPlanner((tx) => inventoryPorts.companyOfBranch(tx, branchId));
  const command = decideDispositionCommand({
    branchId,
    companyId,
    businessDate: TODAY,
    ports: {
      changeStockStatus: ({ executeNested, command: change }) =>
        executeNested(
          changeStatusCommand({ branchId, ports: inventoryPorts, releaseAlreadyDecided: true }),
          change,
        ),
      findUncoveredStock: (tx, _branchId, moved) =>
        readUncoveredStock(tx, { branchId, ports: inventoryPorts }, moved),
      findShortStock: (tx, _branchId, moved) =>
        readShortStock(tx, { branchId, ports: inventoryPorts }, moved),
    },
  });
  const body = { commandId: uuidv7(), requestId, expectedRequestVersion: 1, action };
  await runAsPlanner(command, body, QUALITY_KEYS);
}
