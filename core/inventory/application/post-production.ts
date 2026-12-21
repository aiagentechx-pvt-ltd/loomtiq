import {
  stockStatuses,
  type ProductionReportCommand,
  type ProductionResult,
} from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import type { StockKeyDimensions } from '../domain/stock-key';
import type { StoredHandlingUnit } from '../infra/handling-unit-repository';
import { ensureVirtualLocation } from '../infra/location-repository';
import { decreaseBalanceUnreserved, increaseBalance } from '../infra/posting.sql-escape';
import { internStockKeysInOrder, requireInternedKeyId } from '../infra/stock-key-repository';
import {
  asStockStatus,
  assertInboundVariantsBelong,
  prepareInboundLineBody,
  refuseMovementLineProblem,
  type InboundLineDraft,
  type PreparedInboundLine,
} from './create-stock';
import { lockAndReadUnitContents } from './handling-unit-contents';
import { lineUnitOf, type LineUnit } from './inbound-handling-units';
import { baseQuantityOf } from './line-support';
import {
  dimensionsWithLocation,
  refuseInsufficientStock,
  storeMoveLedger,
  type PreparedMove,
} from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import {
  namedUnitIds,
  refuseProducedIntoUnitsElsewhereOrFull,
  refuseTooPreciseProduction,
  resolveProducedUnits,
} from './production-units';

const PRODUCTION_KEY = 'production';

type ConsumedLine = ProductionReportCommand['consumed'][number];
type ProducedLine = ProductionReportCommand['produced'][number];
type ProductionSession = CommandSession<ProductionReportCommand>;

export interface ProductionContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

interface ConsumedDraft {
  readonly kind: 'consumed';
  readonly index: number;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: PreparedMove['base'];
  readonly fromStockKeyId: string;
  readonly sinkDimensions: StockKeyDimensions;
  readonly quantityField: string;
}

interface PreparedConsumed extends PreparedMove {
  readonly kind: 'consumed';
}

interface ProducedDraft extends InboundLineDraft {
  readonly kind: 'produced';
  readonly index: number;
}

interface PreparedProduced extends PreparedInboundLine {
  readonly kind: 'produced';
  readonly index: number;
}

function productionMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === PRODUCTION_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${PRODUCTION_KEY}" type.`);
  }
  return found;
}

