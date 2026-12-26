import {
  qualityStockKeyErrors,
  type CreateInspectionRequestInput,
  type ProductionResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareQuantity, type Quantity } from '@loomtiq/quantity';
import { deriveCommandId, WriteError, type CommandSession } from '@loomtiq/write';
import { inspectionGroups, totalWith, type PostedMovement } from '../domain';
import type { OrderOutputRow, OrderRow } from '../infra/order-repository';
import { movementsOfOrder, ORDER_DOCUMENT_TYPE } from './held-order';
import type { LotOfOutput, ProductionPorts, UninspectedStock } from './ports';
import { storedId } from './recipe-content';
import { ProductionRefusal, RefusalAtFields, refuseField, requirePort } from './refusal';

/** The type of a place where stock waits for its inspection. */
const QUALITY_PLACE = 'quality';

interface InspectOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** An output line that must be inspected, before it is posted. */
interface LineToInspect {
  /** Where the request names it. */
  readonly field: string;
  readonly lotField: string;
  readonly toLocationId: string;
  readonly lotCode: string | null;
}

/** An output line that was posted on hold. It has a lot, because one without is refused before the posting. */
export interface HeldLine {
  readonly field: string;
  readonly output: OrderOutputRow;
  readonly lotCode: string;
  readonly handlingUnitCode: string | null;
  readonly movementId: string;
  readonly posted: ProductionResult['produced'][number];
}

/**
 * Refuses held output without a lot, because an inspection is of a lot, and held output at any place
 * but a quality place. Inventory would take it anywhere: it looks at a place only when stock is put
 * away or transferred.
 */
export async function assertCanBeInspected(
  tx: AppDatabase,
  ports: ProductionPorts,
  lines: readonly LineToInspect[],
): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  const withoutLot = lines.find(({ lotCode }) => lotCode === null);
  if (withoutLot !== undefined) {
    refuseField(
      withoutLot.lotField,
      'This output must be inspected first, and an inspection is of a lot. Name its lot, or have the item tracked by lot.',
    );
  }
  const placeIds = [...new Set(lines.map(({ toLocationId }) => storedId(toLocationId)))];
  const places = await requirePort(ports.lookupPlaces, 'lookupPlaces')(tx, placeIds);
  const refused = lines.find(
    ({ toLocationId }) => places.get(storedId(toLocationId))?.locationType !== QUALITY_PLACE,
  );
  if (refused !== undefined) {
    refuseField(
      `${refused.field}.toLocationId`,
      'This output must be inspected first. Put it at a quality place.',
    );
  }
}

/** Stock that waits for an inspection, with all that its stock key holds. */
interface StockToInspect extends UninspectedStock {
  /** The line of the report that brings it to an inspection. */
  readonly line: HeldLine;
  /** False for stock of an adjusted lot that lay there before the report. */
  readonly isReported: boolean;
}

/** Lot codes may hold any character, so the three are kept apart by their JSON. */
const lotKey = ({ itemId, variantId, lotCode }: LotOfOutput) =>
  JSON.stringify([itemId, variantId, lotCode]);

/** What the report posted. Its stock keys can hold more: after an adjustment the earlier part is still there, and only a request for all of it can release it. */
async function reportedStock(
  tx: AppDatabase,
  ports: ProductionPorts,
  lines: readonly HeldLine[],
): Promise<StockToInspect[]> {
  const stockKeyIds = [...new Set(lines.map(({ posted }) => posted.toStockKeyId))];
  const stock = await requirePort(ports.lookupStock, 'lookupStock')(tx, stockKeyIds);
  return lines.map((line) => {
    const { itemId, variantId } = line.output;
    const { lotCode, handlingUnitCode } = line;
    const stockKeyId = line.posted.toStockKeyId;
    const onHand = stock.get(stockKeyId)?.onHand;
    if (onHand === undefined) {
      throw new Error(`Stock ${stockKeyId} was posted but cannot be read back.`);
    }
    const lot = { itemId, variantId, lotCode };
    return { ...lot, handlingUnitCode, stockKeyId, onHand, line, isReported: true };
  });
}

