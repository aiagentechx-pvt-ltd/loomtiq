import { permissionKey } from '@loomtiq/auth';
import type { ItemData, ItemVariantData, MaterialRequest } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import {
  applyItemChange,
  cancelMaterialRequestCommand,
  closeMaterialRequestCommand,
  createLocationCommand,
  describeDocumentMovements,
  describeHandlingUnits,
  describeLots,
  describeStockLines,
  holdMaterialRequest,
  issueAgainstRequestCommand,
  issueHandlingUnitsToProductionCommand,
  issueToProductionCommand,
  issueUnitsAgainstRequestCommand,
  lockStockToProduce,
  productionReportCommand,
  permissions as inventoryPermissions,
  PRODUCTION_ORDER_DOCUMENT_TYPE as ownDocumentType,
  raiseMaterialRequestCommand,
  readDocumentMovements,
  readItemsToInspect,
  readItemsTrackedByLot,
  readLotOrigins,
  readMaterialRequest,
  readMaterialRequestInTransaction,
  readMaterialRequests,
  readOpenHoldsOfRequest,
  readStockAwaitingInspection,
  readStockKeysTakenFrom,
  returnFromProductionCommand,
  returnHandlingUnitsFromProductionCommand,
  reverseDocumentMovementCommand,
  transferCommand,
  transferHandlingUnitsCommand,
  type InventoryPorts,
  type InventoryReadPorts,
} from '@loomtiq/inventory';
import { saveSeries } from '@loomtiq/numbering';
import type { Quantity } from '@loomtiq/quantity';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import { noteRequestIssued, type ProductionPorts, type StockRecord } from '../../index';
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

function unitCodeOf(unitId: string): string {
  const code = codesByUnitId.get(unitId);
  if (code === undefined) {
    throw new Error(`the fixture has no unit ${unitId}`);
  }
  return code;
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
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: [
      {
        key: 'type_drum',
        messageKey: 'inventory.handlingUnit.type.drum',
        maxContentKeys: 1,
        mayContain: [],
        requiredAttributes: [],
      },
    ],
  }),
};

/** Inventory tells production about an issue against a request, as in a host. */
const tellingPorts: InventoryPorts = { ...inventoryPorts, requestIssued: noteRequestIssued };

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

/** Runs a command of another module as the planner, with every right of inventory and these. */
export async function runAsPlanner<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: object,
  moreKeys: readonly string[],
): Promise<Result> {
  const { tenantId, id: userId, assignment, email } = author();
  const auth = { tenantId, userId, assignment };
  const { resolver } = database;
  const caller = {
    db: database.app,
    catalogue,
    resolver,
    auth,
    granted: new Set([...INVENTORY_KEYS, ...moreKeys]),
    scope: await resolver.resolve(auth),
    actor: { type: 'user' as const, id: userId, label: email },
  };
  const written = await executeCommand(caller, command, { commandId: uuidv7(), ...body });
  return written.data;
}

/** Runs a command of inventory as the planner, with every right. */
export const runInInventory = <Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: object,
) => runAsPlanner(command, body, []);

/** A place of inventory at the active branch. */
export async function createPlace(locationType: string, code: string): Promise<string> {
  const command = createLocationCommand({ branchId: branchOf(home()) });
  const place = { parentId: null, locationType, code, name: code };
  const created = await runInInventory(command, place);
  return created.locationId;
}

/** `prefix` numbers the documents `PO-00001` and on. */
export const seedSeries = (documentType: string, prefix: string) =>
  asPlanner(async (tx) => {
    const companyId = await companyOfBranch(tx, branchOf(home()));
    const { tenantId, id: actorId } = author();
    const template = `${prefix}-{seq:5}`;
    await saveSeries(tx, { tenantId, actorId, companyId, documentType, prefix, template });
  });

export const readPorts: InventoryReadPorts = {
  unitCodes: async () => codesByUnitId,
  stockStates: () => ({ labels: [], rules: [] }),
};

/** Reads inventory as the planner. */
export function inventoryReader() {
  const { tenantId, id: userId, assignment } = author();
  const { app: db, resolver } = database;
  return { db, resolver, auth: { tenantId, userId, assignment } };
}