/** WIP at a production location → the branch's consumption sink (INV-T24 shape). */
function prepareConsumedLine(
  session: ProductionSession,
  context: ProductionContext,
  placed: {
    line: ConsumedLine;
    index: number;
    consumptionLocationId: string;
    type: MovementType;
    lookups: PostingLookups;
  },
): ConsumedDraft {
  const { line, index, consumptionLocationId, type, lookups } = placed;
  const field = `consumed.${index}`;
  const { key, item, place } = lookups.stockKeyWithPlace({
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  const status = z.enum(stockStatuses).parse(key.status);
  const [problem] = checkMovementLine(type, {
    from: {
      locationId: place.id,
      locationType: locationTypeSchema.parse(place.locationType),
      status,
    },
    to: { locationId: consumptionLocationId, locationType: 'consumption', status },
    reasonCode: null,
    sourceDocumentType: session.input.sourceDocument.type,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.stockKeyId`, problem);
  }
  const base = baseQuantityOf(lookups.unitCodes, {
    quantity: line.quantity,
    item,
    field,
  });
  return {
    kind: 'consumed',
    index,
    quantity: line.quantity,
    base,
    fromStockKeyId: key.id,
    sinkDimensions: dimensionsWithLocation(key, consumptionLocationId),
    quantityField: `${field}.quantity`,
  };
}

/** Production output virtual source → a physical key (INV-T25 shape). */
function prepareProducedLine(
  session: ProductionSession,
  context: ProductionContext,
  placed: {
    line: ProducedLine;
    /** Index in the command's produced array (for field names). */
    commandIndex: number;
    /** Line number index across the whole movement (consumed first). */
    ledgerIndex: number;
    outputLocationId: string;
    type: MovementType;
    lookups: PostingLookups;
    unit: LineUnit;
  },
): ProducedDraft {
  const { line, commandIndex, ledgerIndex, outputLocationId, type, lookups, unit } = placed;
  const field = `produced.${commandIndex}`;
  const item = lookups.activeItem(line.itemId, field);
  const target = lookups.branchTargetLocation({
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const status = asStockStatus(line.status);
  const [problem] = checkMovementLine(type, {
    from: { locationId: outputLocationId, locationType: 'production_output', status },
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
      status,
    },
    reasonCode: null,
    sourceDocumentType: session.input.sourceDocument.type,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.toLocationId`, problem);
  }
  const body = prepareInboundLineBody({
    unitCodes: lookups.unitCodes,
    field,
    item,
    quantity: line.quantity,
    variantId: line.variantId,
    lotId: null,
    handlingUnitId: unit?.id ?? null,
    branchId: context.branchId,
    status,
    statusReason: null,
    fromLocationId: outputLocationId,
    toLocationId: target.id,
  });
  return { kind: 'produced', index: ledgerIndex, ...body };
}

async function prepareProductionLines(
  session: ProductionSession,
  context: ProductionContext,
  places: {
    consumptionLocationId: string;
    outputLocationId: string;
    type: MovementType;
    units: readonly LineUnit[];
  },
): Promise<{ consumed: ConsumedDraft[]; produced: ProducedDraft[] }> {
  const { consumed: consumedLines, produced: producedLines } = session.input;
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: consumedLines.map((line) => line.stockKeyId),
    itemIds: producedLines.map((line) => line.itemId),
    locationIds: producedLines.map((line) => line.toLocationId),
  });
  await refuseTooPreciseProduction(session.tx, { ports: context.ports, lookups }, session.input);
  const consumed = consumedLines.map((line, index) =>
    prepareConsumedLine(session, context, {
      line,
      index,
      consumptionLocationId: places.consumptionLocationId,
      type: places.type,
      lookups,
    }),
  );
  const produced = producedLines.map((line, commandIndex) =>
    prepareProducedLine(session, context, {
      line,
      commandIndex,
      ledgerIndex: consumed.length + commandIndex,
      outputLocationId: places.outputLocationId,
      type: places.type,
      lookups,
      unit: lineUnitOf(places.units, commandIndex),
    }),
  );
  return { consumed, produced };
}

async function finishProductionLines(
  session: ProductionSession,
  drafts: { consumed: readonly ConsumedDraft[]; produced: readonly ProducedDraft[] },
): Promise<{ consumed: PreparedConsumed[]; produced: PreparedProduced[] }> {
  const wanted = [
    ...drafts.consumed.map((draft) => draft.sinkDimensions),
    ...drafts.produced.flatMap((draft) => [draft.fromDimensions, draft.toDimensions]),
  ];
  const idsByIdentity = await internStockKeysInOrder(session.tx, session.stamp, wanted);
  return {
    consumed: drafts.consumed.map((draft) => ({
      kind: 'consumed' as const,
      index: draft.index,
      quantity: draft.quantity,
      base: draft.base,
      fromStockKeyId: draft.fromStockKeyId,
      toStockKeyId: requireInternedKeyId(idsByIdentity, draft.sinkDimensions),
      quantityField: draft.quantityField,
    })),
    produced: drafts.produced.map((draft) => ({
      ...draft,
      fromStockKeyId: requireInternedKeyId(idsByIdentity, draft.fromDimensions),
      toStockKeyId: requireInternedKeyId(idsByIdentity, draft.toDimensions),
    })),
  };
}

/**
 * Changes only physical keys: decreases consumed WIP, increases produced stock.
 * Virtual consumption and production_output hold keys but never balances.
 */