type ReportedLot = LotOfOutput & Pick<StockToInspect, 'line'>;

/** The lots reported, each once, with the first line that reports it. */
function lotsByKey(reported: readonly StockToInspect[]): ReadonlyMap<string, ReportedLot> {
  const lots = new Map<string, ReportedLot>();
  for (const { itemId, variantId, lotCode, line } of reported) {
    const lot = { itemId, variantId, lotCode, line };
    lots.set(lotKey(lot), lots.get(lotKey(lot)) ?? lot);
  }
  return lots;
}

/** What is held of the lots reported and is in no open request. Reported stock that is missing here lies on a stock key that stock of an open request was moved to, or that the request names. */
function uninspectedStockOf(
  tx: AppDatabase,
  { branchId, ports }: InspectOptions,
  lots: ReadonlyMap<string, ReportedLot>,
): Promise<readonly UninspectedStock[]> {
  const readUninspected = requirePort(ports.uninspectedStockOfLots, 'uninspectedStockOfLots');
  return readUninspected(tx, {
    branchId,
    lots: [...lots.values()].map(({ itemId, variantId, lotCode }) => ({
      itemId,
      variantId,
      lotCode,
    })),
  });
}

/** What the report did not touch. Nobody would ask for its inspection again. */
function restOfLots(
  uninspected: readonly UninspectedStock[],
  lots: ReadonlyMap<string, ReportedLot>,
  reported: readonly StockToInspect[],
): StockToInspect[] {
  const reportedKeys = new Set(reported.map(({ stockKeyId }) => stockKeyId));
  return uninspected
    .filter(({ stockKeyId }) => !reportedKeys.has(stockKeyId))
    .map((stock) => {
      const lot = lots.get(lotKey(stock));
      if (lot === undefined) {
        throw new Error(`Stock ${stock.stockKeyId} is of a lot that was not asked for.`);
      }
      return { ...stock, line: lot.line, isReported: false };
    });
}

/** What this report brought to a stock key, in the base unit of the item, as inventory posted it. */
function postedOnto(
  stockKeyId: string,
  reported: readonly StockToInspect[],
  movements: readonly PostedMovement[],
): Quantity {
  const movementIds = new Set(reported.map(({ line }) => line.movementId));
  return movements
    .filter(({ movementId }) => movementIds.has(movementId))
    .flatMap(({ lines }) => lines)
    .filter((line) => line.effect === 'produced' && line.stockKeyId === stockKeyId)
    .map(({ quantity }) => quantity)
    .reduce(totalWith);
}

/**
 * Refuses output put down on stock that was moved there while its inspection is open: one request
 * would cover both, and its release could free what the open one failed. Where the moved stock has
 * left again, the stock key holds only what this report brought, and nothing is refused.
 */
async function refuseMovedStockUnderInspection(
  { tx, ports, order }: { tx: AppDatabase; ports: ProductionPorts; order: OrderRow },
  uninspected: readonly UninspectedStock[],
  reported: readonly StockToInspect[],
): Promise<void> {
  const uninspectedKeys = new Set(uninspected.map(({ stockKeyId }) => stockKeyId));
  const missing = reported.filter(({ stockKeyId }) => !uninspectedKeys.has(stockKeyId));
  if (missing.length === 0) {
    return;
  }
  const movements = await movementsOfOrder(tx, ports, order);
  const refused = missing.find(
    ({ stockKeyId, onHand }) =>
      compareQuantity(onHand, postedOnto(stockKeyId, reported, movements)) > 0,
  );
  if (refused !== undefined) {
    const { underInspection } = qualityStockKeyErrors;
    throw new ProductionRefusal(underInspection, refused.line.field, refused.lotCode);
  }
}

type StockGroup = ReturnType<typeof inspectionGroups<StockToInspect>>[number];
type RequestedStock = Pick<CreateInspectionRequestInput, 'stockKeyId' | 'stockKeys' | 'lot'>;

function unitCodeOf({ handlingUnitCode, stockKeyId }: StockToInspect): string {
  if (handlingUnitCode === null) {
    throw new Error(`Loose stock ${stockKeyId} is in a group of handling units.`);
  }
  return handlingUnitCode;
}

