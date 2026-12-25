import { permissionKey } from '@loomtiq/auth';
import type { ItemData, ItemVariantData, MaterialRequest } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  applyItemChange,
  cancelMaterialRequestCommand,
  createLocationCommand,
  lockMaterialRequests,
  permissions as inventoryPermissions,
  raiseMaterialRequestCommand,
  readMaterialRequest,
  readMaterialRequestInTransaction,
  readMaterialRequests,
  type InventoryPorts,
} from '@loomtiq/inventory';
import { saveSeries } from '@loomtiq/numbering';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import type { HeldRequest, ProductionPorts } from '../../index';
import { asPlanner, branchOf } from './order-fixture';
import { author, catalogue, items, ports, variants } from './recipe-command-fixture';
import { database, home } from './recipe-fixture';

/** Registered once: the commands of both modules check the same catalogue, as in a host. */
catalogue.register(inventoryPermissions);
export const INVENTORY_KEYS = inventoryPermissions.map(permissionKey);

export const TODAY = '2027-01-10';

/** Inventory names units by id: one id for each unit code of the items. */
const unitIds = new Map(Object.values(items).map(({ baseUnit }) => [baseUnit, uuidv7()]));
const codesByUnitId = new Map([...unitIds].map(([unitCode, id]) => [id, unitCode]));

function unitIdOf(unitCode: string): string {
  const id = unitIds.get(unitCode);
  if (id === undefined) {
    throw new Error(`the fixture has no unit ${unitCode}`);
  }
  return id;
}

const companyOfBranch: InventoryPorts['companyOfBranch'] = async (_tx, branchId) => {
  const branch = home().branches.find(({ id }) => id === branchId);
  if (branch === undefined) {
    throw new Error(`the fixture has no branch ${branchId}`);
  }
  return branch.companyId;
};

export const inventoryPorts: InventoryPorts = {
  companyOfBranch,
  unitCodes: async () => codesByUnitId,
  entryDecimals: async (_tx, { unitCodes }) =>
    new Map(unitCodes.map((unitCode) => [unitCode, { kind: 'not_listed' }])),
  branchToday: async () => TODAY,
  trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
};

const stamp = () => ({
  version: 1,
  createdAt: '2026-01-15T10:00:00.000Z',
  createdBy: author().id,
  updatedAt: '2026-01-15T10:00:00.000Z',
  updatedBy: author().id,
});

/** Tells inventory of every item and variant of the fixture, as master data does. */
const copyItems = () =>
  asPlanner(async (tx) => {
    const { tenantId } = author();
    for (const { id, code, name, active, baseUnit, baseDecimals } of Object.values(items)) {
      const baseUnitId = unitIdOf(baseUnit);
      const roundMode = 'half-up';
      const itemClass = null;
      const item: ItemData = {
        ...stamp(),
        ...{ id, code, name, active, baseUnitId, baseDecimals, roundMode, itemClass },
      };
      const own = Object.values(variants).filter(({ itemId }) => itemId === id);
      const copies = own.map((variant): ItemVariantData => ({
        ...stamp(),
        ...variant,
        sku: null,
        gtin: null,
      }));
      await applyItemChange({ tx, tenantId, change: { item, variant: null } });
      for (const variant of copies) {
        await applyItemChange({ tx, tenantId, change: { item, variant } });
      }
    }
  });

/** Runs a command of inventory as the planner, with every right. */
export async function runInInventory<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: object,
): Promise<Result> {
  const { tenantId, id: userId, assignment, email } = author();
  const auth = { tenantId, userId, assignment };
  const { resolver } = database;
  const caller = {
    db: database.app,
    catalogue,
    resolver,
    auth,
    granted: new Set(INVENTORY_KEYS),
    scope: await resolver.resolve(auth),
    actor: { type: 'user' as const, id: userId, label: email },
  };
  const written = await executeCommand(caller, command, { commandId: uuidv7(), ...body });
  return written.data;
}

/** A place of inventory at the active branch. */
export async function createPlace(locationType: string, code: string): Promise<string> {
  const command = createLocationCommand({ branchId: branchOf(home()) });
  const place = { parentId: null, locationType, code, name: code };
  const created = await runInInventory(command, place);
  return created.locationId;
}

/** `prefix` numbers the documents `PO-00001` and on. */
const seedSeries = (documentType: string, prefix: string) =>
  asPlanner(async (tx) => {
    const companyId = await companyOfBranch(tx, branchOf(home()));
    const { tenantId, id: actorId } = author();
    const template = `${prefix}-{seq:5}`;
    await saveSeries(tx, { tenantId, actorId, companyId, documentType, prefix, template });
  });

/** Every material request inventory has, with its lines. */
export async function storedRequests(): Promise<MaterialRequest[]> {
  const { tenantId, id: userId, assignment } = author();
  const { app: db, resolver } = database;
  const reader = { db, resolver, auth: { tenantId, userId, assignment } };
  const readPorts = {
    unitCodes: async () => codesByUnitId,
    stockStates: () => ({ labels: [], rules: [] }),
  };
  const { rows } = await readMaterialRequests(reader, {});
  const found = await Promise.all(
    rows.map(({ materialRequestId }) => readMaterialRequest(reader, readPorts, materialRequestId)),
  );
  return found.flatMap((request) => request ?? []);
}

async function holdMaterialRequest(tx: AppDatabase, requestId: string): Promise<HeldRequest> {
  await lockMaterialRequests(tx, [requestId]);
  const held = await readMaterialRequestInTransaction(tx, inventoryPorts, requestId);
  if (held === null) {
    throw new Error(`inventory has no request ${requestId}`);
  }
  const { materialRequestId, number, version, state, lines } = held;
  const hasIssues = lines.some(({ issued }) => issued.value !== '0');
  return { materialRequestId, number, version, isOpen: state === 'open', hasIssues };
}

/** Inventory with the items, a production place and the number series, and production wired to it as a host does. */
export async function wiredToInventory({ hasOrderSeries = true } = {}): Promise<{
  placeId: string;
  ports: Required<ProductionPorts>;
}> {
  await copyItems();
  const placeId = await createPlace('production', 'LINE-1');
  if (hasOrderSeries) {
    await seedSeries('production_order', 'PO');
  }
  await seedSeries('material_request', 'MR');
  const place = {
    id: placeId,
    code: 'LINE-1',
    branchId: branchOf(home()),
    locationType: 'production',
    active: true,
  };
  return {
    placeId,
    ports: {
      ...ports,
      lookupPlaces: async (_tx, ids) => new Map(ids.includes(placeId) ? [[placeId, place]] : []),
      companyOfBranch,
      businessDateOf: async () => TODAY,
      raiseMaterialRequest: ({ executeNested, branchId, command }) =>
        executeNested(raiseMaterialRequestCommand({ branchId, ports: inventoryPorts }), command),
      holdMaterialRequest,
      cancelMaterialRequest: ({ executeNested, branchId, command }) =>
        executeNested(cancelMaterialRequestCommand({ branchId }), command),
    },
  };
}