/** Every material request inventory has, with its lines. */
export async function storedRequests(): Promise<MaterialRequest[]> {
  const reader = inventoryReader();
  const { rows } = await readMaterialRequests(reader, {});
  const found = await Promise.all(
    rows.map(({ materialRequestId }) => readMaterialRequest(reader, readPorts, materialRequestId)),
  );
  return found.flatMap((request) => request ?? []);
}

/** Inventory holds the request, and its own read says what is still to issue. */
const holdRequestWithLines: Required<ProductionPorts>['holdMaterialRequest'] = async (
  tx,
  wanted,
) => {
  const held = await holdMaterialRequest(tx, wanted);
  if (held === null) {
    return null;
  }
  const request = await readMaterialRequestInTransaction(
    tx,
    inventoryPorts,
    wanted.materialRequestId,
  );
  const linesToIssue = (request?.lines ?? [])
    .filter(({ open }) => held.isOpen && open.value !== '0')
    .map(({ lineId: id, item, variant }) => ({
      id,
      itemId: item.id,
      variantId: variant?.id ?? null,
    }));
  return { ...held, linesToIssue };
};

const readRequestHolds: Required<ProductionPorts>['readRequestHolds'] = async (tx, wanted) => {
  const holds = await readOpenHoldsOfRequest(tx, wanted);
  return holds.map(({ reservationId, stockKeyId, heldBase, baseUnitId }) => ({
    reservationId,
    stockKeyId,
    quantity: { value: heldBase, unit: unitCodeOf(baseUnitId) },
  }));
};

/** No lot has an expiry date here: a test that needs one gives it. */
async function lookupStock(tx: AppDatabase, stockKeyIds: readonly string[]) {
  const lines = await describeStockLines(tx, readPorts, stockKeyIds);
  return new Map(
    lines.map(
      ({ stockKeyId, branchId, item, variant, location, status, lot, handlingUnit, onHand }) => {
        const stock: StockRecord = {
          id: stockKeyId,
          branchId,
          itemId: item.id,
          variantId: variant?.id ?? null,
          placeId: location.id,
          status,
          lotId: lot?.id ?? null,
          lotCode: lot?.code ?? null,
          expiresOn: null,
          handlingUnitId: handlingUnit?.id ?? null,
          onHand,
        };
        return [stockKeyId, stock];
      },
    ),
  );
}

const stockAwaitingInspection: Required<ProductionPorts>['stockAwaitingInspection'] = async (
  tx,
  asked,
) => {
  const found = await readStockAwaitingInspection(tx, asked);
  return found.map(({ onHand, baseUnitId, ...stock }) => ({
    ...stock,
    onHand: { value: addDecimal(onHand, '0'), unit: codesByUnitId.get(baseUnitId) ?? '' },
  }));
};

async function lookupHandlingUnits(tx: AppDatabase, unitIds: readonly string[]) {
  const units = await describeHandlingUnits(tx, unitIds);
  return new Map(
    [...units.values()].map(({ id, code, branchId, place, contents }) => [
      id,
      {
        id,
        code,
        branchId,
        placeId: place?.id ?? null,
        stockKeyIds: contents.map(({ stockKeyId }) => stockKeyId),
      },
    ]),
  );
}

export const readMovementsOf: Required<ProductionPorts>['readDocumentMovements'] = async (
  tx,
  document,
) => {
  const movements = await readDocumentMovements(tx, readPorts, document);
  return movements.map(({ movementId, movementType, reversalOf, lines }) => ({
    movementId,
    movementType,
    reversalOf,
    lines: lines.map(({ item, variant, lotId, stockKeyId, effect, baseQuantity }) => ({
      stockKeyId,
      itemId: item.id,
      variantId: variant?.id ?? null,
      lotId,
      effect,
      quantity: baseQuantity,
    })),
  }));
};

