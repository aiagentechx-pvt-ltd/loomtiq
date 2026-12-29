import { eq } from 'drizzle-orm';
import { permissionKey } from '@loomtiq/auth';
import type { CreateInspectionRequestInput } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import {
  changeStatusCommand,
  readEarlierStockKeys,
  readShortStock,
  readStockKeyLocationType,
  readStockKeyPlaces,
  readUncoveredStock,
  setInspectionRequiredCommand,
} from '@loomtiq/inventory';
import {
  createInspectionRequestCommand,
  decideDispositionCommand,
  disposition,
  INSPECTION_REQUEST_NUMBER_TYPE,
  inspectionRequest,
  permissions as qualityPermissions,
  readStockKeysInOpenRequest,
  type QualityPorts,
} from '@loomtiq/quality';
import type { LotOfOutput } from '../../application/ports';
import type { ProductionPorts } from '../../index';
import {
  createPlace,
  inventoryPorts,
  runAsPlanner,
  runInInventory,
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

/** Those of the stock keys that an open request names, or that hold stock moved from a key it names. */
async function keysUnderInspection(tx: AppDatabase, stockKeyIds: readonly string[]) {
  const earlierKeys = await readEarlierStockKeys(tx, stockKeyIds);
  const keysOf = (id: string) => [id, ...(earlierKeys.get(id) ?? [])];
  const named = await readStockKeysInOpenRequest(tx, {
    branchId: branchOf(home()),
    stockKeyIds: stockKeyIds.flatMap(keysOf),
  });
  return new Set(stockKeyIds.filter((id) => keysOf(id).some((key) => named.has(key))));
}

/**
 * Inventory and quality with their own commands, wired as a host does, with a store and three quality
 * places. The items in `toInspect` need an inspection. `opened` lists the requests that production asked for, and `asked` the lots it asked about.
 */
export async function wiredToQuality(toInspect: readonly string[]) {
  const wired = await wiredToInventory();
  await seedSeries(INSPECTION_REQUEST_NUMBER_TYPE, 'INSP');
  for (const itemId of toInspect) {
    await runInInventory(setInspectionRequiredCommand, { itemId, inspectionRequired: true });
  }
  const storeId = await createPlace('storage', 'STORE-1');
  const qualityId = await createPlace('quality', 'QUALITY-1');
  const otherQualityId = await createPlace('quality', 'QUALITY-2');
  const thirdQualityId = await createPlace('quality', 'QUALITY-3');
  const placeTypes = new Map([
    [storeId, 'storage'],
    [qualityId, 'quality'],
    [otherQualityId, 'quality'],
    [thirdQualityId, 'quality'],
  ]);
  const opened: CreateInspectionRequestInput[] = [];
  const asked: (readonly LotOfOutput[])[] = [];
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
    uninspectedStockOfLots: async (tx, wanted) => {
      asked.push(wanted.lots);
      const waiting = await wired.ports.stockAwaitingInspection(tx, wanted);
      const waitingKeyIds = waiting.map(({ stockKeyId }) => stockKeyId);
      const covered = await keysUnderInspection(tx, waitingKeyIds);
      return waiting.filter(({ stockKeyId }) => !covered.has(stockKeyId));
    },
    stockKeysUnderInspection: readStockKeysInOpenRequest,
    createInspectionRequest: ({ executeNested, branchId, companyId, command }) => {
      opened.push(command);
      return executeNested(
        createInspectionRequestCommand({ branchId, companyId, ports: qualityPorts }),
        command,
      );
    },
  };
  return { ...wired, ports, storeId, qualityId, otherQualityId, thirdQualityId, opened, asked };
}

/** Every inspection request quality has, oldest first, with its quantity as people write it. */
export async function inspectionRequests() {
  const rows = await asPlanner((tx) => tx.select().from(inspectionRequest));
  return rows
    .map((row) => ({ ...row, lotValue: addDecimal(row.lotValue, '0') }))
    .sort((one, other) => one.number.localeCompare(other.number));
}

/** Quality decides about the stock of a request that nobody inspected yet. */
export async function decide(
  requestId: string,
  action: 'adjust' | 'reject' | 'release',
): Promise<void> {
  const branchId = branchOf(home());
  const companyId = await asPlanner((tx) => inventoryPorts.companyOfBranch(tx, branchId));
  const command = decideDispositionCommand({
    branchId,
    companyId,
    businessDate: TODAY,
    ports: {
      lookupStockLocationType: readStockKeyLocationType,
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
  const reason = action === 'reject' ? 'Wrong label' : undefined;
  const body = { commandId: uuidv7(), requestId, expectedRequestVersion: 1, action, reason };
  await runAsPlanner(command, body, QUALITY_KEYS);
}

/** What quality decided about a request, as it is stored. */
export const decisionsOf = (requestId: string) =>
  asPlanner((tx) => tx.select().from(disposition).where(eq(disposition.requestId, requestId)));
