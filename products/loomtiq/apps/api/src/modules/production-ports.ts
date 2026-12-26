import { addDecimal } from '@loomtiq/decimal';
import type { AppDatabase } from '@loomtiq/db';
import {
  cancelMaterialRequestCommand,
  closeMaterialRequestCommand,
  describeDocumentMovements,
  describeHandlingUnits,
  describeLots,
  describeStockLife,
  describeStockLines,
  holdMaterialRequest,
  issueAgainstRequestCommand,
  issueHandlingUnitsToProductionCommand,
  issueToProductionCommand,
  issueUnitsAgainstRequestCommand,
  lockStockToProduce,
  PRODUCTION_ORDER_DOCUMENT_TYPE,
  productionReportCommand,
  raiseMaterialRequestCommand,
  readDocumentMovements,
  readEarlierStockKeys,
  readItemsToInspect,
  readItemsTrackedByLot,
  readLocationsByIds,
  readLotOrigins,
  readMaterialRequestInTransaction,
  readOpenHoldsOfRequest,
  readStockAwaitingInspection,
  readStockKeysTakenFrom,
  returnFromProductionCommand,
  returnHandlingUnitsFromProductionCommand,
  reverseDocumentMovementCommand,
  transferCommand,
  transferHandlingUnitsCommand,
  type DocumentMovementLine,
  type InventoryHttpPorts,
  type StockLineOfKey,
} from '@loomtiq/inventory';
import { readItemsByIds } from '@loomtiq/master-data';
import { companyIdOfBranch } from '@loomtiq/org';
import type { ProductionPorts, StockRecord } from '@loomtiq/production';
import {
  createInspectionRequestCommand,
  readStockKeysInOpenRequest,
  type QualityPorts,
} from '@loomtiq/quality';
import { isZeroQuantity } from '@loomtiq/quantity';
import { readUnitCodes } from '@loomtiq/reference';
import type { Edition } from './edition';
import { loadExtraLineReasons } from './extra-line-reasons';
import { lookupVariants, readMasterDataByIds } from './named-items';
import { rethrowWithInventoryCode } from './nested-inventory-refusal';

type Port<Name extends keyof ProductionPorts> = Required<ProductionPorts>[Name];

function unitCodeOf(unitCodes: ReadonlyMap<string, string>, unitId: string): string {
  const unitCode = unitCodes.get(unitId);
  if (unitCode === undefined) {
    throw new Error(`Unit ${unitId} was not found.`);
  }
  return unitCode;
}

const lookupItems: Port<'lookupItems'> = async (tx, ids) => {
  const items = await readMasterDataByIds(tx, ids, readItemsByIds);
  const unitCodes = await readUnitCodes(tx, [...new Set(items.map((item) => item.baseUnitId))]);
  return new Map(
    items.map(({ id, code, name, active, baseUnitId, baseDecimals }) => [
      id,
      { id, code, name, active, baseUnit: unitCodeOf(unitCodes, baseUnitId), baseDecimals },
    ]),
  );
};

const lookupPlaces: Port<'lookupPlaces'> = async (tx, ids) => {
  const places = await readLocationsByIds(tx, ids);
  return new Map(
    places.map(({ id, code, branchId, type: locationType, active }) => [
      id,
      { id, code, branchId, locationType, active },
    ]),
  );
};