/** Inventory with the items, a production place and the number series, and production wired to it as a host does. */
export async function wiredToInventory({ hasOrderSeries = true } = {}): Promise<{
  placeId: string;
  ports: Required<ProductionPorts>;
  /** The measured values that every lot has. A test sets them. */
  lotValues: Map<string, Quantity>;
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
  const lotValues = new Map<string, Quantity>();
  return {
    placeId,
    lotValues,
    ports: {
      ...ports,
      lookupPlaces: async (_tx, ids) => new Map(ids.includes(placeId) ? [[placeId, place]] : []),
      companyOfBranch,
      businessDateOf: async () => TODAY,
      raiseMaterialRequest: ({ executeNested, branchId, command }) =>
        executeNested(raiseMaterialRequestCommand({ branchId, ports: inventoryPorts }), command),
      lookupStock,
      itemsToInspect: readItemsToInspect,
      uninspectedStockOfLots: async () => [],
      stockAwaitingInspection,
      createInspectionRequest: async () => {
        throw new Error('this fixture has no quality module');
      },
      extraReasons: () => [{ code: 'reason_a', messageKey: 'pack.sample.reason_a' }],
      reportProduction: ({ executeNested, branchId, command }) =>
        executeNested(productionReportCommand({ branchId, ports: inventoryPorts }), command),
      readRequestHolds,
      lockStockToProduce,
      issueAgainstRequest: ({ executeNested, branchId, command }) =>
        executeNested(issueAgainstRequestCommand({ branchId, ports: tellingPorts }), command),
      issueUnitsAgainstRequest: ({ executeNested, branchId, command }) =>
        executeNested(issueUnitsAgainstRequestCommand({ branchId, ports: tellingPorts }), command),
      issueToProduction: ({ executeNested, branchId, command }) =>
        executeNested(issueToProductionCommand({ branchId, ports: inventoryPorts }), command),
      issueHandlingUnitsToProduction: ({ executeNested, branchId, command }) =>
        executeNested(
          issueHandlingUnitsToProductionCommand({ branchId, ports: inventoryPorts }),
          command,
        ),
      lookupHandlingUnits,
      itemsTrackedByLot: readItemsTrackedByLot,
      describeLots: async (tx, lotIds) => {
        const lots = await describeLots(tx, lotIds);
        return new Map(
          [...lots].map(([id, { code, manufactureDate }]) => [
            id,
            { id, code, manufactureDate, attributes: lotValues },
          ]),
        );
      },
      transferStock: ({ executeNested, branchId, command }) =>
        executeNested(transferCommand({ branchId, ports: inventoryPorts }), command),
      transferHandlingUnits: ({ executeNested, branchId, command }) =>
        executeNested(transferHandlingUnitsCommand({ branchId, ports: inventoryPorts }), command),
      lookupLots: readLotOrigins,
      readDocumentMovements: readMovementsOf,
      returnFromProduction: ({ executeNested, branchId, command }) =>
        executeNested(returnFromProductionCommand({ branchId, ports: inventoryPorts }), command),
      returnHandlingUnitsFromProduction: ({ executeNested, branchId, command }) =>
        executeNested(
          returnHandlingUnitsFromProductionCommand({ branchId, ports: inventoryPorts }),
          command,
        ),
      holdMaterialRequest: holdRequestWithLines,
      cancelMaterialRequest: ({ executeNested, branchId, command }) =>
        executeNested(cancelMaterialRequestCommand({ branchId, ownDocumentType }), command),
      readOrderPostings: (tx, document) => describeDocumentMovements(tx, readPorts, document),
      materialRequestNumber: async (tx, requestId) =>
        (await readMaterialRequestInTransaction(tx, inventoryPorts, requestId))?.number ?? null,
      reverseDocumentMovement: ({ executeNested, branchId, command }) =>
        executeNested(reverseDocumentMovementCommand({ branchId, ports: inventoryPorts }), command),
      stockKeysUnderInspection: async () => new Set(),
      stockKeysTakenFrom: readStockKeysTakenFrom,
      closeMaterialRequest: ({ executeNested, branchId, command }) =>
        executeNested(closeMaterialRequestCommand({ branchId }), command),
    },
  };
}