async function applyProductionBalances(
  session: ProductionSession,
  branchId: string,
  prepared: {
    consumed: readonly PreparedConsumed[];
    produced: readonly PreparedProduced[];
  },
): Promise<void> {
  const common = {
    tenantId: session.stamp.tenantId,
    branchId,
    actorId: session.stamp.actorId,
    at: session.stamp.at,
  };
  const steps = [
    ...prepared.consumed.map((move) => ({
      move,
      stockKeyId: move.fromStockKeyId,
      direction: 'decrease' as const,
    })),
    ...prepared.produced.map((move) => ({
      move: {
        index: move.index,
        quantity: move.quantity,
        base: move.base,
        fromStockKeyId: move.fromStockKeyId,
        toStockKeyId: move.toStockKeyId,
      },
      stockKeyId: move.toStockKeyId,
      direction: 'increase' as const,
    })),
  ];
  steps.sort((left, right) => {
    const byKey = left.stockKeyId.localeCompare(right.stockKeyId);
    return byKey !== 0 ? byKey : left.move.index - right.move.index;
  });
  for (const step of steps) {
    const qtyBase = step.move.base.baseQuantity.value;
    if (step.direction === 'increase') {
      await increaseBalance(session.tx, { ...common, stockKeyId: step.stockKeyId, qtyBase });
    } else if (
      (await decreaseBalanceUnreserved(session.tx, {
        ...common,
        stockKeyId: step.stockKeyId,
        qtyBase,
      })) === null
    ) {
      await refuseInsufficientStock(session.tx, step.move);
    }
  }
}

async function storeProductionLedger(
  session: ProductionSession,
  written: {
    branchId: string;
    consumed: readonly PreparedConsumed[];
    produced: readonly PreparedProduced[];
  },
): Promise<Omit<PostedProduction, 'unitsMade'>> {
  const ledgerMoves: PreparedMove[] = [
    ...written.consumed,
    ...written.produced.map((entry) => ({
      index: entry.index,
      quantity: entry.quantity,
      base: entry.base,
      fromStockKeyId: entry.fromStockKeyId,
      toStockKeyId: entry.toStockKeyId,
    })),
  ];
  const source = session.input.sourceDocument;
  const stored = await storeMoveLedger(
    { tx: session.tx, stamp: session.stamp, actor: session.actor },
    {
      branchId: written.branchId,
      prepared: ledgerMoves,
      fields: {
        movementType: PRODUCTION_KEY,
        commandId: session.input.commandId,
        businessDate: session.input.businessDate,
        reasonCode: null,
        note: session.input.note ?? null,
        dispositionId: null,
        sourceDocumentType: source.type,
        sourceDocumentId: source.id,
        sourceDocumentCode: source.code,
      },
    },
  );
  const consumedCount = written.consumed.length;
  return {
    movementId: stored.movementId,
    lineIds: stored.lineIds,
    consumed: stored.lines.slice(0, consumedCount).map((entry) => ({
      lineId: entry.lineId,
      fromStockKeyId: entry.fromStockKeyId,
    })),
    produced: written.produced.map((entry, index) => {
      const storedLine = stored.lines[consumedCount + index];
      if (!storedLine) {
        throw new Error(`Production ledger missing produced line ${index}.`);
      }
      return {
        lineId: storedLine.lineId,
        itemId: entry.itemId,
        toStockKeyId: storedLine.toStockKeyId,
      };
    }),
  };
}

export interface PostedProduction {
  readonly movementId: string;
  readonly lineIds: string[];
  readonly consumed: ProductionResult['consumed'];
  readonly produced: ProductionResult['produced'];
  readonly unitsMade: readonly StoredHandlingUnit[];
}

/** Posts consumption and output as one production movement in the command's transaction. */
export async function postProduction(
  session: ProductionSession,
  context: ProductionContext,
): Promise<PostedProduction> {
  const type = productionMovementType();
  const consumptionLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'consumption',
  });
  const outputLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'production_output',
  });
  await assertInboundVariantsBelong(
    session.tx,
    session.input.produced.map((line, index) => ({
      itemId: line.itemId,
      variantId: line.variantId,
      field: `produced.${index}`,
    })),
  );
  const { units, unitsMade } = await resolveProducedUnits(session, context);
  const drafts = await prepareProductionLines(session, context, {
    consumptionLocationId,
    outputLocationId,
    type,
    units,
  });
  const trees = await lockAndReadUnitContents(session.tx, namedUnitIds(units));
  const prepared = await finishProductionLines(session, drafts);
  refuseProducedIntoUnitsElsewhereOrFull(trees, prepared, {
    consumptionLocationId,
    handlingUnitTypes: context.ports.trackingDefinitions().handlingUnitTypes,
  });
  await applyProductionBalances(session, context.branchId, prepared);
  const stored = await storeProductionLedger(session, {
    branchId: context.branchId,
    consumed: prepared.consumed,
    produced: prepared.produced,
  });
  return { ...stored, unitsMade };
}