/** The stock of one request: a key for each handling unit, or the one key of loose stock. */
function stockOf(group: StockGroup): RequestedStock {
  const [first] = group;
  const { lotCode } = first;
  if (first.handlingUnitCode === null) {
    const lot = { lotCode, quantity: first.onHand, units: [] };
    return { stockKeyId: first.stockKeyId, stockKeys: [], lot };
  }
  const byKey = new Map(group.map((stock) => [stock.stockKeyId, stock]));
  const stockKeys = [...byKey].map(([stockKeyId, stock]) => ({
    stockKeyId,
    handlingUnitCode: unitCodeOf(stock),
    lotCode: stock.lotCode,
    quantity: stock.onHand,
  }));
  const quantity = stockKeys.map((key) => key.quantity).reduce(totalWith);
  return { stockKeyId: null, stockKeys, lot: { lotCode, quantity, units: [] } };
}

/**
 * Names a request within its report: by the movement line it covers first. Quality takes one request
 * for a line, so stock that lay there before the report adds its stock key.
 */
function nameWithin(name: string, { isReported, stockKeyId }: StockToInspect): string {
  return isReported ? name : `${name}/${stockKeyId}`;
}

function requestFor(
  group: StockGroup,
  order: OrderRow,
  commandId: string,
): CreateInspectionRequestInput {
  const [first] = group;
  const { field, posted } = first.line;
  return {
    commandId: deriveCommandId(commandId, `inspection_request:${nameWithin(field, first)}`),
    // Quality's kind for any new material, made here or bought.
    kind: 'incoming',
    source: 'production_output',
    sourceDocument: {
      module: 'production',
      type: ORDER_DOCUMENT_TYPE,
      id: order.id,
      lineId: nameWithin(posted.lineId, first),
    },
    itemId: first.itemId,
    variantId: first.variantId,
    supplierId: null,
    ...stockOf(group),
    dueDate: null,
    priority: 'normal',
    previousRequestId: null,
    note: null,
  };
}

/** Quality judges all the stock of a request together, so its refusal is shown at every line of it. */
function refusalOnLines(refused: WriteError, group: StockGroup): RefusalAtFields {
  const { fields: problems = [refused] } = refused;
  const lines = [...new Set(group.map(({ line }) => line.field))];
  const fields = lines.flatMap((field) => problems.map(({ message }) => ({ field, message })));
  return new RefusalAtFields(refused, fields);
}

/**
 * Opens the inspections of the output that was just posted on hold, and of what is still held of the
 * same lots after an adjustment (ADR-0039 D6). Gives the ids of the requests. A request names the
 * movement line, not the line of the order, because an order reports one output several times.
 */
export async function openInspections(
  { tx, input, executeNested }: CommandSession<{ readonly commandId: string }>,
  options: InspectOptions,
  { order, lines }: { readonly order: OrderRow; readonly lines: readonly HeldLine[] },
): Promise<string[]> {
  if (lines.length === 0) {
    return [];
  }
  const { branchId, ports } = options;
  const open = requirePort(ports.createInspectionRequest, 'createInspectionRequest');
  const companyId = await requirePort(ports.companyOfBranch, 'companyOfBranch')(tx, branchId);
  const reported = await reportedStock(tx, ports, lines);
  const lots = lotsByKey(reported);
  const uninspected = await uninspectedStockOf(tx, options, lots);
  const rest = restOfLots(uninspected, lots, reported);
  const requestIds: string[] = [];
  for (const group of inspectionGroups([...reported, ...rest])) {
    const command = requestFor(group, order, input.commandId);
    const opened = open({ executeNested, branchId, companyId, command });
    const { requestId } = await opened.catch((error: unknown) => {
      throw error instanceof WriteError ? refusalOnLines(error, group) : error;
    });
    requestIds.push(requestId);
  }
  // Last, so that quality refuses first where it can: it names the open request, and this only the lot.
  await refuseMovedStockUnderInspection({ tx, ports, order }, uninspected, reported);
  return requestIds;
}
