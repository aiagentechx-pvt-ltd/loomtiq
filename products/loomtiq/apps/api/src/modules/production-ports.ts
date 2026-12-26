import type { AppDatabase } from '@loomtiq/db';
import {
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
  productionReportCommand,
  raiseMaterialRequestCommand,
  readDocumentMovements,
  readItemsTrackedByLot,
  readLocationsByIds,
  readMaterialRequestInTransaction,
  readOpenHoldsOfRequest,
  returnFromProductionCommand,
  returnHandlingUnitsFromProductionCommand,
  type DocumentMovementLine,
  type InventoryHttpPorts,
  type StockLineOfKey,
} from '@loomtiq/inventory';
import { readItemsByIds, readVariantsByIds } from '@loomtiq/master-data';
import { companyIdOfBranch } from '@loomtiq/org';
import type { ProductionPorts, StockRecord } from '@loomtiq/production';
import { isZeroQuantity } from '@loomtiq/quantity';
import { readUnitCodes } from '@loomtiq/reference';
import type { Edition } from './edition';
import { loadExtraLineReasons } from './extra-line-reasons';
import { readMasterDataByIds } from './named-items';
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

const lookupVariants: Port<'lookupVariants'> = async (tx, ids) => {
  const variants = await readMasterDataByIds(tx, ids, readVariantsByIds);
  return new Map(
    variants.map(({ id, itemId, code, label, active }) => [
      id,
      { id, itemId, code, label, active },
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

/** The commands of inventory that production nests. Each refusal keeps inventory's code and status. */
function stockCommands(ports: InventoryHttpPorts) {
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
  } satisfies ProductionPorts;
}

/**
 * Production's ports over master data, org and inventory. Nested commands run under the caller's own
 * rights (ADR-0039 D1). A port that is not here answers `port_not_wired` where a request needs it.
 */
export function productionPorts(inventory: InventoryHttpPorts, edition: Edition): ProductionPorts {
  const extraReasons = loadExtraLineReasons(edition.industry.root);
  return {
    lookupItems,
    lookupVariants,
    lookupPlaces,
    companyOfBranch: companyIdOfBranch,
    lookupHandlingUnits,
    itemsTrackedByLot: readItemsTrackedByLot,
    describeLots: lotsWithMeasuredValues,
    readRequestHolds,
    lockStockToProduce: (session, stock) =>
      lockStockToProduce(session, stock).catch(rethrowWithInventoryCode),
    extraReasons: () => extraReasons,
    ...stockReads(inventory),
    ...stockCommands(inventory),
  };
}