const lookupHandlingUnits: Port<'lookupHandlingUnits'> = async (tx, unitIds) => {
  const units = await describeHandlingUnits(tx, unitIds);
  return new Map(
    [...units].map(([id, { code, branchId, place, contents }]) => [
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
};

/** Production compares measured values, so one without a unit, such as a date, is left out. */
const lotsWithMeasuredValues: Port<'describeLots'> = async (tx, lotIds) => {
  const lots = await describeLots(tx, lotIds);
  return new Map(
    [...lots].map(([id, { code, manufactureDate, attributes }]) => {
      const measured = attributes.flatMap(({ code: key, value, unit }) =>
        unit === undefined ? [] : [[key, { value, unit }] as const],
      );
      return [id, { id, code, manufactureDate, attributes: new Map(measured) }];
    }),
  );
};

const readRequestHolds: Port<'readRequestHolds'> = async (tx, wanted) => {
  const holds = await readOpenHoldsOfRequest(tx, wanted);
  const unitCodes = await readUnitCodes(tx, [...new Set(holds.map((hold) => hold.baseUnitId))]);
  return holds.map(({ reservationId, stockKeyId, heldBase, baseUnitId }) => ({
    reservationId,
    stockKeyId,
    quantity: { value: heldBase, unit: unitCodeOf(unitCodes, baseUnitId) },
  }));
};

/** Held until an inspection, in an open request or not. */
const stockAwaitingInspection: Port<'stockAwaitingInspection'> = async (tx, asked) => {
  const found = await readStockAwaitingInspection(tx, asked);
  const unitCodes = await readUnitCodes(tx, [...new Set(found.map((stock) => stock.baseUnitId))]);
  return found.map(({ onHand, baseUnitId, ...stock }) => ({
    ...stock,
    // Adding zero drops the zeros at the end: 5.500000 is stored, 5.5 is shown.
    onHand: { value: addDecimal(onHand, '0'), unit: unitCodeOf(unitCodes, baseUnitId) },
  }));
};

/**
 * Leaves out what an open request covers. A request names the stock key that the stock lay under
 * when it opened, so stock that somebody moved since is found by its earlier keys. A second request
 * for it could release what the first one failed.
 */
const uninspectedStockOfLots: Port<'uninspectedStockOfLots'> = async (tx, asked) => {
  const waiting = await stockAwaitingInspection(tx, asked);
  const waitingKeyIds = waiting.map(({ stockKeyId }) => stockKeyId);
  const earlierKeys = await readEarlierStockKeys(tx, waitingKeyIds);
  const keysOf = (stockKeyId: string) => [stockKeyId, ...(earlierKeys.get(stockKeyId) ?? [])];
  const inOpenRequest = await readStockKeysInOpenRequest(tx, {
    branchId: asked.branchId,
    stockKeyIds: [...new Set(waitingKeyIds.flatMap(keysOf))],
  });
  return waiting.filter(
    ({ stockKeyId }) => !keysOf(stockKeyId).some((id) => inOpenRequest.has(id)),
  );
};

/** The lines of a request that are not issued in full. */
async function linesToIssueOf(
  tx: AppDatabase,
  inventory: InventoryHttpPorts,
  materialRequestId: string,
) {
  const request = await readMaterialRequestInTransaction(tx, inventory, materialRequestId);
  return (request?.lines ?? [])
    .filter(({ open }) => !isZeroQuantity(open))
    .map(({ lineId, item, variant }) => ({
      id: lineId,
      itemId: item.id,
      variantId: variant?.id ?? null,
    }));
}

/** A line of inventory's stock read, in production's words. */
function stockRecordOf(line: StockLineOfKey, expiresOn: string | null): StockRecord {
  return {
    id: line.stockKeyId,
    branchId: line.branchId,
    itemId: line.item.id,
    variantId: line.variant?.id ?? null,
    placeId: line.location.id,
    status: line.status,
    lotId: line.lot?.id ?? null,
    lotCode: line.lot?.code ?? null,
    expiresOn,
    handlingUnitId: line.handlingUnit?.id ?? null,
    onHand: line.onHand,
  };
}

const movementLineOf = (line: DocumentMovementLine) => ({
  stockKeyId: line.stockKeyId,
  itemId: line.item.id,
  variantId: line.variant?.id ?? null,
  lotId: line.lotId,
  effect: line.effect,
  quantity: line.baseQuantity,
});

/** What production reads of inventory through inventory's own ports. */
function stockReads(inventory: InventoryHttpPorts) {
  return {
    lookupStock: async (tx, stockKeyIds) => {
      const lines = await describeStockLines(tx, inventory, stockKeyIds);
      const lives = await describeStockLife(tx, stockKeyIds);
      return new Map(
        lines.map((line) => {
          const expiresOn = lives.get(line.stockKeyId)?.expiryDate ?? null;
          return [line.stockKeyId, stockRecordOf(line, expiresOn)];
        }),
      );
    },
    readDocumentMovements: async (tx, document) => {
      const movements = await readDocumentMovements(tx, inventory, document);
      return movements.map(({ movementId, movementType, reversalOf, lines }) => ({
        movementId,
        movementType,
        reversalOf,
        lines: lines.map(movementLineOf),
      }));
    },
    holdMaterialRequest: async (tx, wanted) => {
      const held = await holdMaterialRequest(tx, wanted);
      if (held === null) {
        return null;
      }
      const linesToIssue = held.isOpen
        ? await linesToIssueOf(tx, inventory, wanted.materialRequestId)
        : [];
      return { ...held, linesToIssue };
    },
    readOrderPostings: (tx, document) => describeDocumentMovements(tx, inventory, document),
    materialRequestNumber: async (tx, requestId) =>
      (await readMaterialRequestInTransaction(tx, inventory, requestId))?.number ?? null,
  } satisfies ProductionPorts;
}

/** The commands of inventory on the material request of an order. Each refusal keeps inventory's code and status. */
function requestCommands(ports: InventoryHttpPorts) {
  return {
    raiseMaterialRequest: ({ executeNested, branchId, command }) =>
      executeNested(
        raiseMaterialRequestCommand({
          branchId,
          ports,
          // Worked out from the recipe. What a person types is judged by inventory, in the commands below.
          quantitiesAlreadyChecked: true,
        }),
        command,
      ).catch(rethrowWithInventoryCode),
    issueAgainstRequest: ({ executeNested, branchId, command }) =>
      executeNested(issueAgainstRequestCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    issueUnitsAgainstRequest: ({ executeNested, branchId, command }) =>
      executeNested(issueUnitsAgainstRequestCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    closeMaterialRequest: ({ executeNested, branchId, command }) =>
      executeNested(closeMaterialRequestCommand({ branchId }), command).catch(
        rethrowWithInventoryCode,
      ),
    cancelMaterialRequest: ({ executeNested, branchId, command }) =>
      executeNested(
        cancelMaterialRequestCommand({
          branchId,
          ownDocumentType: PRODUCTION_ORDER_DOCUMENT_TYPE,
        }),
        command,
      ).catch(rethrowWithInventoryCode),
  } satisfies ProductionPorts;
}

/** The commands of inventory that move stock for an order. Each refusal keeps inventory's code and status. */
function stockCommands(ports: InventoryHttpPorts) {
  return {
    issueToProduction: ({ executeNested, branchId, command }) =>
      executeNested(issueToProductionCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    issueHandlingUnitsToProduction: ({ executeNested, branchId, command }) =>
      executeNested(issueHandlingUnitsToProductionCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    reportProduction: ({ executeNested, branchId, command }) =>
      executeNested(productionReportCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    returnFromProduction: ({ executeNested, branchId, command }) =>
      executeNested(returnFromProductionCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    returnHandlingUnitsFromProduction: ({ executeNested, branchId, command }) =>
      executeNested(returnHandlingUnitsFromProductionCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    transferStock: ({ executeNested, branchId, command }) =>
      executeNested(transferCommand({ branchId, ports }), command).catch(rethrowWithInventoryCode),
    transferHandlingUnits: ({ executeNested, branchId, command }) =>
      executeNested(transferHandlingUnitsCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
    reverseDocumentMovement: ({ executeNested, branchId, command }) =>
      executeNested(reverseDocumentMovementCommand({ branchId, ports }), command).catch(
        rethrowWithInventoryCode,
      ),
  } satisfies ProductionPorts;
}

/** Every port is required here, so one that is not wired fails the type check. `AppModule` adds `businessDateOf`. */
type EveryPort = Omit<Required<ProductionPorts>, 'businessDateOf'>;

/**
 * Production's ports over master data, org, inventory and quality. Nested commands run under the
 * caller's own rights (ADR-0039 D1).
 */
export function productionPorts(
  {
    inventory,
    quality,
  }: { readonly inventory: InventoryHttpPorts; readonly quality: QualityPorts },
  edition: Edition,
): EveryPort {
  const extraReasons = loadExtraLineReasons(edition.industry.root);
  return {
    lookupItems,
    lookupVariants,
    lookupPlaces,
    companyOfBranch: companyIdOfBranch,
    lookupHandlingUnits,
    itemsTrackedByLot: readItemsTrackedByLot,
    describeLots: lotsWithMeasuredValues,
    lookupLots: readLotOrigins,
    readRequestHolds,
    lockStockToProduce: (session, stock) =>
      lockStockToProduce(session, stock).catch(rethrowWithInventoryCode),
    itemsToInspect: readItemsToInspect,
    stockAwaitingInspection,
    uninspectedStockOfLots,
    stockKeysUnderInspection: readStockKeysInOpenRequest,
    stockKeysTakenFrom: readStockKeysTakenFrom,
    extraReasons: () => extraReasons,
    ...stockReads(inventory),
    ...requestCommands(inventory),
    ...stockCommands(inventory),
    createInspectionRequest: ({ executeNested, branchId, companyId, command }) =>
      executeNested(
        createInspectionRequestCommand({ branchId, companyId, ports: quality }),
        command,
      ),
  };
}
